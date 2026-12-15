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
import { pathToFileURL } from "node:url";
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
import { REPO_ROOT, scratchPath, startPg, tmpLog } from "./pg-env.js";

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

function createReservedItemsStub(appData: AppDataRepo, pid: string) {
  return createServer(async (req, res) => {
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
}

async function testReservedSqlAndPagination(db: ReturnType<typeof createPool>): Promise<void> {
  const appData = new AppDataRepo(db);
  const pid = "deadbeef";
  const cg = runCodegen(pid, SAMPLE_SPEC);
  await appData.applySchemaSql(cg.schemaSql);
  for (let i = 1; i <= 205; i++) {
    await appData.insertRow(pid, SAMPLE_SPEC.core.entity, { group: `组-${i}`, qty: i, default: i % 2 === 0 });
  }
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

  const srv = createReservedItemsStub(appData, pid);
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

function buildWave2HttpHarness(db: ReturnType<typeof createPool>, dbUrl: string, wd: string) {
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
  const deps = {
    settings, db, auth, projects, runs: runsRepo, events: eventsRepo, bus,
    appData: appDataRepo, files: filesRepo, sandboxesRepo, sandboxes: fakeSandbox, runner, publish, preview,
  };
  const app = createApp(deps);
  const brokenApp = createApp({
    ...deps,
    projects: {
      list: async () => {
        const err = new Error("connection terminated unexpectedly") as Error & { code?: string };
        err.code = "08006";
        throw err;
      },
    } as never,
  });
  return { app, brokenApp, runsRepo, appDataRepo };
}

async function verifyVersionFilesEndpoint(
  app: ReturnType<typeof createApp>,
  appDataRepo: AppDataRepo,
  cookie: string,
  pid: string,
  wd: string,
): Promise<void> {
  const projDir = path.join(wd, pid);
  const appDir = path.join(projDir, "app");
  await mkdir(path.join(appDir, "db"), { recursive: true });
  await mkdir(path.join(appDir, "web"), { recursive: true });
  const writeSnapshot = async (tag: string) => {
    await writeFile(path.join(appDir, "app.json"), JSON.stringify({ name: `v-${tag}` }));
    await writeFile(path.join(appDir, "db", "schema.sql"), `create table items_${tag} (id serial primary key);`);
    await writeFile(path.join(appDir, "web", "api.d.ts"), `export interface Item { id: number; tag: "${tag}"; }\n`);
    await writeFile(path.join(appDir, "web", "index.html"), `<!doctype html><html><body>${tag}</body></html>`);
    await writeFile(path.join(appDir, "server.mjs"), `export const version = "${tag}";\n`);
    return gitCommitAll(projDir, `commit ${tag}`);
  };
  const sha1 = await writeSnapshot("one");
  await appDataRepo.createVersion({
    projectId: pid, commitSha: sha1, migrationNo: 1, runId: null,
    summary: "第一版", branch: "main", testResult: { status: "pass" }, previewUrl: null,
  });
  const sha2 = await writeSnapshot("two");
  await appDataRepo.createVersion({
    projectId: pid, commitSha: sha2, migrationNo: 2, runId: null,
    summary: "第二版", branch: "main", testResult: { status: "pass" }, previewUrl: null,
  });

  const requiredPaths = ["app.json", "db/schema.sql", "web/api.d.ts", "web/index.html", "server.mjs"];
  const r2 = await app.request(`/api/projects/${pid}/versions/2/files`, { headers: { cookie } });
  const b2 = (await r2.json()) as { data?: { versionNo?: number; files?: { path: string; content: string }[] } };
  const paths2 = (b2.data?.files ?? []).map((f) => f.path);
  const html2 = b2.data?.files?.find((f) => f.path === "web/index.html")?.content ?? "";
  check("Wave2 GET /versions/2/files 返回当前版全部核心源码文件",
    r2.status === 200 && b2.data?.versionNo === 2 && requiredPaths.every((p) => paths2.includes(p)) && html2.includes("two"),
    JSON.stringify({ status: r2.status, paths2 }));

  const r1 = await app.request(`/api/projects/${pid}/versions/1/files`, { headers: { cookie } });
  const b1 = (await r1.json()) as { data?: { versionNo?: number; files?: { path: string; content: string }[] } };
  const paths1 = (b1.data?.files ?? []).map((f) => f.path);
  const html1 = b1.data?.files?.find((f) => f.path === "web/index.html")?.content ?? "";
  check("Wave2 GET /versions/1/files 返回历史版源码快照且内容隔离",
    r1.status === 200 && b1.data?.versionNo === 1 && requiredPaths.every((p) => paths1.includes(p)) && html1.includes("one"),
    JSON.stringify({ status: r1.status, paths1 }));

  const r404 = await app.request(`/api/projects/${pid}/versions/999/files`, { headers: { cookie } });
  check("Wave2 GET /versions/999/files 对未知版本号返回 404", r404.status === 404, `status=${r404.status}`);
}

async function testHermiteDynamicsAndSynthesis(): Promise<void> {
  const provider = new DeterministicFakeProvider();
  const prd = (await provider.draftPrd("做一个客户线索跟进系统，记录客户姓名、预算金额、签约日期和是否重点跟进")).value as Prd;
  const spec = (await provider.draftSpec(prd)).value as unknown as Spec;
  const html = (await provider.draftAppPage(spec)).value.content;
  check("Wave2 语义合成+生成页契约 (#kpiStrip/#toolbar/搜索/CSV/内联布尔)",
    prd.entity.name === "lead" && prd.entity.fields.length >= 5
      && html.includes('id="kpiStrip"') && html.includes('id="toolbar"')
      && html.includes('id="searchInput"') && html.includes('id="exportCsvBtn"') && html.includes("badge-toggle"));

  const modUrl = pathToFileURL(path.join(REPO_ROOT, "apps", "web", "src", "lib", "useTweenedNumber.ts")).href;
  const { createHermite1D } = (await import(modUrl)) as {
    createHermite1D: (initial: number, durationMs?: number) => {
      get(nowMs?: number): number;
      vel(nowMs?: number): number;
      set(next: number, nowMs?: number): void;
      snap(next: number, nowMs?: number): void;
      settled(nowMs?: number): boolean;
    };
  };
  const h = createHermite1D(0, 200);
  h.set(100, 1000);
  let noOvershoot = true;
  for (let t = 1000; t <= 1200; t += 10) {
    const v = h.get(t);
    if (v < -1e-6 || v > 100 + 1e-6) noOvershoot = false;
  }
  const midPos = h.get(1080);
  const midVel = h.vel(1080);
  h.set(200, 1080);
  const posAfter = h.get(1080);
  const velAfter = h.vel(1080);
  const c0Ok = Math.abs(posAfter - midPos) < 1e-6;
  const c1Ok = Math.abs(velAfter - midVel) < 1e-4;
  const settleOk = h.settled(1280) && h.get(1280) === 200 && h.vel(1280) === 0;
  check("Wave2 createHermite1D 中途重定目标 C0/C1 连续、零过冲、精确落定",
    noOvershoot && c0Ok && c1Ok && settleOk,
    `noOvershoot=${noOvershoot} c0=${c0Ok} c1=${c1Ok} settle=${settleOk}`);
}

async function verifyWave2PublishDiff(runsRepo: RunsRepo, pid: string): Promise<void> {
  const r1 = await runsRepo.create({ projectId: pid, kind: "create", requirement: "v1", clientId: randomUUID(), budgetCny: 10 });
  await runsRepo.setStatus(r1.id, "succeeded");
  const r2 = await runsRepo.create({ projectId: pid, kind: "iterate", requirement: "v2", clientId: randomUUID(), budgetCny: 10 });
  await runsRepo.setStatus(r2.id, "succeeded");
  const specV1: Spec = structuredClone(SAMPLE_SPEC);
  const specV2Bad: Spec = structuredClone(SAMPLE_SPEC);
  specV2Bad.core.entity.fields = [{ name: "group", label: "分组", type: "text", required: true }];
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
}

async function testHttpBoundariesAndDiff(db: ReturnType<typeof createPool>, dbUrl: string): Promise<void> {
  const wd = await mkdtemp(path.join(tmpdir(), "atoms-http-reg-"));
  try {
    const { app, brokenApp, runsRepo, appDataRepo } = buildWave2HttpHarness(db, dbUrl, wd);
    const g = await app.request("/api/auth/guest", {
      method: "POST",
      headers: { "x-forwarded-for": "not-an-ip:12345" },
    });
    check("BE-P1-11 畸形 X-Forwarded-For 不触发 500 (返回 201)", g.status === 201, `status=${g.status}`);
    const cookie = (g.headers.get("set-cookie") ?? "").split(";")[0]!;
    const gJson = (await g.json()) as { data: { csrfToken: string } };
    const csrf = gJson.data.csrfToken;

    const me = await app.request("/api/me", { headers: { cookie } });
    const meBody = (await me.json()) as { data: { platform: { demoMode: boolean; engineLabel?: string } } };
    check("UI-09 /api/me 返回 platform.engineLabel",
      meBody.data.platform.demoMode === true && meBody.data.platform.engineLabel === "内置示例生成器",
      JSON.stringify(meBody.data.platform));

    const pRes = await app.request("/api/projects", {
      method: "POST",
      headers: { cookie, "x-atoms-csrf": csrf, "content-type": "application/json" },
      body: JSON.stringify({ clientId: randomUUID(), name: "回归测试项目" }),
    });
    const pid = ((await pRes.json()) as { data: { project: { id: string } } }).data.project.id;
    const badRun = await app.request(`/api/projects/${pid}/runs/not-a-uuid`, { headers: { cookie } });
    check("BE-P1-11 非 UUID runId 返回 404 NOT_FOUND (非 500)", badRun.status === 404, `status=${badRun.status}`);

    const fd = new FormData();
    fd.append("file", new File(["x".repeat(2048)], "oversize.txt", { type: "text/plain" }));
    const upRes = await app.request(`/api/projects/${pid}/files`, {
      method: "POST",
      headers: { cookie, "x-atoms-csrf": csrf },
      body: fd,
    });
    check("UPLOAD_MAX_FILE_BYTES 超限文件返回 422 VALIDATION_FAILED", upRes.status === 422, `status=${upRes.status}`);

    await verifyWave2PublishDiff(runsRepo, pid);
    await verifyVersionFilesEndpoint(app, appDataRepo, cookie, pid, wd);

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
    await testHermiteDynamicsAndSynthesis();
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
