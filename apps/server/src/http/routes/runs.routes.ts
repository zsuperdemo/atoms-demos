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
import { computePublishDiff } from "../../services/publish-diff.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_EXTS = new Set(["png", "jpg", "jpeg", "md", "txt", "csv"]);
const TEXT_PREVIEW_EXTS = new Set(["md", "txt", "csv"]);
const MAX_REF_PREVIEW_BYTES = 2048;
const ANYWAY_REASONS = ["fix-later", "false-positive", "urgent"] as const;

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

/** UUID 路径参数校验 (BE-P1-11): 非法格式直接 404 NOT_FOUND, 不触发 PG 22P02 500。 */
function uuidParam(raw: string, what: string): string {
  if (!UUID_RE.test(raw)) throw new AppError("NOT_FOUND", `${what}不存在`);
  return raw;
}

async function computeScanAlert(
  deps: AppDeps,
  projectId: string,
  liveVersionNo: number | null,
  currentVersionNo: number | null,
  openHashes: Set<string>,
): Promise<{ versionNo: number; criticalCount: number } | null> {
  if (liveVersionNo === null || liveVersionNo !== currentVersionNo) return null;
  const scans = (await deps.appData.listSecurityScans(projectId))
    .filter((s) => s.versionNo === liveVersionNo);
  const latest = scans[scans.length - 1];
  if (!latest || latest.decision !== "blocked" || !Array.isArray(latest.findings)) return null;
  const untracked = (latest.findings as { severity?: string; hash?: string }[])
    .filter((f) => f.severity === "critical" && !(f.hash && openHashes.has(f.hash)));
  return untracked.length > 0 ? { versionNo: liveVersionNo, criticalCount: untracked.length } : null;
}

function registerDetailRoutes(r: Hono<AppEnv>, deps: AppDeps): void {
  const { projects, runs, sandboxesRepo, appData } = deps;

  r.get("/projects/:id/detail", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const [previewRow, activeRun, lastRunId, latestVersion, versions, live, ledger] = await Promise.all([
      sandboxesRepo.get(project.id),
      runs.getActive(project.id),
      runs.latestRunId(project.id),
      appData.latestVersion(project.id),
      appData.listVersions(project.id),
      appData.latestLiveDeployment(project.id),
      appData.listFindingLedger(project.id),
    ]);
    const openRows = ledger.filter((l) => l.state === "open");
    const openHashes = new Set(openRows.map((l) => l.hash));
    const publicUrl = latestVersion ? previewPathFor(deps.settings.storage.masterKey, project.id) : null;
    const publicVersion = <V extends { no: number; previewUrl: string | null }>(v: V): V =>
      ({ ...v, previewUrl: v.no === latestVersion?.no ? publicUrl : null });
    const [scanAlert, publishDiff] = await Promise.all([
      computeScanAlert(deps, project.id, live?.versionNo ?? null, project.currentVersionNo, openHashes),
      computePublishDiff(runs, live?.versionNo ?? null, versions, latestVersion),
    ]);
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
      openFindings: openRows.map(({ file, rule, snippet, severity, category, hash }) =>
        ({ file, rule, snippet, severity, category, hash })),
      scanAlert,
      publishDiff,
    };
    return c.json({ data: detail });
  });

  r.get("/projects/:id/messages", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const items = await runs.listMessages(project.id);
    return c.json({ data: { items } });
  });
}

async function loadReferenceFilesForRun(
  deps: AppDeps,
  projectId: string,
): Promise<{ name: string; ext: string; sizeBytes: number; preview?: string }[]> {
  const rows = await deps.files.listWithPathsByProject(projectId, 10);
  const out: { name: string; ext: string; sizeBytes: number; preview?: string }[] = [];
  for (const f of rows) {
    let preview: string | undefined;
    if (TEXT_PREVIEW_EXTS.has(f.ext.toLowerCase()) && f.sizeBytes > 0) {
      const raw = await readFile(f.storagePath, "utf8").catch(() => null);
      if (raw) preview = raw.slice(0, MAX_REF_PREVIEW_BYTES);
    }
    out.push(preview !== undefined
      ? { name: f.name, ext: f.ext, sizeBytes: f.sizeBytes, preview }
      : { name: f.name, ext: f.ext, sizeBytes: f.sizeBytes });
  }
  return out;
}

