/**
 * Runner 级缺口验证工装: 组合根与 src/index.ts 同构 (真实 PG + 真实 HTTP 平台面
 * + 子进程沙箱), 唯一差异是 LLM 供应商可注入测试替身 — 用于验证必须控制
 * 供应商行为才能触发的生产路径 (记账金额 / QA 修复回路 / 供应商失败出口)。
 * 平台 HTTP 面真实启动, 因为生成应用经内部数据 API 回连平台, 缺了它冒烟必假失败。
 */
import { execFile } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { Client } from "pg";
import { loadSettings } from "../src/config/settings.js";
import { createPool, type Db } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import { UsersRepo } from "../src/db/repositories/users.repo.js";
import { SessionsRepo } from "../src/db/repositories/sessions.repo.js";
import { ProjectsRepo } from "../src/db/repositories/projects.repo.js";
import { RunsRepo } from "../src/db/repositories/runs.repo.js";
import { EventsRepo } from "../src/db/repositories/events.repo.js";
import { SandboxesRepo } from "../src/db/repositories/sandboxes.repo.js";
import { AppDataRepo } from "../src/db/repositories/appdata.repo.js";
import { FilesRepo } from "../src/db/repositories/files.repo.js";
import { InProcEventBus } from "../src/events/bus.js";
import { DeterministicFakeProvider } from "../src/agents/fake.provider.js";
import type { LLMProviderPort, ProviderDraft } from "../src/agents/ports.js";
import { SubprocessSandboxDriver } from "../src/sandbox/sandbox.service.js";
import { RunnerService, commitWithRetry, phaseOf } from "../src/services/runner.service.js";
import { PublishService } from "../src/services/publish.service.js";
import { DeterministicQaJudge } from "../src/agents/qa.js";
import { Argon2Hasher } from "../src/lib/password.js";
import { AuthService } from "../src/services/auth.service.js";
import { ProjectsService } from "../src/services/projects.service.js";
import { createApp } from "../src/http/app.js";
import type { RunDTO, Spec } from "@atoms/shared";

const execFileP = promisify(execFile);
const PG_BIN = "/opt/atoms-pg/native/bin";
const PG_PORT = 55437;
const DATA_DIR = "/opt/atoms-gaps/pgdata";
const HTTP_PORT = 18087;
const PROJECTS_DIR = "/opt/atoms-gaps/projects";
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/atoms_gaps`;

let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitTerminal(runs: RunsRepo, runId: string, timeoutMs = 90000): Promise<RunDTO> {
  const t0 = Date.now();
  for (;;) {
    const run = await runs.get(runId);
    if (run && ["succeeded", "succeeded_with_issues", "failed", "cancelled"].includes(run.status)) return run;
    if (Date.now() - t0 > timeoutMs) throw new Error(`run ${runId} 未在 ${timeoutMs}ms 内终结 (last=${run?.status})`);
    await sleep(400);
  }
}

interface Harness {
  pool: Db;
  runs: RunsRepo;
  projectsRepo: ProjectsRepo;
  projectsService: ProjectsService;
  runner: RunnerService;
  ownerId: string;
  close: () => Promise<void>;
}

interface NetOpts { dbUrl: string; httpPort: number; projectsDir: string; sbStart: string; sbEnd: string }
const NET1: NetOpts = { dbUrl: DB_URL, httpPort: HTTP_PORT, projectsDir: PROJECTS_DIR, sbStart: "19300", sbEnd: "19399" };
const NET2: NetOpts = {
  dbUrl: `postgres://postgres@127.0.0.1:55439/atoms_gaps2`, httpPort: 18088,
  projectsDir: "/opt/atoms-gaps/projects2", sbStart: "19400", sbEnd: "19499",
};

