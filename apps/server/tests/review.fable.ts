/**
 * fable-5.2 审查坐实项回归套件 (docs/code-review-fable/FINDINGS.md)。
 * 每节钉一组坐实缺陷的修复: 修复回退任一条, 对应检查变红。
 * 构成: 内存假件驱动 RunnerService (不 mock 被测逻辑, 只替外部依赖面:
 * 仓储/供应商/沙箱端口), 本地 stub HTTP 面 (探针/供应商), 临时 git 仓,
 * 真实 PG 一节 (仓储守卫与数据面, 沿 integration 的手工集群路线)。
 */
import { createServer, type Server } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, mkdir, rm, stat, symlink, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { AppError, prdSchema, specSchema, type Prd, type RunDTO, type Spec } from "@atoms/shared";
import { RunnerService } from "../src/services/runner.service.js";
import { producePrd } from "../src/services/runner/prd.stage.js";
import { buildStage } from "../src/services/runner/build.stage.js";
import { gitCheckoutPaths, gitCommitAll } from "../src/services/runner/git.js";
import { SubprocessSandboxDriver } from "../src/sandbox/sandbox.service.js";
import { InProcEventBus } from "../src/events/bus.js";
import { probeSmoke } from "../src/services/qa-probes.js";
import { existsSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import { RunsRepo } from "../src/db/repositories/runs.repo.js";
import { ProjectsRepo } from "../src/db/repositories/projects.repo.js";
import { AppDataRepo } from "../src/db/repositories/appdata.repo.js";
import { EventsRepo } from "../src/db/repositories/events.repo.js";
import { runCodegen } from "../src/codegen/codegen.js";
import { scanAppFiles } from "../src/security/scan.js";
import { PublishService } from "../src/services/publish.service.js";
import { FastCodeProvider } from "../src/agents/fastcode.provider.js";
import { AuthService } from "../src/services/auth.service.js";
import { sha256 } from "../src/lib/crypto.js";
import { bootSuite } from "./harness.js";
import { appTokenFor } from "../src/lib/app-token.js";
import { DeterministicQaJudge } from "../src/agents/qa.js";
import { loadSettings } from "../src/config/settings.js";
import { isDbUnavailableError } from "../src/http/app.js";

const execFileP = promisify(execFile);
let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else { failures += 1; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- 通用夹具: PRD/Spec 形状 ----------
const PRD: Prd = prdSchema.parse({
  version: 1, title: "待办清单", summary: "记录待办",
  entity: { name: "todo", label: "待办", fields: [{ name: "title", label: "标题", type: "text", required: true }] },
  features: ["增删"], acceptance: ["可保存"],
});
const SPEC: Spec = specSchema.parse({
  version: 1,
  core: {
    appName: "待办清单", entity: { name: "todo", label: "待办", table: "todos", fields: PRD.entity.fields },
    endpoints: [{ method: "GET", path: "/api/items", purpose: "列表" }],
    pages: [{ path: "/", purpose: "主页" }],
    design: { primaryColor: "#3b6ea5", density: "comfortable" },
  },
  filePlan: [{ path: "web/index.html", generator: "alex", dependency: "narrow", purpose: "页面" }],
  deps: { packages: [] },
});

// ---------- 生成应用 stub: 满足 QA 三探针的最小数据面 ----------
async function startAppStub(appName: string, opts?: { broken?: boolean }): Promise<{ base: string; close: () => Promise<void> }> {
  const rows: Record<string, unknown>[] = [];
  let nextId = 1;
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    };
    if (url.pathname === "/" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(opts?.broken
        ? "<html><body>nothing here</body></html>"
        : `<html><head><style>:root{--c:#3b6ea5}</style></head><body><h1>${appName}</h1><input name="title"><span style="color:#3b6ea5">x</span></body></html>`);
      return;
    }
    if (url.pathname === "/api/items" && req.method === "GET") return send(200, { data: { items: rows } });
    if (url.pathname === "/api/items" && req.method === "POST") {
      let raw = "";
      req.on("data", (d) => { raw += d; });
      req.on("end", () => {
        const item = { id: nextId++, ...(JSON.parse(raw || "{}") as object) };
        rows.push(item);
        send(201, { data: { item } });
      });
      return;
    }
    const m = /^\/api\/items\/(\d+)$/.exec(url.pathname);
    if (m && req.method === "DELETE") {
      const i = rows.findIndex((r) => r["id"] === Number(m[1]));
      if (i >= 0) rows.splice(i, 1);
      return send(204, "");
    }
    return send(404, { error: "nf" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return { base: `http://127.0.0.1:${port}/`, close: () => new Promise((r) => server.close(() => r())) };
}


// ---------- 沙箱假件: 真实临时 workdir (交付段真跑 git), 预览指向 stub ----------
async function makeSandbox(previewUrl: string) {
  const dir = await mkdtemp(path.join(tmpdir(), "atoms-review-wd-"));
  return {
    dir,
    workdirFor: () => dir,
    writeAppFiles: async (_pid: string, files: { path: string; content: string }[]) => {
      for (const f of files) {
        const dest = path.join(dir, "app", f.path);
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, f.content, "utf8");
      }
      return path.join(dir, "app");
    },
    start: async () => ({ port: 9, previewUrl, workdir: dir }),
    stop: async () => undefined,
    restart: async () => ({ port: 9, previewUrl, workdir: dir }),
  };
}

// ---------- RunnerService 内存假件 ----------
interface FakeRunRow {
  id: string; projectId: string; kind: "create" | "iterate"; status: string;
  requirement: string; slotReleased: boolean; state: Record<string, unknown>;
  leadAgent: "mike"; error?: unknown;
}
class FakeRuns {
  rows = new Map<string, FakeRunRow>();
  artifacts: { id: string; projectId: string; runId: string; kind: string; content: unknown }[] = [];
  approvals: { id: string; runId: string; kind: string; artifactId: string | null; decision: string | null }[] = [];
  statusLog: { id: string; status: string }[] = [];
  usageWrites: Record<string, unknown>[] = [];
  private seq = 0;
  seed(partial: Partial<FakeRunRow> & { id: string }): FakeRunRow {
    const row: FakeRunRow = {
      projectId: "p1", kind: "create", status: "queued", requirement: "做一个待办清单应用",
      slotReleased: false, state: {}, leadAgent: "mike", ...partial,
    } as FakeRunRow;
    this.rows.set(row.id, row);
    return row;
  }
  dto(r: FakeRunRow): RunDTO {
    return {
      id: r.id, projectId: r.projectId, kind: r.kind, status: r.status as RunDTO["status"],
      requirement: r.requirement, leadAgent: r.leadAgent, slotReleased: r.slotReleased,
    } as RunDTO;
  }
  async get(id: string) { const r = this.rows.get(id); return r ? this.dto(r) : null; }
  async findByClientId() { return null; }
  async create(input: { projectId: string; kind: "create" | "iterate"; requirement: string }) {
    const r = this.seed({ id: `run-${++this.seq}`, projectId: input.projectId, kind: input.kind, requirement: input.requirement });
    return this.dto(r);
  }
  async updateState(id: string, state: Record<string, unknown>) {
    const r = this.rows.get(id)!;
    r.state = state;
    if ("usage" in state) this.usageWrites.push(state["usage"] as Record<string, unknown>);
  }
  async getState(id: string) { return this.rows.get(id)?.state ?? {}; }
  async appendMessage() { return { id: `msg-${++this.seq}` }; }
  async setStatus(id: string, status: string, error?: unknown) {
    const r = this.rows.get(id);
    if (!r) return;
    r.status = status;
    if (error !== undefined) r.error = error;
    this.statusLog.push({ id, status });
  }
  async recordStep() { return undefined; }
  async addCostCny() { return undefined; }
  async createArtifact(input: { projectId: string; runId: string; kind: string; content: unknown }) {
    const a = { id: `art-${++this.seq}`, ...input };
    this.artifacts.push(a);
    return a;
  }
  async listArtifacts(runId: string) { return this.artifacts.filter((a) => a.runId === runId); }
  async latestArtifact(projectId: string, kind: string) {
    const list = this.artifacts.filter((a) => a.projectId === projectId && a.kind === kind);
    return list[list.length - 1] ?? null;
  }
  async getArtifact(id: string) { return this.artifacts.find((a) => a.id === id) ?? null; }
  async getApproval(id: string) { return this.approvals.find((a) => a.id === id) ?? null; }
  async createApproval(input: { runId: string; kind: string; artifactId: string | null }) {
    const a = { id: `appr-${++this.seq}`, runId: input.runId, kind: input.kind, artifactId: input.artifactId, decision: null as string | null };
    this.approvals.push(a);
    return a;
  }
  async listApprovals(runId: string) { return this.approvals.filter((a) => a.runId === runId); }
  async decideApproval(id: string, decision: string) {
    const a = this.approvals.find((x) => x.id === id);
    if (!a || a.decision !== null) return null;
    a.decision = decision;
    return a;
  }
  async getActive(projectId: string) {
    const act = [...this.rows.values()].filter((r) => r.projectId === projectId && !r.slotReleased
      && !["succeeded", "succeeded_with_issues", "failed", "cancelled"].includes(r.status));
    return act.length ? this.dto(act[act.length - 1]!) : null;
  }
  async markSlotReleased(id: string) { const r = this.rows.get(id); if (r) r.slotReleased = true; }
  async markSlotAcquired(id: string) { const r = this.rows.get(id); if (r) r.slotReleased = false; }
  async findTimedOutApprovals() { return []; }
  async listNonTerminal() {
    return [...this.rows.values()]
      .filter((r) => !["succeeded", "succeeded_with_issues", "failed", "cancelled"].includes(r.status))
      .map((r) => this.dto(r));
  }
}

function makeRunner(opts: {
  runs: FakeRuns;
  provider?: Record<string, unknown>;
  sandbox?: Record<string, unknown>;
  appData?: Record<string, unknown>;
  events?: { append: (e: unknown) => Promise<unknown> };
  settings?: ReturnType<typeof loadSettings>;
}) {
  const emitted: { type: string; runId: string | null }[] = [];
  const events = opts.events ?? {
    append: async (e: { type: string; runId: string | null }) => {
      emitted.push({ type: e.type, runId: e.runId });
      return { version: 1, projectId: "p1", seq: emitted.length, runId: e.runId, type: e.type, agent: null, data: {}, ts: new Date().toISOString() };
    },
  };
  const provider = opts.provider ?? {
    draftPrd: async () => ({ value: PRD, usage: { model: "m", promptTokens: 10, completionTokens: 5, cachedTokens: 0 } }),
    draftIterationPrd: async () => ({ value: PRD, usage: { model: "m", promptTokens: 10, completionTokens: 5, cachedTokens: 0 } }),
    draftSpec: async () => ({ value: SPEC, usage: { model: "m", promptTokens: 10, completionTokens: 5, cachedTokens: 0 } }),
    draftAppPage: async () => ({ value: { path: "web/index.html", content: "<html>待办清单</html>" }, usage: { model: "m", promptTokens: 10, completionTokens: 5, cachedTokens: 0 } }),
  };
  const appData = opts.appData ?? {
    latestVersion: async () => null,
    getVersion: async () => null,
    listVersions: async () => [],
    createVersion: async () => 1,
    setCurrentVersion: async () => undefined,
    setProjectStatus: async () => undefined,
    getProjectSettings: async () => ({}),
    updateProjectSettings: async () => undefined,
    applySchemaSql: async () => undefined,
    setVersionAnchor: async () => undefined,
  };
  const sandbox = opts.sandbox ?? {
    workdirFor: (pid: string) => `/tmp/fake-${pid}`,
    writeAppFiles: async () => "/tmp/fake/app",
    start: async () => ({ port: 1, previewUrl: "http://127.0.0.1:1/", workdir: "/tmp/fake" }),
    stop: async () => undefined,
    restart: async () => ({ port: 1, previewUrl: "http://127.0.0.1:1/", workdir: "/tmp/fake" }),
  };
  const settings = opts.settings ?? loadSettings({ DATABASE_URL: "postgres://x", MASTER_KEY: Buffer.alloc(32, 7).toString("base64") } as NodeJS.ProcessEnv);
  const runner = new RunnerService({
    settings,
    runs: opts.runs as never,
    events: events as never,
    bus: new InProcEventBus(),
    appData: appData as never,
    provider: provider as never,
    sandbox: sandbox as never,
    qa: new DeterministicQaJudge(),
  });
  return { runner, emitted };
}


// ================= H1 RunnerService 状态机 (面 1a) =================
async function waitStatus(runs: FakeRuns, id: string, want: string, ms = 5000): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (runs.rows.get(id)?.status === want) return;
    await sleep(20);
  }
  throw new Error(`waitStatus ${id} -> ${want} timeout (now ${runs.rows.get(id)?.status})`);
}

