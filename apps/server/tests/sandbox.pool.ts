/**
 * B3 沙箱常驻池专项: 驱动级实证 (真实 PG 账本 + 平台数据 API 桩)。
 * 钉住三件事: ①stop 后池进程不死、解绑态可观测; ②下一项目复用同一
 * 进程 (pid 相同) 且页面与数据零串扰; ③池关闭 (size=0) 时回到逐次
 * 冷启语义; ④池控制面无 secret 拒绝 (fail-closed)。
 */
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, rm } from "node:fs/promises";
import { promisify } from "node:util";
import { createPool, type Db } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import { SandboxesRepo } from "../src/db/repositories/sandboxes.repo.js";
import { loadSettings } from "../src/config/settings.js";
import { SubprocessSandboxDriver } from "../src/sandbox/sandbox.service.js";

const execFileP = promisify(execFile);
const PG_BIN = "/opt/atoms-pg/native/bin";
const PG_PORT = 55443;
const DATA_DIR = "/opt/atoms-gaps/pgdata-sandbox-pool";
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/postgres`;
const PROJECTS_DIR = "/opt/atoms-gaps/projects-sandbox-pool";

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

async function main(): Promise<void> {
  await rm(DATA_DIR, { recursive: true, force: true });
  await rm(PROJECTS_DIR, { recursive: true, force: true });
  await mkdir(DATA_DIR, { recursive: true });
  await execFileP("chown", ["-R", "atomspg:atomspg", "/opt/atoms-gaps"]);
  const asPg = (bin: string, args: string[]) => execFileP("runuser", ["-u", "atomspg", "--", bin, ...args]);
  await asPg(`${PG_BIN}/initdb`, ["-D", DATA_DIR, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "-o", `-p ${PG_PORT} -k /tmp`, "-l", "/opt/atoms-gaps/pg-sandbox-pool.log", "start"]);
  const stubPort = await new Promise<number>((resolve) => {
    stub.listen(0, "127.0.0.1", () => resolve((stub.address() as { port: number }).port));
  });
  const platformUrl = `http://127.0.0.1:${stubPort}`;
  const pool: Db = createPool(DB_URL);
  try {
    await runMigrations(pool);
    // sandboxes.project_id 有 FK 到 projects: 先落最小用户与项目行
    const u = await pool.query<{ id: string }>(
      "insert into users (name) values ('pool-test') returning id");
    const owner = u.rows[0]!.id;
    for (const pid of ["proja001", "projb001", "projc001"]) {
      await pool.query(
        `insert into projects (id, owner_id, name, client_id, db_role, db_password_enc)
         values ($1, $2, $3, gen_random_uuid(), $4, '\\x00')`,
        [pid, owner, pid, `app_${pid}`]);
    }
    const sandboxes = new SandboxesRepo(pool);
    const mkSettings = (poolSize: string, dir: string, portStart: string) => loadSettings({
      DATABASE_URL: DB_URL,
      MASTER_KEY: Buffer.alloc(32).toString("base64"),
      PROJECTS_DIR: dir,
      SANDBOX_PORT_START: portStart,
      SANDBOX_PORT_END: String(Number(portStart) + 9),
      SANDBOX_POOL_SIZE: poolSize,
      PATH: process.env["PATH"] ?? "",
    });
    const page = (name: string) => [{ path: "web/index.html", content: `<html><title>${name}</title><h1>${name}</h1></html>` }];

    // ---- 池开启 (size=1): 复用与不串扰 ----
    const driver = new SubprocessSandboxDriver(mkSettings("1", PROJECTS_DIR, "19500"), sandboxes);
    await driver.writeAppFiles("proja001", page("AlphaApp"));
    await driver.writeAppFiles("projb001", page("BetaApp"));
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

    // ---- 池关闭 (size=0): 逐次冷启语义不变 ----
    const cold = new SubprocessSandboxDriver(mkSettings("0", `${PROJECTS_DIR}-cold`, "19520"), sandboxes);
    await cold.writeAppFiles("projc001", page("ColdApp"));
    await cold.start("projc001", { appToken: "tok-c", platformInternalUrl: platformUrl });
    const pidC1 = (await sandboxes.get("projc001"))!.pid!;
    await cold.stop("projc001");
    await sleep(300);
    check("池关闭时 stop 真杀进程", !alive(pidC1));
    await cold.start("projc001", { appToken: "tok-c", platformInternalUrl: platformUrl });
    const pidC2 = (await sandboxes.get("projc001"))!.pid!;
    check("池关闭时重启换新进程 (冷启)", pidC2 !== pidC1, `${pidC1} vs ${pidC2}`);
    await cold.stop("projc001");

    // ---- 项目锁条目回收 (全链路梳理 A-05): 全部锁链走完后表中不留条目 ----
    const locksOf = (d: unknown) => (d as { projectLocks: Map<string, unknown> }).projectLocks;
    check("A-05 项目锁条目已回收 (两驱动锁表为空)",
      locksOf(driver).size === 0 && locksOf(cold).size === 0,
      `driver=${locksOf(driver).size} cold=${locksOf(cold).size}`);
  } finally {
    stub.close();
    // 池进程按设计在 stop 后存活待复用, 测试退出前须按运行时路径认领
    // 本套件的池进程并终止, 否则逐轮泄漏占满端口区间 (实测教训)。
    try {
      const { readdir, readFile } = await import("node:fs/promises");
      for (const name of await readdir("/proc")) {
        if (!/^\d+$/.test(name)) continue;
        const cmd = await readFile(`/proc/${name}/cmdline`, "utf8").catch(() => "");
        if (cmd.includes(`${PROJECTS_DIR}/.pool/server.mjs`) || cmd.includes(`${PROJECTS_DIR}-cold`)) {
          try { process.kill(Number(name), "SIGKILL"); } catch { /* gone */ }
        }
      }
    } catch { /* cleanup best effort */ }
    await pool.end().catch(() => undefined);
    await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "stop", "-m", "fast"]).catch(() => undefined);
  }
  console.log(failures === 0 ? "\nSANDBOX POOL ALL GREEN" : `\nSANDBOX POOL FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