async function bootHarness(provider: LLMProviderPort, net: NetOpts = NET1): Promise<Harness> {
  const settings = loadSettings({
    ...process.env,
    DATABASE_URL: net.dbUrl,
    MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
    PORT: String(net.httpPort),
    PROJECTS_DIR: net.projectsDir,
    SANDBOX_PORT_START: net.sbStart,
    SANDBOX_PORT_END: net.sbEnd,
  });
  const pool = createPool(net.dbUrl);
  await runMigrations(pool);
  const usersRepo = new UsersRepo(pool);
  const sessionsRepo = new SessionsRepo(pool);
  const projectsRepo = new ProjectsRepo(pool);
  const runsRepo = new RunsRepo(pool);
  const eventsRepo = new EventsRepo(pool);
  const sandboxesRepo = new SandboxesRepo(pool);
  const appDataRepo = new AppDataRepo(pool);
  const filesRepo = new FilesRepo(pool);
  const bus = new InProcEventBus();
  const auth = new AuthService(usersRepo, sessionsRepo, projectsRepo, new Argon2Hasher(), settings);
  const projectsService = new ProjectsService(projectsRepo, settings);
  const sandbox = new SubprocessSandboxDriver(settings, sandboxesRepo);
  const runner = new RunnerService({
    settings, runs: runsRepo, events: eventsRepo, bus, appData: appDataRepo,
    provider, sandbox, qa: new DeterministicQaJudge(),
  });
  const publish = new PublishService({ appData: appDataRepo, events: eventsRepo, bus, sandbox });
  const app = createApp({
    settings, db: pool, auth, projects: projectsService,
    runs: runsRepo, events: eventsRepo, bus, appData: appDataRepo, files: filesRepo,
    sandboxesRepo, sandboxes: sandbox, runner, publish,
  });
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: net.httpPort });
  const owner = await usersRepo.create({ email: null, passwordHash: null, name: "访客", role: "guest" });
  return {
    pool, runs: runsRepo, projectsRepo, projectsService, runner, ownerId: owner.id,
    close: async () => {
      server.close();
      await pool.end();
    },
  };
}

/** 带固定 usage 的替身: 每次调用 prompt 10000 / completion 2000, 模型在默认单价表内。 */
class UsageStubProvider extends DeterministicFakeProvider {
  private withUsage<T>(d: ProviderDraft<T>): ProviderDraft<T> {
    return { ...d, usage: { model: "claude-haiku-4-5", promptTokens: 10_000, completionTokens: 2_000 } };
  }
  override async draftPrd(req: string) { return this.withUsage(await super.draftPrd(req)); }
  override async draftSpec(prd: never) { return this.withUsage(await super.draftSpec(prd)); }
  override async draftAppPage(spec: never) { return this.withUsage(await super.draftAppPage(spec)); }
}

async function scenarioCost(): Promise<void> {
  console.log("== G-05 成本记账链 ==");
  const h = await bootHarness(new UsageStubProvider());
  try {
    const project = await h.projectsService.create(h.ownerId, { clientId: randomUUID(), name: "记账验证" });
    const run = await h.runner.createRun(project.id, {
      clientId: randomUUID(),
      requirement: "做一个记账本应用, 可以记录收入和支出",
      autoApprove: true,
    });
    const done = await waitTerminal(h.runs, run.id);
    check("run 生成成功", done.status === "succeeded", done.status);
    const { rows } = await h.pool.query<{ cost_cny: string; state: { usage?: { costCny?: number; calls?: number } } }>(
      "select cost_cny::text as cost_cny, state from runs where id = $1", [run.id],
    );
    const cost = Number(rows[0]?.cost_cny ?? 0);
    // 3 次调用 (PRD/Spec/页面) x (10000/1e6*7 + 2000/1e6*35) = 3 x 0.14 = 0.42
    check("runs.cost_cny 真实落账非零", cost > 0.4, `cost_cny=${rows[0]?.cost_cny}`);
    check("state.usage.costCny 明细落账", (rows[0]?.state.usage?.costCny ?? 0) > 0.4,
      `costCny=${rows[0]?.state.usage?.costCny}`);
    check("state.usage.calls 记账 3 次", rows[0]?.state.usage?.calls === 3, `calls=${rows[0]?.state.usage?.calls}`);
    const used = await h.projectsRepo.sumCostToday(h.ownerId);
    check("sumCostToday 汇总非零 (MeDTO.quota.usedCny 数据源)", used > 0.4, `used=${used}`);
  } finally {
    await h.close();
  }
}

/** 首检必坏、修复重生成后变好的页面替身: 首页不含应用名 → smoke/ui 判定 fail。 */
class FlakyPageProvider extends DeterministicFakeProvider {
  private calls = 0;
  override async draftAppPage(spec: Spec) {
    this.calls += 1;
    const d = await super.draftAppPage(spec);
    if (this.calls > 1) return d;
    return { value: { path: d.value.path, content: d.value.content.split(spec.core.appName).join("未命名应用") } };
  }
}

