/**
 * Wave 2 深度缺陷回归套件:
 * 覆盖 ExFAT ._* 免疫、>200 行分页与 QA 冒烟、clarifyAnswer/referenceFiles/repairContext、
 * 破坏性驳回 .at(-1) 基线保留、畸形 X-Forwarded-For 与非 UUID 404、SQL 保留字 CRUD、
 * 实时 HTTP 503 DB_UNAVAILABLE、UPLOAD_MAX_FILE_BYTES 边界、publishDiff 与 engineLabel。
 */
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { AppError, type Prd, type RunDTO, type Spec, type VersionDTO } from "@atoms/shared";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import { AppDataRepo } from "../src/db/repositories/appdata.repo.js";
import { RunsRepo } from "../src/db/repositories/runs.repo.js";
import { ProjectsRepo } from "../src/db/repositories/projects.repo.js";
import { UsersRepo } from "../src/db/repositories/users.repo.js";
import { SessionsRepo } from "../src/db/repositories/sessions.repo.js";
import { EventsRepo } from "../src/db/repositories/events.repo.js";
import { FilesRepo } from "../src/db/repositories/files.repo.js";
import { SandboxesRepo } from "../src/db/repositories/sandboxes.repo.js";
import { InProcEventBus } from "../src/events/bus.js";
import { runCodegen } from "../src/codegen/codegen.js";
import { gitArchiveZip, gitCommitAll } from "../src/services/runner/git.js";
import { PublishService } from "../src/services/publish.service.js";
import { computePublishDiff } from "../src/services/publish-diff.js";
import { producePrd } from "../src/services/runner/prd.stage.js";
import { repairStage } from "../src/services/runner/build.stage.js";
import { probeContract, probeSmoke, probeUi } from "../src/services/qa-probes.js";
import { clarifyQuestions, RunnerService } from "../src/services/runner.service.js";
import { routeRequirement } from "../src/agents/mike.js";
import { AuthService } from "../src/services/auth.service.js";
import { ProjectsService } from "../src/services/projects.service.js";
import { PreviewService } from "../src/services/preview.service.js";
import { createApp } from "../src/http/app.js";
import { loadSettings } from "../src/config/settings.js";
import { DeterministicFakeProvider } from "../src/agents/fake.provider.js";
import { DeterministicQaJudge } from "../src/agents/qa.js";
import { scratchPath, startPg, tmpLog } from "./pg-env.js";

