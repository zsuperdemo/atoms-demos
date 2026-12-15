/**
 * 极限并发、故障注入、对抗模糊与变异验证套件 (extreme.chaos.ts)。
 * 独立端口: PG 55455 / HTTP 18095 / 沙箱 19800–19829; 严格 try/finally 清理。
 * 覆盖 docs/extreme/VERDICT.md 未探查缺陷面:
 *   1. 并发竞态压测 (10 并发建 run 单活跃锁 + stop/rollback/decide 竞态)
 *   2. 并发 AppData CRUD 混合负载 (25 并发写 + 并发 PUT/DELETE/分页 GET)
 *   3. 沙箱 SIGKILL 故障注入 + 8 并发请求单飞唤醒恢复
 *   4. 对抗与长尾边界模糊 (XSS/SQLi/Emoji-CJK/2000字需求/0B与>5MB上传/多路慢SSE)
 *   5. 程序化 Codegen 与安全扫描变异验证 (>=12 个变异体, 要求 100% 击杀率)
 */
import { rm } from "node:fs/promises";
import type { Client } from "pg";
import type { Spec } from "@atoms/shared";
import {
  codegenAddedColumnsSql,
  codegenDestructiveChanges,
  runCodegen,
  stripDestructiveChanges,
} from "../src/codegen/codegen.js";
import { scanAppFiles } from "../src/security/scan.js";
import { bootSuite, createCheck, makeClient, sleep, type Session } from "./harness.js";
import { killByCommandLine, listCommandLines, scratchPath, tmpLog } from "./pg-env.js";

const PG_PORT = 55455;
const HTTP_PORT = 18095;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const DATA_DIR = scratchPath("atoms-pg-data-extreme-chaos");
const PROJECTS_DIR = scratchPath("atoms-projects-extreme-chaos");

const { check, bump, finish } = createCheck();
const { guest, api, waitRunStatus } = makeClient(BASE, { waitTimeoutMs: 120_000 });

async function createProject(s: Session, name: string): Promise<string> {
  const res = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name },
  );
  check(`建项目 ${name} 201`, res.status === 201, String(res.status));
  return res.json.data.project.id;
}

async function buildAutoApp(s: Session, name: string, requirement: string): Promise<{ pid: string; previewBase: string }> {
  const pid = await createProject(s, name);
  const runRes = await api<{ data: { run: { id: string } } }>(
    s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement, autoApprove: true },
  );
  const st = await waitRunStatus(s, pid, runRes.json.data.run.id, ["succeeded"]);
  check(`${name} run succeeded`, st === "succeeded", st);
  const det = await api<{ data: { preview: { url: string | null } } }>(s, "GET", `/api/projects/${pid}/detail`);
  const previewUrl = det.json.data.preview.url ?? "";
  check(`${name} 预览地址就绪`, previewUrl.startsWith(`/p/${pid}-`), previewUrl);
  return { pid, previewBase: `${BASE}${previewUrl.replace(/\/$/, "")}` };
}

// ---------- Check Group 1: 并发竞态压测 ----------
async function testConcurrentCreateRuns(s: Session, pg: Client): Promise<void> {
  const pid = await createProject(s, "Chaos-RunRace");
  const burst = Array.from({ length: 10 }, (_, i) =>
    api<{ data?: { run?: { id: string } }; error?: { code?: string } }>(
      s, "POST", `/api/projects/${pid}/runs`,
      { clientId: crypto.randomUUID(), requirement: `做一个待办事项应用-${i}`, autoApprove: false },
    ),
  );
  const results = await Promise.all(burst);
  const created = results.filter((r) => r.status === 201);
  const conflicts = results.filter((r) => r.status === 409 && r.json.error?.code === "RUN_ACTIVE");
  const serverErrors = results.filter((r) => r.status >= 500);

  check("G1 10 并发建 run 严格仅 1 个返回 201", created.length === 1, `201=${created.length}`);
  check("G1 其余 9 个返回 409 RUN_ACTIVE", conflicts.length === 9,
    JSON.stringify(results.map((r) => `${r.status}:${r.json.error?.code ?? "ok"}`)));
  check("G1 10 并发建 run 零 500", serverErrors.length === 0, `5xx=${serverErrors.length}`);

  const dbActive = await pg.query<{ n: number }>(
    `select count(*)::int as n from runs
     where project_id = $1 and status not in ('succeeded','succeeded_with_issues','failed','cancelled')
       and slot_released = false`,
    [pid],
  );
  check("G1 DB 直查严格仅 1 条活跃 run", dbActive.rows[0]?.n === 1, JSON.stringify(dbActive.rows[0]));

  const winId = created[0]?.json.data?.run?.id;
  if (winId) {
    await waitRunStatus(s, pid, winId, ["awaiting_prd"], 30_000);
    await api(s, "POST", `/api/projects/${pid}/runs/${winId}/stop`);
  }
}

