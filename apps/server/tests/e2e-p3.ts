/**
 * P3 端到端验收: N11 @ 指定/切换主导智能体。
 * 真实 PG (手工集群) + 真实 HTTP + 子进程沙箱, DeterministicFakeProvider (零付费)。
 * 场景 A: 需求文本 "@Bob ..." 前缀指定 -> run.leadAgent=bob, Bob 解说消息落对话流,
 *         PRD/Spec 工件齐全且版本落账 (产物合法)。
 * 场景 B: 未指定 -> leadAgent 缺省 mike, 无主导解说消息 (默认路径行为不变)。
 * 场景 C: 请求体 leadAgent 字段指定 emma -> 优先于文本解析, Emma 解说落账。
 * 场景 D: leadAgent=qa (判定环节, 非主导候选) -> 422 VALIDATION_FAILED 在边界拒绝。
 */
import { bootSuite, createCheck, makeClient, type Session } from "./harness.js";

const PG_PORT = 55436;
const DATA_DIR = "/opt/atoms-test-scratch/atoms-pg-data-e2e-p3"; // 迁盘面: /tmp 512MB tmpfs 多线共用曾写满 (ui-fullchain 先例)
const HTTP_PORT = 18084;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const PROJECTS_DIR = "/opt/atoms-test-scratch/atoms-projects-e2e-p3";

const { check, bump, finish } = createCheck();
const { guest, api, waitRunStatus } = makeClient(BASE);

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
  const suite = await bootSuite({
    pgPort: PG_PORT, dataDir: DATA_DIR, httpPort: HTTP_PORT, dbName: "atoms_p3",
    projectsDir: PROJECTS_DIR, sandboxStart: 19400, sandboxEnd: 19499,
    pgLogFile: "/tmp/atoms-pg-e2e-p3.log",
  });
  try {
    const s = await guest();
    for (const [name, fn] of [["A", scenarioA], ["B", scenarioB], ["C", scenarioC], ["D", scenarioD]] as const) {
      try {
        await fn(s);
      } catch (e) {
        bump();
        console.log(`  FAIL scenario ${name} threw: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } finally {
    await suite.stop();
  }
  finish("P3 E2E");
}

void main();
