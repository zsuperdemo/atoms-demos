import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { streamSSE } from "hono/streaming";
import { createHash } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import {
  AppError,
  approvalDecisionInput,
  createRunInput,
  type ProjectDetailDTO,
  type Spec,
} from "@atoms/shared";
import type { AppDeps, AppEnv } from "../app.js";
import { requireSession } from "../app.js";
import { verifyAppToken } from "../../lib/app-token.js";

function badSchema(result: { success: boolean; error?: { issues: unknown } }) {
  if (!result.success) {
    throw new AppError("VALIDATION_FAILED", "请求体不符合 schema", result.error?.issues);
  }
}

export function runRoutes(deps: AppDeps) {
  const r = new Hono<AppEnv>();
  const { projects, runner, runs, events, bus, sandboxes, sandboxesRepo, appData, files } = deps;

  r.get("/projects/:id/detail", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const previewRow = await sandboxesRepo.get(project.id);
    const activeRun = await runs.getActive(project.id);
    const latestVersion = await appData.latestVersion(project.id);
    const versions = await appData.listVersions(project.id);
    const live = await appData.latestLiveDeployment(project.id);
    const detail: ProjectDetailDTO = {
      project,
      preview: previewRow
        ? { status: previewRow.status, url: previewRow.url, port: previewRow.port }
        : { status: "none", url: null, port: null },
      activeRun,
      latestVersionNo: project.currentVersionNo,
      latestVersion,
      versions,
      publish: live
        ? { versionNo: live.versionNo, url: live.url, publishedAt: (live.liveAt ?? live.createdAt).toISOString() }
        : null,
    };
    return c.json({ data: detail });
  });

  r.get("/projects/:id/messages", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const items = await runs.listMessages(project.id);
    return c.json({ data: { items } });
  });

  r.post("/projects/:id/runs", zValidator("json", createRunInput, badSchema), async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const referenceFiles = (await files.listByProject(project.id)).map((f) => ({
      name: f.name, ext: f.ext, sizeBytes: f.sizeBytes,
    }));
    const run = await runner.createRun(project.id, c.req.valid("json"), referenceFiles);
    return c.json({ data: { run } }, 201);
  });

  r.get("/projects/:id/runs/:runId", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const run = await runs.get(c.req.param("runId"));
    if (!run || run.projectId !== project.id) throw new AppError("NOT_FOUND", "run 不存在");
    const [artifacts, approvals] = await Promise.all([
      runs.listArtifacts(run.id),
      runs.listApprovals(run.id),
    ]);
    return c.json({ data: { run, artifacts, approvals } });
  });

  r.post(
    "/projects/:id/runs/:runId/approvals/:approvalId",
    zValidator("json", approvalDecisionInput, badSchema),
    async (c) => {
      const session = requireSession(c);
      const project = await projects.getOwned(session.user.id, c.req.param("id"));
      const run = await runs.get(c.req.param("runId"));
      if (!run || run.projectId !== project.id) throw new AppError("NOT_FOUND", "run 不存在");
      const input = c.req.valid("json");
      const approval = await runner.decide(
        c.req.param("approvalId"), input.decision, input.feedback ?? null, input.target,
      );
      if (approval.runId !== run.id) throw new AppError("NOT_FOUND", "审批单不存在");
      return c.json({ data: { approval } });
    },
  );

  r.post("/projects/:id/runs/:runId/answer", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const run = await runs.get(c.req.param("runId"));
    if (!run || run.projectId !== project.id) throw new AppError("NOT_FOUND", "run 不存在");
    const body = (await c.req.json().catch(() => ({}))) as { text?: string; skip?: boolean };
    const updated = await runner.answer(run.id, body.skip ? null : (body.text ?? null));
    return c.json({ data: { run: updated } });
  });

  // 版本回滚 (P2/N12): 只动代码面, 数据不动; 回滚落账为 source=restore 新版本行
  r.post("/projects/:id/versions/:no/rollback", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const no = Number.parseInt(c.req.param("no"), 10);
    if (!Number.isInteger(no) || no < 1) throw new AppError("VALIDATION_FAILED", "版本号不合法");
    const version = await runner.rollback(project.id, no);
    return c.json({ data: { version } });
  });

  // 基础发布 + 安全扫描门 (P2): 有发现且未显式确认 → 409 blocked (两路出路见 PublishService)
  r.post("/projects/:id/publish", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const body = (await c.req.json().catch(() => ({}))) as { versionNo?: number; confirmAnyway?: boolean };
    const result = await deps.publish.publish(project.id, {
      versionNo: typeof body.versionNo === "number" ? body.versionNo : undefined,
      confirmAnyway: body.confirmAnyway === true,
    });
    return c.json({ data: { publish: result } }, result.status === "blocked" ? 409 : 200);
  });

  r.post("/projects/:id/runs/:runId/stop", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const run = await runs.get(c.req.param("runId"));
    if (!run || run.projectId !== project.id) throw new AppError("NOT_FOUND", "run 不存在");
    const stopped = await runner.stop(run.id);
    return c.json({ data: { run: stopped } });
  });

  // 参考文件上传 (N07): 类型白名单 + 大小上限在边界一处校验, 不合格直接拒绝不进生成链
  const ALLOWED_EXTS = new Set(["png", "jpg", "md", "txt", "csv"]);
  r.get("/projects/:id/files", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const items = await files.listByProject(project.id);
    return c.json({ data: { items } });
  });

  r.post("/projects/:id/files", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!(file instanceof File)) throw new AppError("VALIDATION_FAILED", "缺少 file 字段");
    const ext = (file.name.split(".").pop() ?? "").toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      throw new AppError("VALIDATION_FAILED", `文件类型不允许: .${ext} (仅 png/jpg/md/txt/csv)`);
    }
    if (file.size > deps.settings.upload.maxFileBytes) {
      throw new AppError("VALIDATION_FAILED", `文件超过上限 ${deps.settings.upload.maxFileBytes} 字节`);
    }
    const buf = Buffer.from(await file.arrayBuffer());
    const sha256 = createHash("sha256").update(buf).digest("hex");
    const safeName = file.name.replace(/[^\w.\-一-龥]/g, "_").slice(0, 80);
    const dir = path.join(deps.settings.sandbox.projectsDir, project.id, "uploads");
    await mkdir(dir, { recursive: true });
    const storagePath = path.join(dir, `${sha256.slice(0, 12)}_${safeName}`);
    await writeFile(storagePath, buf);
    const dto = await files.create({
      projectId: project.id, name: file.name, ext, sizeBytes: file.size, sha256, storagePath,
    });
    const env = await events.append({
      projectId: project.id, runId: null, type: "file.uploaded", agent: null,
      data: { fileId: dto.id, name: dto.name, sizeBytes: dto.sizeBytes },
    });
    bus.publish(env);
    return c.json({ data: { file: dto } }, 201);
  });

  // Console 页签数据源 (N05): 沙箱运行时输出 (source=sandbox-app), 取尾部 200 行
  r.get("/projects/:id/sandbox/logs", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const row = await sandboxesRepo.get(project.id);
    if (!row?.workdir) return c.json({ data: { lines: [] } });
    try {
      const text = await readFile(path.join(row.workdir, "sandbox.log"), "utf8");
      return c.json({ data: { lines: text.split(String.fromCharCode(10)).slice(-200) } });
    } catch {
      return c.json({ data: { lines: [] } });
    }
  });

  r.post("/projects/:id/sandbox/restart", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const { appTokenFor } = await import("../../lib/app-token.js");
    const started = await sandboxes.restart(project.id, {
      appToken: appTokenFor(deps.settings.storage.masterKey, project.id),
      platformInternalUrl: `http://127.0.0.1:${deps.settings.server.port}`,
    });
    return c.json({ data: { preview: { status: "ready", url: started.previewUrl, port: started.port } } });
  });

  // SSE (D6): 先按 Last-Event-Id / ?after= 从 events 表补发, 再订阅进程内总线;
  // heartbeat 为独立事件名, 不计入数据事件 (前端只按 seq 消费数据事件)。
  r.get("/projects/:id/events", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const afterRaw = c.req.header("last-event-id") ?? c.req.query("after") ?? "0";
    const after = Number.parseInt(afterRaw, 10) || 0;
    return streamSSE(c, async (stream) => {
      let last = after;
      const backlog = await events.listAfter(project.id, last);
      for (const e of backlog) {
        last = e.seq;
        await stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e) });
      }
      await new Promise<void>((resolve) => {
        let closed = false;
        const unsub = bus.subscribe(project.id, (e) => {
          if (closed || e.seq <= last) return;
          last = e.seq;
          void stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e) }).catch(() => undefined);
        });
        const hb = setInterval(() => {
          void stream.writeSSE({ event: "heartbeat", data: "{}" }).catch(() => undefined);
        }, 15_000);
        stream.onAbort(() => {
          closed = true;
          clearInterval(hb);
          unsub();
          resolve();
        });
      });
    });
  });

  return r;
}