async function sectionRunner(): Promise<void> {
  console.log("== H1 runner 状态机 ==");
  // F1-10: PRD 重试只重试契约类错误, 上游错误原样保留类别且不重试
  {
    let calls = 0;
    const failClasses: string[] = [];
    const ctx = {
      deps: {
        provider: { draftPrd: async () => { calls++; throw new AppError("LLM_UPSTREAM", "网关超时"); } },
        runs: { createArtifact: async () => ({ id: "a1" }), appendMessage: async () => ({ id: "m1" }) },
      },
      settings: loadSettings({ DATABASE_URL: "postgres://x", MASTER_KEY: Buffer.alloc(32, 7).toString("base64") } as NodeJS.ProcessEnv),
      setStatus: async () => undefined,
      step: async (_r: unknown, _k: string, _a: unknown, _kind: string, fn: () => Promise<unknown>) => fn(),
      emit: async () => undefined,
      noteUsage: () => undefined,
      progressSink: () => () => undefined,
      failRun: async (_id: string, e: unknown) => { failClasses.push(e instanceof AppError ? e.code : "OTHER"); },
    };
    const run = { id: "r-x", projectId: "p1", status: "queued" } as RunDTO;
    const out = await producePrd(ctx as never, run, null);
    check("F1-10 上游错误不被 PRD 重试吞掉 (只调用一次)", calls === 1, `calls=${calls}`);
    check("F1-10 终局保留原错误类别 LLM_UPSTREAM", out === null && failClasses[0] === "LLM_UPSTREAM", JSON.stringify(failClasses));
  }
  // F1-2: 自动模式 building 段 stop 必须生效 (协作取消), 不产版本
  {
    const runs = new FakeRuns();
    const stub = await startAppStub("待办清单");
    let versionCreated = 0;
    const provider = {
      draftPrd: async () => ({ value: PRD, usage: null }),
      draftIterationPrd: async () => ({ value: PRD, usage: null }),
      draftSpec: async () => ({ value: SPEC, usage: null }),
      draftAppPage: async () => { await sleep(600); return { value: { path: "web/index.html", content: "<html>待办清单</html>" }, usage: null }; },
    };
    const appData = {
      latestVersion: async () => null, getVersion: async () => null,
      createVersion: async () => { versionCreated++; return 1; },
      setCurrentVersion: async () => undefined, setProjectStatus: async () => undefined,
      getProjectSettings: async () => ({}), updateProjectSettings: async () => undefined,
      applySchemaSql: async () => undefined, setVersionAnchor: async () => undefined,
    };
    const sandbox = await makeSandbox(stub.base);
    const { runner } = makeRunner({ runs, provider, appData, sandbox });
    const run = await runner.createRun("p1", { clientId: "c-f12", requirement: "做一个待办清单应用", autoApprove: true } as never);
    await waitStatus(runs, run.id, "building");
    await runner.stop(run.id);
    await waitStatus(runs, run.id, "cancelled", 8000).catch(() => undefined);
    check("F1-2 building 段 stop 后 run 落 cancelled", runs.rows.get(run.id)?.status === "cancelled", `status=${runs.rows.get(run.id)?.status}`);
    check("F1-2 stop 后不产出版本", versionCreated === 0, `versions=${versionCreated}`);
    await stub.close();
  }
  // F1-1: 审批续跑段 stop 不得被管线改写终态; run.completed 只发一次
  {
    const runs = new FakeRuns();
    const stub = await startAppStub("待办清单");
    let versionCreated = 0;
    const provider = {
      draftPrd: async () => ({ value: PRD, usage: null }),
      draftIterationPrd: async () => ({ value: PRD, usage: null }),
      draftSpec: async () => { await sleep(500); return { value: SPEC, usage: null }; },
      draftAppPage: async () => ({ value: { path: "web/index.html", content: "<html>待办清单</html>" }, usage: null }),
    };
    const appData = {
      latestVersion: async () => null, getVersion: async () => null,
      createVersion: async () => { versionCreated++; return 1; },
      setCurrentVersion: async () => undefined, setProjectStatus: async () => undefined,
      getProjectSettings: async () => ({}), updateProjectSettings: async () => undefined,
      applySchemaSql: async () => undefined, setVersionAnchor: async () => undefined,
    };
    const sandbox = await makeSandbox(stub.base);
    const { runner, emitted } = makeRunner({ runs, provider, appData, sandbox });
    const run = await runner.createRun("p1", { clientId: "c-f11", requirement: "做一个待办清单应用", autoApprove: false } as never);
    await waitStatus(runs, run.id, "awaiting_prd");
    const appr1 = runs.approvals.find((a) => a.runId === run.id && a.kind === "prd")!;
    await runner.decide(appr1.id, "approve", null);
    await sleep(100); // 续跑段进入 planning_spec (draftSpec 500ms)
    await runner.stop(run.id);
    await waitStatus(runs, run.id, "awaiting_spec", 8000).catch(() => undefined);
    const appr2 = runs.approvals.find((a) => a.runId === run.id && a.kind === "spec");
    if (appr2) await runner.decide(appr2.id, "approve", null);
    await sleep(1200);
    const completed = emitted.filter((e) => e.type === "run.completed" && e.runId === run.id).length;
    check("F1-1 续跑段 stop 后终态为 cancelled 不被改写", runs.rows.get(run.id)?.status === "cancelled", `status=${runs.rows.get(run.id)?.status}`);
    check("F1-1 run.completed 只发一次", completed === 1, `completed=${completed}`);
    check("F1-1 stop 后不产出版本", versionCreated === 0, `versions=${versionCreated}`);
    await stub.close();
  }
  // F1-3: 已终结 run 的遗留审批单不得再驱动状态转移
  {
    const runs = new FakeRuns();
    let specCalls = 0;
    const provider = {
      draftPrd: async () => ({ value: PRD, usage: null }),
      draftIterationPrd: async () => ({ value: PRD, usage: null }),
      draftSpec: async () => { specCalls++; return { value: SPEC, usage: null }; },
      draftAppPage: async () => ({ value: { path: "web/index.html", content: "<html>x</html>" }, usage: null }),
    };
    const { runner } = makeRunner({ runs, provider });
    const run = await runner.createRun("p1", { clientId: "c-f13", requirement: "做一个待办清单应用", autoApprove: false } as never);
    await waitStatus(runs, run.id, "awaiting_prd");
    await runner.stop(run.id);
    const appr = runs.approvals.find((a) => a.runId === run.id && a.kind === "prd")!;
    let threw = "";
    try { await runner.decide(appr.id, "approve", null); } catch (e) { threw = e instanceof AppError ? e.code : "OTHER"; }
    await sleep(300);
    check("F1-3 对已终结 run 的审批决策被拒 (CONFLICT_VERSION)", threw === "CONFLICT_VERSION", `threw=${threw}`);
    check("F1-3 run 保持 cancelled 且未启动续跑", runs.rows.get(run.id)?.status === "cancelled" && specCalls === 0,
      `status=${runs.rows.get(run.id)?.status} specCalls=${specCalls}`);
  }
  // F1-5: 审批续跑必须用审批单绑定的工件, 不用项目最新工件
  {
    const runs = new FakeRuns();
    const seenTitles: string[] = [];
    const provider = {
      draftPrd: async () => ({ value: PRD, usage: null }),
      draftIterationPrd: async () => ({ value: PRD, usage: null }),
      draftSpec: async (prd: Prd) => { seenTitles.push(prd.title); return { value: SPEC, usage: null }; },
      draftAppPage: async () => ({ value: { path: "web/index.html", content: "<html>x</html>" }, usage: null }),
    };
    const { runner } = makeRunner({ runs, provider });
    const run = await runner.createRun("p1", { clientId: "c-f15", requirement: "做一个待办清单应用", autoApprove: false } as never);
    await waitStatus(runs, run.id, "awaiting_prd");
    // 模拟名额释放后另一 run 在同项目产出新 PRD (成为 latest)
    const otherPrd = { ...PRD, title: "记账本" };
    await runs.createArtifact({ projectId: "p1", runId: "run-other", kind: "prd", content: otherPrd });
    runs.rows.get(run.id)!.slotReleased = true;
    const appr = runs.approvals.find((a) => a.runId === run.id && a.kind === "prd")!;
    await runner.decide(appr.id, "approve", null);
    await sleep(400);
    check("F1-5 续跑消费审批单绑定的 PRD 而非项目最新 PRD", seenTitles[0] === "待办清单", JSON.stringify(seenTitles));
  }
  // F1-6: 并发 answer 只许一条管线
  {
    const runs = new FakeRuns();
    let prdCalls = 0;
    const provider = {
      draftPrd: async () => { prdCalls++; await sleep(200); return { value: PRD, usage: null }; },
      draftIterationPrd: async () => ({ value: PRD, usage: null }),
      draftSpec: async () => ({ value: SPEC, usage: null }),
      draftAppPage: async () => ({ value: { path: "web/index.html", content: "<html>x</html>" }, usage: null }),
    };
    const { runner } = makeRunner({ runs, provider });
    const run = await runner.createRun("p1", { clientId: "c-f16", requirement: "记一下啦", autoApprove: false } as never);
    await waitStatus(runs, run.id, "answering");
    const results = await Promise.allSettled([runner.answer(run.id, "标题和日期"), runner.answer(run.id, "标题和日期")]);
    await sleep(600);
    const rejected = results.filter((r) => r.status === "rejected").length;
    check("F1-6 并发 answer 只有一个被接受", rejected === 1, `results=${JSON.stringify(results.map((r) => r.status))}`);
    check("F1-6 PRD 只生成一次 (无双管线)", prdCalls === 1, `prdCalls=${prdCalls}`);
  }
  // F1-7: 迭代 run 续跑时基线缺失必须与 execute 同口径终局, 不静默全新生成
  {
    const runs = new FakeRuns();
    let prdCalls = 0;
    const provider = {
      draftPrd: async () => { prdCalls++; return { value: PRD, usage: null }; },
      draftIterationPrd: async () => { prdCalls++; return { value: PRD, usage: null }; },
      draftSpec: async () => ({ value: SPEC, usage: null }),
      draftAppPage: async () => ({ value: { path: "web/index.html", content: "<html>x</html>" }, usage: null }),
    };
    const appData = {
      latestVersion: async () => ({ no: 3, runId: "run-gone", commitSha: "abc" }),
      getVersion: async () => null,
      createVersion: async () => 4, setCurrentVersion: async () => undefined,
      setProjectStatus: async () => undefined, getProjectSettings: async () => ({}),
      updateProjectSettings: async () => undefined, applySchemaSql: async () => undefined,
      setVersionAnchor: async () => undefined,
    };
    const { runner } = makeRunner({ runs, provider, appData });
    const run = runs.seed({ id: "run-it", kind: "iterate", status: "awaiting_prd" });
    run.state = { autoApprove: false };
    const art = await runs.createArtifact({ projectId: "p1", runId: "run-it", kind: "prd", content: PRD });
    const appr = await runs.createApproval({ runId: "run-it", kind: "prd", artifactId: art.id });
    await runner.decide(appr.id, "approve", null);
    await sleep(300);
    const row = runs.rows.get("run-it")!;
    check("F1-7 基线缺失的迭代 run 续跑落 failed 而非静默全新生成",
      row.status === "failed" && prdCalls === 0, `status=${row.status} prdCalls=${prdCalls}`);
  }
  // F1-8: reject 路径必须 flushUsage (用量落账 + 内存表清理的消费面 = state.usage 写入)
  {
    const runs = new FakeRuns();
    const { runner } = makeRunner({ runs });
    const run = await runner.createRun("p1", { clientId: "c-f18", requirement: "做一个待办清单应用", autoApprove: false } as never);
    await waitStatus(runs, run.id, "awaiting_prd");
    const appr = runs.approvals.find((a) => a.runId === run.id && a.kind === "prd")!;
    await runner.decide(appr.id, "reject", "不要这个");
    check("F1-8 reject 后用量已落账 (state.usage 写入)", runs.usageWrites.length >= 1, `writes=${runs.usageWrites.length}`);
    check("F1-8 reject 后 run 为 cancelled", runs.rows.get(run.id)?.status === "cancelled");
  }
  // F1-4: 交付成功后的收尾异常不得把 succeeded 改写为 failed (服务层守卫)
  {
    const runs = new FakeRuns();
    const stub = await startAppStub("待办清单");
    const origAppend = runs.appendMessage.bind(runs);
    runs.appendMessage = async (input?: { content?: string }) => {
      if (input?.content?.startsWith("生成完成")) throw new Error("db 瞬态故障");
      return origAppend();
    };
    const sandbox = await makeSandbox(stub.base);
    const { runner } = makeRunner({ runs, sandbox });
    const run = await runner.createRun("p1", { clientId: "c-f14", requirement: "做一个待办清单应用", autoApprove: true } as never);
    await waitStatus(runs, run.id, "succeeded", 8000).catch(() => undefined);
    await sleep(300);
    check("F1-4 交付后收尾异常不改写终态 (保持 succeeded)", runs.rows.get(run.id)?.status === "succeeded",
      `status=${runs.rows.get(run.id)?.status}`);
    await stub.close();
  }
  // F1-13a: 启动回收 — 执行态 run 置 failed, queued 重新拉起, 停泊态与 answering 不动
  {
    const runs = new FakeRuns();
    runs.seed({ id: "r-build", status: "building" });
    runs.seed({ id: "r-route", status: "routing" });
    runs.seed({ id: "r-queue", status: "queued" });
    runs.seed({ id: "r-wait", status: "awaiting_prd" });
    runs.seed({ id: "r-ans", status: "answering" });
    const { runner } = makeRunner({ runs });
    const n = await runner.recoverInterrupted();
    check("F1-13a 置 failed 的执行态 run 数量为 2 (queued 走重拉不计)", n === 2, `n=${n}`);
    check("F1-13a 执行态 run 落 failed", runs.rows.get("r-build")?.status === "failed" && runs.rows.get("r-route")?.status === "failed");
    await waitStatus(runs, "r-queue", "awaiting_prd");
    check("F1-13a queued run 被重新拉起并推进到 awaiting_prd", runs.rows.get("r-queue")?.status === "awaiting_prd");
    check("F1-13a 停泊态与 answering 不被回收",
      runs.rows.get("r-wait")?.status === "awaiting_prd" && runs.rows.get("r-ans")?.status === "answering");
  }
}