function parseAnswerBody(raw: unknown): string | null {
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
  return body.skip ? null : ((body.text as string | null | undefined) ?? null);
}

function registerRunLifecycleRoutes(r: Hono<AppEnv>, deps: AppDeps): void {
  const { projects, runner, runs } = deps;

  r.post("/projects/:id/runs", zValidator("json", createRunInput, badSchema), async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const referenceFiles = await loadReferenceFilesForRun(deps, project.id);
    const run = await runner.createRun(project.id, c.req.valid("json"), referenceFiles);
    return c.json({ data: { run } }, 201);
  });

  r.get("/projects/:id/runs/:runId", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const runId = uuidParam(c.req.param("runId"), "run ");
    const run = await runs.get(runId);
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
      const runId = uuidParam(c.req.param("runId"), "run ");
      const approvalId = uuidParam(c.req.param("approvalId"), "审批单");
      const run = await runs.get(runId);
      if (!run || run.projectId !== project.id) throw new AppError("NOT_FOUND", "run 不存在");
      const input = c.req.valid("json");
      const existing = await runs.getApproval(approvalId);
      if (!existing || existing.runId !== run.id) throw new AppError("NOT_FOUND", "审批单不存在");
      const approval = await runner.decide(approvalId, input.decision, input.feedback ?? null, input.target);
      return c.json({ data: { approval } });
    },
  );

  r.post("/projects/:id/runs/:runId/answer", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const runId = uuidParam(c.req.param("runId"), "run ");
    const run = await runs.get(runId);
    if (!run || run.projectId !== project.id) throw new AppError("NOT_FOUND", "run 不存在");
    const raw: unknown = await c.req.json().catch(() => null);
    const updated = await runner.answer(run.id, parseAnswerBody(raw));
    return c.json({ data: { run: updated } });
  });

  r.post("/projects/:id/runs/:runId/stop", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const runId = uuidParam(c.req.param("runId"), "run ");
    const run = await runs.get(runId);
    if (!run || run.projectId !== project.id) throw new AppError("NOT_FOUND", "run 不存在");
    const stopped = await runner.stop(run.id);
    return c.json({ data: { run: stopped } });
  });
}

function parsePublishBody(raw: unknown): {
  versionNo?: number;
  confirmAnyway: boolean;
  anywayReason?: (typeof ANYWAY_REASONS)[number];
  anywayNote?: string;
} {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new AppError("VALIDATION_FAILED", "请求体须为 JSON 对象");
  }
  const body = raw as { versionNo?: unknown; confirmAnyway?: unknown; anywayReason?: unknown; anywayNote?: unknown };
  if (body.versionNo !== undefined
    && (typeof body.versionNo !== "number" || !Number.isInteger(body.versionNo) || body.versionNo < 1)) {
    throw new AppError("VALIDATION_FAILED", "versionNo 须为正整数");
  }
  if (body.anywayReason !== undefined
    && (typeof body.anywayReason !== "string" || !(ANYWAY_REASONS as readonly string[]).includes(body.anywayReason))) {
    throw new AppError("VALIDATION_FAILED", "anywayReason 须为 fix-later / false-positive / urgent 之一");
  }
  if (body.anywayNote !== undefined
    && (typeof body.anywayNote !== "string" || body.anywayNote.length > 500)) {
    throw new AppError("VALIDATION_FAILED", "anywayNote 须为不超过 500 字的字符串");
  }
  return {
    versionNo: typeof body.versionNo === "number" ? body.versionNo : undefined,
    confirmAnyway: body.confirmAnyway === true,
    anywayReason: typeof body.anywayReason === "string"
      ? (body.anywayReason as (typeof ANYWAY_REASONS)[number])
      : undefined,
    anywayNote: typeof body.anywayNote === "string" ? body.anywayNote : undefined,
  };
}

function registerVersionAndPublishRoutes(r: Hono<AppEnv>, deps: AppDeps): void {
  const { projects, runner } = deps;

  r.post("/projects/:id/versions/:no/rollback", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const version = await runner.rollback(project.id, versionNoParam(c.req.param("no")));
    return c.json({ data: { version } });
  });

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

  r.post("/projects/:id/publish", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const raw: unknown = await c.req.json().catch(() => null);
    const opts = parsePublishBody(raw);
    const result = await deps.publish.publish(project.id, opts);
    return c.json({ data: { publish: result } }, result.status === "blocked" ? 409 : 200);
  });
}

