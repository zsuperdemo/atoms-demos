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
  type EventEnvelope,
  type ProjectDetailDTO,
  type Spec,
} from "@atoms/shared";
import type { AppDeps, AppEnv } from "../app.js";
import { requireSession } from "../app.js";
import { verifyAppToken } from "../../lib/app-token.js";
import { previewPathFor } from "../../lib/preview-url.js";
import { sandboxStartOpts } from "../../sandbox/start-opts.js";

function badSchema(result: { success: boolean; error?: { issues: unknown } }) {
  if (!result.success) {
    throw new AppError("VALIDATION_FAILED", "请求体不符合 schema", result.error?.issues);
  }
}

/** 路径里的版本号: 严格正整数串 (审查 F4-6: parseInt("2abc") 得 2 会静默放行)。 */
function versionNoParam(raw: string): number {
  if (!/^\d+$/.test(raw)) throw new AppError("VALIDATION_FAILED", "版本号不合法");
  const no = Number.parseInt(raw, 10);
  if (!Number.isInteger(no) || no < 1) throw new AppError("VALIDATION_FAILED", "版本号不合法");
  return no;
}

export function runRoutes(deps: AppDeps) {
  const r = new Hono<AppEnv>();
  const { projects, runner, runs, events, bus, sandboxes, sandboxesRepo, appData, files } = deps;

  r.get("/projects/:id/detail", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const previewRow = await sandboxesRepo.get(project.id);
    const activeRun = await runs.getActive(project.id);
    const lastRunId = await runs.latestRunId(project.id);
    const latestVersion = await appData.latestVersion(project.id);
    const versions = await appData.listVersions(project.id);
    const live = await appData.latestLiveDeployment(project.id);
    // E-08: 账本先取 — open 清单与 scanAlert 共用 (alert 只算未被清单
    // 跟踪的 critical, 避免同一发现双面重复提示)。
    const ledger = await appData.listFindingLedger(project.id);
    const openRows = ledger.filter((l) => l.state === "open");
    const openHashes = new Set(openRows.map((l) => l.hash));
    // 对外预览地址只有一个: 平台反代路径 (由项目 id 派生)。沙箱账本里的
    // 回环地址与端口是平台内部事实, 不出边界 — 离开本机不可达, 且反代
    // 会在沙箱不在线时就地唤醒, 故只要项目有版本这个地址就成立, 不随
    // 账本状态有无。同一时刻只有当前版本在运行, 版本卡的「打开」也只
    // 挂在当前版本上 (旧版本要看须先回到那一版)。
    const publicUrl = latestVersion ? previewPathFor(deps.settings.storage.masterKey, project.id) : null;
    const publicVersion = <V extends { no: number; previewUrl: string | null }>(v: V): V =>
      ({ ...v, previewUrl: v.no === latestVersion?.no ? publicUrl : null });
    const detail: ProjectDetailDTO = {
      project,
      preview: { status: previewRow?.status ?? "none", url: publicUrl },
      activeRun,
      lastRunId,
      latestVersionNo: project.currentVersionNo,
      latestVersion: latestVersion ? publicVersion(latestVersion) : null,
      versions: versions.map(publicVersion),
      publish: live
        ? { versionNo: live.versionNo, url: publicUrl, publishedAt: (live.liveAt ?? live.createdAt).toISOString() }
        : null,
      // E-08 治理面: 待复扫清单取项目账本 open 项; scanAlert 取 live
      // 版本最近一次被拦扫描中未被清单跟踪的 critical (发布后复扫新
      // 命中的呈现面) — 仅当 live 版本仍是当前最新版时成立。
      openFindings: openRows.map(({ file, rule, snippet, severity, category, hash }) =>
        ({ file, rule, snippet, severity, category, hash })),
      scanAlert: await (async () => {
        if (!live || live.versionNo !== project.currentVersionNo) return null;
        // 口径: 只看 live 版本最近一次扫描 (listSecurityScans 为时间升序,
        // 取末条) — 它代表当前代码面的最新评估; 历史被拦扫描描述的是
        // 旧代码面, 不据此长期挂提示。最近一次为 blocked 且含未被
        // 清单跟踪的 critical 时才呈提示。
        const scans = (await appData.listSecurityScans(project.id))
          .filter((s) => s.versionNo === live.versionNo);
        const latest = scans[scans.length - 1];
        if (!latest || latest.decision !== "blocked" || !Array.isArray(latest.findings)) return null;
        const untracked = (latest.findings as { severity?: string; hash?: string }[])
          .filter((f) => f.severity === "critical" && !(f.hash && openHashes.has(f.hash)));
        return untracked.length > 0
          ? { versionNo: live.versionNo, criticalCount: untracked.length }
          : null;
      })(),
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
      // 归属先验后执行 (审查 F4-1): 旧实现先执行决策再比对 runId —
      // 他人项目的审批单可被本项目路径实际操作 (续跑/驳回真实生效),
      // 事后比对只拦住响应不拦效果。先查单验归属, 不属本 run 直接 404。
      const existing = await runs.getApproval(c.req.param("approvalId"));
      if (!existing || existing.runId !== run.id) throw new AppError("NOT_FOUND", "审批单不存在");
      const approval = await runner.decide(
        c.req.param("approvalId"), input.decision, input.feedback ?? null, input.target,
      );
      return c.json({ data: { approval } });
    },
  );

  r.post("/projects/:id/runs/:runId/answer", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const run = await runs.get(c.req.param("runId"));
    if (!run || run.projectId !== project.id) throw new AppError("NOT_FOUND", "run 不存在");
    // 请求形状在边界校验 (审查 F4-6): JSON null 体旧实现会在 body.skip
    // 处抛 TypeError 变 500; text 非字符串同理。形状不合直接 400 类错误。
    const raw: unknown = await c.req.json().catch(() => null);
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw new AppError("VALIDATION_FAILED", "请求体须为 JSON 对象");
    }
    const body = raw as { text?: unknown; skip?: unknown };
    if (body.text !== undefined && body.text !== null && typeof body.text !== "string") {
      throw new AppError("VALIDATION_FAILED", "text 须为字符串");
    }
    if (body.skip !== undefined && typeof body.skip !== "boolean") {
      throw new AppError("VALIDATION_FAILED", "skip 须为布尔值");
    }
    const updated = await runner.answer(run.id, body.skip ? null : ((body.text as string | null | undefined) ?? null));
    return c.json({ data: { run: updated } });
  });

  // 版本回滚 (P2/N12): 只动代码面, 数据不动; 回滚落账为 source=restore 新版本行
  r.post("/projects/:id/versions/:no/rollback", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const version = await runner.rollback(project.id, versionNoParam(c.req.param("no")));
    return c.json({ data: { version } });
  });

  // 导出某一版的应用代码 (zip 下载; 只读, 任何一版都可导)
  r.get("/projects/:id/versions/:no/export", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const { filename, archive } = await runner.exportVersion(project.id, versionNoParam(c.req.param("no")));
    return c.body(new Uint8Array(archive), 200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${filename}"`,
      "content-length": String(archive.byteLength),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
  });

  // 基础发布 + 安全扫描门 (P2): 有发现且未显式确认 → 409 blocked (两路出路见 PublishService)
  r.post("/projects/:id/publish", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    // 形状校验 (审查 F4-6): null 体旧实现抛 TypeError 500; versionNo
    // 1.5 这类非整数旧实现原样下传。形状不合在边界拒绝。
    const raw: unknown = await c.req.json().catch(() => null);
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw new AppError("VALIDATION_FAILED", "请求体须为 JSON 对象");
    }
    const body = raw as { versionNo?: unknown; confirmAnyway?: unknown; anywayReason?: unknown; anywayNote?: unknown };
    if (body.versionNo !== undefined
      && (typeof body.versionNo !== "number" || !Number.isInteger(body.versionNo) || body.versionNo < 1)) {
      throw new AppError("VALIDATION_FAILED", "versionNo 须为正整数");
    }
    // E-08 放行理由形状校验: 枚举外的值与超长补充在边界拒绝 (服务层
    // 再校验「放行必须带理由」的语义面, 双层口径与 F4-6 同向)。
    const REASONS = ["fix-later", "false-positive", "urgent"];
    if (body.anywayReason !== undefined
      && (typeof body.anywayReason !== "string" || !REASONS.includes(body.anywayReason))) {
      throw new AppError("VALIDATION_FAILED", "anywayReason 须为 fix-later / false-positive / urgent 之一");
    }
    if (body.anywayNote !== undefined
      && (typeof body.anywayNote !== "string" || body.anywayNote.length > 500)) {
      throw new AppError("VALIDATION_FAILED", "anywayNote 须为不超过 500 字的字符串");
    }
    const result = await deps.publish.publish(project.id, {
      versionNo: typeof body.versionNo === "number" ? body.versionNo : undefined,
      confirmAnyway: body.confirmAnyway === true,
      anywayReason: typeof body.anywayReason === "string"
        ? body.anywayReason as "fix-later" | "false-positive" | "urgent"
        : undefined,
      anywayNote: typeof body.anywayNote === "string" ? body.anywayNote : undefined,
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
  const ALLOWED_EXTS = new Set(["png", "jpg", "jpeg", "md", "txt", "csv"]);
  r.get("/projects/:id/files", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const items = await files.listByProject(project.id);
    return c.json({ data: { items } });
  });

  r.post("/projects/:id/files", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    // 大小预检在整包入内存之前 (审查 F4-9): content-length 明显超限
    // (文件上限 + multipart 包裹余量) 直接拒绝, 不先 parseBody 全量驻留。
    const contentLength = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > deps.settings.upload.maxFileBytes + 65_536) {
      throw new AppError("VALIDATION_FAILED", `文件超过上限 ${deps.settings.upload.maxFileBytes} 字节`);
    }
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!(file instanceof File)) throw new AppError("VALIDATION_FAILED", "缺少 file 字段");
    // 扩展名须有点号分隔 (审查 F4-9): 无扩展名文件 "png" 旧实现按
    // split 尾段得到 "png" 被误放行。
    const dotAt = file.name.lastIndexOf(".");
    const ext = dotAt > 0 ? file.name.slice(dotAt + 1).toLowerCase() : "";
    if (!ALLOWED_EXTS.has(ext)) {
      throw new AppError("VALIDATION_FAILED", `文件类型不允许: .${ext} (仅 png/jpg/jpeg/md/txt/csv)`);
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
    await sandboxes.restart(project.id, sandboxStartOpts(deps.settings, project.id));
    return c.json({
      data: { preview: { status: "ready", url: previewPathFor(deps.settings.storage.masterKey, project.id) } },
    });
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
      // 先订阅后补发 (审查 F4-8): 旧顺序 (先查表补发再订阅) 在查询与
      // 订阅之间存在窗口, 窗口内发布且已落表的事件两头落空 — 客户端
      // 永久漏事件且无重发可对。先订阅进缓冲, 补发后按 seq 去重冲刷。
      const buffered: EventEnvelope[] = [];
      let live = false;
      const unsubEarly = bus.subscribe(project.id, (e) => {
        if (!live) {
          buffered.push(e);
          return;
        }
        if (e.seq <= last) return;
        last = e.seq;
        void stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e) }).catch(() => undefined);
      });
      // 补发分页循环 (全链路梳理 A-01): listAfter 单页上限 500 条, 长项目
      // 累计事件超 500 时旧实现只回最旧一页, 第 501 条至连接时刻的存量
      // 事件两头落空。按 seq 续拉直至不足一页, 补发面才完整。
      const backlog: EventEnvelope[] = [];
      for (;;) {
        const page = await events.listAfter(project.id, backlog.length ? backlog[backlog.length - 1]!.seq : last);
        backlog.push(...page);
        if (page.length < 500) break;
      }
      for (const e of backlog) {
        last = e.seq;
        await stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e) });
      }
      for (const e of buffered.sort((a, b) => a.seq - b.seq)) {
        if (e.seq <= last) continue;
        last = e.seq;
        await stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e) });
      }
      live = true;
      await new Promise<void>((resolve) => {
        let closed = false;
        const unsub = unsubEarly;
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

  // 内部面形状校验 (审查 F4-6): rowId 非整数 (NaN) 旧实现直达 repo
  // 触发 PG 类型错误变 500; JSON null 体同理。边界处一律 400 类拒绝。
  function rowIdOf(raw: string): number {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1) throw new AppError("VALIDATION_FAILED", "rowId 不合法");
    return n;
  }
  async function jsonObjectBody(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
    const raw: unknown = await c.req.json().catch(() => null);
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw new AppError("VALIDATION_FAILED", "请求体须为 JSON 对象");
    }
    return raw as Record<string, unknown>;
  }

  r.post("/apps/:projectId/data", async (c) => {
    const projectId = c.req.param("projectId");
    const entity = await entityOf(projectId);
    const body = await jsonObjectBody(c);
    const item = await appData.insertRow(projectId, entity, body);
    return c.json({ data: { item } }, 201);
  });

  r.put("/apps/:projectId/data/:rowId", async (c) => {
    const projectId = c.req.param("projectId");
    const rowId = rowIdOf(c.req.param("rowId"));
    const entity = await entityOf(projectId);
    const body = await jsonObjectBody(c);
    const item = await appData.updateRow(projectId, entity, rowId, body);
    if (!item) throw new AppError("NOT_FOUND", "记录不存在");
    return c.json({ data: { item } });
  });

  r.delete("/apps/:projectId/data/:rowId", async (c) => {
    const projectId = c.req.param("projectId");
    const rowId = rowIdOf(c.req.param("rowId"));
    const entity = await entityOf(projectId);
    const removed = await appData.deleteRow(projectId, entity, rowId);
    if (!removed) throw new AppError("NOT_FOUND", "记录不存在");
    return c.body(null, 204);
  });

  return r;
}