async function testStopRollbackDecideRace(s: Session, pg: Client): Promise<void> {
  const { pid } = await buildAutoApp(s, "Chaos-RaceV1", "做一个待办事项应用");
  const iter = await api<{ data: { run: { id: string } } }>(
    s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement: "在待办应用里新增一个优先级字段 priority, 类型整数, 展示名 优先级", autoApprove: false },
  );
  const runId = iter.json.data.run.id;
  const st = await waitRunStatus(s, pid, runId, ["awaiting_prd"], 30_000);
  check("G1 竞态迭代到达 awaiting_prd", st === "awaiting_prd", st);
  const runDet = await api<{ data: { approvals: { id: string; kind: string; decision: string | null }[] } }>(
    s, "GET", `/api/projects/${pid}/runs/${runId}`,
  );
  const apprId = runDet.json.data.approvals.find((a) => a.kind === "prd" && a.decision === null)!.id;

  const race = await Promise.all([
    api(s, "POST", `/api/projects/${pid}/runs/${runId}/stop`),
    api(s, "POST", `/api/projects/${pid}/versions/1/rollback`, {}),
    api(s, "POST", `/api/projects/${pid}/runs/${runId}/approvals/${apprId}`, { decision: "approve" }),
  ]);
  check("G1 stop+rollback+decide 并发零 500", race.every((r) => r.status < 500),
    JSON.stringify(race.map((r) => r.status)));

  await sleep(1500);
  const afterRun = await pg.query<{ status: string }>("select status from runs where id = $1", [runId]);
  const finalSt = afterRun.rows[0]?.status ?? "";
  const validStates = ["cancelled", "awaiting_spec", "building", "verifying", "delivering", "succeeded", "failed"];
  check("G1 竞态后 run 处于合法一致状态", validStates.includes(finalSt), finalSt);
  const detAfter = await api(s, "GET", `/api/projects/${pid}/detail`);
  check("G1 竞态后项目详情可读 200", detAfter.status === 200, String(detAfter.status));
  if (!["cancelled", "succeeded", "failed"].includes(finalSt)) {
    await api(s, "POST", `/api/projects/${pid}/runs/${runId}/stop`);
  }
}

async function groupConcurrencyRaceHammer(s: Session, pg: Client): Promise<void> {
  console.log("\n[Group 1] 并发竞态压测");
  await testConcurrentCreateRuns(s, pg);
  await testStopRollbackDecideRace(s, pg);
}