/** 每次生成都坏的页面替身: 修复复检仍 fail。 */
class AlwaysBrokenPageProvider extends DeterministicFakeProvider {
  override async draftAppPage(spec: Spec) {
    const d = await super.draftAppPage(spec);
    return { value: { path: d.value.path, content: d.value.content.split(spec.core.appName).join("未命名应用") } };
  }
}

async function scenarioRepairSuccess(): Promise<void> {
  console.log("== G-03 修复回路: 修复成功路径 ==");
  const h = await bootHarness(new FlakyPageProvider());
  try {
    const project = await h.projectsService.create(h.ownerId, { clientId: randomUUID(), name: "修复成功验证" });
    const run = await h.runner.createRun(project.id, {
      clientId: randomUUID(),
      requirement: "做一个待办清单应用, 可以添加、完成和删除待办事项",
      autoApprove: true,
    });
    const done = await waitTerminal(h.runs, run.id);
    check("首检 fail 后经修复 run succeeded", done.status === "succeeded", done.status);
    const { rows } = await h.pool.query<{ data: { status?: string } }>(
      "select data from events where run_id = $1 and type = 'run.status'", [run.id],
    );
    check("状态轨迹含 repairing", rows.some((r) => r.data.status === "repairing"));
    const artifacts = await h.runs.listArtifacts(run.id);
    check("qa_report 工件 2 份 (首检 + 复检)", artifacts.filter((a) => a.kind === "qa_report").length === 2,
      `n=${artifacts.filter((a) => a.kind === "qa_report").length}`);
    const messages = await h.runs.listMessages(project.id);
    check("Alex 修复说明消息呈现给用户", messages.some((m) => m.content.includes("我来修一次")));
  } finally {
    await h.close();
  }
}

async function scenarioRepairFail(): Promise<void> {
  console.log("== G-03 修复回路: 修复仍失败路径 ==");
  const h = await bootHarness(new AlwaysBrokenPageProvider());
  try {
    const project = await h.projectsService.create(h.ownerId, { clientId: randomUUID(), name: "修复失败验证" });
    const run = await h.runner.createRun(project.id, {
      clientId: randomUUID(),
      requirement: "做一个待办清单应用, 可以添加、完成和删除待办事项",
      autoApprove: true,
    });
    const done = await waitTerminal(h.runs, run.id);
    check("复检仍 fail 时 run failed", done.status === "failed", done.status);
    const err = done.error as { class?: string } | null;
    check("失败类为 QA_FAILED", err?.class === "QA_FAILED", JSON.stringify(done.error));
    const { rows } = await h.pool.query<{ data: { status?: string } }>(
      "select data from events where run_id = $1 and type = 'run.status'", [run.id],
    );
    check("状态轨迹含 repairing", rows.some((r) => r.data.status === "repairing"));
    const artifacts = await h.runs.listArtifacts(run.id);
    check("qa_report 工件 2 份 (首检 + 复检)", artifacts.filter((a) => a.kind === "qa_report").length === 2);
    const messages = await h.runs.listMessages(project.id);
    check("问题清单消息呈现给用户", messages.some((m) => m.content.includes("修过一次后检查仍未通过")));
  } finally {
    await h.close();
  }
}

/** draftPrd 必抛错的替身: 供应商失败出口验证 (G-17)。 */
class FailingPrdProvider extends DeterministicFakeProvider {
  override async draftPrd(_req: string): Promise<ProviderDraft<unknown>> {
    throw new Error("上游供应商不可用 (测试注入)");
  }
}

