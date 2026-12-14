import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { streamSSE } from "hono/streaming";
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
  const { projects, runner, runs, events, bus, sandboxes, sandboxesRepo } = deps;

  r.get("/projects/:id/detail", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const previewRow = await sandboxesRepo.get(project.id);
    const activeRun = await runs.getActive(project.id);
    const detail: ProjectDetailDTO = {
      project,
      preview: previewRow
        ? { status: previewRow.status, url: previewRow.url, port: previewRow.port }
        : { status: "none", url: null, port: null },
      activeRun,
      latestVersionNo: project.currentVersionNo,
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
    const run = await runner.createRun(project.id, c.req.valid("json"));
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
      const approval = await runner.decide(c.req.param("approvalId"), input.decision, input.feedback ?? null);
      if (approval.runId !== run.id) throw new AppError("NOT_FOUND", "审批单不存在");
      return c.json({ data: { approval } });
    },
  );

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
