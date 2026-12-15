/**
 * E2E 套件共享助手 (D7 去重): check 计数 / HTTP 客户端 / PG+服务引导。
 * e2e / e2e-p2 / e2e-p3 三套件共用; 各套件只保留自己的场景与专属助手,
 * 检查项数量与判据不变。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { rm } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import { Client } from "pg";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import { SERVER_DIR, killByCommandLine, startPg } from "./pg-env.js";

/** 断言计数器: check 打印 PASS/FAIL 并累计; finish 按累计值收尾退出。 */
export function createCheck() {
  let failures = 0;
  return {
    check(name: string, cond: boolean, detail?: string): void {
      if (cond) console.log(`  PASS ${name}`);
      else {
        failures += 1;
        console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
      }
    },
    /** 场景抛错时记一次失败 (替代各套件自写的 failures += 1)。 */
    bump(): void {
      failures += 1;
    },
    failCount(): number {
      return failures;
    },
    finish(label: string): never {
      console.log(failures === 0 ? `\n${label} ALL GREEN` : `\n${label} FAILURES: ${failures}`);
      process.exit(failures === 0 ? 0 : 1);
    },
  };
}

export interface Session {
  cookie: string;
  csrf: string;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type ApiFn = <T>(
  s: Session, method: string, path: string, body?: unknown,
) => Promise<{ status: number; json: T }>;

function parseSseFrames(
  chunk: string,
  envs: { seq: number; type: string }[],
): string {
  const frames = chunk.split("\n\n");
  const remainder = frames.pop() ?? "";
  for (const frame of frames) {
    const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
    if (!dataLine) continue;
    try {
      envs.push(JSON.parse(dataLine.slice(5)) as { seq: number; type: string });
    } catch { /* heartbeat 等非数据帧 */ }
  }
  return remainder;
}

async function readSseStream(
  base: string,
  s: Session,
  projectId: string,
  after: number,
  predicate: (envs: { seq: number; type: string }[]) => boolean,
  timeoutMs = 15_000,
): Promise<{ seq: number; type: string }[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const envs: { seq: number; type: string }[] = [];
  try {
    const res = await fetch(`${base}/api/projects/${projectId}/events?after=${after}`, {
      headers: { cookie: s.cookie },
      signal: ctrl.signal,
    });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf = parseSseFrames(buf + decoder.decode(value, { stream: true }), envs);
      if (predicate(envs)) break;
    }
  } catch { /* abort 属预期 */ } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
  return envs;
}

async function pollRunStatus(
  api: ApiFn,
  s: Session,
  projectId: string,
  runId: string,
  want: string[],
  timeoutMs: number,
): Promise<string> {
  const t0 = Date.now();
  let last = "";
  while (Date.now() - t0 < timeoutMs) {
    const { json } = await api<{ data: { run: { status: string } } }>(
      s, "GET", `/api/projects/${projectId}/runs/${runId}`,
    );
    last = json.data.run.status;
    if (want.includes(last)) return last;
    if (["failed", "cancelled"].includes(last) && !want.includes(last)) return last;
    await sleep(500);
  }
  return last;
}

/** 绑定 base 的 HTTP 客户端一族 (guest/api/waitRunStatus/readSse)。 */
export function makeClient(base: string, opts?: { waitTimeoutMs?: number }) {
  async function guest(): Promise<Session> {
    const res = await fetch(`${base}/api/auth/guest`, { method: "POST" });
    const cookie = res.headers.get("set-cookie") ?? "";
    const body = (await res.json()) as { data: { csrfToken: string } };
    return { cookie: cookie.split(";")[0] ?? "", csrf: body.data.csrfToken };
  }

  async function api<T>(
    s: Session, method: string, path: string, body?: unknown,
  ): Promise<{ status: number; json: T }> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        cookie: s.cookie,
        "content-type": "application/json",
        ...(method !== "GET" ? { "x-atoms-csrf": s.csrf } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, json };
  }

  const waitRunStatus = (
    s: Session, projectId: string, runId: string, want: string[],
    timeoutMs = opts?.waitTimeoutMs ?? 90_000,
  ) => pollRunStatus(api, s, projectId, runId, want, timeoutMs);

  const readSse = (
    s: Session, projectId: string, after: number,
    predicate: (envs: { seq: number; type: string }[]) => boolean, timeoutMs = 15_000,
  ) => readSseStream(base, s, projectId, after, predicate, timeoutMs);

  return { guest, api, waitRunStatus, readSse };
}

