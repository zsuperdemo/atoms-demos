/**
 * P2 端到端验收: 对话迭代 run / 版本回滚 / 基础发布+安全扫描门。
 * 真实 PG (手工集群) + 真实 HTTP + 子进程沙箱, DeterministicFakeProvider (零付费)。
 * 场景 A: v1 待办 → 迭代加 priority 字段 (旧数据仍在, 新功能可用, PG 列存在)
 *         → 回滚 v1 (页面回到 v1, 数据不动, 锚点落账) → 从回滚点再迭代 (基线取回滚版本)。
 * 场景 B: 干净项目直发成功 → 埋假密钥被扫描拦下 (blocked 留痕)
 *         → Publish Anyway 放行 (publish_anyway 留痕) → 清除后复扫发布 (resolved)。
 */
import { writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import type { Client } from "pg";
import { bootSuite, createCheck, makeClient, readZip, sleep, type Session } from "./harness.js";
import { scratchPath, tmpLog } from "./pg-env.js";

const PG_PORT = 55435;
const DATA_DIR = scratchPath("atoms-pg-data-e2e-p2");
const HTTP_PORT = 18083;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const PROJECTS_DIR = scratchPath("atoms-projects-e2e-p2");

const { check, bump, finish } = createCheck();
const { guest, api, waitRunStatus } = makeClient(BASE, { waitTimeoutMs: 120_000 });

interface DetailShape {
  preview: { url: string | null };
  latestVersionNo: number | null;
  versions: { no: number; anchorMessageId: string | null; summary: string }[];
  publish: { versionNo: number; url: string | null } | null;
  openFindings: { rule: string; hash: string }[];
  scanAlert: { versionNo: number; criticalCount: number } | null;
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

async function verifyIteratePriority(s: Session, pid: string, pg: Client): Promise<void> {
  const r2 = await createRunAuto(s, pid, "在待办应用里新增一个优先级字段 priority, 类型整数, 展示名 优先级");
  check("迭代 run kind=iterate", r2.json.data.run.kind === "iterate", r2.json.data.run.kind);
  const st2 = await waitRunStatus(s, pid, r2.json.data.run.id, ["succeeded"]);
  check("迭代 run succeeded", st2 === "succeeded", st2);
  const d = await detail(s, pid);
  check("迭代后版本=2", d.latestVersionNo === 2 && d.versions.length === 2, JSON.stringify(d.latestVersionNo));
  const base2 = `${BASE}${d.preview.url!.replace(/\/$/, "")}`;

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
}

async function verifyRollbackAndExport(s: Session, pid: string): Promise<void> {
  const rb = await api<{ data: { version: { no: number; anchorMessageId: string | null } } }>(
    s, "POST", `/api/projects/${pid}/versions/1/rollback`,
  );
  check("回滚 200 且落新版本行", rb.status === 200 && rb.json.data.version.no === 3, JSON.stringify(rb.json).slice(0, 200));
  check("回滚版本带对话锚点", !!rb.json.data.version.anchorMessageId);
  const d = await detail(s, pid);
  check("回滚后当前版本=3 (restore 行)", d.latestVersionNo === 3 && d.versions.length === 3, JSON.stringify(d.latestVersionNo));
  const base3 = `${BASE}${d.preview.url!.replace(/\/$/, "")}`;
  const home3 = await (await fetch(base3)).text();
  check("回滚后页面回到 v1 (无 priority 输入项)", !home3.includes('name="priority"'));
  const listAfterRb = (await (await fetch(`${base3}/api/items`)).json() as { data: { items: Record<string, unknown>[] } }).data;
  check("回滚后数据不动 (两行仍在)", listAfterRb.items.some((r) => r["title"] === "迭代前数据")
    && listAfterRb.items.some((r) => r["title"] === "迭代后数据"), JSON.stringify(listAfterRb.items.map((i) => i["title"])));
  const msgs = await api<{ data: { items: { content: string }[] } }>(s, "GET", `/api/projects/${pid}/messages`);
  check("回滚动作进对话流", msgs.json.data.items.some((m) => m.content.includes("已回滚到版本 1")),
    JSON.stringify(msgs.json.data.items.map((m) => m.content.slice(0, 20))));
}

async function verifyExportVersions(s: Session, pid: string): Promise<void> {
  const exportZip = (no: string, cookie = s.cookie) =>
    fetch(`${BASE}/api/projects/${pid}/versions/${no}/export`, { headers: cookie ? { cookie } : {} });
  const ex2 = await exportZip("2");
  check("导出 v2: 200 + zip 附件头", ex2.status === 200
    && ex2.headers.get("content-type") === "application/zip"
    && ex2.headers.get("content-disposition") === `attachment; filename="app-${pid}-v2.zip"`
    && ex2.headers.get("cache-control") === "no-store",
    `${ex2.status} ${ex2.headers.get("content-type")} ${ex2.headers.get("content-disposition")}`);
  const zip2 = readZip(Buffer.from(await ex2.arrayBuffer()));
  const dir2 = `app-${pid}-v2/`;
  const expected = ["README.md", "app.json", "db/schema.sql", "server.mjs", "web/index.html"];
  check("导出包含页面/表结构/应用说明/运行脚本/说明文件", expected.every((f) => zip2.has(dir2 + f)),
    [...zip2.keys()].join(","));
  check("导出包不夹带版本库与运行日志", [...zip2.keys()].every((k) => k.startsWith(dir2) && !k.includes(".git") && !k.includes("sandbox.log")),
    [...zip2.keys()].join(","));
  check("导出的 v2 页面是 v2 的内容 (含 priority 输入项), 不是当前运行的那一版",
    (zip2.get(`${dir2}web/index.html`)?.toString("utf8") ?? "").includes('name="priority"'));
  check("导出的 v2 表结构含 priority 列", (zip2.get(`${dir2}db/schema.sql`)?.toString("utf8") ?? "").includes("priority"));
  check("说明文件中文未乱码且标明版本", (zip2.get(`${dir2}README.md`)?.toString("utf8") ?? "").includes("应用代码 (第 2 版)"),
    (zip2.get(`${dir2}README.md`)?.toString("utf8") ?? "").slice(0, 40));
  const zip1 = readZip(Buffer.from(await (await exportZip("1")).arrayBuffer()));
  check("导出的 v1 页面不含 priority 输入项",
    zip1.has(`app-${pid}-v1/web/index.html`) && !zip1.get(`app-${pid}-v1/web/index.html`)!.toString("utf8").includes('name="priority"'));
  check("导出不存在的版本 404", (await exportZip("99")).status === 404);
  check("导出版本号非法 422", (await exportZip("2abc")).status === 422);
  check("未登录导出 401", (await exportZip("2", "")).status === 401);
  const stranger = await guest();
  const exOther = await exportZip("2", stranger.cookie);
  check("别人的会话导不出我的代码", exOther.status === 404 || exOther.status === 403, String(exOther.status));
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
  const base1 = `${BASE}${d.preview.url!.replace(/\/$/, "")}`;
  const post1 = await fetch(`${base1}/api/items`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "迭代前数据", done: false }),
  });
  check("v1 写入一行 201", post1.status === 201, String(post1.status));

  await verifyIteratePriority(s, pid, pg);
  await verifyRollbackAndExport(s, pid);
  await verifyExportVersions(s, pid);

  const r3 = await createRunAuto(s, pid, "在待办应用里新增一个优先级字段 priority, 类型整数, 展示名 优先级");
  check("回滚后再迭代 kind=iterate", r3.json.data.run.kind === "iterate", r3.json.data.run.kind);
  const st3 = await waitRunStatus(s, pid, r3.json.data.run.id, ["succeeded"]);
  check("回滚后再迭代 succeeded", st3 === "succeeded", st3);
  d = await detail(s, pid);
  check("再迭代后版本=4", d.latestVersionNo === 4, JSON.stringify(d.latestVersionNo));
  const home4 = await (await fetch(`${BASE}${d.preview.url!}`)).text();
  check("v4 页面含 priority 输入项", home4.includes('name="priority"'));
}