// ---------- H3 沙箱驱动与 git 助手 ----------
class FakeSandboxes {
  rows = new Map<string, { status: string; pid: number | null; port: number | null; workdir: string | null; url: string | null }>();
  failReadyUpsert = false;
  async upsert(input: { projectId: string; status: string; pid: number | null; port: number; workdir: string; previewUrl: string }) {
    if (this.failReadyUpsert && input.status === "ready") throw new Error("账本写入失败 (注入)");
    this.rows.set(input.projectId, { status: input.status, pid: input.pid, port: input.port, workdir: input.workdir, url: input.previewUrl });
  }
  async get(projectId: string) {
    const r = this.rows.get(projectId);
    return r ? { status: r.status, url: r.url, port: r.port, pid: r.pid, workdir: r.workdir } : null;
  }
  async releaseClaim(projectId: string) {
    const r = this.rows.get(projectId);
    if (r) { r.status = "stopped"; r.pid = null; r.port = null; r.url = null; }
  }
  async setStatus(projectId: string, status: string) {
    const r = this.rows.get(projectId);
    if (r) r.status = status;
  }
  async usedPorts() {
    const s = new Set<number>();
    for (const r of this.rows.values()) if (r.port !== null && r.status === "ready") s.add(r.port);
    return s;
  }
}