// ---------- Check Group 2: 并发 AppData CRUD 负载 ----------
async function groupConcurrentAppDataLoad(
  s: Session, pg: Client,
): Promise<{ pid: string; previewBase: string; expectedCount: number }> {
  console.log("\n[Group 2] 并发 AppData CRUD 负载");
  const { pid, previewBase } = await buildAutoApp(s, "Chaos-CrudLoad", "做一个待办事项应用");

  const writes = await Promise.all(
    Array.from({ length: 25 }, (_, i) =>
      fetch(`${previewBase}/api/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: `chaos-row-${i}`, done: i % 2 === 0 }),
        signal: AbortSignal.timeout(15_000),
      }).then(async (r) => ({ status: r.status, body: (await r.json().catch(() => ({}))) as { data?: { item?: { id: string | number } } } })),
    ),
  );
  const ids = writes
    .map((w) => Number(w.body.data?.item?.id))
    .filter((id) => Number.isInteger(id) && id > 0);
  check("G2 25 并发 POST 全部 201 且无 500",
    writes.every((w) => w.status === 201) && new Set(ids).size === 25,
    `ok=${writes.filter((w) => w.status === 201).length} uniqueIds=${new Set(ids).size}`);

  const putReqs = ids.slice(0, 8).map((id, idx) =>
    fetch(`${previewBase}/api/items/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: `updated-${idx}`, done: true }),
      signal: AbortSignal.timeout(15_000),
    }).then((r) => ({ kind: "put", status: r.status })),
  );
  const delReqs = ids.slice(8, 15).map((id) =>
    fetch(`${previewBase}/api/items/${id}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(15_000),
    }).then((r) => ({ kind: "del", status: r.status })),
  );
  const getReqs = Array.from({ length: 10 }, (_, i) =>
    fetch(`${previewBase}/api/items?limit=10&offset=${(i % 2) * 10}`, {
      signal: AbortSignal.timeout(15_000),
    }).then(async (r) => {
      const json = (await r.json().catch(() => ({}))) as { data?: { items?: unknown[]; total?: number } };
      return { kind: "get", status: r.status, len: json.data?.items?.length ?? -1 };
    }),
  );
  const mixed = await Promise.all([...putReqs, ...delReqs, ...getReqs]);
  const puts = mixed.filter((m) => m.kind === "put");
  const dels = mixed.filter((m) => m.kind === "del");
  const gets = mixed.filter((m) => m.kind === "get");
  check("G2 并发 PUT/DELETE/分页 GET 零 500", mixed.every((m) => m.status < 500), JSON.stringify(mixed));
  check("G2 8 PUT=200 且 7 DELETE=204 且 10 GET=200(<=10条)",
    puts.length === 8 && puts.every((m) => m.status === 200)
    && dels.length === 7 && dels.every((m) => m.status === 204)
    && gets.length === 10 && gets.every((m) => m.status === 200 && (m as { len: number }).len <= 10),
    JSON.stringify(mixed));

  const finalRes = await fetch(`${previewBase}/api/items?limit=50&offset=0`, { signal: AbortSignal.timeout(15_000) });
  const finalData = ((await finalRes.json()) as { data: { items: Record<string, unknown>[]; total: number } }).data;
  const expectedCount = 25 - 7;
  check("G2 存活行数与 total 精确一致 (18)",
    finalData.items.length === expectedCount && finalData.total === expectedCount,
    `items=${finalData.items.length} total=${finalData.total}`);
  const updatedCount = finalData.items.filter((r) => String(r["title"] ?? "").startsWith("updated-") && r["done"] === true).length;
  check("G2 8 条更新记录内容完整无损", updatedCount === 8, `updated=${updatedCount}`);

  const tbl = await pg.query<{ table_name: string }>(
    `select table_name from information_schema.tables where table_schema = $1 and table_type = 'BASE TABLE'`,
    [`app_${pid}`],
  );
  const pgCount = await pg.query<{ n: number }>(`select count(*)::int as n from "app_${pid}"."${tbl.rows[0]!.table_name}"`);
  check("G2 PG 直查行数与 API total 一致", pgCount.rows[0]?.n === expectedCount, JSON.stringify(pgCount.rows[0]));
  return { pid, previewBase, expectedCount };
}

// ---------- Check Group 3: 沙箱 SIGKILL 故障注入与单飞唤醒 ----------
async function findSandboxProcs(pid: string): Promise<{ pid: number; cmd: string }[]> {
  const marker = `${PROJECTS_DIR}/${pid}/`;
  const all = await listCommandLines();
  return all.filter((p) => p.cmd.includes(marker) && p.cmd.includes("server.mjs"));
}

async function groupSandboxSigkillRecovery(
  pid: string, previewBase: string, expectedCount: number, pg: Client,
): Promise<void> {
  console.log("\n[Group 3] 沙箱 SIGKILL 故障注入与单飞恢复");
  const beforeProcs = await findSandboxProcs(pid);
  const rowBefore = await pg.query<{ pid: number | null }>("select pid from sandboxes where project_id = $1", [pid]);
  const targetPid = beforeProcs[0]?.pid ?? rowBefore.rows[0]?.pid ?? 0;
  check("G3 定位到存活沙箱子进程 PID", targetPid > 0 && beforeProcs.length === 1,
    `procs=${JSON.stringify(beforeProcs)} dbPid=${rowBefore.rows[0]?.pid}`);

  process.kill(targetPid, "SIGKILL");
  for (let i = 0; i < 20; i++) {
    const aliveNow = await findSandboxProcs(pid);
    if (!aliveNow.some((p) => p.pid === targetPid)) break;
    await sleep(50);
  }

  const burst = await Promise.all(
    Array.from({ length: 8 }, () =>
      fetch(`${previewBase}/api/items?limit=50&offset=0`, { signal: AbortSignal.timeout(20_000) })
        .then(async (r) => ({
          status: r.status,
          data: ((await r.json().catch(() => ({}))) as { data?: { items?: unknown[]; total?: number } }).data,
        })),
    ),
  );
  check("G3 SIGKILL 后 8 并发 GET 全部返回 200", burst.every((b) => b.status === 200),
    JSON.stringify(burst.map((b) => b.status)));
  check("G3 8 并发响应全部带完整持久化数据",
    burst.every((b) => b.data?.total === expectedCount && b.data?.items?.length === expectedCount),
    JSON.stringify(burst.map((b) => ({ len: b.data?.items?.length, total: b.data?.total }))));

  const afterProcs = await findSandboxProcs(pid);
  const newPid = afterProcs[0]?.pid ?? 0;
  check("G3 单飞唤醒严格只拉起 1 个新沙箱进程",
    afterProcs.length === 1 && newPid > 0 && newPid !== targetPid,
    `oldPid=${targetPid} after=${JSON.stringify(afterProcs)}`);
}

// ---------- Check Group 4: 对抗与长尾边界模糊 ----------
async function testAdversarialPayloads(previewBase: string, expectedBefore: number): Promise<void> {
  const xss = "<script>alert(1)</script><img onerror=x>";
  const sqli = "'; DROP TABLE items; --";
  const unicode = "🚀极限测试👨‍👩‍👧‍👦中文边界𠀀";

  const posts = await Promise.all([xss, sqli, unicode].map((title) =>
    fetch(`${previewBase}/api/items`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, done: false }),
      signal: AbortSignal.timeout(15_000),
    }).then((r) => r.status),
  ));
  check("G4 XSS/SQLi/Emoji-CJK 写入均 201 无 500", posts.every((s) => s === 201), JSON.stringify(posts));

  const listRes = await fetch(`${previewBase}/api/items?limit=100&offset=0`, { signal: AbortSignal.timeout(15_000) });
  const listData = ((await listRes.json()) as { data: { items: { title?: string }[]; total: number } }).data;
  const titles = new Set(listData.items.map((r) => r.title));
  check("G4 SQLi 未破坏表结构且三类对抗载荷原样读回",
    listData.total === expectedBefore + 3 && titles.has(xss) && titles.has(sqli) && titles.has(unicode),
    `total=${listData.total} expected=${expectedBefore + 3}`);

  const home = await fetch(`${previewBase}/`, { signal: AbortSignal.timeout(15_000) });
  const html = await home.text();
  const csp = home.headers.get("content-security-policy") ?? "";
  check("G4 预览页 200 且带 CSP sandbox 隔离头且无未转义 XSS",
    home.status === 200 && csp.startsWith("sandbox ") && !csp.includes("allow-same-origin") && !html.includes(xss),
    `status=${home.status} csp=${csp}`);
}

async function readSlowSseSubscriber(
  s: Session, pid: string, delayMs: number, wantCount: number,
): Promise<{ status: number; contentType: string; seqs: number[]; types: string[] }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  const seqs: number[] = [];
  const types: string[] = [];
  let status = 0;
  let contentType = "";
  try {
    const res = await fetch(`${BASE}/api/projects/${pid}/events?after=0`, {
      headers: { cookie: s.cookie },
      signal: ctrl.signal,
    });
    status = res.status;
    contentType = res.headers.get("content-type") ?? "";
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (delayMs > 0) await sleep(delayMs);
      buf += decoder.decode(value, { stream: true });
      const frames = buf.split("\n\n");
      buf = frames.pop() ?? "";
      for (const frame of frames) {
        const line = frame.split("\n").find((l) => l.startsWith("data:"));
        if (!line) continue;
        try {
          const ev = JSON.parse(line.slice(5)) as { seq?: number; type?: string };
          if (typeof ev.seq === "number" && ev.type) {
            seqs.push(ev.seq);
            types.push(ev.type);
          }
        } catch { /* ignore heartbeat */ }
      }
      if (types.filter((t) => t === "file.uploaded").length >= wantCount) break;
    }
  } catch { /* abort expected */ } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
  return { status, contentType, seqs, types };
}

async function testBoundaryInputsAndSlowSse(s: Session): Promise<void> {
  const pid = await createProject(s, "Chaos-Boundary");

  const maxReq = `做一个待办清单应用，${"测".repeat(2000 - "做一个待办清单应用，".length)}`;
  const r2000 = await api<{ data?: { run?: { id: string } } }>(
    s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement: maxReq, autoApprove: false },
  );
  check("G4 2000 字上限需求接受 201", r2000.status === 201 && maxReq.length === 2000, String(r2000.status));
  if (r2000.json.data?.run?.id) {
    await waitRunStatus(s, pid, r2000.json.data.run.id, ["awaiting_prd", "failed", "cancelled"], 30_000);
    await api(s, "POST", `/api/projects/${pid}/runs/${r2000.json.data.run.id}/stop`);
  }
  const r2001 = await api(s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement: `${maxReq}超`, autoApprove: false });
  check("G4 2001 字超长需求拒绝 422 无 500", r2001.status === 422, String(r2001.status));

  const upload = async (name: string, bytes: Uint8Array) => {
    const fd = new FormData();
    fd.append("file", new File([bytes], name, { type: "text/plain" }));
    return fetch(`${BASE}/api/projects/${pid}/files`, {
      method: "POST",
      headers: { cookie: s.cookie, "x-atoms-csrf": s.csrf },
      body: fd,
      signal: AbortSignal.timeout(15_000),
    });
  };
  const emptyUp = await upload("empty.txt", new Uint8Array(0));
  check("G4 0 字节文件上传不崩溃 201", emptyUp.status === 201, String(emptyUp.status));
  const hugeUp = await upload("huge.txt", new Uint8Array(5 * 1024 * 1024 + 4096));
  check("G4 >5MB 超大文件上传被拒 413/422 无 500", hugeUp.status === 413 || hugeUp.status === 422, String(hugeUp.status));

  const subPromises = [
    readSlowSseSubscriber(s, pid, 0, 3),
    readSlowSseSubscriber(s, pid, 0, 3),
    readSlowSseSubscriber(s, pid, 120, 3),
    readSlowSseSubscriber(s, pid, 180, 3),
  ];
  await sleep(300);
  await Promise.all([
    upload("sse1.txt", new Uint8Array([65])),
    upload("sse2.txt", new Uint8Array([66])),
    upload("sse3.txt", new Uint8Array([67])),
  ]);
  const subs = await Promise.all(subPromises);
  const allMonotonic = subs.every((sub) => sub.seqs.every((v, i) => i === 0 || v > sub.seqs[i - 1]!));
  check("G4 4 路并发+慢消费者 SSE 全部 200 且事件有序完整",
    subs.every((sub) => sub.status === 200 && sub.contentType.includes("text/event-stream")
      && sub.types.filter((t) => t === "file.uploaded").length >= 3) && allMonotonic,
    JSON.stringify(subs.map((x) => ({ st: x.status, n: x.types.length }))));
  const hz = await fetch(`${BASE}/healthz`, { signal: AbortSignal.timeout(5_000) });
  check("G4 慢 SSE 断开后服务保持健康 200", hz.ok, String(hz.status));
}

async function groupAdversarialFuzzing(s: Session, previewBase: string, expectedBefore: number): Promise<void> {
  console.log("\n[Group 4] 对抗与长尾边界模糊");
  await testAdversarialPayloads(previewBase, expectedBefore);
  await testBoundaryInputsAndSlowSse(s);
}

// ---------- Check Group 5: 程序化 Codegen 与安全扫描变异验证 ----------
const BASE_SPEC: Spec = {
  version: 1,
  core: {
    appName: "变异夹具",
    entity: {
      name: "book",
      label: "图书",
      table: "books",
      fields: [
        { name: "title", label: "书名", type: "text", required: true },
        { name: "author", label: "作者", type: "text", required: false },
        { name: "price", label: "价格", type: "decimal", required: false },
      ],
    },
    endpoints: [{ method: "GET", path: "/api/items", purpose: "列表" }],
    pages: [{ path: "/", purpose: "首页" }],
    design: { primaryColor: "#13524E", density: "comfortable" },
  },
  filePlan: [{ path: "db/schema.sql", generator: "codegen", dependency: "narrow", purpose: "表结构" }],
  deps: { packages: [] },
};

function runCodegenMutants(): { name: string; killed: boolean; detail?: string }[] {
  const out: { name: string; killed: boolean; detail?: string }[] = [];

  const m1Spec = structuredClone(BASE_SPEC);
  m1Spec.core.entity.fields.push({ name: "id", label: "编号", type: "integer", required: true });
  const m1Sql = runCodegen("abcd1234", m1Spec).schemaSql;
  out.push({ name: "M01 codegen 过滤保留字段 id 防重复列", killed: !m1Sql.includes('"id" bigint'), detail: m1Sql });

  const m2Spec = structuredClone(BASE_SPEC);
  m2Spec.core.entity.table = "select";
  m2Spec.core.entity.fields = [
    { name: "from", label: "来源", type: "text", required: true },
    { name: "where", label: "位置", type: "text", required: false },
  ];
  const m2Sql = runCodegen("abcd1234", m2Spec).schemaSql;
  out.push({
    name: "M02 codegen 保留字表名与列名全双引号转义",
    killed: m2Sql.includes('"app_abcd1234"."select"') && m2Sql.includes('"from" text not null') && m2Sql.includes('"where" text'),
  });

  const m3Next = structuredClone(BASE_SPEC);
  m3Next.core.entity.fields.push(
    { name: "priority", label: "优先级", type: "integer", required: false },
    { name: "updated_at", label: "更新时间", type: "text", required: false },
  );
  const m3Sql = codegenAddedColumnsSql("abcd1234", BASE_SPEC, m3Next);
  out.push({
    name: "M03 addedColumnsSql 只发新增普通列且忽略保留列",
    killed: m3Sql.includes('add column if not exists "priority" bigint;') && !m3Sql.includes('"updated_at"') && !m3Sql.includes('"title"'),
  });

  const m4Next = structuredClone(BASE_SPEC);
  m4Next.core.entity.fields = [
    { name: "title", label: "书名", type: "text", required: true },
    { name: "price", label: "价格", type: "text", required: false },
  ];
  const m4Changes = codegenDestructiveChanges(BASE_SPEC, m4Next);
  out.push({
    name: "M04 destructiveChanges 同时捕获删列与改型",
    killed: m4Changes.some((c) => c.kind === "field_removed" && c.name === "author")
      && m4Changes.some((c) => c.kind === "field_type_changed" && c.name === "price"),
  });

  const m5Next = structuredClone(m4Next);
  m5Next.core.entity.fields.push({ name: "sku", label: "编码", type: "text", required: false });
  const stripped = stripDestructiveChanges(BASE_SPEC, m5Next);
  out.push({
    name: "M05 stripDestructiveChanges 复原破坏项且保留新增列",
    killed: codegenDestructiveChanges(BASE_SPEC, stripped).length === 0
      && stripped.core.entity.fields.some((f) => f.name === "sku"),
  });
  return out;
}

function runScanMutants(): { name: string; killed: boolean; detail?: string }[] {
  const sk = ["sk", "chaos9876543210abcdef1234"].join("-");
  const ghp = ["ghp", "1234567890abcdefghijklmno"].join("_");
  const akia = ["AK", "IAIOSFODNN7CHAOS12"].join("");
  const out: { name: string; killed: boolean; detail?: string }[] = [];

  const m6 = scanAppFiles([
    { path: "m6a.js", content: `const a = "${sk}";` },
    { path: "m6b.js", content: `const b = "${ghp}";` },
    { path: "m6c.js", content: `const c = "${akia}";` },
  ]);
  out.push({
    name: "M06 scan 捕获 sk-/ghp_/AKIA 三类真密钥且 snippet 脱敏",
    killed: m6.some((f) => f.rule === "sk-key-literal")
      && m6.some((f) => f.rule === "github-token")
      && m6.some((f) => f.rule === "aws-access-key")
      && m6.every((f) => !f.snippet.includes("9876543210")),
  });

  const b64url = Buffer.from(`secret=${sk}?x=~>`, "utf8").toString("base64url");
  const m7 = scanAppFiles([{ path: "m7.js", content: `const v = "${b64url}";` }]);
  out.push({
    name: "M07 scan 捕获 base64url 编码藏匿密钥",
    killed: m7.some((f) => f.rule === "encoded-secret" && f.severity === "critical"),
  });

  const uriEnc = `key=${encodeURIComponent(sk).replace("-", "%2D")}`;
  const m8 = scanAppFiles([{ path: "m8.js", content: `const u = "${uriEnc}";` }]);
  out.push({
    name: "M08 scan 捕获 URI 编码藏匿密钥",
    killed: m8.some((f) => f.rule === "encoded-secret"),
  });

  const m9 = scanAppFiles(
    [{ path: "m9.sql", content: `select * from app_beef9999.tasks;` }],
    { projectId: "abcd1234" },
  );
  out.push({
    name: "M09 scan 捕获跨项目 schema 引用 (critical)",
    killed: m9.some((f) => f.rule === "cross-schema-access" && f.severity === "critical"),
  });

  const m10 = scanAppFiles(
    [{ path: "m10.js", content: `const q = "select * from deployments join sessions on true";` }],
    { projectId: "abcd1234" },
  );
  out.push({
    name: "M10 scan 捕获平台表直引 (deployments/sessions)",
    killed: m10.filter((f) => f.rule === "platform-table-access" && f.severity === "high").length >= 2,
  });

  const highEnt = ["Qp9!", "vX2@", "mK7#", "zR4$", "nL8%", "wT3^", "cB6&"].join("");
  const m11Hit = scanAppFiles([{ path: "m11.js", content: `const r = "${highEnt}";` }]);
  const m11Safe = scanAppFiles([{ path: "m11s.js", content: `const u = "550e8400-e29b-41d4-a716-446655440000";` }]);
  out.push({
    name: "M11 scan 捕获高熵串且放行良性 UUID",
    killed: m11Hit.some((f) => f.rule === "high-entropy-string")
      && !m11Safe.some((f) => f.rule === "high-entropy-string"),
  });

  const ownVal = ["own", "platform", "secret", "8877665544332211"].join("_");
  const m12 = scanAppFiles(
    [{ path: "m12.js", content: `console.log("${ownVal}");` }],
    { ownSecrets: [{ label: "数据库口令", value: ownVal }] },
  );
  out.push({
    name: "M12 scan 捕获自有凭据泄露且 snippet 零明文泄漏",
    killed: m12.some((f) => f.rule === "own-secret-value" && f.severity === "critical")
      && m12.every((f) => !f.snippet.includes("887766")),
  });
  return out;
}

function groupMutationVerification(): void {
  console.log("\n[Group 5] 程序化 Codegen 与安全扫描变异验证");
  const results = [...runCodegenMutants(), ...runScanMutants()];
  for (const r of results) {
    check(r.name, r.killed, r.detail);
  }
  const killed = results.filter((r) => r.killed).length;
  check(`G5 变异体 100% 击杀率 (${killed}/${results.length})`, killed === results.length && results.length >= 12);
}

async function main(): Promise<void> {
  const suite = await bootSuite({
    pgPort: PG_PORT,
    dataDir: DATA_DIR,
    httpPort: HTTP_PORT,
    dbName: "atoms_extreme_chaos",
    projectsDir: PROJECTS_DIR,
    sandboxStart: 19800,
    sandboxEnd: 19829,
    pgLogFile: tmpLog("atoms-pg-extreme-chaos.log"),
    env: { PLATFORM_INTERNAL_URL: BASE, SANDBOX_POOL_SIZE: "0" },
  });
  let pg: Client | null = null;
  try {
    const s = await guest();
    pg = await suite.pgClient();
    await groupConcurrencyRaceHammer(s, pg);
    const { pid, previewBase, expectedCount } = await groupConcurrentAppDataLoad(s, pg);
    await groupSandboxSigkillRecovery(pid, previewBase, expectedCount, pg);
    await groupAdversarialFuzzing(s, previewBase, expectedCount);
    groupMutationVerification();
  } catch (e) {
    bump();
    console.log(`  FAIL extreme.chaos threw: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
  } finally {
    await pg?.end().catch(() => undefined);
    await suite.stop().catch(() => undefined);
    await killByCommandLine(PROJECTS_DIR).catch(() => undefined);
    await rm(PROJECTS_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
    await rm(DATA_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
  }
  finish("EXTREME CHAOS");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
