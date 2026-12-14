/**
 * P2 端到端验收: 对话迭代 run / 版本回滚 / 基础发布+安全扫描门。
 * 真实 PG (手工集群) + 真实 HTTP + 子进程沙箱, DeterministicFakeProvider (零付费)。
 * 场景 A: v1 待办 → 迭代加 priority 字段 (旧数据仍在, 新功能可用, PG 列存在)
 *         → 回滚 v1 (页面回到 v1, 数据不动, 锚点落账) → 从回滚点再迭代 (基线取回滚版本)。
 * 场景 B: 干净项目直发成功 → 埋假密钥被扫描拦下 (blocked 留痕)
 *         → Publish Anyway 放行 (publish_anyway 留痕) → 清除后复扫发布 (resolved)。
 */
import { execFile, spawn } from "node:child_process";
import { mkdir, rm, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { Client } from "pg";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";

const execFileP = promisify(execFile);
const PG_BIN = "/opt/atoms-pg/native/bin";
const PG_PORT = 55435;
const DATA_DIR = "/tmp/atoms-pg-data-e2e-p2";
const HTTP_PORT = 18083;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const PROJECTS_DIR = "/tmp/atoms-projects-e2e-p2";
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/atoms_p2`;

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

interface DetailShape {
  preview: { url: string | null };
  latestVersionNo: number | null;
  versions: { no: number; anchorMessageId: string | null; summary: string }[];
  publish: { versionNo: number; url: string | null } | null;
}

async function detail(s: Session, pid: string): Promise<DetailShape> {
  const { json } = await api<{ data: DetailShape }>(s, "GET", `/api/projects/${pid}/detail`);
  return json.data;
}

async function createRunAuto(s: Session, pid: string, requirement: string) {
  const res = await api<{ data: { run: { id: string; kind: string } } }>(
    s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement, autoApprove: true },
  );
  return res;
}

async function scenarioA(s: Session, pg: Client): Promise<void> {
  console.log("\n[scenario A] 迭代 + 回滚 + 回滚点再迭代");
  const proj = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: "P2-迭代待办" },
  );
  const pid = proj.json.data.project.id;

  const r1 = await createRunAuto(s, pid, "做一个待办事项应用");
  check("v1 run kind=create", r1.json.data.run.kind === "create", r1.json.data.run.kind);
  const st1 = await waitRunStatus(s, pid, r1.json.data.run.id, ["succeeded"]);
  check("v1 run succeeded", st1 === "succeeded", st1);
  let d = await detail(s, pid);
  check("v1 版本落账 (latest=1)", d.latestVersionNo === 1 && d.versions.length === 1, JSON.stringify(d.latestVersionNo));
  check("v1 版本带对话锚点", !!d.versions[0]?.anchorMessageId);
  const base1 = d.preview.url!.replace(/\/$/, "");

  const post1 = await fetch(`${base1}/api/items`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "迭代前数据", done: false }),
  });
  check("v1 写入一行 201", post1.status === 201, String(post1.status));

  // --- 迭代 run: 加 priority 字段 ---
  const r2 = await createRunAuto(s, pid, "在待办应用里新增一个优先级字段 priority, 类型整数, 展示名 优先级");
  check("迭代 run kind=iterate", r2.json.data.run.kind === "iterate", r2.json.data.run.kind);
  const st2 = await waitRunStatus(s, pid, r2.json.data.run.id, ["succeeded"]);
  check("迭代 run succeeded", st2 === "succeeded", st2);
  d = await detail(s, pid);
  check("迭代后版本=2", d.latestVersionNo === 2 && d.versions.length === 2, JSON.stringify(d.latestVersionNo));
  const base2 = d.preview.url!.replace(/\/$/, "");

  const listOld = (await (await fetch(`${base2}/api/items`)).json() as { data: { items: Record<string, unknown>[] } }).data;
  const oldRow = listOld.items.find((r) => r["title"] === "迭代前数据");
  check("迭代后旧数据仍在", !!oldRow, JSON.stringify(listOld.items));
  check("旧数据行带新字段键 (null)", !!oldRow && "priority" in oldRow && oldRow["priority"] === null,
    JSON.stringify(oldRow));

  const post2 = await fetch(`${base2}/api/items`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "迭代后数据", done: false, priority: 3 }),
  });
  check("迭代后新字段可写 201", post2.status === 201, String(post2.status));
  const listNew = (await (await fetch(`${base2}/api/items`)).json() as { data: { items: Record<string, unknown>[] } }).data;
  const newRow = listNew.items.find((r) => r["title"] === "迭代后数据");
  check("新字段读回 (线面规范形 3)", !!newRow && String(newRow["priority"]) === "3", JSON.stringify(newRow));

  const col = await pg.query(
    `select column_name from information_schema.columns where table_schema = $1 and column_name = 'priority'`,
    [`app_${pid}`],
  );
  check("PG 直查 priority 列存在", col.rows.length >= 1, JSON.stringify(col.rows));

  const home2 = await (await fetch(base2)).text();
  check("v2 页面含 priority 输入项", home2.includes('name="priority"'));

  // --- 回滚到 v1 ---
  const rb = await api<{ data: { version: { no: number; anchorMessageId: string | null } } }>(
    s, "POST", `/api/projects/${pid}/versions/1/rollback`,
  );
  check("回滚 200 且落新版本行", rb.status === 200 && rb.json.data.version.no === 3, JSON.stringify(rb.json).slice(0, 200));
  check("回滚版本带对话锚点", !!rb.json.data.version.anchorMessageId);
  d = await detail(s, pid);
  check("回滚后当前版本=3 (restore 行)", d.latestVersionNo === 3 && d.versions.length === 3, JSON.stringify(d.latestVersionNo));
  const base3 = d.preview.url!.replace(/\/$/, "");
  const home3 = await (await fetch(base3)).text();
  check("回滚后页面回到 v1 (无 priority 输入项)", !home3.includes('name="priority"'));
  const listAfterRb = (await (await fetch(`${base3}/api/items`)).json() as { data: { items: Record<string, unknown>[] } }).data;
  check("回滚后数据不动 (两行仍在)", listAfterRb.items.some((r) => r["title"] === "迭代前数据")
    && listAfterRb.items.some((r) => r["title"] === "迭代后数据"), JSON.stringify(listAfterRb.items.map((i) => i["title"])));

  const msgs = await api<{ data: { items: { content: string }[] } }>(s, "GET", `/api/projects/${pid}/messages`);
  check("回滚动作进对话流", msgs.json.data.items.some((m) => m.content.includes("已回滚到版本 1")),
    JSON.stringify(msgs.json.data.items.map((m) => m.content.slice(0, 20))));

  // --- 从回滚点再迭代: 基线应为 v1 (无 priority), 再次加同字段应成功成 v4 ---
  const r3 = await createRunAuto(s, pid, "在待办应用里新增一个优先级字段 priority, 类型整数, 展示名 优先级");
  check("回滚后再迭代 kind=iterate", r3.json.data.run.kind === "iterate", r3.json.data.run.kind);
  const st3 = await waitRunStatus(s, pid, r3.json.data.run.id, ["succeeded"]);
  check("回滚后再迭代 succeeded", st3 === "succeeded", st3);
  d = await detail(s, pid);
  check("再迭代后版本=4", d.latestVersionNo === 4, JSON.stringify(d.latestVersionNo));
  const home4 = await (await fetch(d.preview.url!.replace(/\/$/, ""))).text();
  check("v4 页面含 priority 输入项", home4.includes('name="priority"'));
}

async function scenarioB(s: Session, pg: Client): Promise<void> {
  console.log("\n[scenario B] 发布 + 安全扫描门");
  const proj = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: "P2-发布记账" },
  );
  const pid = proj.json.data.project.id;
  const r1 = await createRunAuto(s, pid, "做一个记账本应用，记录每天的消费支出");
  const st1 = await waitRunStatus(s, pid, r1.json.data.run.id, ["succeeded"]);
  check("发布项目 run succeeded", st1 === "succeeded", st1);

  const pub1 = await api<{ data: { publish: { status: string; decision: string; url: string | null } } }>(
    s, "POST", `/api/projects/${pid}/publish`, {},
  );
  check("干净项目直发 200 live/clean", pub1.status === 200
    && pub1.json.data.publish.status === "live" && pub1.json.data.publish.decision === "clean",
    JSON.stringify(pub1.json).slice(0, 200));
  let d = await detail(s, pid);
  check("detail 发布面 (version=1, url 非空)", d.publish?.versionNo === 1 && !!d.publish?.url,
    JSON.stringify(d.publish));

  // 埋假密钥 (拼接构造, 避免源码明文密钥形态)
  const fakeKey = "sk-" + "deadbeefdeadbeefdeadbeef12";
  const dirtyPath = path.join(PROJECTS_DIR, pid, "app", "web", "leaked-config.js");
  await writeFile(dirtyPath, `const FASTCODE_API_KEY = "${fakeKey}";\n`, "utf8");

  const pub2 = await api<{ data: { publish: { status: string; findings: { rule: string }[] } } }>(
    s, "POST", `/api/projects/${pid}/publish`, {},
  );
  check("埋密钥后发布被拦 409 blocked", pub2.status === 409
    && pub2.json.data.publish.status === "blocked", JSON.stringify(pub2.json).slice(0, 200));
  check("扫描发现含密钥规则", pub2.json.data.publish.findings.some(
    (f) => f.rule === "sk-key-literal" || f.rule === "secret-assignment",
  ), JSON.stringify(pub2.json.data.publish.findings));

  const pub3 = await api<{ data: { publish: { status: string; decision: string } } }>(
    s, "POST", `/api/projects/${pid}/publish`, { confirmAnyway: true },
  );
  check("Publish Anyway 200 live", pub3.status === 200 && pub3.json.data.publish.status === "live",
    JSON.stringify(pub3.json).slice(0, 200));
  check("Publish Anyway decision 留痕", pub3.json.data.publish.decision === "publish_anyway",
    pub3.json.data.publish.decision);
  const scans = await pg.query(
    "select decision from security_scans where project_id = $1 order by created_at asc", [pid],
  );
  const decisions = scans.rows.map((r) => (r as { decision: string }).decision);
  check("security_scans 账含 clean/blocked/publish_anyway",
    decisions.includes("clean") && decisions.includes("blocked") && decisions.includes("publish_anyway"),
    JSON.stringify(decisions));

  // Resolve All 路径: 清除问题文件后复扫发布 → resolved
  await unlink(dirtyPath);
  const pub4 = await api<{ data: { publish: { status: string; decision: string } } }>(
    s, "POST", `/api/projects/${pid}/publish`, {},
  );
  check("清除后复扫发布 live/resolved", pub4.status === 200
    && pub4.json.data.publish.status === "live" && pub4.json.data.publish.decision === "resolved",
    JSON.stringify(pub4.json).slice(0, 200));
  d = await detail(s, pid);
  check("发布面仍为版本 1", d.publish?.versionNo === 1, JSON.stringify(d.publish));
}

interface RunDetailShape {
  run: { id: string; status: string; destructiveChanges: { kind: string; name: string; label: string; fromType?: string; toType?: string }[] | null };
  approvals: { id: string; kind: string; decision: string | null }[];
}

async function runDetailFull(s: Session, pid: string, runId: string): Promise<RunDetailShape> {
  const { json } = await api<{ data: RunDetailShape }>(s, "GET", `/api/projects/${pid}/runs/${runId}`);
  return json.data;
}

async function waitApproval(s: Session, pid: string, runId: string, kind: string): Promise<{ id: string }> {
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    const d = await runDetailFull(s, pid, runId);
    const a = d.approvals.find((x) => x.kind === kind && x.decision === null);
    if (a) return a;
    if (["succeeded", "succeeded_with_issues", "failed", "cancelled"].includes(d.run.status)) {
      throw new Error(`run 在等待 ${kind} 确认前已终结: ${d.run.status}`);
    }
    await sleep(300);
  }
  throw new Error(`等待 ${kind} 确认超时`);
}

async function decideApproval(s: Session, pid: string, runId: string, approvalId: string, decision: string) {
  return api(s, "POST", `/api/projects/${pid}/runs/${runId}/approvals/${approvalId}`, { decision });
}

async function createRunManual(s: Session, pid: string, requirement: string) {
  return api<{ data: { run: { id: string; kind: string } } }>(
    s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement, autoApprove: false },
  );
}

async function scenarioC(s: Session): Promise<void> {
  console.log("\n[scenario C] 破坏性变更确认门 (G-04): 无破坏性直通 / 删字段确认 / 改型拒绝");
  const proj = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: "P2-破坏性确认" },
  );
  const pid = proj.json.data.project.id;

  // v1 手动模式建待办 (prd/spec 两次确认)
  const r1 = await createRunManual(s, pid, "做一个待办事项应用");
  const rid1 = r1.json.data.run.id;
  await decideApproval(s, pid, rid1, (await waitApproval(s, pid, rid1, "prd")).id, "approve");
  await decideApproval(s, pid, rid1, (await waitApproval(s, pid, rid1, "spec")).id, "approve");
  const st1 = await waitRunStatus(s, pid, rid1, ["succeeded"]);
  check("v1 手动确认后 succeeded", st1 === "succeeded", st1);

  // 路径一: 无破坏性迭代 — 确认链只有 prd/spec, 不出现 destructive_migration
  const r2 = await createRunManual(s, pid, "在待办应用里新增一个优先级字段 priority, 类型整数, 展示名 优先级");
  const rid2 = r2.json.data.run.id;
  await decideApproval(s, pid, rid2, (await waitApproval(s, pid, rid2, "prd")).id, "approve");
  await decideApproval(s, pid, rid2, (await waitApproval(s, pid, rid2, "spec")).id, "approve");
  const st2 = await waitRunStatus(s, pid, rid2, ["succeeded"]);
  check("无破坏性迭代 succeeded", st2 === "succeeded", st2);
  const d2 = await runDetailFull(s, pid, rid2);
  check("无破坏性路径未开破坏性确认", !d2.approvals.some((a) => a.kind === "destructive_migration"),
    JSON.stringify(d2.approvals.map((a) => a.kind)));

  // 路径二: 删字段 — spec 确认后停 awaiting_destructive, 清单呈现, 确认后继续
  const r3 = await createRunManual(s, pid, "删除字段 due_date");
  const rid3 = r3.json.data.run.id;
  await decideApproval(s, pid, rid3, (await waitApproval(s, pid, rid3, "prd")).id, "approve");
  await decideApproval(s, pid, rid3, (await waitApproval(s, pid, rid3, "spec")).id, "approve");
  const destApproval = await waitApproval(s, pid, rid3, "destructive_migration");
  const d3 = await runDetailFull(s, pid, rid3);
  check("删字段停 awaiting_destructive", d3.run.status === "awaiting_destructive", d3.run.status);
  check("待确认清单含 due_date 删除项", (d3.run.destructiveChanges ?? []).some(
    (c) => c.kind === "field_removed" && c.name === "due_date",
  ), JSON.stringify(d3.run.destructiveChanges));
  await decideApproval(s, pid, rid3, destApproval.id, "approve");
  const st3 = await waitRunStatus(s, pid, rid3, ["succeeded"]);
  check("确认删除后 succeeded", st3 === "succeeded", st3);
  let d = await detail(s, pid);
  const home3 = await (await fetch(d.preview.url!.replace(/\/$/, ""))).text();
  check("确认删除后页面无 due_date 输入项", !home3.includes('name="due_date"'));
  const d3b = await runDetailFull(s, pid, rid3);
  check("处置后待确认清单清空", d3b.run.destructiveChanges === null, JSON.stringify(d3b.run.destructiveChanges));

  // 路径三: 改型 + 拒绝 — 剔除破坏性增量后继续, 字段类型保持基线
  const r4 = await createRunManual(s, pid, "done 改成文本");
  const rid4 = r4.json.data.run.id;
  await decideApproval(s, pid, rid4, (await waitApproval(s, pid, rid4, "prd")).id, "approve");
  await decideApproval(s, pid, rid4, (await waitApproval(s, pid, rid4, "spec")).id, "approve");
  const dest4 = await waitApproval(s, pid, rid4, "destructive_migration");
  const d4 = await runDetailFull(s, pid, rid4);
  check("改型清单含 done 类型变更", (d4.run.destructiveChanges ?? []).some(
    (c) => c.kind === "field_type_changed" && c.name === "done" && c.fromType === "boolean" && c.toType === "text",
  ), JSON.stringify(d4.run.destructiveChanges));
  await decideApproval(s, pid, rid4, dest4.id, "reject");
  const st4 = await waitRunStatus(s, pid, rid4, ["succeeded"]);
  check("拒绝改型后 run 继续并 succeeded (未取消)", st4 === "succeeded", st4);
  d = await detail(s, pid);
  const home4 = await (await fetch(d.preview.url!.replace(/\/$/, ""))).text();
  check("拒绝改型后 done 仍为勾选框", home4.includes('name="done"') && home4.includes('type="checkbox"'));
}

async function main(): Promise<void> {
  await rm(DATA_DIR, { recursive: true, force: true });
  await rm(PROJECTS_DIR, { recursive: true, force: true });
  await mkdir(DATA_DIR, { recursive: true });
  await execFileP("chown", ["-R", "atomspg:atomspg", DATA_DIR]);
  const asPg = (bin: string, args: string[]) =>
    execFileP("runuser", ["-u", "atomspg", "--", bin, ...args]);
  await asPg(`${PG_BIN}/initdb`, ["-D", DATA_DIR, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "-o", `-p ${PG_PORT} -k /tmp`, "-l", "/tmp/atoms-pg-e2e-p2.log", "start"]);
  const admin = new Client({ connectionString: `postgres://postgres@127.0.0.1:${PG_PORT}/postgres` });
  await admin.connect();
  await admin.query("create database atoms_p2");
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
      SANDBOX_PORT_START: "19300",
      SANDBOX_PORT_END: "19399",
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
    try {
      await scenarioA(s, pg);
    } catch (e) {
      failures += 1;
      console.log(`  FAIL scenario A threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      await scenarioB(s, pg);
    } catch (e) {
      failures += 1;
      console.log(`  FAIL scenario B threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      await scenarioC(s);
    } catch (e) {
      failures += 1;
      console.log(`  FAIL scenario C threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    await pg.end();
  } finally {
    server.kill("SIGTERM");
    await execFileP("pkill", ["-f", PROJECTS_DIR]).catch(() => undefined);
    await execFileP("runuser", ["-u", "atomspg", "--", `${PG_BIN}/pg_ctl`, "-D", DATA_DIR, "stop", "-m", "fast"])
      .catch(() => undefined);
  }
  console.log(failures === 0 ? "\nP2 E2E ALL GREEN" : `\nP2 E2E FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