async function sectionSandboxGit(): Promise<void> {
  console.log("== H3 沙箱与 git ==");
  const settings = loadSettings({
    DATABASE_URL: "postgres://x", MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
    PROJECTS_DIR: await mkdtemp(path.join(tmpdir(), "atoms-review-projects-")),
    SANDBOX_POOL_SIZE: "0", SANDBOX_PORT_START: "19600", SANDBOX_PORT_END: "19619",
  } as NodeJS.ProcessEnv);
  const repo = new FakeSandboxes();
  const driver = new SubprocessSandboxDriver(settings, repo as never);
  const opts = { appToken: "tok", platformInternalUrl: "http://127.0.0.1:9" };

  // F3-10: writeAppFiles 路径穿越必须被拒
  {
    let threw: unknown = null;
    try {
      await driver.writeAppFiles("px", [{ path: "../evil.txt", content: "x" }]);
    } catch (e) { threw = e; }
    check("F3-10 写文件路径穿越被拒 (VALIDATION_FAILED)",
      threw instanceof AppError && threw.code === "VALIDATION_FAILED", String((threw as AppError | null)?.code));
    const okDir = await driver.writeAppFiles("px", [{ path: "web/index.html", content: "<html/>" }]);
    check("F3-10 正常路径可写", okDir.endsWith(path.join("px", "app")));
  }

  // F3-2: 冷启账本登记失败时进程必须被杀, 不留失账活进程
  {
    await driver.writeAppFiles("p-f32", [{ path: "web/index.html", content: "<html/>" }]);
    repo.failReadyUpsert = true;
    let threw = false;
    try {
      await driver.start("p-f32", opts);
    } catch { threw = true; }
    repo.failReadyUpsert = false;
    check("F3-2 账本登记失败时 start 抛错", threw);
    let serving = true;
    try {
      await fetch("http://127.0.0.1:19600/healthz", { signal: AbortSignal.timeout(800) });
    } catch { serving = false; }
    check("F3-2 登记失败后无失账进程在端口上服务", !serving);
  }

  // F3-3/F3-7: 并发 start 串行化收敛; 进程被外部杀死后账本回写 error
  {
    await driver.writeAppFiles("p-f37", [{ path: "web/index.html", content: "<html/>" }]);
    const [a, b] = await Promise.all([driver.start("p-f37", opts), driver.start("p-f37", opts)]);
    check("F3-3 并发 start 收敛到同一端口", a.port === b.port, `${a.port} vs ${b.port}`);
    const pid = repo.rows.get("p-f37")?.pid;
    check("F3-7 账本登记了活进程 pid", typeof pid === "number" && pid > 0, `pid=${pid}`);
    process.kill(pid!, "SIGKILL");
    await sleep(700);
    check("F3-7 进程崩溃后账本回写 error", repo.rows.get("p-f37")?.status === "error",
      `status=${repo.rows.get("p-f37")?.status}`);
    await driver.stop("p-f37").catch(() => undefined);
  }

  // F3-14: checkout 回滚删除目标版本不存在的新增文件
  {
    const wd = await mkdtemp(path.join(tmpdir(), "atoms-review-git-"));
    await mkdir(path.join(wd, "app"), { recursive: true });
    await writeFile(path.join(wd, "app", "a.txt"), "v1", "utf8");
    const sha1 = await gitCommitAll(wd, "v1");
    await writeFile(path.join(wd, "app", "b.txt"), "v2-new", "utf8");
    await gitCommitAll(wd, "v2");
    await gitCheckoutPaths(wd, sha1, ["app"]);
    let bGone = false;
    try { await stat(path.join(wd, "app", "b.txt")); } catch { bGone = true; }
    check("F3-14 回滚后新增文件被删除", bGone);
    check("F3-14 回滚后原文件内容为目标版本", (await readFile(path.join(wd, "app", "a.txt"), "utf8")) === "v1");
    await rm(wd, { recursive: true, force: true });
  }

  // F3-13: workdir 位于上级仓库内时必须自建独立仓库
  {
    const parent = await mkdtemp(path.join(tmpdir(), "atoms-review-parent-"));
    await execFileP("git", ["-C", parent, "init", "-q"]);
    await writeFile(path.join(parent, "root.txt"), "root", "utf8");
    await execFileP("git", ["-C", parent, "-c", "user.name=T", "-c", "user.email=t@l", "add", "-A"]);
    await execFileP("git", ["-C", parent, "-c", "user.name=T", "-c", "user.email=t@l", "commit", "-q", "-m", "root"]);
    const sub = path.join(parent, "proj");
    await mkdir(path.join(sub, "app"), { recursive: true });
    await writeFile(path.join(sub, "app", "x.txt"), "x", "utf8");
    await gitCommitAll(sub, "proj v1");
    const top = await execFileP("git", ["-C", sub, "rev-parse", "--show-toplevel"]);
    check("F3-13 嵌套 workdir 自建仓库 (toplevel 为自身)", path.resolve(top.stdout.trim()) === path.resolve(sub),
      top.stdout.trim());
    await rm(parent, { recursive: true, force: true });
  }

  // F3-16/F3-15: sandbox.log 不入版本; 无变更不产新提交; 陈旧 index.lock 被清
  {
    const wd = await mkdtemp(path.join(tmpdir(), "atoms-review-git2-"));
    await mkdir(path.join(wd, "app"), { recursive: true });
    await writeFile(path.join(wd, "app", "a.txt"), "1", "utf8");
    await writeFile(path.join(wd, "sandbox.log"), "log-line-1", "utf8");
    const sha1 = await gitCommitAll(wd, "v1");
    const names = await execFileP("git", ["-C", wd, "show", "--name-only", "--format=", "HEAD"]);
    check("F3-16 sandbox.log 不入提交", !names.stdout.includes("sandbox.log"), names.stdout);
    await writeFile(path.join(wd, "sandbox.log"), "log-line-2", "utf8");
    const sha2 = await gitCommitAll(wd, "v2");
    check("F3-16 仅日志变化不产新提交", sha2 === sha1, `${sha1} -> ${sha2}`);
    const lock = path.join(wd, ".git", "index.lock");
    await writeFile(lock, "", "utf8");
    const past = new Date(Date.now() - 120_000);
    await utimes(lock, past, past);
    await writeFile(path.join(wd, "app", "a.txt"), "2", "utf8");
    const sha3 = await gitCommitAll(wd, "v3");
    check("F3-15 陈旧 index.lock 清理后可提交", sha3 !== sha1);
    await rm(wd, { recursive: true, force: true });
  }
}

