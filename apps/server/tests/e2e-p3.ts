/**
 * P3 端到端验收: N11 @ 指定/切换主导智能体。
 * 真实 PG (手工集群) + 真实 HTTP + 子进程沙箱, DeterministicFakeProvider (零付费)。
 * 场景 A: 需求文本 "@Bob ..." 前缀指定 -> run.leadAgent=bob, Bob 解说消息落对话流,
 *         PRD/Spec 工件齐全且版本落账 (产物合法)。
 * 场景 B: 未指定 -> leadAgent 缺省 mike, 无主导解说消息 (默认路径行为不变)。
 * 场景 C: 请求体 leadAgent 字段指定 emma -> 优先于文本解析, Emma 解说落账。
 * 场景 D: leadAgent=qa (判定环节, 非主导候选) -> 422 VALIDATION_FAILED 在边界拒绝。
 */
import { execFile, spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { promisify } from "node:util";
import { Client } from "pg";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";

const execFileP = promisify(execFile);
const PG_BIN = "/opt/atoms-pg/native/bin";
const PG_PORT = 55436;
const DATA_DIR = "/tmp/atoms-pg-data-e2e-p3";
const HTTP_PORT = 18084;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const PROJECTS_DIR = "/tmp/atoms-projects-e2e-p3";
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/atoms_p3`;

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

async function api<T>(
  s: Session, method: string, p: string, body?: unknown,
): Promise<{ status: number; json: T }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  headers["cookie"] = s.cookie;
  if (method !== "GET") headers["x-atoms-csrf"] = s.csrf;
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, json };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitRunStatus(
  s: Session, projectId: string, runId: string, want: string[], timeoutMs = 120000,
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

interface RunShape { id: string; status: string; leadAgent: string; kind: string }
interface MsgShape { role: string; agent: string | null; content: string }

async function newProject(s: Session, name: string): Promise<string> {
  const proj = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name },
  );
  return proj.json.data.project.id;
}

async function createRun(
  s: Session, pid: string, body: Record<string, unknown>,
): Promise<{ status: number; json: { data: { run: RunShape } } }> {
  return api(s, "POST", `/api/projects/${pid}/runs`, {
    clientId: crypto.randomUUID(), autoApprove: true, ...body,
  });
}

async function messages(s: Session, pid: string): Promise<MsgShape[]> {
  const { json } = await api<{ data: { items: MsgShape[] } }>(s, "GET", `/api/projects/${pid}/messages`);
  return json.data.items;
}

async function scenarioA(s: Session): Promise<void> {
  console.log("\n[scenario A] 文本 @Bob 指定主导");
  const pid = await newProject(s, "P3-指定Bob待办");
  const r = await createRun(s, pid, { requirement: "@Bob 做一个待办事项应用" });
  check("创建响应 run.leadAgent=bob", r.json.data.run.leadAgent === "bob", JSON.stringify(r.json.data.run));
  const runId = r.json.data.run.id;
  const st = await waitRunStatus(s, pid, runId, ["succeeded"]);
  check("@Bob run succeeded", st === "succeeded", st);

  const detail = await api<{ data: { run: RunShape; artifacts: { kind: string }[] } }>(
    s, "GET", `/api/projects/${pid}/runs/${runId}`,
  );
  check("回读 run.leadAgent=bob", detail.json.data.run.leadAgent === "bob", detail.json.data.run.leadAgent);
  const kinds = detail.json.data.artifacts.map((a) => a.kind);
  check("产物合法: PRD+Spec 工件齐全", kinds.includes("prd") && kinds.includes("spec"), JSON.stringify(kinds));

  const msgs = await messages(s, pid);
  check("时间线/对话流含 Bob 主导解说",
    msgs.some((m) => m.agent === "bob" && m.content.includes("主导")),
    JSON.stringify(msgs.map((m) => `${m.agent}:${m.content.slice(0, 16)}`)));

  const projDetail = await api<{ data: { latestVersionNo: number | null } }>(
    s, "GET", `/api/projects/${pid}/detail`,
  );
  check("版本落账 latestVersionNo=1", projDetail.json.data.latestVersionNo === 1,
    JSON.stringify(projDetail.json.data.latestVersionNo));
}

async function scenarioB(s: Session): Promise<void> {
  console.log("\n[scenario B] 未指定缺省 Mike 路由");
  const pid = await newProject(s, "P3-缺省记账");
  const r = await createRun(s, pid, { requirement: "做一个记账本应用，记录每天的消费支出" });
  check("缺省 run.leadAgent=mike", r.json.data.run.leadAgent === "mike", JSON.stringify(r.json.data.run));
  const st = await waitRunStatus(s, pid, r.json.data.run.id, ["succeeded"]);
  check("缺省 run succeeded", st === "succeeded", st);
  const msgs = await messages(s, pid);
  check("缺省路径无主导解说消息", !msgs.some((m) => m.content.includes("本轮由")),
    JSON.stringify(msgs.map((m) => m.content.slice(0, 16))));
}

async function scenarioC(s: Session): Promise<void> {
  console.log("\n[scenario C] 字段指定 Emma 主导");
  const pid = await newProject(s, "P3-指定Emma留言");
  const r = await createRun(s, pid, { requirement: "做一个留言板应用", leadAgent: "emma" });
  check("字段指定 run.leadAgent=emma", r.json.data.run.leadAgent === "emma", JSON.stringify(r.json.data.run));
  const st = await waitRunStatus(s, pid, r.json.data.run.id, ["succeeded"]);
  check("@Emma run succeeded", st === "succeeded", st);
  const msgs = await messages(s, pid);
  check("对话流含 Emma 主导解说",
    msgs.some((m) => m.agent === "emma" && m.content.includes("主导")),
    JSON.stringify(msgs.map((m) => `${m.agent}:${m.content.slice(0, 16)}`)));
}

async function scenarioD(s: Session): Promise<void> {
  console.log("\n[scenario D] 非法主导在边界拒绝");
  const pid = await newProject(s, "P3-非法指定");
  const r = await api<{ error?: { code: string } }>(s, "POST", `/api/projects/${pid}/runs`, {
    clientId: crypto.randomUUID(), requirement: "做一个待办事项应用", leadAgent: "qa",
  });
  check("leadAgent=qa 返回 422", r.status === 422, String(r.status));
  check("错误码 VALIDATION_FAILED", r.json.error?.code === "VALIDATION_FAILED", JSON.stringify(r.json));
}

async function main(): Promise<void> {
  await rm(DATA_DIR, { recursive: true, force: true });
  await rm(PROJECTS_DIR, { recursive: true, force: true });
  await mkdir(DATA_DIR, { recursive: true });
  await execFileP("chown", ["-R", "atomspg:atomspg", DATA_DIR]);
  const asPg = (bin: string, args: string[]) =>
    execFileP("runuser", ["-u", "atomspg", "--", bin, ...args]);
  await asPg(`${PG_BIN}/initdb`, ["-D", DATA_DIR, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "-o", `-p ${PG_PORT} -k /tmp`, "-l", "/tmp/atoms-pg-e2e-p3.log", "start"]);
  const admin = new Client({ connectionString: `postgres://postgres@127.0.0.1:${PG_PORT}/postgres` });
  await admin.connect();
  await admin.query("create database atoms_p3");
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
    for (const [name, fn] of [["A", scenarioA], ["B", scenarioB], ["C", scenarioC], ["D", scenarioD]] as const) {
      try {
        await fn(s);
      } catch (e) {
        failures += 1;
        console.log(`  FAIL scenario ${name} threw: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } finally {
    server.kill("SIGTERM");
    await execFileP("pkill", ["-f", PROJECTS_DIR]).catch(() => undefined);
    await execFileP("runuser", ["-u", "atomspg", "--", `${PG_BIN}/pg_ctl`, "-D", DATA_DIR, "stop", "-m", "fast"])
      .catch(() => undefined);
  }
  console.log(failures === 0 ? "\nP3 E2E ALL GREEN" : `\nP3 E2E FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
