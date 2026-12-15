/**
 * 极致化轮性能基准 (2026-12-15): 只测不改生产代码。
 * 模式: BENCH_MODE=fake (默认, 零付费) | fastcode (真实供应商, 读仓库 .env 的 FASTCODE_API_KEY 只透传不打印)。
 * 产物: docs/extreme/raw/perf-<mode>.json (原始分布, 不只均值)。
 * 取证面: run_steps.started_at/ended_at (服务端 DB 时钟) + HTTP 往返 (客户端时钟) + events.ts。
 */
import { spawn } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import { REPO_ROOT, SERVER_DIR, killByCommandLine, scratchPath, startPg, tmpLog } from "./pg-env.js";

const MODE = process.env["BENCH_MODE"] ?? "fake";
const RUNS_N = Number(process.env["BENCH_RUNS"] ?? (MODE === "fastcode" ? 2 : 5));
const PG_PORT = 55437;
const DATA_DIR = scratchPath("atoms-pg-data-bench");
const HTTP_PORT = 18087;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const PROJECTS_DIR = scratchPath("atoms-projects-bench");
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/atoms_bench`;
const OUT = path.join(REPO_ROOT, "docs", "extreme", "raw", `perf-${MODE}.json`);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Session { cookie: string; csrf: string }
async function guest(): Promise<Session> {
  const res = await fetch(`${BASE}/api/auth/guest`, { method: "POST" });
  const cookie = res.headers.get("set-cookie") ?? "";
  const body = (await res.json()) as { data: { csrfToken: string } };
  return { cookie: cookie.split(";")[0] ?? "", csrf: body.data.csrfToken };
}
async function api<T>(s: Session, method: string, path: string, body?: unknown): Promise<{ status: number; json: T; ms: number }> {
  const t0 = performance.now();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie: s.cookie, "content-type": "application/json", ...(method !== "GET" ? { "x-atoms-csrf": s.csrf } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, json, ms: performance.now() - t0 };
}
async function waitRun(s: Session, pid: string, runId: string, timeoutMs: number): Promise<{ status: string; wallMs: number }> {
  const t0 = Date.now();
  for (;;) {
    const { json } = await api<{ data: { run: { status: string } } }>(s, "GET", `/api/projects/${pid}/runs/${runId}`);
    const st = json.data.run.status;
    if (["succeeded", "succeeded_with_issues", "failed", "cancelled"].includes(st)) return { status: st, wallMs: Date.now() - t0 };
    if (Date.now() - t0 > timeoutMs) return { status: `timeout:${st}`, wallMs: Date.now() - t0 };
    await sleep(250);
  }
}
function stats(xs: number[]): { n: number; min: number; p50: number; p95: number; max: number; mean: number } {
  const a = [...xs].sort((x, y) => x - y);
  const q = (p: number) => a[Math.min(a.length - 1, Math.floor(p * a.length))] ?? 0;
  return { n: a.length, min: a[0] ?? 0, p50: q(0.5), p95: q(0.95), max: a[a.length - 1] ?? 0, mean: a.reduce((s, v) => s + v, 0) / (a.length || 1) };
}

async function initBenchDb(adminUrl: string): Promise<void> {
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query("create database atoms_bench");
  await admin.end();
  const pool0 = createPool(DB_URL);
  await runMigrations(pool0);
  await pool0.end();
}

async function resolveFastcodeKey(): Promise<string | undefined> {
  if (MODE !== "fastcode") return undefined;
  let fastcodeKey = process.env["FASTCODE_API_KEY"]?.trim();
  if (!fastcodeKey) {
    const envText = await readFile(path.join(REPO_ROOT, ".env"), "utf8");
    fastcodeKey = envText.split("\n").find((l) => l.startsWith("FASTCODE_API_KEY="))?.slice("FASTCODE_API_KEY=".length).trim();
  }
  if (!fastcodeKey) throw new Error("FASTCODE_API_KEY not found in env or repo .env");
  return fastcodeKey;
}

async function spawnBenchServer(fastcodeKey?: string): Promise<ReturnType<typeof spawn>> {
  const server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      DATABASE_URL: DB_URL,
      MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
      PORT: String(HTTP_PORT),
      PROJECTS_DIR,
      SANDBOX_PORT_START: "19300",
      SANDBOX_PORT_END: "19399",
      ...(MODE === "fastcode" ? { LLM_PROVIDER: "fastcode", FASTCODE_API_KEY: fastcodeKey } : {}),
    },
  });
  server.stderr?.on("data", (d: Buffer) => process.stdout.write(`[server:err] ${d}`));
  let healthy = false;
  for (let i = 0; i < 60 && !healthy; i++) {
    try { healthy = (await fetch(`${BASE}/healthz`)).ok; } catch { /* retry */ }
    if (!healthy) await sleep(500);
  }
  if (!healthy) throw new Error("server not healthy");
  return server;
}

async function benchRuns(s: Session, pg: Client) {
  const runs: unknown[] = [];
  let lastPid = "", lastRunId = "", previewUrl = "";
  for (let i = 0; i < RUNS_N; i++) {
    const proj = await api<{ data: { project: { id: string } } }>(s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: `BENCH-${MODE}-${i}` });
    const pid = proj.json.data.project.id;
    const rr = await api<{ data: { run: { id: string } } }>(s, "POST", `/api/projects/${pid}/runs`, { clientId: crypto.randomUUID(), requirement: "做一个待办事项应用", autoApprove: true });
    const runId = rr.json.data.run.id;
    const w = await waitRun(s, pid, runId, MODE === "fastcode" ? 300000 : 120000);
    const steps = await pg.query(
      `select step_key, kind, status, extract(epoch from (ended_at - started_at)) * 1000 as ms from run_steps where run_id = $1 order by started_at`, [runId]);
    const ev = await pg.query(
      `select type, extract(epoch from ts) * 1000 as ts_ms from events where run_id = $1 order by seq`, [runId]);
    const det = await api<{ data: { preview: { url: string | null } } }>(s, "GET", `/api/projects/${pid}/detail`);
    if (det.json.data.preview.url) previewUrl = det.json.data.preview.url;
    lastPid = pid; lastRunId = runId;
    runs.push({ run: i, status: w.status, wallMs: w.wallMs, steps: steps.rows, events: ev.rows });
    console.log(`run ${i}: ${w.status} wall=${w.wallMs}ms steps=${steps.rows.map((r: { step_key: string; ms: string }) => `${r.step_key}=${Math.round(Number(r.ms))}`).join(",")}`);
  }
  return { runs, lastPid, lastRunId, previewUrl };
}

async function benchRestartsAndApi(s: Session, lastPid: string, lastRunId: string, previewUrl: string) {
  const restarts: { httpMs: number; readyMs: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const t0 = performance.now();
    const r = await api(s, "POST", `/api/projects/${lastPid}/sandbox/restart`);
    const httpMs = performance.now() - t0;
    let readyMs = -1;
    if (r.status === 200 && previewUrl) {
      const base = `${BASE}${previewUrl}`;
      for (let k = 0; k < 100; k++) {
        try { const h = await fetch(base); if (h.ok) { readyMs = performance.now() - t0; break; } } catch { /* not yet */ }
        await sleep(50);
      }
    }
    restarts.push({ httpMs: Math.round(httpMs), readyMs: Math.round(readyMs) });
  }
  const sandboxRestarts = { samples: restarts, httpMs: stats(restarts.map((r) => r.httpMs)), readyMs: stats(restarts.filter((r) => r.readyMs >= 0).map((r) => r.readyMs)) };
  console.log(`sandbox restart readyMs: ${JSON.stringify(sandboxRestarts)}`);

  const endpoints: Record<string, string> = {
    projectList: "/api/projects",
    projectDetail: `/api/projects/${lastPid}/detail`,
    runDetail: `/api/projects/${lastPid}/runs/${lastRunId}`,
    me: "/api/me",
  };
  const apiStats: Record<string, unknown> = {};
  for (const [name, p] of Object.entries(endpoints)) {
    const xs: number[] = [];
    for (let i = 0; i < 30; i++) { const r = await api(s, "GET", p); xs.push(r.ms); }
    apiStats[name] = { samplesMs: xs.map((v) => Math.round(v * 10) / 10), ...stats(xs) };
    console.log(`api ${name}: p50=${stats(xs).p50.toFixed(1)}ms p95=${stats(xs).p95.toFixed(1)}ms`);
  }
  return { sandboxRestarts, apiStats };
}

async function main(): Promise<void> {
  await rm(PROJECTS_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const cluster = await startPg({ port: PG_PORT, dataDir: DATA_DIR, logFile: tmpLog("atoms-pg-bench.log") });
  let server: ReturnType<typeof spawn> | null = null;
  const result: Record<string, unknown> = { mode: MODE, env: { node: process.version, platform: process.platform, at: new Date().toISOString() } };
  try {
    await initBenchDb(cluster.adminUrl);
    const fastcodeKey = await resolveFastcodeKey();
    server = await spawnBenchServer(fastcodeKey);
    const s = await guest();
    const pg = new Client({ connectionString: DB_URL });
    await pg.connect();
    const { runs, lastPid, lastRunId, previewUrl } = await benchRuns(s, pg);
    result["runs"] = runs;
    const { sandboxRestarts, apiStats } = await benchRestartsAndApi(s, lastPid, lastRunId, previewUrl);
    result["sandboxRestarts"] = sandboxRestarts;
    result["api"] = apiStats;
    await pg.end();
  } finally {
    server?.kill("SIGTERM");
    await killByCommandLine(PROJECTS_DIR);
    await cluster.stop().catch(() => undefined);
  }
  await writeFile(OUT, JSON.stringify(result, null, 2));
  console.log(`raw -> ${OUT}`);
}
void main();