// ---------- H2 事件总线与 QA 探针 ----------
async function sectionBusProbes(): Promise<void> {
  console.log("== H2 总线与探针 ==");
  // F1b-1: 旧订阅重复退订不得误删后来者的订阅组
  {
    const bus = new InProcEventBus();
    const got: string[] = [];
    const unsubA = bus.subscribe("p1", () => got.push("a"));
    unsubA();
    bus.subscribe("p1", () => got.push("b"));
    unsubA(); // 迟到重复退订: 旧实现会把 b 的订阅组从 map 摘掉
    bus.publish({ projectId: "p1", type: "run.status" } as never);
    check("F1b-1 重复退订不误删后来者订阅", got.join() === "b", JSON.stringify(got));
  }
  // F1b-2/F1b-3: 冒烟取证异常落 abstain; 样本行 id 在失败路径不丢失
  {
    const dead = await startAppStub("待办清单");
    await dead.close(); // 端口立即关闭: fetch 抛连接拒绝 (取证异常)
    const r = await probeSmoke(SPEC, dead.base);
    check("F1b-2 取证网络异常落 abstain 而非 fail", r.check.verdict === "abstain", r.check.verdict);
  }
  {
    // POST 成功但列表读回抛错的面: 用一次性服务器模拟 — 首页/POST 正常,
    // GET 列表返回非法 JSON 使解析抛错; rowId 必须随 abstain 一并返回。
    const srv = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/" ) {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html>待办清单</html>");
        return;
      }
      if (url.pathname === "/api/items" && req.method === "POST") {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: { item: { id: 42 } } }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end("not-json{");
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const port = (srv.address() as { port: number }).port;
    const r = await probeSmoke(SPEC, `http://127.0.0.1:${port}/`);
    check("F1b-3 读回解析失败时样本行 id 不丢失", r.rowId === 42, `rowId=${r.rowId}`);
    check("F1b-2 解析失败同落 abstain", r.check.verdict === "abstain", r.check.verdict);
    await new Promise<void>((r) => srv.close(() => r()));
  }
  // F1b-4: 应用名含 HTML 特殊字符时, 转义形态也算呈现
  {
    const spec2 = specSchema.parse({
      ...SPEC, core: { ...SPEC.core, appName: "记账&清单" },
    });
    const stub = await startAppStub("记账&amp;清单");
    const r = await probeSmoke(spec2, stub.base);
    check("F1b-4 应用名转义形态可被冒烟探针识别", r.check.verdict === "pass", `${r.check.verdict}: ${r.check.evidence}`);
    await stub.close();
  }
}

// ---------- H4 数据面 (真实 PG, 手工集群, 沿 integration 路线) ----------
function pgBinDirReview(): string {
  const optBin = "/opt/atoms-pg/native/bin";
  if (existsSync(path.join(optBin, "initdb"))) return optBin;
  const pnpmDir = path.resolve(process.cwd(), "../../node_modules/.pnpm");
  for (const entry of readdirSync(pnpmDir)) {
    if (entry.startsWith("@embedded-postgres+linux-x64@")) {
      const bin = path.join(pnpmDir, entry, "node_modules/@embedded-postgres/linux-x64/native/bin");
      if (existsSync(path.join(bin, "initdb"))) return bin;
    }
  }
  throw new Error("embedded-postgres PG binaries not found");
}