async function scenarioRetryUnit(): Promise<void> {
  console.log("== G-17 delivering git 重试 (commitWithRetry) ==");
  let calls = 0;
  const sha = await commitWithRetry(async () => {
    calls += 1;
    if (calls < 3) throw new Error("index.lock 存在 (注入)");
    return "abc123";
  }, 3, 0);
  check("失败 2 次后第 3 次成功", sha === "abc123" && calls === 3, `calls=${calls}`);
  calls = 0;
  let threw = false;
  try {
    await commitWithRetry(async () => { calls += 1; throw new Error("持续失败 (注入)"); }, 3, 0);
  } catch { threw = true; }
  check("持续失败恰尝试 3 次后抛错 (不无限循环)", threw && calls === 3, `calls=${calls}`);
  calls = 0;
  await commitWithRetry(async () => { calls += 1; return "ok"; }, 3, 0);
  check("一次成功不重试", calls === 1, `calls=${calls}`);
  // 默认参数面 (生产调用不传 attempts): 默认上限必须同为 3
  calls = 0;
  const shaDefault = await commitWithRetry(async () => {
    calls += 1;
    if (calls < 3) throw new Error("index.lock 存在 (注入)");
    return "def";
  });
  check("默认上限同为 3 次", shaDefault === "def" && calls === 3, `calls=${calls}`);
}

async function scenarioPhaseUnit(): Promise<void> {
  console.log("== G-16 基线: phaseOf 状态→相位投影 ==");
  check("queued → starting", phaseOf("queued") === "starting", phaseOf("queued"));
  check("succeeded → stopped", phaseOf("succeeded") === "stopped");
  check("succeeded_with_issues → stopped", phaseOf("succeeded_with_issues") === "stopped");
  check("cancelled → stopped", phaseOf("cancelled") === "stopped");
  check("failed → failed", phaseOf("failed") === "failed");
  check("building → running", phaseOf("building") === "running");
  check("repairing → running", phaseOf("repairing") === "running");
  check("awaiting_destructive → running", phaseOf("awaiting_destructive") === "running");
  check("answering → running", phaseOf("answering") === "running");
}

async function scenarioAnsweringFail(): Promise<void> {
  console.log("== G-17 answering 后供应商失败出口 ==");
  const h = await bootHarness(new FailingPrdProvider(), NET2);
  try {
    const project = await h.projectsService.create(h.ownerId, { clientId: randomUUID(), name: "澄清失败验证" });
    const run = await h.runner.createRun(project.id, {
      // 5 字短需求 → clarifyQuestions 给出澄清问题; 手动模式停 answering
      // 驻留 (自动模式会跳过澄清直达 PRD, 故此处必须手动模式)
      clientId: randomUUID(), requirement: "做个小工具", autoApprove: false,
    });
    // 短需求先进入 answering 澄清驻留 (draftPrd 尚未被调用)
    const t0 = Date.now();
    let status = "";
    while (Date.now() - t0 < 30000) {
      const r = await h.runs.get(run.id);
      status = r?.status ?? "";
      if (status === "answering") break;
      await sleep(300);
    }
    check("短需求进入 answering 澄清驻留", status === "answering", status);
    await h.runner.answer(run.id, "给自己记日常开销");
    const done = await waitTerminal(h.runs, run.id);
    check("回答后供应商失败 → run failed (不假装成功)", done.status === "failed", done.status);
    check("失败留痕 error 非空", done.error !== null && done.error !== undefined, JSON.stringify(done.error));
  } finally {
    await h.close();
  }
}

async function scenarioStepErrorSummary(): Promise<void> {
  console.log("== B1 失败步错误摘要落账 ==");
  const h = await bootHarness(new FailingPrdProvider());
  try {
    const project = await h.projectsService.create(h.ownerId, { clientId: randomUUID(), name: "失败摘要验证" });
    const run = await h.runner.createRun(project.id, {
      clientId: randomUUID(),
      requirement: "做一个记账本应用, 可以记录收入和支出",
      autoApprove: true,
    });
    const done = await waitTerminal(h.runs, run.id);
    check("供应商失败 → run failed", done.status === "failed", done.status);
    const { rows: evRows } = await h.pool.query<{ data: { errorSummary?: string } }>(
      "select data from events where run_id = $1 and type = 'step.failed'", [run.id],
    );
    check("step.failed 事件携带 errorSummary",
      evRows.length > 0 && evRows.every((r) => (r.data.errorSummary ?? "").includes("上游供应商不可用")),
      JSON.stringify(evRows.map((r) => r.data)));
    const { rows: stepRows } = await h.pool.query<{ output: { errorSummary?: string } | null }>(
      "select output from run_steps where run_id = $1 and status = 'failed'", [run.id],
    );
    check("run_steps.output 落 errorSummary",
      stepRows.length > 0 && stepRows.every((r) => (r.output?.errorSummary ?? "").includes("上游供应商不可用")),
      JSON.stringify(stepRows.map((r) => r.output)));
  } finally {
    await h.close();
  }
}

