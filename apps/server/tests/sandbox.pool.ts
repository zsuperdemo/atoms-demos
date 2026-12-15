/**
 * B3 沙箱常驻池专项: 驱动级实证 (真实 PG 账本 + 平台数据 API 桩)。
 * 钉住三件事: ①stop 后池进程不死、解绑态可观测; ②下一项目复用同一
 * 进程 (pid 相同) 且页面与数据零串扰; ③池关闭 (size=0) 时回到逐次
 * 冷启语义; ④池控制面无 secret 拒绝 (fail-closed)。
 */
import { createServer } from "node:http";
import { rm } from "node:fs/promises";
import path from "node:path";
import { createPool, type Db } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import { SandboxesRepo } from "../src/db/repositories/sandboxes.repo.js";
import { loadSettings } from "../src/config/settings.js";
import { SubprocessSandboxDriver } from "../src/sandbox/sandbox.service.js";
import { listCommandLines, scratchPath, startPg, tmpLog } from "./pg-env.js";

const PG_PORT = 55443;
const DATA_DIR = scratchPath("pgdata-sandbox-pool");
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/postgres`;
const PROJECTS_DIR = scratchPath("projects-sandbox-pool");

let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};

// 平台内部数据 API 桩: 按 x-app-token 分项目的内存存储 (与生产同形状:
// 数据由平台按 token 隔离托管, 运行时只做代理)。
const store = new Map<string, { id: string; name: string }[]>();
const stub = createServer((req, res) => {
  const token = req.headers["x-app-token"] as string;
  const items = store.get(token) ?? [];
  store.set(token, items);
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
    if (req.method === "POST") {
      const item = { id: `id-${items.length + 1}`, name: String(body.name ?? "") };
      items.push(item);
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: item }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: { items } }));
  });
});

const pageHtml = (name: string) => [{ path: "web/index.html", content: `<html><title>${name}</title><h1>${name}</h1></html>` }];

function mkPoolSettings(poolSize: string, dir: string, portStart: string) {
  return loadSettings({
    DATABASE_URL: DB_URL,
    MASTER_KEY: Buffer.alloc(32).toString("base64"),
    PROJECTS_DIR: dir,
    SANDBOX_PORT_START: portStart,
    SANDBOX_PORT_END: String(Number(portStart) + 9),
    SANDBOX_POOL_SIZE: poolSize,
    PATH: process.env["PATH"] ?? "",
  });
}

async function seedPoolProjects(pool: Db): Promise<void> {
  await runMigrations(pool);
  const u = await pool.query<{ id: string }>("insert into users (name) values ('pool-test') returning id");
  const owner = u.rows[0]!.id;
  for (const pid of ["proja001", "projb001", "projc001", "projd001"]) {
    await pool.query(
      `insert into projects (id, owner_id, name, client_id, db_role, db_password_enc)
       values ($1, $2, $3, gen_random_uuid(), $4, '\\x00')`,
      [pid, owner, pid, `app_${pid}`],
    );
  }
}

async function testPooledReuse(driver: SubprocessSandboxDriver, sandboxes: SandboxesRepo, platformUrl: string): Promise<void> {
  await driver.writeAppFiles("proja001", pageHtml("AlphaApp"));
  await driver.writeAppFiles("projb001", pageHtml("BetaApp"));
  const t0 = Date.now();
  const a1 = await driver.start("proja001", { appToken: "tok-a", platformInternalUrl: platformUrl });
  console.log(`  INFO 首次 start (含池预热等待) ${Date.now() - t0}ms`);
  const pidA = (await sandboxes.get("proja001"))!.pid!;
  check("A 预览首页是 A 的页面", (await (await fetch(`${a1.previewUrl}`)).text()).includes("AlphaApp"));
  const post = await fetch(`${a1.previewUrl}api/items`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "a-item" }),
  });
  check("A 经预览写入数据 201", post.status === 201, String(post.status));
  const aItems = await (await fetch(`${a1.previewUrl}api/items`)).json() as { data: { items: { name: string }[] } };
  check("A 读回自己的数据", aItems.data.items.some((i) => i.name === "a-item"));

  await driver.stop("proja001");
  check("stop 后账本状态 stopped", (await sandboxes.get("proja001"))!.status === "stopped");
  check("stop 后池进程未被杀死 (回池待复用)", alive(pidA));
  const hz = await (await fetch(`http://127.0.0.1:${a1.port}/healthz`)).json() as { bound: boolean };
  check("回池进程处于未绑定态", hz.bound === false);
  const noSecret = await fetch(`http://127.0.0.1:${a1.port}/__bind`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: "evil" }),
  });
  check("池控制面无 secret 绑定被拒 403", noSecret.status === 403, String(noSecret.status));
  const unboundApi = await fetch(`http://127.0.0.1:${a1.port}/api/items`);
  check("未绑定态数据面拒绝 503", unboundApi.status === 503, String(unboundApi.status));

  const t1 = Date.now();
  const b1 = await driver.start("projb001", { appToken: "tok-b", platformInternalUrl: platformUrl });
  console.log(`  INFO 复用 start ${Date.now() - t1}ms`);
  const pidB = (await sandboxes.get("projb001"))!.pid!;
  check("B 复用同一池进程 (pid 相同)", pidB === pidA, `${pidA} vs ${pidB}`);
  const bHtml = await (await fetch(`${b1.previewUrl}`)).text();
  check("B 首页是 B 的页面且无 A 残留", bHtml.includes("BetaApp") && !bHtml.includes("AlphaApp"));
  const bItems = await (await fetch(`${b1.previewUrl}api/items`)).json() as { data: { items: { name: string }[] } };
  check("B 数据面为空 (A 数据不串扰)", bItems.data.items.length === 0, JSON.stringify(bItems.data.items));
  await driver.stop("projb001");

  const a2 = await driver.start("proja001", { appToken: "tok-a", platformInternalUrl: platformUrl });
  const aItems2 = await (await fetch(`${a2.previewUrl}api/items`)).json() as { data: { items: { name: string }[] } };
  check("A 再次启动后数据仍在 (平台侧按 token 托管)", aItems2.data.items.some((i) => i.name === "a-item"));
  await driver.stop("proja001");
}