async function sectionDataPg(): Promise<void> {
  console.log("== H4 数据面 (真实 PG) ==");
  const PG_PORT = 55451;
  const dataDir = "/opt/atoms-test-scratch/atoms-pgdata-review"; // 迁盘面: /tmp 512MB tmpfs 多线共用曾写满 (ui-fullchain 先例)
  const bin = pgBinDirReview();
  const asPg = (b: string, args: string[]) =>
    execFileP("runuser", ["-u", "atomspg", "--", b, ...args], { env: { ...process.env, LC_ALL: "C" } });
  await execFileP("rm", ["-rf", dataDir]);
  await execFileP("mkdir", ["-p", dataDir]);
  await execFileP("chown", ["-R", "atomspg:atomspg", dataDir]);
  await asPg(path.join(bin, "initdb"), ["-D", dataDir, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(path.join(bin, "pg_ctl"), ["-D", dataDir, "-o", `-p ${PG_PORT} -k /tmp -h 127.0.0.1`, "-l", path.join(dataDir, "pg.log"), "start"]);
  const admin = new pg.Client({ connectionString: `postgres://postgres@127.0.0.1:${PG_PORT}/postgres` });
  await admin.connect();
  await admin.query("create database atoms_review");
  await admin.end();
  const db = createPool(`postgres://postgres@127.0.0.1:${PG_PORT}/atoms_review`);
  try {
    // F2-8: 并发迁移不互撞 (advisory lock 串行化), 两路都正常完成
    const [a1, a2] = await Promise.all([runMigrations(db), runMigrations(db)]);
    check("F2-8 并发迁移串行完成且只应用一次", a1.length + a2.length === a1.length || a2.length === 0 || a1.length === 0,
      `a1=${a1.length} a2=${a2.length}`);
    check("F2-8 迁移已应用", (a1.length + a2.length) >= 6, `total=${a1.length + a2.length}`);

    const { rows: urows } = await db.query<{ id: string }>(
      "insert into users (name, role) values ('review', 'user') returning id");
    const ownerId = urows[0]!.id;
    const projects = new ProjectsRepo(db);
    const runs = new RunsRepo(db);
    const appData = new AppDataRepo(db);
    const events = new EventsRepo(db);
    const mkProject = async (id: string, clientId: string) => projects.create({
      id, ownerId, name: id, templateId: null, clientId,
      dbRole: `role_${id}`, dbPasswordEnc: Buffer.from("x"),
    });
    await mkProject("revp0001", randomUUID());

    // 终态吸收 (F1-1 的 DB 面): succeeded 后再写 failed 不生效
    {
      const run = await runs.create({ projectId: "revp0001", kind: "create", requirement: "r", clientId: randomUUID(), budgetCny: 1 });
      await runs.setStatus(run.id, "succeeded");
      await runs.setStatus(run.id, "failed");
      const after = await runs.get(run.id);
      check("DB setStatus 终态吸收: succeeded 不被改写", after?.status === "succeeded", `status=${after?.status}`);
    }
    // F2-3: listMessages 返回最新 200 条
    {
      const run = await runs.create({ projectId: "revp0001", kind: "create", requirement: "r", clientId: randomUUID(), budgetCny: 1 });
      for (let i = 0; i < 205; i++) {
        await runs.appendMessage({ projectId: "revp0001", runId: run.id, role: "user", agent: null, content: `m-${i}` });
      }
      const msgs = await runs.listMessages("revp0001");
      check("F2-3 listMessages 上限 200 且含最新消息",
        msgs.length === 200 && msgs[msgs.length - 1]?.content === "m-204" && msgs[0]?.content === "m-5",
        `len=${msgs.length} first=${msgs[0]?.content} last=${msgs[msgs.length - 1]?.content}`);
      await runs.setStatus(run.id, "cancelled"); // 收尾: 不给后续计数断言留活跃 run
    }
    // F2-4: 同 clientId 并发/重复创建回读既有项目
    {
      const cid = randomUUID();
      const p1 = await mkProject("revp0002", cid);
      const p2 = await projects.create({
        id: "revp0003", ownerId, name: "dup", templateId: null, clientId: cid,
        dbRole: "role_revp0003", dbPasswordEnc: Buffer.from("x"),
      }).catch((e: unknown) => e);
      check("F2-4 重复 clientId 创建返回既有项目而非 23505",
        !(p2 instanceof Error) && (p2 as { id: string }).id === p1.id,
        p2 instanceof Error ? String(p2) : `id=${(p2 as { id: string }).id}`);
    }
    // F2-5: countActiveRuns 排除 slot_released 与软删项目 (直插行绕开
    // runs.create 的单活跃守卫, 只验计数口径本身)
    {
      await mkProject("revp0005", randomUUID());
      await mkProject("revp0006", randomUUID());
      const ins = (pid: string, status: string, released: boolean) => db.query(
        `insert into runs (project_id, kind, status, requirement, client_id, budget_cny, slot_released)
         values ($1, 'create', $2, 'r', gen_random_uuid(), 1, $3)`, [pid, status, released]);
      await ins("revp0005", "building", false);
      await ins("revp0005", "awaiting_prd", true);
      await ins("revp0006", "building", false);
      await db.query("update projects set deleted_at = now() where id = 'revp0006'");
      const n = await projects.countActiveRuns(ownerId);
      check("F2-5 活跃计数只计未释放、未删项目的非终态 run (期望 1)",
        n === 1, `n=${n}`);
    }
    // F2-7: createVersion 并发不撞号
    {
      const nos = await Promise.all([1, 2, 3, 4, 5].map((i) => appData.createVersion({
        projectId: "revp0001", commitSha: `sha${i}`, migrationNo: 1, runId: null,
        summary: `v${i}`, branch: null, testResult: null, previewUrl: null,
      })));
      check("F2-7 并发 createVersion 号互不相同", new Set(nos).size === 5, JSON.stringify(nos));
    }
    // F2-2: publishVersion 后恒只有一个 live
    {
      await appData.publishVersion("revp0001", 1, "http://x/1");
      await appData.publishVersion("revp0001", 2, "http://x/2");
      const live = await appData.latestLiveDeployment("revp0001");
      const { rows } = await db.query<{ n: string }>(
        "select count(*)::text as n from deployments where project_id = 'revp0001' and status = 'live'");
      check("F2-2 发布后 live 恒为一条且为最新版", live?.versionNo === 2 && rows[0]?.n === "1",
        `live=${live?.versionNo} count=${rows[0]?.n}`);
    }
    // F2-1/F2-9: 实体行部分更新与 coerce 边界
    {
      const specAll = specSchema.parse({
        version: 1,
        core: {
          appName: "全字段", entity: {
            name: "item", label: "条目", table: "items", fields: [
              { name: "title", label: "标题", type: "text", required: true },
              { name: "count", label: "数量", type: "integer", required: false },
              { name: "done", label: "完成", type: "boolean", required: false },
              { name: "day", label: "日期", type: "date", required: false },
            ],
          },
          endpoints: [{ method: "GET", path: "/api/items", purpose: "列表" }],
          pages: [{ path: "/", purpose: "主页" }],
          design: { primaryColor: "#333333", density: "comfortable" },
        },
        filePlan: [{ path: "web/index.html", generator: "alex", dependency: "narrow", purpose: "页面" }],
        deps: { packages: [] },
      });
      await appData.applySchemaSql(runCodegen("revp0001", specAll).schemaSql);
      const entity = specAll.core.entity;
      const row = await appData.insertRow("revp0001", entity, { title: "原始", count: 1, done: false, day: "2026-01-01" });
      const updated = await appData.updateRow("revp0001", entity, Number(row["id"]), { count: 9 });
      check("F2-1 部分更新不冲掉未提交字段",
        updated?.["title"] === "原始" && Number(updated?.["count"]) === 9 && updated?.["day"] !== null,
        JSON.stringify(updated));
      // 空白串对可选数值字段按「未填」归一为 null, 不许静默变 0 (F2-9 原缺陷形态)
      const blank = await appData.insertRow("revp0001", entity, { title: "空白", count: " " });
      check("F2-9 integer 空白串归一为 null 而非 0", blank["count"] === null, JSON.stringify(blank["count"]));
      const rejects: [string, Record<string, unknown>][] = [
        ["integer 超 int4", { title: "x", count: 2_147_483_648 }],
        ["boolean 非法值", { title: "x", done: "yes" }],
        ["date 非真实日期", { title: "x", day: "2026-02-30" }],
      ];
      for (const [name, data] of rejects) {
        let code: string | null = null;
        try {
          await appData.insertRow("revp0001", entity, data);
        } catch (e) {
          code = e instanceof AppError ? e.code : "OTHER";
        }
        check(`F2-9 coerce 拒绝 ${name}`, code === "VALIDATION_FAILED", `code=${code}`);
      }
      const nul = await appData.insertRow("revp0001", entity, { title: "a\0b" });
      check("F2-9 text 中 NUL 被剥除而非触发 PG 拒绝", nul["title"] === "ab", JSON.stringify(nul["title"]));
    }
    // F2-10: 项目不存在时 events.append 落 NOT_FOUND
    {
      let code: string | null = null;
      try {
        await events.append({ projectId: "nope0000", runId: null, type: "run.status", agent: null, data: {} });
      } catch (e) {
        code = e instanceof AppError ? e.code : `OTHER:${(e as Error).constructor.name}`;
      }
      check("F2-10 不存在项目的事件落账为 NOT_FOUND", code === "NOT_FOUND", `code=${code}`);
    }
  } finally {
    await db.end().catch(() => undefined);
    await asPg(path.join(bin, "pg_ctl"), ["-D", dataDir, "stop", "-m", "fast"]).catch(() => undefined);
    await execFileP("rm", ["-rf", dataDir]).catch(() => undefined);
  }
}

// ---------- H5 安全扫描与发布门 ----------
async function sectionScanPublish(): Promise<void> {
  console.log("== H5 扫描与发布 ==");
  const SK = "sk-" + "3e623abc123def456ghi789jkl0";
  // F6-5/F4-4: 首个匹配是占位时, 后续真密钥不得被豁免
  {
    const findings = scanAppFiles([{
      path: "a.js",
      content: `const api_key = "your-api-key-here"; const other_secret = "${"REAL" + "SECRET"}${"VALUE" + "99887766"}"; const token2 = "${SK}";`,
    }]);
    check("F6-5 占位在前后真密钥仍被检出 (遍历全部匹配)",
      findings.some((f) => f.rule === "sk-key-literal"), JSON.stringify(findings.map((f) => f.rule)));
  }
  // F6-5: 键名含 test 字样不得豁免真密钥 (占位只对值部分判定)
  {
    const findings = scanAppFiles([{
      path: "b.js",
      content: `const test_password = "${"Real" + "Pass"}${"word" + "123456"}";`,
    }]);
    check("F6-5 键名含 test 不豁免真口令赋值",
      findings.some((f) => f.rule === "secret-assignment"), JSON.stringify(findings));
  }
  // F6-6: 带引号键名 / 反引号值 / TS 标注 / Bearer / 连接串口令
  {
    const findings = scanAppFiles([
      { path: "c.json", content: JSON.stringify({ "api_key": "Zx9Qw8Er7Ty6Ui5Op4As3D" }) },
      { path: "d.ts", content: "const password: string = `Xk9mQ2wEr8TyUiOp23`;" },
      { path: "e.js", content: `const h = "Authorization: Bearer abcdef0123456789ABCDEF";` },
      { path: "f.js", content: `const url = "postgres://svc:S3cretPass@db.internal:5432/app";` },
    ]);
    const rules = new Set(findings.map((f) => f.rule));
    check("F6-6 引号键名赋值命中", findings.some((f) => f.file === "c.json" && f.rule === "secret-assignment"), JSON.stringify(findings));
    check("F6-6 TS 标注+反引号赋值命中", findings.some((f) => f.file === "d.ts" && f.rule === "secret-assignment"), JSON.stringify(findings));
    check("F6-6 Bearer 字面量命中", rules.has("bearer-literal"), JSON.stringify(findings.map((f) => f.rule)));
    check("F6-6 连接串口令命中", rules.has("connection-string-password"), JSON.stringify(findings.map((f) => f.rule)));
  }
  // F6-7: snippet 脱敏 — 任何发现的 snippet 不得含密钥本体
  {
    const findings = scanAppFiles([{ path: "g.js", content: `const k = "${SK}";` }]);
    check("F6-7 snippet 不含密钥本体",
      findings.length > 0 && findings.every((f) => !f.snippet.includes(SK.slice(4))),
      JSON.stringify(findings));
  }
  // F4-2/F4-3: 发布只许最新版; 取证不完整 fail-closed
  {
    const wd = await mkdtemp(path.join(tmpdir(), "atoms-review-pub-"));
    const appDir = path.join(wd, "app");
    await mkdir(appDir, { recursive: true });
    await writeFile(path.join(appDir, "index.js"), "console.log('ok')", "utf8");
    const versions = [
      { no: 1, summary: "v1", branch: null, testResult: null, previewUrl: "http://x/1", commitSha: "s1", runId: null, anchorMessageId: null, createdAt: "" },
      { no: 2, summary: "v2", branch: null, testResult: null, previewUrl: "http://x/2", commitSha: "s2", runId: null, anchorMessageId: null, createdAt: "" },
    ];
    const scans: unknown[] = [];
    const published: number[] = [];
    const appData = {
      latestVersion: async () => versions[1],
      getVersion: async (_p: string, no: number) => versions.find((v) => v.no === no) ?? null,
      recordSecurityScan: async (input: unknown) => { scans.push(input); return "scan-1"; },
      listSecurityScans: async () => [],
      latestLiveDeployment: async () => null,
      listFindingLedger: async () => [],
      upsertFindingLedger: async () => undefined,
      deleteFindingLedger: async () => undefined,
      publishVersion: async (_p: string, no: number) => { published.push(no); },
    };
    const pub = new PublishService({
      appData: appData as never,
      events: { append: async () => ({}) } as never,
      bus: { publish: () => undefined } as never,
      sandbox: { workdirFor: () => wd } as never,
      settings: { scan: { entropyThreshold: 4.5 } } as never,
      ownSecrets: async () => [],
    });
    let code: string | null = null;
    try {
      await pub.publish("proj", { versionNo: 1 });
    } catch (e) {
      code = e instanceof AppError ? e.code : "OTHER";
    }
    check("F4-2 发布旧版本被拒 (CONFLICT_VERSION)", code === "CONFLICT_VERSION", `code=${code}`);
    const ok = await pub.publish("proj", { versionNo: 2 });
    check("F4-2 发布最新版成功", ok.status === "live" && published.join() === "2", JSON.stringify(ok));
    // 取证不完整: 放一个超限大文件, confirmAnyway 也不得放行
    await writeFile(path.join(appDir, "big.js"), "x".repeat(600 * 1024), "utf8");
    const blocked = await pub.publish("proj", { confirmAnyway: true });
    check("F4-3 取证不完整时 confirmAnyway 仍拦截",
      blocked.status === "blocked" && blocked.findings.some((f) => f.rule === "scan-incomplete"),
      JSON.stringify(blocked.findings.map((f) => f.rule)));
    // A-06 (全链路梳理): 符号链接不得静默跳过 — 显式记 scan-incomplete
    await rm(path.join(appDir, "big.js"), { force: true });
    const target = path.join(wd, "target.txt");
    await writeFile(target, "linked-content", "utf8");
    await symlink(target, path.join(appDir, "link.js"));
    const linkBlocked = await pub.publish("proj", { confirmAnyway: true });
    check("A-06 符号链接显式登记为取证缺口并拦截",
      linkBlocked.status === "blocked" &&
        linkBlocked.findings.some((f) => f.rule === "scan-incomplete" && f.snippet.includes("符号链接")),
      JSON.stringify(linkBlocked.findings.map((f) => f.snippet)));
    await rm(wd, { recursive: true, force: true });
  }
}

// ---------- H6 LLM 供应商 (stub 上游) ----------
async function sectionProvider(): Promise<void> {
  console.log("== H6 供应商 ==");
  let mode = "ok";
  const srv = createServer((req, res) => {
    if (mode === "http500") {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "UPSTREAM_SECRET_MARKER_12345" }));
      return;
    }
    if (mode === "badjson") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("this is not json{");
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const chunk = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;
    if (mode === "stream-truncated") {
      res.end(chunk({ choices: [{ delta: { content: "{\"version\":1" }, finish_reason: null }] }));
      return;
    }
    if (mode === "stream-error") {
      res.end(
        chunk({ choices: [{ delta: { content: "{" }, finish_reason: null }] }) +
        chunk({ error: { code: "rate_limit", type: "throttle" } }) +
        "data: [DONE]\n\n",
      );
      return;
    }
    // ok: 完整流 (内容分片 + finish_reason + usage + [DONE])
    res.end(
      chunk({ choices: [{ delta: { content: "{\"version\":1,\"title\":\"t\"}" }, finish_reason: null }] }) +
      chunk({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 4 } }) +
      "data: [DONE]\n\n",
    );
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as { port: number }).port;
  const provider = new FastCodeProvider({
    baseUrl: `http://127.0.0.1:${port}`,
    apiKey: "test-key",
    model: "m1",
    timeouts: { prd: 5_000, spec: 5_000, build: 5_000, iteration: 5_000 },
  });
  const attempt = async (): Promise<{ ok: boolean; code: string | null; message: string }> => {
    try {
      await provider.draftPrd("需求", () => undefined);
      return { ok: true, code: null, message: "" };
    } catch (e) {
      return { ok: false, code: e instanceof AppError ? e.code : "OTHER", message: e instanceof Error ? e.message : String(e) };
    }
  };
  mode = "ok";
  {
    const r = await attempt();
    check("流式完整响应正常组装", r.ok, r.message);
  }
  mode = "stream-truncated";
  {
    const r = await attempt();
    check("F6-2 无 [DONE]/finish_reason 的流按截断拒绝", !r.ok && r.code === "LLM_UPSTREAM", `${r.code}: ${r.message}`);
  }
  mode = "stream-error";
  {
    const r = await attempt();
    check("F6-2 流内 error 分片被定罪而非丢弃", !r.ok && r.code === "LLM_UPSTREAM", `${r.code}: ${r.message}`);
  }
  mode = "http500";
  {
    const r = await attempt();
    check("F6-4 上游错误体不拼入错误消息", !r.ok && r.code === "LLM_UPSTREAM" && !r.message.includes("UPSTREAM_SECRET_MARKER"),
      r.message);
  }
  mode = "badjson";
  {
    const r = await attempt();
    check("F6-1 非流式响应体解析失败译为 LLM_UPSTREAM", !r.ok && r.code === "LLM_UPSTREAM", `${r.code}: ${r.message}`);
  }
  await new Promise<void>((r) => srv.close(() => r()));
}

