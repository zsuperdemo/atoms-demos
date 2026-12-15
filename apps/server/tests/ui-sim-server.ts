/**
 * UI 仿真面测试引导 (ui-fullchain2 SIM1/SIM2 专用): 与 src/index.ts 同一
 * 组合根装配, 唯一差异是 LLM 供应商经 UI_SIM_PROVIDER 环境变量注入
 * runner.gaps 同款页面替身 —
 *   flaky  : 首检必坏 (首页不含应用名), 修复重生成后变好 → repairing 成功路
 *   broken : 每次生成都坏 → repairing 后复检仍 fail 的终局路
 * 其余装配 (HTTP 应用/沙箱/QA/事件) 与生产入口逐项一致, 浏览器经真实
 * 页面全程驱动; 本文件只服务测试, 不进生产构建与 test:all 清单。
 */
import { serve } from "@hono/node-server";
import { loadSettings } from "../src/config/settings.js";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import { UsersRepo } from "../src/db/repositories/users.repo.js";
import { SessionsRepo } from "../src/db/repositories/sessions.repo.js";
import { ProjectsRepo } from "../src/db/repositories/projects.repo.js";
import { RunsRepo } from "../src/db/repositories/runs.repo.js";
import { EventsRepo } from "../src/db/repositories/events.repo.js";
import { SandboxesRepo } from "../src/db/repositories/sandboxes.repo.js";
import { PreviewService } from "../src/services/preview.service.js";
import { AppDataRepo } from "../src/db/repositories/appdata.repo.js";
import { FilesRepo } from "../src/db/repositories/files.repo.js";
import { InProcEventBus } from "../src/events/bus.js";
import { DeterministicFakeProvider } from "../src/agents/fake.provider.js";
import type { LLMProviderPort } from "../src/agents/ports.js";
import { SubprocessSandboxDriver } from "../src/sandbox/sandbox.service.js";
import { RunnerService } from "../src/services/runner.service.js";
import { PublishService } from "../src/services/publish.service.js";
import { DeterministicQaJudge } from "../src/agents/qa.js";
import { AuthService } from "../src/services/auth.service.js";
import { ProjectsService } from "../src/services/projects.service.js";
import { createApp } from "../src/http/app.js";
import { logInfo } from "../src/lib/log.js";
import type { Spec } from "@atoms/shared";

/** 首检必坏、修复重生成后变好的页面替身 (与 runner.gaps FlakyPageProvider 同款) */
class FlakyPageProvider extends DeterministicFakeProvider {
  private calls = 0;
  override async draftAppPage(spec: Spec) {
    this.calls += 1;
    const d = await super.draftAppPage(spec);
    if (this.calls > 1) return d;
    return { value: { path: d.value.path, content: d.value.content.split(spec.core.appName).join("未命名应用") } };
  }
}

/** 每次生成都坏的页面替身 (与 runner.gaps AlwaysBrokenPageProvider 同款) */
class AlwaysBrokenPageProvider extends DeterministicFakeProvider {
  override async draftAppPage(spec: Spec) {
    const d = await super.draftAppPage(spec);
    return { value: { path: d.value.path, content: d.value.content.split(spec.core.appName).join("未命名应用") } };
  }
}

function simProvider(): LLMProviderPort {
  const kind = process.env["UI_SIM_PROVIDER"] ?? "flaky";
  if (kind === "flaky") return new FlakyPageProvider();
  if (kind === "broken") return new AlwaysBrokenPageProvider();
  throw new Error(`UI_SIM_PROVIDER 未知: ${kind} (可选 flaky/broken)`);
}

const settings = loadSettings();
const db = createPool(settings.db.url);
await runMigrations(db);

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
  provider: simProvider(),
  sandbox: sandboxDriver,
  qa: new DeterministicQaJudge(),
});
runner.startSweeper();

const publish = new PublishService({
  appData: appDataRepo, events: eventsRepo, bus, sandbox: sandboxDriver,
  settings, ownSecrets: async () => [],
});

const preview = new PreviewService({
  settings, sandboxesRepo, sandbox: sandboxDriver, appData: appDataRepo, runs: runsRepo,
});

const app = createApp({
  settings, db, auth, projects,
  runs: runsRepo, events: eventsRepo, bus, appData: appDataRepo, files: filesRepo,
  sandboxesRepo, sandboxes: sandboxDriver, runner, publish, preview,
});

const server = serve({ fetch: app.fetch, hostname: settings.server.host, port: settings.server.port }, (info) => {
  logInfo("server", `ui-sim listening on http://${info.address}:${info.port} provider=${process.env["UI_SIM_PROVIDER"] ?? "flaky"}`);
});

let shuttingDown = false;
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    runner.stopSweeper();
    void (async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await sandboxDriver.shutdown().catch(() => undefined);
      await db.end().catch(() => undefined);
    })().finally(() => process.exit(0));
  });
}
