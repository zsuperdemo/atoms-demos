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
import { RunnerService } from "../src/services/runner.service.js";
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

async function bootHarness(provider: LLMProviderPort): Promise<Harness> {
  const settings = loadSettings({
    ...process.env,
    DATABASE_URL: DB_URL,
    MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
    PORT: String(HTTP_PORT),
    PROJECTS_DIR,
    SANDBOX_PORT_START: "19300",
    SANDBOX_PORT_END: "19399",
  });
  const pool = createPool(DB_URL);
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
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: HTTP_PORT });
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

async function main(): Promise<void> {
  await rm(DATA_DIR, { recursive: true, force: true });
  await rm(PROJECTS_DIR, { recursive: true, force: true });
  await mkdir(DATA_DIR, { recursive: true });
  // 父目录 /opt/atoms-gaps 为 770 root, atomspg 无穿越权, 须整目录归属 atomspg
  await execFileP("chown", ["-R", "atomspg:atomspg", "/opt/atoms-gaps"]);
  const asPg = (bin: string, args: string[]) => execFileP("runuser", ["-u", "atomspg", "--", bin, ...args]);
  await asPg(`${PG_BIN}/initdb`, ["-D", DATA_DIR, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "-o", `-p ${PG_PORT} -k /tmp`, "-l", "/opt/atoms-gaps/pg.log", "start"]);
  const admin = new Client({ connectionString: `postgres://postgres@127.0.0.1:${PG_PORT}/postgres` });
  await admin.connect();
  await admin.query("create database atoms_gaps");
  await admin.end();
  try {
    await scenarioCost();
    await scenarioRepairSuccess();
    await scenarioRepairFail();
  } finally {
    await execFileP("pkill", ["-f", PROJECTS_DIR]).catch(() => undefined);
    await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "stop", "-m", "fast"]).catch(() => undefined);
  }
  console.log(failures === 0 ? "\nRUNNER GAPS ALL GREEN" : `\nRUNNER GAPS FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