async function scenarioDataApiPut(): Promise<void> {
  console.log("== G-17 生成应用数据 API 的 PUT 路径 ==");
  const h = await bootHarness(new DeterministicFakeProvider());
  try {
    const project = await h.projectsService.create(h.ownerId, { clientId: randomUUID(), name: "数据面验证" });
    const run = await h.runner.createRun(project.id, {
      clientId: randomUUID(),
      requirement: "做一个待办清单应用, 可以添加、完成和删除待办事项",
      autoApprove: true,
    });
    const done = await waitTerminal(h.runs, run.id);
    check("run succeeded", done.status === "succeeded", done.status);
    const { rows } = await h.pool.query<{ preview_url: string }>(
      "select preview_url from versions where project_id = $1 order by no desc limit 1", [project.id],
    );
    const base = rows[0]!.preview_url.replace(/\/?$/, "/");
    const post = await fetch(`${base}api/items`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "原始标题", done: false }),
    });
    check("POST 建行 201", post.status === 201, String(post.status));
    const created = (await post.json()) as { data: { item: { id: number } } };
    const id = created.data.item.id;
    const put = await fetch(`${base}api/items/${id}`, {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "改后标题", done: true }),
    });
    check("PUT 更新 200", put.status === 200, String(put.status));
    const list = (await (await fetch(`${base}api/items`)).json()) as { data: { items: Record<string, unknown>[] } };
    const row = list.data.items.find((r) => r["id"] === id);
    check("PUT 结果读回: 标题已改", row?.["title"] === "改后标题", JSON.stringify(row));
    check("PUT 结果读回: done 已改", row?.["done"] === true, JSON.stringify(row));
  } finally {
    await h.close();
  }
}

async function startCluster(pgPort: number, dataDir: string, dbName: string): Promise<() => Promise<void>> {
  const asPg = (bin: string, args: string[]) => execFileP("runuser", ["-u", "atomspg", "--", bin, ...args]);
  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });
  // mkdir 以 root 身份建目录, initdb 以 atomspg 运行, 须先转归属
  await execFileP("chown", ["-R", "atomspg:atomspg", dataDir]);
  await asPg(`${PG_BIN}/initdb`, ["-D", dataDir, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(`${PG_BIN}/pg_ctl`, ["-D", dataDir, "-o", `-p ${pgPort} -k /tmp`, "-l", `${dataDir}.log`, "start"]);
  const admin = new Client({ connectionString: `postgres://postgres@127.0.0.1:${pgPort}/postgres` });
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  await admin.end();
  return async () => { await asPg(`${PG_BIN}/pg_ctl`, ["-D", dataDir, "stop", "-m", "fast"]).catch(() => undefined); };
}

async function main(): Promise<void> {
  await rm(PROJECTS_DIR, { recursive: true, force: true });
  await rm(NET2.projectsDir, { recursive: true, force: true });
  // 父目录 /opt/atoms-gaps 为 770 root, atomspg 无穿越权, 须整目录归属 atomspg
  await execFileP("chown", ["-R", "atomspg:atomspg", "/opt/atoms-gaps"]);
  const stop1 = await startCluster(PG_PORT, DATA_DIR, "atoms_gaps");
  const stop2 = await startCluster(55439, "/opt/atoms-gaps/pgdata2", "atoms_gaps2");
  try {
    await scenarioCost();
    await scenarioRepairSuccess();
    await scenarioRepairFail();
    await scenarioRetryUnit();
    await scenarioPhaseUnit();
    await scenarioAnsweringFail();
    await scenarioStepErrorSummary();
    await scenarioDataApiPut();
  } finally {
    await execFileP("pkill", ["-f", PROJECTS_DIR]).catch(() => undefined);
    await execFileP("pkill", ["-f", NET2.projectsDir]).catch(() => undefined);
    await stop1();
    await stop2();
  }
  console.log(failures === 0 ? "\nRUNNER GAPS ALL GREEN" : `\nRUNNER GAPS FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