function registerFileAndSandboxRoutes(r: Hono<AppEnv>, deps: AppDeps): void {
  const { projects, files, events, bus, sandboxes, sandboxesRepo } = deps;

  r.get("/projects/:id/files", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const items = await files.listByProject(project.id);
    return c.json({ data: { items } });
  });

  r.post("/projects/:id/files", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const contentLength = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > deps.settings.upload.maxFileBytes + 65_536) {
      throw new AppError("VALIDATION_FAILED", `文件超过上限 ${deps.settings.upload.maxFileBytes} 字节`);
    }
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!(file instanceof File)) throw new AppError("VALIDATION_FAILED", "缺少 file 字段");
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
}

function registerSseRoute(r: Hono<AppEnv>, deps: AppDeps): void {
  const { projects, events, bus } = deps;

  r.get("/projects/:id/events", async (c) => {
    const session = requireSession(c);
    const project = await projects.getOwned(session.user.id, c.req.param("id"));
    const afterRaw = c.req.header("last-event-id") ?? c.req.query("after") ?? "0";
    const after = Number.parseInt(afterRaw, 10) || 0;
    return streamSSE(c, async (stream) => {
      let last = after;
      let live = false;
      let aborted = false;
      let hb: ReturnType<typeof setInterval> | null = null;
      let resolveDone!: () => void;
      const done = new Promise<void>((res) => { resolveDone = res; });
      const buffered: EventEnvelope[] = [];

      // BE-P1-08: 立即登记 onAbort 并以 try/finally 兜底退订与清定时器, 杜绝订阅与心跳泄漏
      const unsub = bus.subscribe(project.id, (e) => {
        if (aborted) return;
        if (!live) {
          buffered.push(e);
          return;
        }
        if (e.seq <= last) return;
        last = e.seq;
        void stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e) }).catch(() => undefined);
      });
      stream.onAbort(() => {
        aborted = true;
        if (hb) {
          clearInterval(hb);
          hb = null;
        }
        unsub();
        resolveDone();
      });

      try {
        const backlog: EventEnvelope[] = [];
        while (!aborted) {
          const page = await events.listAfter(project.id, backlog.length ? backlog[backlog.length - 1]!.seq : last);
          backlog.push(...page);
          if (page.length < 500) break;
        }
        for (const e of backlog) {
          if (aborted) return;
          last = e.seq;
          await stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e) });
        }
        for (const e of buffered.sort((a, b) => a.seq - b.seq)) {
          if (aborted) return;
          if (e.seq <= last) continue;
          last = e.seq;
          await stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e) });
        }
        if (aborted) return;
        live = true;
        hb = setInterval(() => {
          if (aborted) return;
          void stream.writeSSE({ event: "heartbeat", data: "{}" }).catch(() => undefined);
        }, 15_000);
        await done;
      } finally {
        aborted = true;
        if (hb) clearInterval(hb);
        unsub();
      }
    });
  });
}

export function runRoutes(deps: AppDeps) {
  const r = new Hono<AppEnv>();
  registerDetailRoutes(r, deps);
  registerRunLifecycleRoutes(r, deps);
  registerVersionAndPublishRoutes(r, deps);
  registerFileAndSandboxRoutes(r, deps);
  registerSseRoute(r, deps);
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

  r.get("/apps/:projectId/data", async (c) => {
    const projectId = c.req.param("projectId");
    const entity = await entityOf(projectId);
    const limitQ = c.req.query("limit");
    const offsetQ = c.req.query("offset");
    const orderQ = c.req.query("order");
    const limit = limitQ !== undefined && /^\d+$/.test(limitQ) ? Number(limitQ) : undefined;
    const offset = offsetQ !== undefined && /^\d+$/.test(offsetQ) ? Number(offsetQ) : undefined;
    const order = orderQ === "desc" ? "desc" : "asc";
    const page = await appData.listRowsPage(projectId, entity, { limit, offset, order });
    return c.json({ data: page });
  });

  r.get("/apps/:projectId/data/:rowId", async (c) => {
    const projectId = c.req.param("projectId");
    const rowId = rowIdOf(c.req.param("rowId"));
    const entity = await entityOf(projectId);
    const item = await appData.getRow(projectId, entity, rowId);
    if (!item) throw new AppError("NOT_FOUND", "记录不存在");
    return c.json({ data: { item } });
  });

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