async function verifyResolveAndWarningsPublish(s: Session, pid: string, pg: Client, dirtyPath: string): Promise<void> {
  await unlink(dirtyPath);
  const pub4 = await api<{ data: { publish: { status: string; decision: string } } }>(
    s, "POST", `/api/projects/${pid}/publish`, {},
  );
  check("清除后复扫发布 live/resolved", pub4.status === 200
    && pub4.json.data.publish.status === "live" && pub4.json.data.publish.decision === "resolved",
    JSON.stringify(pub4.json).slice(0, 200));
  let d = await detail(s, pid);
  check("E-08 复扫通过后待复扫清单自动销账", d.openFindings.length === 0,
    JSON.stringify(d.openFindings));
  d = await detail(s, pid);
  check("发布面仍为版本 1", d.publish?.versionNo === 1, JSON.stringify(d.publish));

  const warnPath = path.join(PROJECTS_DIR, pid, "app", "web", "notes-config.js");
  await writeFile(warnPath, `const cfg = { api_key: "<REDACTED_SECRET>" };\n`);
  const pub5 = await api<{ data: { publish: { status: string; decision: string; findings: { rule: string; severity: string }[] } } }>(
    s, "POST", `/api/projects/${pid}/publish`, {},
  );
  check("仅 high 发现直接发布 live/warnings", pub5.status === 200
    && pub5.json.data.publish.status === "live" && pub5.json.data.publish.decision === "warnings",
    JSON.stringify(pub5.json).slice(0, 240));
  check("warnings 发现含 high 级 secret-assignment",
    pub5.json.data.publish.findings.some((f) => f.rule === "secret-assignment" && f.severity === "high"),
    JSON.stringify(pub5.json.data.publish.findings));
  const scans2 = await pg.query(
    "select decision from security_scans where project_id = $1 order by created_at asc", [pid],
  );
  check("security_scans 账含 warnings",
    scans2.rows.map((r) => (r as { decision: string }).decision).includes("warnings"));
  await unlink(warnPath);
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
  const d = await detail(s, pid);
  check("detail 发布面 (version=1, url 非空)", d.publish?.versionNo === 1 && !!d.publish?.url,
    JSON.stringify(d.publish));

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

  const pub3 = await api<{ data: { publish: { status: string; decision: string; anywayReason: string | null; openFindings: { rule: string }[] } } }>(
    s, "POST", `/api/projects/${pid}/publish`, { confirmAnyway: true, anywayReason: "urgent" },
  );
  check("Publish Anyway 200 live", pub3.status === 200 && pub3.json.data.publish.status === "live",
    JSON.stringify(pub3.json).slice(0, 200));
  check("Publish Anyway decision 留痕", pub3.json.data.publish.decision === "publish_anyway",
    pub3.json.data.publish.decision);
  check("E-08 放行理由留痕 urgent", pub3.json.data.publish.anywayReason === "urgent",
    String(pub3.json.data.publish.anywayReason));
  check("E-08 urgent 放行发现入待复扫清单", pub3.json.data.publish.openFindings.length >= 1,
    JSON.stringify(pub3.json.data.publish.openFindings));
  const scans = await pg.query(
    "select decision from security_scans where project_id = $1 order by created_at asc", [pid],
  );
  const decisions = scans.rows.map((r) => (r as { decision: string }).decision);
  check("security_scans 账含 clean/blocked/publish_anyway",
    decisions.includes("clean") && decisions.includes("blocked") && decisions.includes("publish_anyway"),
    JSON.stringify(decisions));

  await verifyResolveAndWarningsPublish(s, pid, pg, dirtyPath);
}