let failures = 0;
function check(name: string, cond: boolean, detail = ""): void {
  if (cond) console.log(`PASS ${name}`);
  else {
    failures++;
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function makeTestSettings(dbUrl: string, projectsDir: string, extra: Record<string, string> = {}) {
  return loadSettings({
    DATABASE_URL: dbUrl,
    MASTER_KEY: Buffer.alloc(32, 9).toString("base64"),
    PROJECTS_DIR: projectsDir,
    SANDBOX_POOL_SIZE: "0",
    ...extra,
  } as NodeJS.ProcessEnv);
}

const SAMPLE_SPEC: Spec = {
  version: 1,
  core: {
    appName: "订单管理",
    entity: {
      name: "order_item",
      label: "订单",
      table: "order",
      fields: [
        { name: "group", label: "分组", type: "text", required: true },
        { name: "qty", label: "数量", type: "integer", required: false },
        { name: "default", label: "默认", type: "boolean", required: false },
      ],
    },
    endpoints: [
      { method: "GET", path: "/api/items", purpose: "list" },
      { method: "POST", path: "/api/items", purpose: "create" },
    ],
    pages: [{ path: "/", purpose: "home" }],
    design: { primaryColor: "#13524E", density: "comfortable" },
  },
  filePlan: [{ path: "web/index.html", generator: "alex", dependency: "narrow", purpose: "page" }],
  deps: { packages: [] },
};

async function testExfatAndGitImmunity(db: ReturnType<typeof createPool>): Promise<void> {
  const migDir = await mkdtemp(path.join(tmpdir(), "atoms-mig-exfat-"));
  const wd = await mkdtemp(path.join(tmpdir(), "atoms-git-exfat-"));
  try {
    await writeFile(path.join(migDir, "._0001_bad.sql"), Buffer.from([0x00, 0x05, 0x16, 0x07, 0xff]));
    await writeFile(path.join(migDir, ".DS_Store"), "junk");
    await writeFile(path.join(migDir, "9999_exfat_noop.sql"), "select 1;");
    const applied = await runMigrations(db, migDir);
    check("ExFAT: runMigrations 跳过 ._* 与 .DS_Store",
      applied.length === 1 && applied[0] === "9999_exfat_noop.sql", JSON.stringify(applied));

    await mkdir(path.join(wd, "app"), { recursive: true });
    await writeFile(path.join(wd, "app", "index.html"), "<html>ok</html>");
    await writeFile(path.join(wd, "app", "._index.html"), Buffer.from([0x00, 0x05, 0x16, 0x07]));
    await writeFile(path.join(wd, "app", ".DS_Store"), "junk");
    const sha = await gitCommitAll(wd, "v1");
    const zip = await gitArchiveZip(wd, sha, "app", "app-v1", "readme");
    const zipStr = zip.toString("latin1");
    check("ExFAT: gitCommitAll + gitArchiveZip 排除 ._* 与 .DS_Store",
      zipStr.includes("index.html") && !zipStr.includes("._index.html") && !zipStr.includes(".DS_Store"));

    const settings = makeTestSettings("postgres://x", wd);
    const pub = new PublishService({
      settings,
      bus: new InProcEventBus(),
      events: { append: async (e: unknown) => ({ seq: 1, ...(e as object) }) } as never,
      sandbox: { workdirFor: () => wd } as never,
      ownSecrets: async () => [],
      appData: {
        latestVersion: async () => ({ no: 1, summary: "v1", branch: "main", testResult: null, previewUrl: null, commitSha: sha, runId: null, anchorMessageId: null, createdAt: "" }),
        listFindingLedger: async () => [],
        latestLiveDeployment: async () => null,
        listSecurityScans: async () => [],
        recordSecurityScan: async () => "scan-1",
        publishVersion: async () => undefined,
      } as never,
    });
    const res = await pub.publish("abcd1234", {});
    check("ExFAT: PublishService 忽略 ._* 与 .DS_Store 正常发布",
      res.status === "live" && res.findings.length === 0, JSON.stringify(res));
  } finally {
    await rm(migDir, { recursive: true, force: true });
    await rm(wd, { recursive: true, force: true });
  }
}

async function testPipelineAgentIntelligence(): Promise<void> {
  // BE-P2-01: @mention 前缀不计入长度
  check("BE-P2-01 '@Emma' 单独输入触发 abstain", routeRequirement("@Emma", false).outcome === "abstain");
  check("BE-P2-01 '@Emma 记账' 仍触发澄清", clarifyQuestions("@Emma 记账").length === 1);

  // BE-P1-01 + BE-P1-02: clarifyAnswer 与 referenceFiles 送入 Emma
  let seenReq = "";
  const ctx = {
    deps: {
      provider: {
        draftPrd: async (req: string) => {
          seenReq = req;
          return {
            value: {
              version: 1, title: "预算表", summary: "s",
              entity: { name: "budget", label: "预算", fields: [{ name: "title", label: "标题", type: "text", required: true }] },
              features: ["a"], acceptance: ["b"],
            },
          };
        },
      },
      runs: {
        getState: async () => ({
          clarifyAnswer: "需要包含部门与审批状态字段",
          referenceFiles: [{ name: "fields.csv", ext: "csv", sizeBytes: 42, preview: "dept,approved\n研发,true" }],
        }),
        createArtifact: async () => ({ id: "art-1" }),
        appendMessage: async () => ({ id: "msg-1" }),
      },
    },
    settings: makeTestSettings("postgres://x", "/tmp"),
    setStatus: async () => undefined,
    step: async (_r: unknown, _k: string, _a: unknown, _kind: string, fn: () => Promise<unknown>) => fn(),
    emit: async () => undefined,
    noteUsage: () => undefined,
    progressSink: () => () => undefined,
    failRun: async () => undefined,
  };
  const prdOut = await producePrd(ctx as never, { id: "r1", projectId: "p1", requirement: "做预算表" } as RunDTO, null);
  check("BE-P1-01/02 producePrd 传入 clarifyAnswer 与 referenceFiles 预览",
    Boolean(prdOut && seenReq.includes("需要包含部门与审批状态字段") && seenReq.includes("fields.csv") && seenReq.includes("dept,approved")),
    seenReq);

  // BE-P1-03: repairStage 将首检 QA 失败证据传入 draftAppPage
  let seenRepairProblems = "";
  const repairCtx = {
    deps: {
      provider: {
        draftAppPage: async (_spec: Spec, _p: unknown, repair?: { problems: string }) => {
          seenRepairProblems = repair?.problems ?? "";
          return { value: { path: "web/index.html", content: "<html>订单管理</html>" } };
        },
      },
      runs: {
        listArtifacts: async () => [{
          id: "qa-1", runId: "r1", kind: "qa_report", version: 1, createdAt: "",
          content: { status: "fail", failCount: 1, unknownCount: 0, checks: [{ name: "smoke", verdict: "fail", evidence: "缺少标题" }] },
        }],
        createArtifact: async () => ({ id: "qa-2" }),
        appendMessage: async () => ({ id: "m2" }),
      },
      sandbox: {
        writeAppFiles: async () => "/tmp",
        restart: async () => ({ port: 19999, previewUrl: "http://127.0.0.1:1/", workdir: "/tmp" }),
      },
      qa: new DeterministicQaJudge(),
    },
    settings: makeTestSettings("postgres://x", "/tmp"),
    setStatus: async () => undefined,
    step: async (_r: unknown, _k: string, _a: unknown, _kind: string, fn: () => Promise<unknown>) => fn(),
    emit: async () => undefined,
    noteUsage: () => undefined,
    progressSink: () => () => undefined,
    failRun: async () => undefined,
  };
  await repairStage(repairCtx as never, { id: "r1", projectId: "p1" } as RunDTO, SAMPLE_SPEC);
  check("BE-P1-03 repairStage 将 QA 失败证据传入 draftAppPage",
    seenRepairProblems.includes("smoke: 缺少标题"), seenRepairProblems);
}

async function testReservedSqlAndPagination(db: ReturnType<typeof createPool>): Promise<void> {
  const appData = new AppDataRepo(db);
  const pid = "deadbeef";
  const cg = runCodegen(pid, SAMPLE_SPEC);
  await appData.applySchemaSql(cg.schemaSql);
  // 写 205 行到保留字表 "order" 及保留字列 "group"/"default"
  for (let i = 1; i <= 205; i++) {
    await appData.insertRow(pid, SAMPLE_SPEC.core.entity, { group: `组-${i}`, qty: i, default: i % 2 === 0 });
  }
  // coerce 拒绝 boolean/Array 作为 integer
  let boolRejected = false;
  try {
    await appData.insertRow(pid, SAMPLE_SPEC.core.entity, { group: "bad", qty: true });
  } catch (e) {
    boolRejected = e instanceof AppError && e.code === "VALIDATION_FAILED";
  }
  check("BE-P1-12 coerce 拒绝 boolean 传入 integer 字段", boolRejected);

  const page1 = await appData.listRowsPage(pid, SAMPLE_SPEC.core.entity);
  check("BE-P1-10 >200 行返回 total=205 且 truncated=true",
    page1.items.length === 200 && page1.total === 205 && page1.truncated === true,
    JSON.stringify({ len: page1.items.length, total: page1.total, truncated: page1.truncated }));
  const descPage = await appData.listRowsPage(pid, SAMPLE_SPEC.core.entity, { limit: 5, order: "desc" });
  check("BE-P1-10 支持 order=desc&limit=5 读回最新行",
    descPage.items.length === 5 && descPage.items[0]?.["group"] === "组-205");
  const single = await appData.getRow(pid, SAMPLE_SPEC.core.entity, Number(descPage.items[0]?.["id"]));
  check("BE-P1-10 getRow 单行查询返回 205 号记录", single?.["group"] === "组-205");

  // 用真实 205 行 PG 驱动的轻量 HTTP 服务验证 probeSmoke/probeContract/probeUi (单引号 name='...')
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://127.0.0.1");
    if (u.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html><style>a{color:#13524E}</style><h1>订单管理</h1><input name='group'><input name='qty'><input name='default'></html>");
      return;
    }
    if (u.pathname === "/api/items" && req.method === "GET") {
      const limit = u.searchParams.get("limit") ? Number(u.searchParams.get("limit")) : undefined;
      const order = u.searchParams.get("order") === "desc" ? "desc" : "asc";
      const data = await appData.listRowsPage(pid, SAMPLE_SPEC.core.entity, { limit, order });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data }));
      return;
    }
    if (u.pathname === "/api/items" && req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const ch of req) chunks.push(ch as Buffer);
      const item = await appData.insertRow(pid, SAMPLE_SPEC.core.entity, JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>);
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { item } }));
      return;
    }
    if (u.pathname.startsWith("/api/items/") && req.method === "DELETE") {
      const id = Number(u.pathname.slice("/api/items/".length));
      await appData.deleteRow(pid, SAMPLE_SPEC.core.entity, id);
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const port = (srv.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/`;
    const sm = await probeSmoke(SAMPLE_SPEC, base);
    const ct = await probeContract(SAMPLE_SPEC, base, sm.rowId);
    const ui = await probeUi(SAMPLE_SPEC, base);
    check("BE-P1-10 >200 行后 probeSmoke 仍通过", sm.check.verdict === "pass", sm.check.evidence);
    check("BE-P1-10 >200 行后 probeContract 仍通过", ct.verdict === "pass", ct.evidence);
    check("BE-P2-08 probeUi 兼容单引号 name='...'", ui.verdict === "pass", ui.evidence);
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
  }
}

async function testHttpBoundariesAndDiff(db: ReturnType<typeof createPool>, dbUrl: string): Promise<void> {
  const wd = await mkdtemp(path.join(tmpdir(), "atoms-http-reg-"));
  try {
    const settings = makeTestSettings(dbUrl, wd, { UPLOAD_MAX_FILE_BYTES: "1024" });
    const usersRepo = new UsersRepo(db);
    const sessionsRepo = new SessionsRepo(db);
    const projectsRepo = new ProjectsRepo(db);
    const runsRepo = new RunsRepo(db);
    const eventsRepo = new EventsRepo(db);
    const sandboxesRepo = new SandboxesRepo(db);
    const appDataRepo = new AppDataRepo(db);
    const filesRepo = new FilesRepo(db);
    const bus = new InProcEventBus();
    const auth = new AuthService(usersRepo, sessionsRepo, projectsRepo, settings);
    const projects = new ProjectsService(projectsRepo, settings);
    const fakeSandbox = {
      workdirFor: (id: string) => path.join(wd, id),
      writeAppFiles: async () => wd,
      start: async () => ({ port: 1, previewUrl: "http://127.0.0.1:1/", workdir: wd }),
      stop: async () => undefined,
      restart: async () => ({ port: 1, previewUrl: "http://127.0.0.1:1/", workdir: wd }),
      stopIfIdle: async () => false,
    };
    const runner = new RunnerService({
      settings, runs: runsRepo, events: eventsRepo, bus, appData: appDataRepo,
      provider: new DeterministicFakeProvider(), sandbox: fakeSandbox, qa: new DeterministicQaJudge(),
    });
    const publish = new PublishService({ appData: appDataRepo, events: eventsRepo, bus, sandbox: fakeSandbox, settings, ownSecrets: async () => [] });
    const preview = new PreviewService({ settings, sandboxesRepo, sandbox: fakeSandbox, appData: appDataRepo, runs: runsRepo });
    const app = createApp({
      settings, db, auth, projects, runs: runsRepo, events: eventsRepo, bus,
      appData: appDataRepo, files: filesRepo, sandboxesRepo, sandboxes: fakeSandbox, runner, publish, preview,
    });

    // BE-P1-11: 畸形 X-Forwarded-For 不触发 22P02 500
    const g = await app.request("/api/auth/guest", {
      method: "POST",
      headers: { "x-forwarded-for": "not-an-ip:12345" },
    });
    check("BE-P1-11 畸形 X-Forwarded-For 不触发 500 (返回 201)", g.status === 201, `status=${g.status}`);
    const cookie = (g.headers.get("set-cookie") ?? "").split(";")[0]!;
    const gJson = (await g.json()) as { data: { csrfToken: string } };
    const csrf = gJson.data.csrfToken;

    // UI-09: /api/me 携带 platform.engineLabel
    const me = await app.request("/api/me", { headers: { cookie } });
    const meBody = (await me.json()) as { data: { platform: { demoMode: boolean; engineLabel?: string } } };
    check("UI-09 /api/me 返回 platform.engineLabel",
      meBody.data.platform.demoMode === true && meBody.data.platform.engineLabel === "内置示例生成器",
      JSON.stringify(meBody.data.platform));

    // 建项目并测试非 UUID runId/approvalId 返回 404 (非 500)
    const pRes = await app.request("/api/projects", {
      method: "POST",
      headers: { cookie, "x-atoms-csrf": csrf, "content-type": "application/json" },
      body: JSON.stringify({ clientId: randomUUID(), name: "回归测试项目" }),
    });
    const pid = ((await pRes.json()) as { data: { project: { id: string } } }).data.project.id;
    const badRun = await app.request(`/api/projects/${pid}/runs/not-a-uuid`, { headers: { cookie } });
    check("BE-P1-11 非 UUID runId 返回 404 NOT_FOUND (非 500)", badRun.status === 404, `status=${badRun.status}`);

    // UPLOAD_MAX_FILE_BYTES (1024B) 边界拦截
    const fd = new FormData();
    fd.append("file", new File(["x".repeat(2048)], "oversize.txt", { type: "text/plain" }));
    const upRes = await app.request(`/api/projects/${pid}/files`, {
      method: "POST",
      headers: { cookie, "x-atoms-csrf": csrf },
      body: fd,
    });
    check("UPLOAD_MAX_FILE_BYTES 超限文件返回 422 VALIDATION_FAILED", upRes.status === 422, `status=${upRes.status}`);

    // BE-P1-04 + B24 publishDiff: 同 run 两份 spec 时 .at(-1) 生效 & publishDiff 正确算出字段变化
    const r1 = await runsRepo.create({ projectId: pid, kind: "create", requirement: "v1", clientId: randomUUID(), budgetCny: 10 });
    await runsRepo.setStatus(r1.id, "succeeded");
    const r2 = await runsRepo.create({ projectId: pid, kind: "iterate", requirement: "v2", clientId: randomUUID(), budgetCny: 10 });
    await runsRepo.setStatus(r2.id, "succeeded");
    const specV1: Spec = structuredClone(SAMPLE_SPEC);
    const specV2Bad: Spec = structuredClone(SAMPLE_SPEC);
    specV2Bad.core.entity.fields = [{ name: "group", label: "分组", type: "text", required: true }]; // 模拟被驳回的删字段版
    const specV2Clean: Spec = structuredClone(SAMPLE_SPEC);
    specV2Clean.core.appName = "订单管理 Pro";
    specV2Clean.core.entity.fields = [
      ...SAMPLE_SPEC.core.entity.fields,
      { name: "note", label: "备注", type: "text", required: false },
    ];
    await runsRepo.createArtifact({ projectId: pid, runId: r1.id, kind: "spec", content: specV1 });
    await runsRepo.createArtifact({ projectId: pid, runId: r2.id, kind: "spec", content: specV2Bad });
    await runsRepo.createArtifact({ projectId: pid, runId: r2.id, kind: "spec", content: specV2Clean });
    const v1: VersionDTO = { no: 1, summary: "第一版", branch: "main", testResult: { status: "pass" }, previewUrl: null, commitSha: "aaa", runId: r1.id, anchorMessageId: null, createdAt: "" };
    const v2: VersionDTO = { no: 2, summary: "第二版", branch: "main", testResult: { status: "pass" }, previewUrl: null, commitSha: "bbb", runId: r2.id, anchorMessageId: null, createdAt: "" };
    const diff = await computePublishDiff(runsRepo, 1, [v1, v2], v2);
    check("B24/BE-P1-04 publishDiff 取 .at(-1) 剔除版 spec 并准确算出新增字段与应用名变化",
      Boolean(diff && diff.fromVersionNo === 1 && diff.toVersionNo === 2
        && diff.addedFields.some((f) => f.name === "note")
        && diff.removedFields.length === 0
        && diff.appNameChanged === true && diff.pageChanged === true),
      JSON.stringify(diff));

    // Live HTTP 503 DB_UNAVAILABLE
    const brokenApp = createApp({
      settings, db, auth, runs: runsRepo, events: eventsRepo, bus,
      appData: appDataRepo, files: filesRepo, sandboxesRepo, sandboxes: fakeSandbox, runner, publish, preview,
      projects: {
        list: async () => {
          const err = new Error("connection terminated unexpectedly") as Error & { code?: string };
          err.code = "08006";
          throw err;
        },
      } as never,
    });
    const dbDown = await brokenApp.request("/api/projects", { headers: { cookie } });
    const dbDownBody = (await dbDown.json()) as { error?: { code?: string } };
    check("Live HTTP 503 DB_UNAVAILABLE 契约成立",
      dbDown.status === 503 && dbDownBody.error?.code === "DB_UNAVAILABLE",
      `status=${dbDown.status} body=${JSON.stringify(dbDownBody)}`);
  } finally {
    await rm(wd, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const PG_PORT = 55453;
  const cluster = await startPg({
    port: PG_PORT,
    dataDir: scratchPath("atoms-pgdata-wave2"),
    logFile: tmpLog("atoms-pg-wave2.log"),
  });
  let db: ReturnType<typeof createPool> | null = null;
  try {
    const admin = new pg.Client({ connectionString: cluster.adminUrl });
    await admin.connect();
    try {
      await admin.query("create database atoms_wave2");
    } finally {
      await admin.end().catch(() => undefined);
    }
    const dbUrl = cluster.urlFor("atoms_wave2");
    db = createPool(dbUrl);
    await runMigrations(db);
    await testExfatAndGitImmunity(db);
    await testPipelineAgentIntelligence();
    await testReservedSqlAndPagination(db);
    await testHttpBoundariesAndDiff(db, dbUrl);
  } finally {
    await db?.end().catch(() => undefined);
    await cluster.stop().catch(() => undefined);
  }
  console.log(failures === 0 ? "\nWAVE2 REGRESSIONS ALL GREEN" : `\nWAVE2 REGRESSIONS FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