// ---------- H7 配置与 CSRF ----------
async function sectionSettingsAuth(): Promise<void> {
  console.log("== H7 配置与会话 ==");
  const baseEnv = {
    DATABASE_URL: "postgres://x", MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
  } as NodeJS.ProcessEnv;
  // F6-8: 空串配置回落默认, 不带病运行
  {
    const s = loadSettings({ ...baseEnv, HOST: "", LLM_MODEL: "  ", PROJECTS_DIR: "" } as NodeJS.ProcessEnv);
    check("F6-8 空串配置回落默认", s.server.host === "127.0.0.1" && s.llm.model === "claude-haiku-4-5" && s.sandbox.projectsDir === "/tmp/atoms-projects",
      JSON.stringify({ host: s.server.host, model: s.llm.model, dir: s.sandbox.projectsDir }));
    let named = false;
    try {
      loadSettings({ ...baseEnv, FASTCODE_BASE_URL: "ftp://x" } as NodeJS.ProcessEnv);
    } catch (e) {
      named = String(e).includes("FASTCODE_BASE_URL");
    }
    check("F6-8 FASTCODE_BASE_URL 非 http(s) 被点名", named);
  }
  // F6-9: 布尔解析与 __Host- 一致性
  {
    const s = loadSettings({ ...baseEnv, COOKIE_SECURE: "true" } as NodeJS.ProcessEnv);
    check("F6-9 COOKIE_SECURE=true 被识别为开启", s.server.cookieSecure === true && s.server.cookieName === "__Host-sid",
      JSON.stringify({ secure: s.server.cookieSecure, name: s.server.cookieName }));
    let named = false;
    try {
      loadSettings({ ...baseEnv, COOKIE_SECURE: "yes" } as NodeJS.ProcessEnv);
    } catch (e) {
      named = String(e).includes("COOKIE_SECURE");
    }
    check("F6-9 COOKIE_SECURE 非法值被点名", named);
    named = false;
    try {
      loadSettings({ ...baseEnv, SESSION_COOKIE_NAME: "__Host-sid", COOKIE_SECURE: "0" } as NodeJS.ProcessEnv);
    } catch (e) {
      named = String(e).includes("__Host-");
    }
    check("F6-9 __Host- 与 secure 不一致被点名", named);
  }
  // F6-10: 价格表非对象/Infinity 被点名
  {
    let named = false;
    try {
      loadSettings({ ...baseEnv, LLM_MODEL_PRICES: "5" } as NodeJS.ProcessEnv);
    } catch (e) {
      named = String(e).includes("LLM_MODEL_PRICES");
    }
    check("F6-10 价格表为非对象 JSON 被点名", named);
    named = false;
    try {
      loadSettings({ ...baseEnv, LLM_MODEL_PRICES: "{\"m\":{\"promptPerMillion\":1e999,\"completionPerMillion\":1}}" } as NodeJS.ProcessEnv);
    } catch (e) {
      named = String(e).includes("LLM_MODEL_PRICES");
    }
    check("F6-10 价格 Infinity 被点名", named);
  }
  // F6-11: 主密钥轮换后, 按新密钥下发的令牌必须能通过校验
  {
    const settingsA = loadSettings(baseEnv);
    const authA = new AuthService({} as never, {} as never, {} as never, settingsA);
    const sessionIdHash = sha256("cookie-token-x");
    const storedHashFromOldKey = sha256(authA.csrfTokenFor(sessionIdHash));
    const settingsB = loadSettings({
      DATABASE_URL: "postgres://x", MASTER_KEY: Buffer.alloc(32, 9).toString("base64"),
    } as NodeJS.ProcessEnv);
    const authB = new AuthService({} as never, {} as never, {} as never, settingsB);
    const ctx = { sessionIdHash, csrfHash: storedHashFromOldKey, user: {} } as never;
    const newToken = authB.csrfTokenFor(sessionIdHash);
    check("F6-11 密钥轮换后新令牌可校验 (不依赖落库旧哈希)", authB.verifyCsrf(ctx, newToken) === true);
    check("F6-11 错令牌仍被拒", authB.verifyCsrf(ctx, "bogus-token") === false);
  }
}