type GovPubFn = (body: Record<string, unknown>) => Promise<{
  status: number;
  json: {
    data: { publish: { status: string; decision: string; anywayReason: string | null; findings: { rule: string }[]; openFindings: { rule: string }[] } };
    error?: { code?: string };
  };
}>;

async function verifyFalsePositiveAndScanAlert(
  s: Session, pid: string, leakPath: string, fakeKey: string, pub: GovPubFn,
): Promise<void> {
  await writeFile(leakPath, `const K = "${fakeKey}";\n`);
  const blk = await pub({});
  check("E-08 误报登记前同一问题仍被拦", blk.status === 409, JSON.stringify(blk.json).slice(0, 160));
  const fp = await pub({ confirmAnyway: true, anywayReason: "false-positive" });
  check("E-08 false-positive 放行 live", fp.status === 200 && fp.json.data.publish.status === "live",
    JSON.stringify(fp.json).slice(0, 200));
  let d = await detail(s, pid);
  check("E-08 误报项不进待复扫清单", d.openFindings.length === 0, JSON.stringify(d.openFindings));
  const after = await pub({});
  check("E-08 baseline 生效: 同一问题不再报 (findings 为空)", after.status === 200
    && after.json.data.publish.status === "live" && after.json.data.publish.findings.length === 0,
    JSON.stringify(after.json).slice(0, 240));
  await unlink(leakPath);

  const leak2Path = path.join(PROJECTS_DIR, pid, "app", "web", "leaked2.js");
  const fakeKey2 = "sk-" + "deedbeefdeedbeefdeedbeef42";
  await writeFile(leak2Path, `const K2 = "${fakeKey2}";\n`);
  const rescan = await pub({});
  check("E-08 发布后复扫新 critical 仍被拦", rescan.status === 409, JSON.stringify(rescan.json).slice(0, 160));
  d = await detail(s, pid);
  check("E-08 scanAlert 呈提示且发布面保留", d.scanAlert !== null
    && d.scanAlert.versionNo === 1 && d.scanAlert.criticalCount >= 1 && d.publish !== null,
    JSON.stringify(d.scanAlert));
  const rel2 = await pub({ confirmAnyway: true, anywayReason: "fix-later" });
  check("E-08 新发现 fix-later 放行 live", rel2.status === 200 && rel2.json.data.publish.status === "live",
    JSON.stringify(rel2.json).slice(0, 200));
  d = await detail(s, pid);
  check("E-08 入清单后 scanAlert 不再重复提示", d.scanAlert === null
    && d.openFindings.some((f) => f.rule === "sk-key-literal"),
    JSON.stringify({ alert: d.scanAlert, open: d.openFindings.length }));
  await unlink(leak2Path);
  const cleaned = await pub({});
  d = await detail(s, pid);
  check("E-08 全部修复后清单与提示双清", cleaned.status === 200
    && d.openFindings.length === 0 && d.scanAlert === null,
    JSON.stringify({ open: d.openFindings.length, alert: d.scanAlert }));
}

