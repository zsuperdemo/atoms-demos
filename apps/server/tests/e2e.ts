/**
 * P1 端到端验收 (判据预注册 T1): 真实 PG (手工集群) + 真实 HTTP + 子进程沙箱。
 * 5 样例需求逐例: 建项目 → run → (澄清) → PRD 审批 → Spec 审批 → 构建 →
 * 预览交互 (POST/GET) → 沙箱重启后数据仍在 → PG 直查行在 → 版本卡四要素。
 * 另测: SSE Last-Event-Id 续传 / 审批超时释放名额 / stop 终态 / reject / 文件上传白名单。
 * 零付费调用 (DeterministicFakeProvider)。逐例留证, 不只报总数。
 */
import type { Client } from "pg";
import { bootSuite, createCheck, makeClient, sleep, type Session } from "./harness.js";
import { scratchPath, tmpLog } from "./pg-env.js";

const PG_PORT = 55434;
const DATA_DIR = scratchPath("atoms-pg-data-e2e");
const HTTP_PORT = 18082;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const PROJECTS_DIR = scratchPath("atoms-projects-e2e");

const { check, bump, finish } = createCheck();
const { guest, api, waitRunStatus, readSse } = makeClient(BASE);

interface CaseDef {
  name: string;
  requirement: string;
  markerField: string;
  payload: Record<string, unknown>;
  clarify?: boolean;
  autoApprove?: boolean;
}

const CASES: CaseDef[] = [
  { name: "待办清单", requirement: "做一个待办事项应用", markerField: "title",
    payload: { title: "E2E买牛奶", done: false } },
  { name: "记账本", requirement: "做一个记账本应用，记录每天的消费支出", markerField: "item",
    payload: { item: "E2E午餐", amount: 25.5, category: "餐饮", spent_on: "2026-12-15" } },
  { name: "图书管理", requirement: "做一个图书管理应用", markerField: "title",
    payload: { title: "E2E三体", author: "刘慈欣" } },
  { name: "留言板(澄清回合)", requirement: "做个留言板", markerField: "content",
    payload: { author: "E2E访客", content: "E2E你好世界" }, clarify: true },
  { name: "库存表(自动确认)", requirement: "做一个库存管理应用", markerField: "name",
    payload: { name: "E2E螺丝", quantity: 100 }, autoApprove: true },
];