// ---------- H8 HTTP 边界 (真实服务) ----------
async function sectionHttp(): Promise<void> {
  console.log("== H8 HTTP 边界 ==");
  // A-03 (全链路梳理): DB 不可用错误识别 — PG 连接类落 DB_UNAVAILABLE,
  // 一般错误不误判 (onError 据此分 503/500)。
  {
    const pgErr = (code: string) => Object.assign(new Error("pg failure"), { code });
    check("A-03 SQLSTATE 08xxx 识别为 DB 不可用", isDbUnavailableError(pgErr("08006")));
    check("A-03 SQLSTATE 53300/57P01 识别为 DB 不可用",
      isDbUnavailableError(pgErr("53300")) && isDbUnavailableError(pgErr("57P01")));
    check("A-03 ECONNREFUSED 识别为 DB 不可用", isDbUnavailableError(pgErr("ECONNREFUSED")));
    check("A-03 一般错误不误判为 DB 不可用",
      !isDbUnavailableError(new Error("boom")) && !isDbUnavailableError(pgErr("23505")) && !isDbUnavailableError("x"));
  }
  const suite = await bootSuite({
    pgPort: 55461, dataDir: "/opt/atoms-test-scratch/atoms-pgdata-review-http", httpPort: 18099,
    dbName: "atoms_review_http", projectsDir: "/opt/atoms-test-scratch/atoms-projects-review-http",
    sandboxStart: 19600, sandboxEnd: 19609, pgLogFile: "/tmp/atoms-pg-review-http.log",
  });
  try {
    const base = suite.base;
    // F4-10a: 无会话写请求带跨站 Origin → 403 (guest 签发入口)
    {
      const r = await fetch(`${base}/api/auth/guest`, {
        method: "POST", headers: { origin: "https://evil.example" },
      });
      check("F4-10a guest 入口跨站 Origin 被拒", r.status === 403, `got ${r.status}`);
    }
    const guest = await fetch(`${base}/api/auth/guest`, { method: "POST" });
    const cookie = guest.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ");
    const { data: gdata } = (await guest.json()) as { data: { csrfToken: string } };
    const csrf = gdata.csrfToken;
    const authH = { cookie, "x-atoms-csrf": csrf, "content-type": "application/json" };
    const mkProject = async (name: string): Promise<string> => {
      const r = await fetch(`${base}/api/projects`, {
        method: "POST", headers: authH, body: JSON.stringify({ name, clientId: randomUUID() }),
      });
      const b = (await r.json()) as { data: { project: { id: string } } };
      return b.data.project.id;
    };
    const projA = await mkProject("http-a");
    const projB = await mkProject("http-b");
    // 造 run + 待决审批单 (直插行, 绕开管线)。F4-1 的攻击形态: 同项目
    // 另一条 run 的审批单经本 run 路径提交 — 旧实现先执行后比对。
    const pgc = await suite.pgClient();
    const runInsB = await pgc.query<{ id: string }>(
      "insert into runs (project_id, kind, status, budget_cny) values ($1, 'create', 'awaiting_prd', 10) returning id",
      [projB],
    );
    const runB = runInsB.rows[0]!.id;
    const runInsA = await pgc.query<{ id: string }>(
      "insert into runs (project_id, kind, status, budget_cny) values ($1, 'create', 'succeeded', 10) returning id",
      [projA],
    );
    const runA = runInsA.rows[0]!.id;
    const runInsA2 = await pgc.query<{ id: string }>(
      "insert into runs (project_id, kind, status, budget_cny) values ($1, 'create', 'awaiting_prd', 10) returning id",
      [projA],
    );
    const runA2 = runInsA2.rows[0]!.id;
    const apIns = await pgc.query<{ id: string }>(
      "insert into approvals (run_id, kind) values ($1, 'prd') returning id",
      [runA2],
    );
    const approvalA2 = apIns.rows[0]!.id;
    // F4-1: 经 runA 的路径决策 runA2 的审批单 → 404 且单据未被执行
    {
      const r = await fetch(`${base}/api/projects/${projA}/runs/${runA}/approvals/${approvalA2}`, {
        method: "POST", headers: authH, body: JSON.stringify({ decision: "approve" }),
      });
      const after = await pgc.query<{ decision: string | null }>("select decision from approvals where id = $1", [approvalA2]);
      check("F4-1 错位审批单先验归属不执行", r.status === 404 && after.rows[0]!.decision === null,
        `http=${r.status} decision=${String(after.rows[0]!.decision)}`);
    }
    // F4-7: zValidator 路由收到非法 JSON → 400 而非 500
    {
      const r = await fetch(`${base}/api/projects/${projA}/runs`, {
        method: "POST", headers: authH, body: "{not-json",
      });
      check("F4-7 非法 JSON 返回 400", r.status === 400, `got ${r.status}`);
    }
    // F4-6: answer 收到 JSON null 体 → 400 VALIDATION_FAILED (旧实现 500)
    {
      const r = await fetch(`${base}/api/projects/${projA}/runs/${runA2}/answer`, {
        method: "POST", headers: authH, body: "null",
      });
      const b = (await r.json()) as { error?: { code?: string } };
      check("F4-6 answer null 体返回 VALIDATION_FAILED", r.status === 422 && b.error?.code === "VALIDATION_FAILED",
        `http=${r.status} code=${b.error?.code}`);
    }
    // F4-6: publish versionNo=1.5 → 400
    {
      const r = await fetch(`${base}/api/projects/${projA}/publish`, {
        method: "POST", headers: authH, body: JSON.stringify({ versionNo: 1.5 }),
      });
      check("F4-6 publish 非整数 versionNo 被拒", r.status === 422, `got ${r.status}`);
    }
    // F4-6: rollback "2abc" → 400 (旧实现 parseInt 得 2 放行)
    {
      const r = await fetch(`${base}/api/projects/${projA}/versions/2abc/rollback`, {
        method: "POST", headers: authH, body: "{}",
      });
      check("F4-6 rollback 版本号严格整数串", r.status === 422, `got ${r.status}`);
    }
    // F4-6: 内部面 rowId 非整数 → 400 (旧实现 NaN 直达 repo 变 500)
    {
      const token = appTokenFor(Buffer.alloc(32, 7), projA);
      const r = await fetch(`${base}/internal/apps/${projA}/data/abc`, {
        method: "PUT", headers: { "x-app-token": token, "content-type": "application/json" }, body: "{}",
      });
      check("F4-6 内部面 rowId 非整数被拒 (非 500)", r.status === 422, `got ${r.status}`);
    }
    // F5-6: 详情带 lastRunId
    {
      const r = await fetch(`${base}/api/projects/${projB}/detail`, { headers: { cookie } });
      const b = (await r.json()) as { data: { lastRunId: string | null } };
      check("F5-6 详情返回 lastRunId", b.data.lastRunId === runB, JSON.stringify(b.data.lastRunId));
    }
    await pgc.end();
  } finally {
    await suite.stop();
  }
}

// ---------- H9 前端呈现纯函数 ----------
// web 包文件在 server rootDir 之外, 用动态说明符加载 (静态 import 会
// 触发 TS6059); 运行时由 tsx 按相对路径解析。
const humanizeSpec = ["..", "..", "web", "src", "lib", "humanize.ts"].join("/");

async function sectionFrontendPure(): Promise<void> {
  console.log("== H9 前端呈现 ==");
  const { humanizeMessage, scanRuleWord } = (await import(humanizeSpec)) as {
    humanizeMessage: (content: string) => string;
    scanRuleWord: (rule: string) => string;
  };
  // F5-1: 两位数版本在兜底人话转换中不被回溯拆坏 (旧正则得「第 1 版2」)
  {
    const out = humanizeMessage("已经生成版本 12, 可以打开看看");
    check("F5-1 两位数版本人话转换完整", out.includes("第 12 版") && !out.includes("版2"), out);
    const out2 = humanizeMessage("已经生成版本 3, 可以打开看看");
    check("F5-1 一位数版本人话转换正常", out2.includes("第 3 版"), out2);
  }
  // F5-7: 扫描规则 id 有人话名, 未知规则不原样外露
  {
    check("F5-7 规则人话名", scanRuleWord("secret-assignment") === "疑似把密钥写进了代码"
      && scanRuleWord("unknown-rule-x") === "需要注意的内容", scanRuleWord("secret-assignment"));
  }
}

async function main(): Promise<void> {
  await sectionRunner();
  await sectionBusProbes();
  await sectionSandboxGit();
  await sectionScanPublish();
  await sectionProvider();
  await sectionSettingsAuth();
  await sectionHttp();
  await sectionFrontendPure();
  await sectionDataPg();
  console.log(failures === 0 ? "\nREVIEW FABLE ALL GREEN" : `\nREVIEW FABLE FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}
void main();
