// 组合根 (v4 定案 4.2): 全进程唯一装配点。
// 模块一律构造注入接口, 禁止模块内 new 协作者、禁止业务代码直读 process.env。
import { serve } from "@hono/node-server";
import { loadSettings } from "./config/settings.js";
import { createPool } from "./db/pool.js";
import { UsersRepo } from "./db/repositories/users.repo.js";
import { SessionsRepo } from "./db/repositories/sessions.repo.js";
import { ProjectsRepo } from "./db/repositories/projects.repo.js";
import { RunsRepo } from "./db/repositories/runs.repo.js";
import { EventsRepo } from "./db/repositories/events.repo.js";
import { SandboxesRepo } from "./db/repositories/sandboxes.repo.js";
import { AppDataRepo } from "./db/repositories/appdata.repo.js";
import { FilesRepo } from "./db/repositories/files.repo.js";
import { InProcEventBus } from "./events/bus.js";
import { createProvider } from "./agents/providers.js";
import { SubprocessSandboxDriver } from "./sandbox/sandbox.service.js";
import { RunnerService } from "./services/runner.service.js";
import { PublishService } from "./services/publish.service.js";
import { PreviewService } from "./services/preview.service.js";
import { DeterministicQaJudge } from "./agents/qa.js";
import { AuthService } from "./services/auth.service.js";
import { ProjectsService } from "./services/projects.service.js";
import { createApp } from "./http/app.js";
import { logError, logInfo } from "./lib/log.js";
import { appTokenFor } from "./lib/app-token.js";
import { decryptSecret } from "./lib/crypto.js";

const settings = loadSettings();
for (const w of settings.llm.priceWarnings) {
  logError("settings", w, new Error("price-missing"));
}
const db = createPool(settings.db.url);

const usersRepo = new UsersRepo(db);
const sessionsRepo = new SessionsRepo(db);
const projectsRepo = new ProjectsRepo(db);

const auth = new AuthService(usersRepo, sessionsRepo, projectsRepo, settings);
const projects = new ProjectsService(projectsRepo, settings);

const runsRepo = new RunsRepo(db);
const eventsRepo = new EventsRepo(db);
const sandboxesRepo = new SandboxesRepo(db);
const appDataRepo = new AppDataRepo(db);
const filesRepo = new FilesRepo(db);
const bus = new InProcEventBus();
const sandboxDriver = new SubprocessSandboxDriver(settings, sandboxesRepo);
const runner = new RunnerService({
  settings,
  runs: runsRepo,
  events: eventsRepo,
  bus,
  appData: appDataRepo,
  provider: createProvider(settings),
  sandbox: sandboxDriver,
  qa: new DeterministicQaJudge(),
});
// 启动回收先于开始接请求 (BE-P2-04 / 审查 F1-13): 上一进程遗留的执行态 run
// 收口后再对外服务, 避免启动瞬间命中假 RUN_ACTIVE; 停泊态 run 不动。
await runner.recoverInterrupted().then((n) => {
  if (n > 0) logInfo("server", `recovered ${n} interrupted run(s) as failed`);
}).catch((e) => {
  logError("server", "recoverInterrupted failed", e);
});
runner.startSweeper();

const publish = new PublishService({
  appData: appDataRepo, events: eventsRepo, bus, sandbox: sandboxDriver,
  settings,
  // E-06 自有凭据供给: 应用令牌按项目派生; 数据库口令密文解密后只在
  // 扫描内存比对中短暂持有, 不落库不进日志 (decryptSecret 与
  // encryptSecret 同在 lib/crypto 单点)。
  ownSecrets: async (projectId) => {
    const out = [{ label: "应用令牌", value: appTokenFor(settings.storage.masterKey, projectId) }];
    const enc = await projectsRepo.getDbPasswordEnc(projectId);
    if (enc) {
      out.push({ label: "数据库口令", value: decryptSecret(settings.storage.masterKey, enc) });
    }
    return out;
  },
});

const preview = new PreviewService({
  settings, sandboxesRepo, sandbox: sandboxDriver, appData: appDataRepo, runs: runsRepo,
});
// 沙箱账本启动对账先于开始接请求: 上一代登记的在线沙箱已不在, 不改记则
// 预览请求会先打一次必然被拒的端口才转入唤醒。
await preview.reconcileOnBoot().then((n) => {
  if (n > 0) logInfo("server", `marked ${n} stale sandbox(es) as stopped`);
}).catch((e) => {
  logError("server", "sandbox ledger reconcile failed", e);
});
preview.startIdleSweeper();

const app = createApp({
  settings, db, auth, projects,
  runs: runsRepo, events: eventsRepo, bus, appData: appDataRepo, files: filesRepo,
  sandboxesRepo, sandboxes: sandboxDriver, runner, publish, preview,
});

const server = serve({ fetch: app.fetch, hostname: settings.server.host, port: settings.server.port }, (info) => {
  logInfo("server", `listening on http://${info.address}:${info.port}`);
});

// 优雅关停 (BE-P2-04 / 审查 F3-1): 停清扫器 -> 停接新连接 -> 杀沙箱子进程 -> 排空 PG 连接池。
let shuttingDown = false;
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceTimer = setTimeout(() => process.exit(0), 5_000);
    forceTimer.unref?.();
    runner.stopSweeper();
    preview.stopIdleSweeper();
    void (async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await sandboxDriver.shutdown().catch(() => undefined);
      await db.end().catch(() => undefined);
    })().finally(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
  });
}
