/**
 * pg 连接池健壮性故障注入 (UI 全链路轮登记项): 真实 PG 集群上把池内空闲连接
 * 的后端进程杀掉 (pg_terminate_backend), 断言: 进程不退出 (pool error 已被
 * 监听吞掉) 且池仍能服务新查询 (坏连接剔除后自动补建)。无监听时本测试进程
 * 会被未处理 error 事件直接打死, 即为失败证据。
 */
import { execFile } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { promisify } from "node:util";
import { Client } from "pg";
import { createPool } from "../src/db/pool.js";

const execFileP = promisify(execFile);
const PG_BIN = "/opt/atoms-pg/native/bin";
const PG_PORT = 55438;
const DATA_DIR = "/opt/atoms-gaps/pgdata-pool";
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/postgres`;

let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  await rm(DATA_DIR, { recursive: true, force: true });
  await mkdir(DATA_DIR, { recursive: true });
  await execFileP("chown", ["-R", "atomspg:atomspg", "/opt/atoms-gaps"]);
  const asPg = (bin: string, args: string[]) => execFileP("runuser", ["-u", "atomspg", "--", bin, ...args]);
  await asPg(`${PG_BIN}/initdb`, ["-D", DATA_DIR, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "-o", `-p ${PG_PORT} -k /tmp`, "-l", "/opt/atoms-gaps/pg-pool.log", "start"]);
  const pool = createPool(DB_URL);
  try {
    const client = await pool.connect();
    const { rows } = await client.query<{ pid: number }>("select pg_backend_pid() as pid");
    const pid = rows[0]!.pid;
    client.release();
    const admin = new Client({ connectionString: DB_URL });
    await admin.connect();
    await admin.query("select pg_terminate_backend($1)", [pid]);
    await admin.end();
    // 给池的 error 事件留出传播时间; 无监听时进程已在此前被打死
    await sleep(800);
    check("杀掉池内空闲连接后端后进程存活 (pool error 已吞)", true);
    const after = await pool.query("select 1 as ok");
    check("池自愈后新查询成功", after.rows[0]?.ok === 1);
  } finally {
    await pool.end().catch(() => undefined);
    await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "stop", "-m", "fast"]).catch(() => undefined);
  }
  console.log(failures === 0 ? "\nPOOL UNIT ALL GREEN" : `\nPOOL UNIT FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