async function scenarioGovernance(s: Session, pg: Client): Promise<void> {
  console.log("\n[scenario B2] 放行治理 (E-08)");
  const proj = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: "P2-放行治理" },
  );
  const pid = proj.json.data.project.id;
  const r1 = await createRunAuto(s, pid, "做一个课程表应用, 记录课程和时间");
  const st1 = await waitRunStatus(s, pid, r1.json.data.run.id, ["succeeded"]);
  check("治理项目 run succeeded", st1 === "succeeded", st1);
  if (st1 !== "succeeded") return;

  const fakeKey = "sk-" + "cafebabecafebabecafebabe99";
  const leakPath = path.join(PROJECTS_DIR, pid, "app", "web", "leaked.js");
  await writeFile(leakPath, `const K = "${fakeKey}";\n`);
  const pub: GovPubFn = (body) => api(s, "POST", `/api/projects/${pid}/publish`, body);

  const noReason = await pub({ confirmAnyway: true });
  check("E-08 无理由放行被拒 422", noReason.status === 422
    && noReason.json.error?.code === "VALIDATION_FAILED", JSON.stringify(noReason.json).slice(0, 200));
  const badReason = await pub({ confirmAnyway: true, anywayReason: "whatever" });
  check("E-08 枚举外理由被拒 422", badReason.status === 422, JSON.stringify(badReason.json).slice(0, 160));

  const rel = await pub({ confirmAnyway: true, anywayReason: "fix-later", anywayNote: "先上线演示" });
  check("E-08 fix-later 放行 live/publish_anyway", rel.status === 200
    && rel.json.data.publish.status === "live" && rel.json.data.publish.decision === "publish_anyway",
    JSON.stringify(rel.json).slice(0, 240));
  let d = await detail(s, pid);
  check("E-08 detail 待复扫清单含该发现", d.openFindings.some((f) => f.rule === "sk-key-literal"),
    JSON.stringify(d.openFindings));
  const ledgerRows = await pg.query(
    "select state, reason, version_no from scan_finding_ledger where project_id = $1", [pid],
  );
  check("E-08 账本行 open/fix-later/绑版本 1", ledgerRows.rows.length >= 1
    && (ledgerRows.rows[0] as { state: string }).state === "open"
    && (ledgerRows.rows[0] as { reason: string }).reason === "fix-later"
    && (ledgerRows.rows[0] as { version_no: number }).version_no === 1,
    JSON.stringify(ledgerRows.rows));

  const again = await pub({});
  check("E-08 问题未修再发布仍 blocked", again.status === 409, JSON.stringify(again.json).slice(0, 160));
  d = await detail(s, pid);
  check("E-08 清单在复扫未过时保持", d.openFindings.length >= 1, JSON.stringify(d.openFindings));
  await unlink(leakPath);
  const fixed = await pub({});
  check("E-08 修复后发布 live", fixed.status === 200 && fixed.json.data.publish.status === "live",
    JSON.stringify(fixed.json).slice(0, 200));
  d = await detail(s, pid);
  check("E-08 修复后清单销账为空", d.openFindings.length === 0, JSON.stringify(d.openFindings));

  await verifyFalsePositiveAndScanAlert(s, pid, leakPath, fakeKey, pub);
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
  const home3 = await (await fetch(`${BASE}${d.preview.url!}`)).text();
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
  const home4 = await (await fetch(`${BASE}${d.preview.url!}`)).text();
  check("拒绝改型后 done 仍为勾选框", home4.includes('name="done"') && home4.includes('type="checkbox"'));
}

async function main(): Promise<void> {
  const suite = await bootSuite({
    pgPort: PG_PORT, dataDir: DATA_DIR, httpPort: HTTP_PORT, dbName: "atoms_p2",
    projectsDir: PROJECTS_DIR, sandboxStart: 19300, sandboxEnd: 19399,
    pgLogFile: tmpLog("atoms-pg-e2e-p2.log"),
  });
  try {
    const s = await guest();
    const pg = await suite.pgClient();
    try {
      await scenarioA(s, pg);
    } catch (e) {
      bump();
      console.log(`  FAIL scenario A threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      await scenarioB(s, pg);
    try {
      await scenarioGovernance(s, pg);
    } catch (e) {
      bump();
      console.log(`  FAIL scenario B2 threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    } catch (e) {
      bump();
      console.log(`  FAIL scenario B threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      await scenarioC(s);
    } catch (e) {
      bump();
      console.log(`  FAIL scenario C threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    await pg.end();
  } finally {
    await suite.stop();
  }
  finish("P2 E2E");
}

void main();