async function testColdStartAndPortYield(
  cold: SubprocessSandboxDriver, sandboxes: SandboxesRepo, platformUrl: string,
): Promise<{ appToken: string; platformInternalUrl: string }> {
  await cold.writeAppFiles("projc001", pageHtml("ColdApp"));
  await cold.start("projc001", { appToken: "tok-c", platformInternalUrl: platformUrl });
  const pidC1 = (await sandboxes.get("projc001"))!.pid!;
  await cold.stop("projc001");
  await sleep(300);
  check("池关闭时 stop 真杀进程", !alive(pidC1));
  await cold.start("projc001", { appToken: "tok-c", platformInternalUrl: platformUrl });
  const pidC2 = (await sandboxes.get("projc001"))!.pid!;
  check("池关闭时重启换新进程 (冷启)", pidC2 !== pidC1, `${pidC1} vs ${pidC2}`);
  await cold.stop("projc001");

  const cRow = (await sandboxes.get("projc001"))!;
  check("停止后的行留着端口作复用线索", cRow.status === "stopped" && cRow.port !== null, JSON.stringify(cRow));
  await cold.writeAppFiles("projd001", pageHtml("DeltaApp"));
  const optsD = { appToken: "tok-d", platformInternalUrl: platformUrl };
  let dStart: { port: number } | null = null;
  let dErr = "";
  try {
    dStart = await cold.start("projd001", optsD);
  } catch (e) {
    dErr = e instanceof Error ? e.message : String(e);
  }
  check("另一项目分到已停止项目留下的端口: 启动成功, 不撞唯一键",
    dStart !== null && dStart.port === cRow.port, dErr || `${dStart?.port} vs ${cRow.port}`);
  const cAfter = (await sandboxes.get("projc001"))!;
  check("让位后旧行端口清空、状态仍为 stopped", cAfter.port === null && cAfter.status === "stopped", JSON.stringify(cAfter));
  return optsD;
}