async function runCase(s: Session, def: CaseDef, pg: Client): Promise<void> {
  console.log(`\n[case] ${def.name}`);
  const proj = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: `E2E-${def.name}` },
  );
  check("建项目 201", proj.status === 201, String(proj.status));
  const pid = proj.json.data.project.id;

  const runRes = await api<{ data: { run: { id: string } } }>(
    s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement: def.requirement, autoApprove: def.autoApprove ?? false },
  );
  check("建 run 201", runRes.status === 201, String(runRes.status));
  const runId = runRes.json.data.run.id;

  if (def.clarify) {
    const st = await waitRunStatus(s, pid, runId, ["answering"], 30000);
    check("进入澄清回合 answering", st === "answering", st);
    const ans = await api(s, "POST", `/api/projects/${pid}/runs/${runId}/answer`, { skip: true });
    check("跳过澄清 200", ans.status === 200, String(ans.status));
  }

  if (!def.autoApprove) {
    let st = await waitRunStatus(s, pid, runId, ["awaiting_prd"], 30000);
    check("到达 PRD 审批点", st === "awaiting_prd", st);
    const detail1 = await api<{ data: { approvals: { id: string; kind: string; decision: string | null }[] } }>(
      s, "GET", `/api/projects/${pid}/runs/${runId}`,
    );
    const prdAppr = detail1.json.data.approvals.find((a) => a.kind === "prd" && a.decision === null);
    check("PRD 待审批项存在", !!prdAppr);
    const d1 = await api(s, "POST", `/api/projects/${pid}/runs/${runId}/approvals/${prdAppr!.id}`, { decision: "approve" });
    check("批准 PRD 200", d1.status === 200, String(d1.status));
    st = await waitRunStatus(s, pid, runId, ["awaiting_spec"], 30000);
    check("到达 Spec 审批点", st === "awaiting_spec", st);
    const detail2 = await api<{ data: { approvals: { id: string; kind: string; decision: string | null }[] } }>(
      s, "GET", `/api/projects/${pid}/runs/${runId}`,
    );
    const specAppr = detail2.json.data.approvals.find((a) => a.kind === "spec" && a.decision === null);
    const d2 = await api(s, "POST", `/api/projects/${pid}/runs/${runId}/approvals/${specAppr!.id}`, { decision: "approve" });
    check("批准 Spec 200", d2.status === 200, String(d2.status));
  }

  const finalStatus = await waitRunStatus(s, pid, runId, ["succeeded"], 120000);
  check("run succeeded", finalStatus === "succeeded", finalStatus);

  const detail = await api<{ data: { preview: { url: string | null }; latestVersion: { branch: string | null; testResult: unknown; previewUrl: string | null; summary: string } | null } }>(
    s, "GET", `/api/projects/${pid}/detail`,
  );
  const previewUrl = detail.json.data.preview.url;
  check("预览 URL 存在", !!previewUrl);
  // 对外地址是平台反代路径 (同源、带访问键), 不是沙箱的本机回环地址 —
  // 后者离开本机不可达, 部署后预览与发布链接即全部失效。
  check("预览地址是平台反代路径 /p/<项目id>-<访问键>/",
    new RegExp(`^/p/${pid}-[0-9a-f]{16}/$`).test(previewUrl ?? ""), String(previewUrl));
  check("详情不向浏览器暴露沙箱回环地址与端口",
    !JSON.stringify(detail.json.data).includes("127.0.0.1") && !("port" in detail.json.data.preview),
    JSON.stringify(detail.json.data.preview));
  const ver = detail.json.data.latestVersion;
  check("版本卡四要素 (分支/测试结果/预览链接/描述)",
    !!ver && !!ver.branch && !!ver.testResult && !!ver.previewUrl && ver.summary.length > 0,
    JSON.stringify(ver));

  check("版本卡预览链接即当前预览地址", ver?.previewUrl === previewUrl, String(ver?.previewUrl));
  const base = `${BASE}${previewUrl!.replace(/\/$/, "")}`;
  const home = await fetch(`${base}/`);
  const homeHtml = await home.text();
  check("预览首页 200 且含应用标题", home.status === 200 && homeHtml.includes("<h1>"), String(home.status));
  // 生成页用根绝对地址取数 (fetch("/api/items")); 挂到 /p/<键>/ 下须由
  // 注入的桥接脚本改写到本项目前缀, 否则会打到平台自己的 /api。
  check("预览页已注入本项目前缀的地址桥接",
    homeHtml.includes(`var B="${previewUrl!.replace(/\/$/, "")}"`));
  // 生成应用是不可信内容且与平台同源: 响应级 CSP sandbox 把它关进
  // 不透明源, 读不到平台 cookie、也调不动平台 API (含新标签页直接打开)。
  const csp = home.headers.get("content-security-policy") ?? "";
  check("预览响应带 CSP sandbox 且不放行同源",
    csp.startsWith("sandbox ") && !csp.includes("allow-same-origin"), csp);
  const noSlash = await fetch(base, { redirect: "manual" });
  check("预览地址缺尾斜杠 308 补全", noSlash.status === 308 && noSlash.headers.get("location") === previewUrl,
    `${noSlash.status} ${noSlash.headers.get("location")}`);
  const wrongKey = await fetch(`${BASE}/p/${pid}-0000000000000000/`);
  check("访问键不对 404 (只知道项目 id 打不开应用)", wrongKey.status === 404, String(wrongKey.status));

  const post = await fetch(`${base}/api/items`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(def.payload),
  });
  check("预览内 POST 数据 201", post.status === 201, String(post.status));
  const list1 = (await (await fetch(`${base}/api/items`)).json() as { data: { items: Record<string, unknown>[] } }).data;
  check("预览内读回数据", list1.items.some((r) => r[def.markerField] === def.payload[def.markerField]));
  if (typeof def.payload["spent_on"] === "string") {
    // 服务进程钉在东八区 (见 bootSuite env): 日期若被当成时刻, 这里读回的是前一天
    const row = list1.items.find((r) => r[def.markerField] === def.payload[def.markerField]);
    check("日期字段原样读回 (日历日期不随服务器时区漂移)", row?.["spent_on"] === def.payload["spent_on"], JSON.stringify(row?.["spent_on"]));
  }

  // 持久化双验: 平台 detail 刷新 (等价页面刷新) + 沙箱进程重启后数据仍在
  const restart = await api(s, "POST", `/api/projects/${pid}/sandbox/restart`);
  check("沙箱重启 200", restart.status === 200, String(restart.status));
  const list2 = (await (await fetch(`${base}/api/items`)).json() as { data: { items: Record<string, unknown>[] } }).data;
  check("沙箱重启后数据仍在", list2.items.some((r) => r[def.markerField] === def.payload[def.markerField]));

  // PG 直查 (第二证据面): app schema 内行存在
  // 表名由 Spec 决定: 从 information_schema 取该 schema 下唯一的业务表再计数
  const tbl = await pg.query(
    `select table_name from information_schema.tables where table_schema = $1 and table_type = 'BASE TABLE'`,
    [`app_${pid}`],
  );
  const tableName = (tbl.rows[0] as { table_name?: string } | undefined)?.table_name;
  check("PG 应用 schema 业务表存在", !!tableName, JSON.stringify(tbl.rows));
  const rows2 = await pg.query(`select count(*)::int as n from "app_${pid}"."${tableName}"`);
  check("PG 直查数据行存在", (rows2.rows[0] as { n: number }).n >= 1, JSON.stringify(rows2.rows[0]));
}

