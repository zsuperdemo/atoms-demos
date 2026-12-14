/**
 * E2E 套件共享助手 (D7 去重): check 计数 / HTTP 客户端 / PG+服务引导。
 * e2e / e2e-p2 / e2e-p3 三套件共用; 各套件只保留自己的场景与专属助手,
 * 检查项数量与判据不变。
 */
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { promisify } from "node:util";
import { Client } from "pg";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";

const execFileP = promisify(execFile);
const PG_BIN = "/opt/atoms-pg/native/bin";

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

  async function waitRunStatus(
    s: Session, projectId: string, runId: string, want: string[],
    timeoutMs = opts?.waitTimeoutMs ?? 90_000,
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

  /** 读 SSE 直到 predicate 命中或超时; 返回收到的事件列表。 */
  async function readSse(
    s: Session, projectId: string, after: number,
    predicate: (envs: { seq: number; type: string }[]) => boolean, timeoutMs = 15_000,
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
        buf += decoder.decode(value, { stream: true });
        const frames = buf.split("\n\n");
        buf = frames.pop() ?? "";
        for (const frame of frames) {
          const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
          if (!dataLine) continue;
          try {
            envs.push(JSON.parse(dataLine.slice(5)) as { seq: number; type: string });
          } catch { /* heartbeat 等非数据帧 */ }
        }
        if (predicate(envs)) break;
      }
    } catch { /* abort 属预期 */ } finally {
      clearTimeout(timer);
      ctrl.abort();
    }
    return envs;
  }

  return { guest, api, waitRunStatus, readSse };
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
  stop(): Promise<void>;
}

/** 引导一套 E2E 环境: 独立 PG 集群 → 建库 → 迁移 → 服务子进程 → 健康等待。 */
export async function bootSuite(cfg: SuiteConfig): Promise<SuiteHandle> {
  const base = `http://127.0.0.1:${cfg.httpPort}`;
  const dbUrl = `postgres://postgres@127.0.0.1:${cfg.pgPort}/${cfg.dbName}`;
  await rm(cfg.dataDir, { recursive: true, force: true });
  await rm(cfg.projectsDir, { recursive: true, force: true });
  await mkdir(cfg.dataDir, { recursive: true });
  await execFileP("chown", ["-R", "atomspg:atomspg", cfg.dataDir]);
  const asPg = (bin: string, args: string[]) =>
    execFileP("runuser", ["-u", "atomspg", "--", bin, ...args]);
  await asPg(`${PG_BIN}/initdb`, ["-D", cfg.dataDir, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(`${PG_BIN}/pg_ctl`, ["-D", cfg.dataDir, "-o", `-p ${cfg.pgPort} -k /tmp`, "-l", cfg.pgLogFile, "start"]);
  const admin = new Client({ connectionString: `postgres://postgres@127.0.0.1:${cfg.pgPort}/postgres` });
  await admin.connect();
  await admin.query(`create database ${cfg.dbName}`);
  await admin.end();
  const pool = createPool(dbUrl);
  const applied = await runMigrations(pool);
  console.log(`migrations applied: ${applied.join(", ") || "(none)"}`);
  await pool.end();

  const server: ChildProcess = spawn("node", ["--import", "tsx", "src/index.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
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
  server.stdout?.on("data", (d: Buffer) => process.stdout.write(`[server] ${d}`));
  server.stderr?.on("data", (d: Buffer) => process.stdout.write(`[server:err] ${d}`));

  let healthy = false;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) { healthy = true; break; }
    } catch { /* retry */ }
    await sleep(500);
  }
  if (!healthy) {
    server.kill("SIGTERM");
    throw new Error("server did not become healthy");
  }

  return {
    base,
    dbUrl,
    async pgClient() {
      const c = new Client({ connectionString: dbUrl });
      await c.connect();
      return c;
    },
    async stop() {
      server.kill("SIGTERM");
      // 清理本套件的沙箱子进程 (归属: 命令行含 PROJECTS_DIR, 只杀自有)
      await execFileP("pkill", ["-f", cfg.projectsDir]).catch(() => undefined);
      await asPg(`${PG_BIN}/pg_ctl`, ["-D", cfg.dataDir, "stop", "-m", "fast"]).catch(() => undefined);
    },
  };
}