/**
 * 最小 zip 读取 (零依赖): 按中央目录逐项取出文件内容, 只支持 stored/deflate
 * 两种压缩 (git archive 的产物只用这两种)。返回 路径 → 内容。
 */
export function readZip(buf: Buffer): Map<string, Buffer> {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("不是 zip: 找不到中央目录结束记录");
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error("zip 中央目录项签名不符");
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataAt, dataAt + packed);
    if (!name.endsWith("/")) {
      if (method !== 0 && method !== 8) throw new Error(`zip 压缩方式不支持: ${method}`);
      files.set(name, method === 8 ? inflateRawSync(raw) : Buffer.from(raw));
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

export interface SuiteConfig {
  pgPort: number;
  dataDir: string;
  httpPort: number;
  dbName: string;
  projectsDir: string;
  sandboxStart: number;
  sandboxEnd: number;
  pgLogFile: string;
  /** 追加给服务子进程的 env (DATABASE_URL/PORT 等由引导统一注入)。 */
  env?: Record<string, string>;
}

export interface SuiteHandle {
  base: string;
  dbUrl: string;
  /** 直查用 PG 客户端 (调用方负责 end)。 */
  pgClient(): Promise<Client>;
  /**
   * 强杀服务进程后原样重起 (数据库与项目目录不动), 等到健康才返回。
   * 模拟平台崩溃/重新部署: 不给进程收尾的机会, 沙箱只能靠自己的看门狗退出。
   */
  restartServer(): Promise<void>;
  stop(): Promise<void>;
}

async function prepareSuiteDb(adminUrl: string, dbUrl: string, dbName: string): Promise<void> {
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`create database ${dbName}`);
  } finally {
    await admin.end().catch(() => undefined);
  }
  const pool = createPool(dbUrl);
  try {
    const applied = await runMigrations(pool);
    console.log(`migrations applied: ${applied.join(", ") || "(none)"}`);
  } finally {
    await pool.end().catch(() => undefined);
  }
}

async function spawnSuiteServer(cfg: SuiteConfig, base: string, dbUrl: string): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      DATABASE_URL: dbUrl,
      MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
      PORT: String(cfg.httpPort),
      PROJECTS_DIR: cfg.projectsDir,
      SANDBOX_PORT_START: String(cfg.sandboxStart),
      SANDBOX_PORT_END: String(cfg.sandboxEnd),
      ...(cfg.env ?? {}),
    },
  });
  child.stdout?.on("data", (d: Buffer) => process.stdout.write(`[server] ${d}`));
  child.stderr?.on("data", (d: Buffer) => process.stdout.write(`[server:err] ${d}`));
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) return child;
    } catch { /* retry */ }
    await sleep(500);
  }
  child.kill("SIGTERM");
  throw new Error("server did not become healthy");
}

/** 引导一套 E2E 环境: 独立 PG 集群 → 建库 → 迁移 → 服务子进程 → 健康等待。 */
export async function bootSuite(cfg: SuiteConfig): Promise<SuiteHandle> {
  const base = `http://127.0.0.1:${cfg.httpPort}`;
  await rm(cfg.projectsDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const cluster = await startPg({ port: cfg.pgPort, dataDir: cfg.dataDir, logFile: cfg.pgLogFile });
  const dbUrl = cluster.urlFor(cfg.dbName);
  try {
    await prepareSuiteDb(cluster.adminUrl, dbUrl, cfg.dbName);
  } catch (e) {
    await cluster.stop().catch(() => undefined);
    throw e;
  }

  let server: ChildProcess;
  try {
    server = await spawnSuiteServer(cfg, base, dbUrl);
  } catch (e) {
    await cluster.stop().catch(() => undefined); // 起不来也不留下占着端口的数据库集群
    throw e;
  }

  return {
    base,
    dbUrl,
    async pgClient() {
      const c = new Client({ connectionString: dbUrl });
      await c.connect();
      return c;
    },
    async restartServer() {
      const gone = new Promise<void>((resolve) => server.once("close", () => resolve()));
      server.kill("SIGKILL");
      await gone;
      // 端口随进程释放; 旧沙箱由看门狗自行退出 (不在这里代杀 — 那正是被测行为)
      server = await spawnSuiteServer(cfg, base, dbUrl);
    },
    async stop() {
      server.kill("SIGTERM");
      // 清理本套件的沙箱子进程 (归属: 命令行含 PROJECTS_DIR, 只杀自有)
      await killByCommandLine(cfg.projectsDir);
      await cluster.stop().catch(() => undefined);
    },
  };
}