/** 平台内部数据 API: 只供生成应用运行时进程调用, 令牌为项目级 HMAC 派生 (不走用户会话)。 */
export function internalRoutes(deps: AppDeps) {
  const r = new Hono<AppEnv>();
  const { appData, settings } = deps;

  r.use("/apps/:projectId/*", async (c, next) => {
    const projectId = c.req.param("projectId");
    if (!verifyAppToken(settings.storage.masterKey, projectId, c.req.header("x-app-token") ?? null)) {
      throw new AppError("FORBIDDEN", "应用令牌校验失败");
    }
    return next();
  });

  async function entityOf(projectId: string): Promise<Spec["core"]["entity"]> {
    const settingsRow = await appData.getProjectSettings(projectId);
    const app = (settingsRow?.["app"] ?? null) as { entity?: Spec["core"]["entity"] } | null;
    if (!app?.entity) throw new AppError("NOT_FOUND", "应用尚未生成");
    return app.entity;
  }

  r.get("/apps/:projectId/data", async (c) => {
    const projectId = c.req.param("projectId");
    const entity = await entityOf(projectId);
    const items = await appData.listRows(projectId, entity);
    return c.json({ data: { items } });
  });

  r.post("/apps/:projectId/data", async (c) => {
    const projectId = c.req.param("projectId");
    const entity = await entityOf(projectId);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const item = await appData.insertRow(projectId, entity, body);
    return c.json({ data: { item } }, 201);
  });

  r.put("/apps/:projectId/data/:rowId", async (c) => {
    const projectId = c.req.param("projectId");
    const entity = await entityOf(projectId);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const item = await appData.updateRow(projectId, entity, Number(c.req.param("rowId")), body);
    if (!item) throw new AppError("NOT_FOUND", "记录不存在");
    return c.json({ data: { item } });
  });

  r.delete("/apps/:projectId/data/:rowId", async (c) => {
    const projectId = c.req.param("projectId");
    const entity = await entityOf(projectId);
    const removed = await appData.deleteRow(projectId, entity, Number(c.req.param("rowId")));
    if (!removed) throw new AppError("NOT_FOUND", "记录不存在");
    return c.body(null, 204);
  });

  return r;
}