async function extraTests(s: Session): Promise<void> {
  console.log("\n[extra] SSE 续传 / 超时释放 / stop / reject / 文件上传");

  // --- SSE 续传契约 (D6) ---
  const proj = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: "E2E-SSE" },
  );
  const pid = proj.json.data.project.id;
  const runRes = await api<{ data: { run: { id: string } } }>(
    s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement: "做一个待办事项应用", autoApprove: false },
  );
  const runId = runRes.json.data.run.id;
  const first = await readSse(s, pid, 0, (envs) => envs.some((e) => e.type === "approval.required"));
  check("SSE 首连收到 approval.required", first.some((e) => e.type === "approval.required"),
    JSON.stringify(first.map((e) => e.type)));
  const lastSeq = first.length ? first[first.length - 1]!.seq : 0;
  check("SSE 事件带 seq", lastSeq > 0, String(lastSeq));

  const detail1 = await api<{ data: { approvals: { id: string; kind: string; decision: string | null }[] } }>(
    s, "GET", `/api/projects/${pid}/runs/${runId}`,
  );
  const prdAppr = detail1.json.data.approvals.find((a) => a.kind === "prd" && a.decision === null)!;
  // 续传协定: HTTP 用 Last-Event-Id 头; 本实现以 ?after= 查询参数承载同一语义
  const secondPromise = readSse(s, pid, lastSeq, (envs) => envs.some((e) => e.type === "approval.required"), 30000);
  await sleep(800);
  await api(s, "POST", `/api/projects/${pid}/runs/${runId}/approvals/${prdAppr.id}`, { decision: "approve" });
  const second = await secondPromise;
  check("SSE 续传收到新 approval.required (Spec)", second.some((e) => e.type === "approval.required"),
    JSON.stringify(second.map((e) => `${e.seq}:${e.type}`)));
  check("SSE 续传无重复 seq", second.every((e) => e.seq > lastSeq),
    JSON.stringify(second.map((e) => e.seq)));

  // --- stop (N06): 当前 run 处于 awaiting_spec, 停止 → cancelled, 名额释放可再建 ---
  const stopRes = await api(s, "POST", `/api/projects/${pid}/runs/${runId}/stop`);
  check("stop 200", stopRes.status === 200, String(stopRes.status));
  const afterStop = await api<{ data: { run: { status: string } } }>(s, "GET", `/api/projects/${pid}/runs/${runId}`);
  check("stop 后 run cancelled", afterStop.json.data.run.status === "cancelled", afterStop.json.data.run.status);
  const again = await api(s, "POST", `/api/projects/${pid}/runs`,
    { clientId: crypto.randomUUID(), requirement: "做一个记账本应用，记录每天的消费支出", autoApprove: true });
  check("cancelled 后同项目可再建 run", again.status === 201, String(again.status));
  const againId = (again.json as { data: { run: { id: string } } }).data.run.id;
  await waitRunStatus(s, pid, againId, ["succeeded"], 120000);

  // --- 审批超时释放名额 (G1): APPROVAL_TIMEOUT_MS=3000 ---
  const proj2 = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: "E2E-Timeout" },
  );
  const pid2 = proj2.json.data.project.id;
  const r1 = await api<{ data: { run: { id: string } } }>(
    s, "POST", `/api/projects/${pid2}/runs`,
    { clientId: crypto.randomUUID(), requirement: "做一个图书管理应用", autoApprove: false },
  );
  const r1Id = r1.json.data.run.id;
  await waitRunStatus(s, pid2, r1Id, ["awaiting_prd"], 30000);
  await sleep(6000); // 等待超时扫描 (deadline 3s + sweep 200ms + 余量)
  const r1After = await api<{ data: { run: { slotReleased: boolean; status: string } } }>(
    s, "GET", `/api/projects/${pid2}/runs/${r1Id}`,
  );
  check("超时后 slotReleased=true 且 run 仍 awaiting (不终结)",
    r1After.json.data.run.slotReleased === true && r1After.json.data.run.status === "awaiting_prd",
    JSON.stringify(r1After.json.data.run));
  const r2 = await api(s, "POST", `/api/projects/${pid2}/runs`,
    { clientId: crypto.randomUUID(), requirement: "做一个库存管理应用", autoApprove: true });
  check("名额释放后可建新 run", r2.status === 201, String(r2.status));
  const r2Id = (r2.json as { data: { run: { id: string } } }).data.run.id;
  await waitRunStatus(s, pid2, r2Id, ["succeeded"], 120000);
  // 旧 run 迟到批准应因名额被占 (新 run 已 succeeded 释放? succeeded 后名额由 current 判定) —
  // 此处只验旧 run 可被 stop 收口, 不断言 SLOT_LOST 分支 (取决于时序)
  const stopOld = await api(s, "POST", `/api/projects/${pid2}/runs/${r1Id}/stop`);
  check("超时旧 run 可 stop 收口", stopOld.status === 200, String(stopOld.status));

  // --- reject 路径 ---
  const proj3 = await api<{ data: { project: { id: string } } }>(
    s, "POST", "/api/projects", { clientId: crypto.randomUUID(), name: "E2E-Reject" },
  );
  const pid3 = proj3.json.data.project.id;
  const r3 = await api<{ data: { run: { id: string } } }>(
    s, "POST", `/api/projects/${pid3}/runs`,
    { clientId: crypto.randomUUID(), requirement: "做一个留言板应用，可以发表留言", autoApprove: false },
  );
  const r3Id = r3.json.data.run.id;
  await waitRunStatus(s, pid3, r3Id, ["awaiting_prd"], 30000);
  const d3 = await api<{ data: { approvals: { id: string; decision: string | null }[] } }>(
    s, "GET", `/api/projects/${pid3}/runs/${r3Id}`,
  );
  const appr3 = d3.json.data.approvals.find((a) => a.decision === null)!;
  await api(s, "POST", `/api/projects/${pid3}/runs/${r3Id}/approvals/${appr3.id}`, { decision: "reject", target: "prd" });
  const r3After = await api<{ data: { run: { status: string } } }>(s, "GET", `/api/projects/${pid3}/runs/${r3Id}`);
  check("reject 后 run cancelled", r3After.json.data.run.status === "cancelled", r3After.json.data.run.status);

  // --- 文件上传 (N07) ---
  const form = new FormData();
  form.append("file", new File(["a,b\n1,2"], "data.csv", { type: "text/csv" }));
  const up = await fetch(`${BASE}/api/projects/${pid3}/files`, {
    method: "POST", headers: { cookie: s.cookie, "x-atoms-csrf": s.csrf }, body: form,
  });
  check("上传 csv 201", up.status === 201, String(up.status));
  const formBad = new FormData();
  formBad.append("file", new File(["x"], "evil.exe", { type: "application/octet-stream" }));
  const upBad = await fetch(`${BASE}/api/projects/${pid3}/files`, {
    method: "POST", headers: { cookie: s.cookie, "x-atoms-csrf": s.csrf }, body: formBad,
  });
  check("上传 exe 被拒 422", upBad.status === 422, String(upBad.status));
  const list = await api<{ data: { items: { name: string }[] } }>(s, "GET", `/api/projects/${pid3}/files`);
  check("文件列表含 csv", list.json.data.items.some((f) => f.name === "data.csv"));
}

async function main(): Promise<void> {
  const suite = await bootSuite({
    pgPort: PG_PORT, dataDir: DATA_DIR, httpPort: HTTP_PORT, dbName: "atoms_p1",
    projectsDir: PROJECTS_DIR, sandboxStart: 19200, sandboxEnd: 19299,
    pgLogFile: tmpLog("atoms-pg-e2e.log"),
    // TZ: 服务进程固定跑在东八区 — 日期/时间面的时区问题在零时区的机器上不显形
    env: { PLATFORM_INTERNAL_URL: BASE, APPROVAL_TIMEOUT_MS: "3000", APPROVAL_SWEEP_MS: "200", TZ: "Asia/Shanghai" },
  });
  try {
    const s = await guest();
    const pg = await suite.pgClient();
    for (const def of CASES) {
      try {
        await runCase(s, def, pg);
      } catch (e) {
        bump();
        console.log(`  FAIL case ${def.name} threw: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    await extraTests(s);
    await pg.end();
  } finally {
    await suite.stop();
  }
  finish("E2E");
}

void main();