async function testIdleReapAndReconcile(
  cold: SubprocessSandboxDriver,
  sandboxes: SandboxesRepo,
  pool: Db,
  optsD: { appToken: string; platformInternalUrl: string },
): Promise<void> {
  const age = () => pool.query("update sandboxes set last_active_at = now() - interval '2 hours' where project_id = 'projd001'");
  const statusD = async () => (await sandboxes.get("projd001"))!.status;
  const healthyD = async () => {
    const row = (await sandboxes.get("projd001"))!;
    if (row.status !== "ready" || !row.port) return false;
    return fetch(`http://127.0.0.1:${row.port}/healthz`).then((r) => r.ok).catch(() => false);
  };
  check("刚启动的沙箱不算闲置, 不回收",
    (await cold.stopIfIdle("projd001", 60_000)) === false && (await statusD()) === "ready");
  await age();
  check("超时未访问的在线沙箱进入闲置清单", (await sandboxes.listIdle(60_000)).includes("projd001"));
  await sandboxes.touch("projd001");
  check("访问记账后退出闲置清单", !(await sandboxes.listIdle(60_000)).includes("projd001"));
  await age();
  const [reapedFirst] = await Promise.all([cold.stopIfIdle("projd001", 60_000), cold.restart("projd001", optsD)]);
  check("回收先到、重启后到: 回收生效, 重启把它拉回在线", reapedFirst === true && await healthyD());
  await age();
  const [, reapedSecond] = await Promise.all([cold.restart("projd001", optsD), cold.stopIfIdle("projd001", 60_000)]);
  check("重启先到、回收后到: 锁内复核已不闲置, 不误杀新进程", reapedSecond === false && await healthyD());
  await age();
  const pidD = (await sandboxes.get("projd001"))!.pid!;
  check("闲置沙箱被回收: 进程退出、账本改记 stopped",
    (await cold.stopIfIdle("projd001", 60_000)) === true && (await statusD()) === "stopped");
  await sleep(300);
  check("被回收的冷启进程确已退出", !alive(pidD));

  const dAgain = await cold.start("projd001", optsD);
  check("对账前在线行计入端口占用", (await sandboxes.usedPorts()).has(dAgain.port));
  const marked = await sandboxes.markAllStopped();
  check("启动对账改记在线行并返回行数", marked === 1 && (await statusD()) === "stopped", String(marked));
  check("对账后不再计作端口占用", !(await sandboxes.usedPorts()).has(dAgain.port));
  check("再对一次无行可改 (幂等)", (await sandboxes.markAllStopped()) === 0);
  await cold.stop("projd001");
}

async function cleanupPoolProcesses(): Promise<void> {
  try {
    const poolRuntime = path.join(PROJECTS_DIR, ".pool", "server.mjs");
    for (const { pid, cmd } of await listCommandLines()) {
      if (cmd.includes(poolRuntime) || cmd.includes(`${PROJECTS_DIR}-cold`)) {
        try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
      }
    }
  } catch { /* cleanup best effort */ }
}

async function main(): Promise<void> {
  await rm(PROJECTS_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const cluster = await startPg({ port: PG_PORT, dataDir: DATA_DIR, logFile: tmpLog("pg-sandbox-pool.log") });
  const stubPort = await new Promise<number>((resolve) => {
    stub.listen(0, "127.0.0.1", () => resolve((stub.address() as { port: number }).port));
  });
  const platformUrl = `http://127.0.0.1:${stubPort}`;
  const pool: Db = createPool(DB_URL);
  try {
    await seedPoolProjects(pool);
    const sandboxes = new SandboxesRepo(pool);
    const driver = new SubprocessSandboxDriver(mkPoolSettings("1", PROJECTS_DIR, "19500"), sandboxes);
    await testPooledReuse(driver, sandboxes, platformUrl);
    const cold = new SubprocessSandboxDriver(mkPoolSettings("0", `${PROJECTS_DIR}-cold`, "19520"), sandboxes);
    const optsD = await testColdStartAndPortYield(cold, sandboxes, platformUrl);
    await testIdleReapAndReconcile(cold, sandboxes, pool, optsD);
    const locksOf = (d: unknown) => (d as { projectLocks: Map<string, unknown> }).projectLocks;
    check("A-05 项目锁条目已回收 (两驱动锁表为空)",
      locksOf(driver).size === 0 && locksOf(cold).size === 0,
      `driver=${locksOf(driver).size} cold=${locksOf(cold).size}`);
  } finally {
    stub.close();
    await cleanupPoolProcesses();
    await pool.end().catch(() => undefined);
    await cluster.stop().catch(() => undefined);
  }
  console.log(failures === 0 ? "\nSANDBOX POOL ALL GREEN" : `\nSANDBOX POOL FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
