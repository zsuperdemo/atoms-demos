/**
 * P2 FastCode 真实模式 E2E 小样 (用户 22:31 令: 自建中转, 额度不限, 控制在 2 例):
 * LLM_PROVIDER=fastcode, 模型 claude-sonnet-5 (default 组中档, /v1/models 名单实查)。
 * 逐例留证: 每阶段产物经 shared schema 校验 / 总耗时 / run.state.usage 落账 /
 * 预览 POST-GET 交互 / 沙箱重启后数据仍在 / QA 三态结论原文。
 * key 只从 ~/workspace/atoms-demo/.env 读入子进程 env, 不打印不落盘。
 */
import { execFile, spawn } from "node:child_process";
import { mkdir, rm, readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { Client } from "pg";
import { prdSchema, specSchema, type Spec } from "@atoms/shared";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";

const execFileP = promisify(execFile);
const PG_BIN = "/opt/atoms-pg/native/bin";
const PG_PORT = 55436;
const DATA_DIR = "/tmp/atoms-pg-data-e2e-fc";
const HTTP_PORT = 18084;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const PROJECTS_DIR = "/tmp/atoms-projects-e2e-fc";
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/atoms_fc`;
const MODEL = "claude-sonnet-5";

let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

interface Session { cookie: string; csrf: string }

async function guest(): Promise<Session> {
  const res = await fetch(`${BASE}/api/auth/guest`, { method: "POST" });
  const cookie = res.headers.get("set-cookie") ?? "";
  const body = (await res.json()) as { data: { csrfToken: string } };
  return { cookie: cookie.split(";")[0] ?? "", csrf: body.data.csrfToken };
}

async function api<T>(s: Session, method: string, p: string, body?: unknown): Promise<{ status: number; json: T }> {
  const res = await fetch(`${BASE}${p}`, {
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitTerminal(s: Session, pid: string, runId: string, timeoutMs = 900000): Promise<string> {
  const t0 = Date.now();
  let last = "";
  while (Date.now() - t0 < timeoutMs) {
    const { json } = await api<{ data: { run: { status: string } } }>(s, "GET", `/api/projects/${pid}/runs/${runId}`);
    last = json.data.run.status;
    if (["succeeded", "succeeded_with_issues", "failed", "cancelled"].includes(last)) return last;
    await sleep(3000);
  }
  return last;
}

function sampleFor(spec: Spec): Record<string, unknown> {
  const sample: Record<string, unknown> = {};
  for (const f of spec.core.entity.fields) {
    if (f.name === "id" || f.name === "created_at" || f.name === "updated_at") continue;
    sample[f.name] =
      f.type === "text" ? "FC-E2E示例" : f.type === "integer" ? 7 : f.type === "decimal" ? 12.5 : f.type === "boolean" ? false : "2026-03-01";
  }
  return sample;
}

async function runCase(s: Session, pg: Client, name: string, requirement: string): Promise<void> {
  console.log(`\n[fastcode case] ${name} (model=${MODEL})`);
  const t0 = Date.now();
  const proj = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: `FC-${name}` },
  );
  const pid = proj.json.data.project.id;
  const runRes = await api<{ data: { run: { id: string } } }>(
    s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement, autoApprove: true },
  );
  const runId = runRes.json.data.run.id;
  const status = await waitTerminal(s, pid, runId);
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  check(`run 终态成功 (succeeded/_with_issues)`, ["succeeded", "succeeded_with_issues"].includes(status),
    `${status} after ${elapsed}s`);
  console.log(`  INFO 总耗时 ${elapsed}s, 终态 ${status}`);

  const detailRun = await api<{
    data: { artifacts: { kind: string; content: unknown }[] };
  }>(s, "GET", `/api/projects/${pid}/runs/${runId}`);
  const prdArt = detailRun.json.data.artifacts.find((a) => a.kind === "prd");
  const specArt = detailRun.json.data.artifacts.find((a) => a.kind === "spec");
  const qaArt = detailRun.json.data.artifacts.find((a) => a.kind === "qa_report");
  const prdParsed = prdArt ? prdSchema.safeParse(prdArt.content) : null;
  const specParsed = specArt ? specSchema.safeParse(specArt.content) : null;
  check("PRD 工件经 prdSchema 校验通过", !!prdParsed?.success);
  check("Spec 工件经 specSchema 校验通过", !!specParsed?.success);
  check("QA 报告工件存在", !!qaArt, JSON.stringify(qaArt?.content ?? null).slice(0, 240));
  if (qaArt) console.log(`  INFO QA 报告: ${JSON.stringify(qaArt.content).slice(0, 300)}`);
  if (!specParsed?.success) return;
  const spec = specParsed.data;

  const usageRows = await pg.query("select state from runs where id = $1", [runId]);
  const usage = (usageRows.rows[0] as { state: { usage?: { calls: number; promptTokens: number; completionTokens: number; model: string } } }).state.usage;
  check("usage 落账 (calls>=3, promptTokens>0)", !!usage && usage.calls >= 3 && usage.promptTokens > 0,
    JSON.stringify(usage));
  console.log(`  INFO usage: ${JSON.stringify(usage)}`);

  const detail = await api<{ data: { preview: { url: string | null }; latestVersion: { testResult: unknown } | null } }>(
    s, "GET", `/api/projects/${pid}/detail`,
  );
  const previewUrl = detail.json.data.preview.url;
  check("预览 URL 存在", !!previewUrl);
  console.log(`  INFO 版本卡 testResult: ${JSON.stringify(detail.json.data.latestVersion?.testResult)}`);
  const base = previewUrl!.replace(/\/$/, "");
  const home = await fetch(base);
  check("预览首页 200", home.status === 200, String(home.status));

  const sample = sampleFor(spec);
  const post = await fetch(`${base}/api/items`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sample),
  });
  check("预览内 POST 数据 201", post.status === 201, String(post.status));
  const list1 = (await (await fetch(`${base}/api/items`)).json() as { data: { items: Record<string, unknown>[] } }).data;
  check("预览内读回样本行", list1.items.length >= 1, JSON.stringify(list1.items).slice(0, 200));

  const restart = await api(s, "POST", `/api/projects/${pid}/sandbox/restart`);
  check("沙箱重启 200", restart.status === 200, String(restart.status));
  const list2 = (await (await fetch(`${base}/api/items`)).json() as { data: { items: Record<string, unknown>[] } }).data;
  check("沙箱重启后数据仍在", list2.items.length >= 1);
}

async function main(): Promise<void> {
  const envFile = await readFile(new URL("../../../.env", import.meta.url), "utf8").catch(() => "");
  const apiKey = envFile.match(/^FASTCODE_API_KEY=(.+)$/m)?.[1]?.trim();
  if (!apiKey) throw new Error("~/workspace/atoms-demo/.env 缺 FASTCODE_API_KEY, 无法跑 FastCode E2E");

  await rm(DATA_DIR, { recursive: true, force: true });
  await rm(PROJECTS_DIR, { recursive: true, force: true });
  await mkdir(DATA_DIR, { recursive: true });
  await execFileP("chown", ["-R", "atomspg:atomspg", DATA_DIR]);
  const asPg = (bin: string, args: string[]) => execFileP("runuser", ["-u", "atomspg", "--", bin, ...args]);
  await asPg(`${PG_BIN}/initdb`, ["-D", DATA_DIR, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "-o", `-p ${PG_PORT} -k /tmp`, "-l", "/tmp/atoms-pg-e2e-fc.log", "start"]);
  const admin = new Client({ connectionString: `postgres://postgres@127.0.0.1:${PG_PORT}/postgres` });
  await admin.connect();
  await admin.query("create database atoms_fc");
  await admin.end();
  const pool = createPool(DB_URL);
  const applied = await runMigrations(pool);
  console.log(`migrations applied: ${applied.join(", ") || "(none)"}`);
  await pool.end();

  const server = spawn("node", ["--import", "tsx", "src/index.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
    env: {
      ...process.env,
      DATABASE_URL: DB_URL,
      MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
      PORT: String(HTTP_PORT),
      PROJECTS_DIR,
      SANDBOX_PORT_START: "19400",
      SANDBOX_PORT_END: "19499",
      LLM_PROVIDER: "fastcode",
      FASTCODE_API_KEY: apiKey,
      LLM_MODEL: MODEL,
      // B1 验收口径: 不覆盖任何 LLM_TIMEOUT_* — 以默认按段超时直跑,
      // 证明默认配置不再于 build 段撞 60s 全局截断。
    },
  });
  server.stdout?.on("data", (d: Buffer) => process.stdout.write(`[server] ${d}`));
  server.stderr?.on("data", (d: Buffer) => process.stdout.write(`[server:err] ${d}`));

  try {
    let healthy = false;
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(`${BASE}/healthz`);
        if (r.ok) { healthy = true; break; }
      } catch { /* retry */ }
      await sleep(500);
    }
    if (!healthy) throw new Error("server did not become healthy");

    const s = await guest();
    const pg = new Client({ connectionString: DB_URL });
    await pg.connect();
    const cases: [string, string][] = [
      ["待办清单", "做一个待办事项应用, 可以记录任务、标记完成、设置截止日期"],
      ["记账本", "做一个记账本应用, 记录每天的消费支出, 包含事项、金额、分类和日期"],
    ];
    for (const [name, req] of cases) {
      try {
        await runCase(s, pg, name, req);
      } catch (e) {
        failures += 1;
        console.log(`  FAIL case ${name} threw: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    await pg.end();
  } finally {
    server.kill("SIGTERM");
    await execFileP("pkill", ["-f", "atoms-projects-e2e-fc"]).catch(() => undefined);
    await execFileP("runuser", ["-u", "atomspg", "--", `${PG_BIN}/pg_ctl`, "-D", DATA_DIR, "stop", "-m", "fast"])
      .catch(() => undefined);
  }
  console.log(failures === 0 ? "\nFASTCODE E2E ALL GREEN" : `\nFASTCODE E2E FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
