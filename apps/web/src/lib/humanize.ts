/**
 * 呈现层人话映射 (产品化口径): 后端事件码、状态名与消息原文只在「详细记录」
 * 页签出现; 普通视图一律经本模块转成完整人话句。后端契约与数据不动。
 */
import { AGENT_ROLES, type AgentRole, type EventEnvelope } from "@atoms/shared";

export interface AgentInfo {
  key: AgentRole;
  name: string;
  role: string; // 人话分工
  colorVar: string;
}

/** 呈现表按角色全集逐键登记 (entropy EG-04): 键集由 Record<AgentRole>
 * 在类型面钉死 — shared 新增角色而此处漏登即编译红, 不再靠 agentInfo
 * 返回 null 静默降级; 顺序由 shared AGENT_ROLES 派生。 */
const AGENT_PRESENTATION: Record<AgentRole, { name: string; role: string; colorVar: string }> = {
  mike: { name: "Mike", role: "带头安排", colorVar: "var(--agent-mike)" },
  emma: { name: "Emma", role: "写计划", colorVar: "var(--agent-emma)" },
  bob: { name: "Bob", role: "定方案", colorVar: "var(--agent-bob)" },
  alex: { name: "Alex", role: "动手搭建", colorVar: "var(--agent-alex)" },
  qa: { name: "检查员", role: "做检查", colorVar: "var(--agent-qa)" },
};

export const AGENTS: AgentInfo[] = AGENT_ROLES.map((key) => ({ key, ...AGENT_PRESENTATION[key] }));

export function agentInfo(key: string | null | undefined): AgentInfo | null {
  if (!key) return null;
  return AGENTS.find((a) => a.key === key) ?? null;
}

/** 六个阶段的人话名 (顺序与后端状态集对齐) */
export const STAGES: { key: string; label: string; statuses: string[] }[] = [
  { key: "route", label: "理解需求", statuses: ["queued", "routing", "answering"] },
  { key: "prd", label: "写计划", statuses: ["planning_prd", "awaiting_prd"] },
  { key: "spec", label: "定方案", statuses: ["planning_spec", "awaiting_spec"] },
  { key: "build", label: "动手搭建", statuses: ["building", "awaiting_destructive"] },
  { key: "verify", label: "检查", statuses: ["verifying", "repairing"] },
  { key: "deliver", label: "完成", statuses: ["delivering", "succeeded", "succeeded_with_issues"] },
];

export function stageIndex(status: string | null): number {
  if (!status) return -1;
  return STAGES.findIndex((s) => s.statuses.includes(status));
}

const STATUS_SENTENCES: Record<string, string> = {
  queued: "排队等待开始",
  routing: "Mike 正在理解你的要求",
  answering: "Mike 想先问你一个问题",
  planning_prd: "Emma 正在写产品计划",
  awaiting_prd: "产品计划写好了，请你确认",
  planning_spec: "Bob 正在定搭建方案",
  awaiting_spec: "搭建方案定好了，请你确认",
  building: "Alex 正在动手搭建",
  awaiting_destructive: "有一处改动需要你确认",
  verifying: "检查员正在逐项检查",
  repairing: "发现小问题，正在修",
  delivering: "正在收尾，马上就好",
  succeeded: "做好了",
  succeeded_with_issues: "做好了，有几项还没查清",
  failed: "这次没做成",
  cancelled: "已经停下来了",
};

/** 当前状态的一句人话 (工作区顶部状态句与项目卡状态词共用) */
export function statusSentence(status: string | null): string {
  if (!status) return "还没有开始";
  return STATUS_SENTENCES[status] ?? "正在进行";
}

const WORKING_AGENT_BY_STATUS: Partial<Record<string, AgentRole>> = {
  routing: "mike",
  answering: "mike",
  planning_prd: "emma",
  awaiting_prd: "emma",
  planning_spec: "bob",
  awaiting_spec: "bob",
  building: "alex",
  repairing: "alex",
  delivering: "alex",
  awaiting_destructive: "alex",
  verifying: "qa",
};

/** 多智能体实时协作状态 (UI-13): 区分「当前在干活 / 已完成 / 待命」 */
export function agentWorkState(
  agentKey: AgentRole,
  status: string | null,
  events: EventEnvelope[],
): "working" | "done" | "idle" {
  if (status && WORKING_AGENT_BY_STATUS[status] === agentKey) return "working";
  if (status === "succeeded" || status === "succeeded_with_issues") return "done";
  if (events.some((ev) => ev.type === "step.completed" && ev.agent === agentKey)) return "done";
  return "idle";
}

const FIELD_TYPE_WORDS: Record<string, string> = {
  text: "文字",
  integer: "整数",
  decimal: "小数",
  boolean: "是或否",
  date: "日期",
};

/** 字段类型的填法词 (破坏性确认面与发布对比用, 不出现技术类型名) */
export function fieldTypeWord(type: string | undefined): string {
  return (type && FIELD_TYPE_WORDS[type]) || "内容";
}

/** 项目状态词 (项目卡) */
export function projectStatusWord(status: string): { word: string; tone: "idle" | "busy" | "done" | "error" } {
  switch (status) {
    case "building": return { word: "正在生成", tone: "busy" };
    case "ready": return { word: "已完成", tone: "done" };
    case "error": return { word: "出了问题", tone: "error" };
    default: return { word: "还没开始", tone: "idle" };
  }
}

/** 预览状态词 */
export function previewStatusWord(status: string | null | undefined): string {
  switch (status) {
    case "ready": return "可以试用";
    case "starting": return "正在准备";
    case "stopped": return "休息中，打开时自动唤醒";
    case "error": return "出了问题";
    default: return "还没生成";
  }
}

/** 相对时间: 刚刚 / N 分钟前 / N 小时前 / 日期 */
export function relativeTime(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const diff = Math.max(0, now - t);
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return new Date(iso).toLocaleDateString();
}

/** 完成态总耗时人话格式化 (UI-07 / B20) */
export function formatDuration(
  startedAt: string | null | undefined,
  endedAt: string | null | undefined,
  events: EventEnvelope[],
): string | null {
  const t0 = startedAt ? new Date(startedAt).getTime() : (events[0] ? new Date(events[0].ts).getTime() : NaN);
  const t1 = endedAt ? new Date(endedAt).getTime() : (events.length ? new Date(events[events.length - 1]!.ts).getTime() : NaN);
  if (Number.isNaN(t0) || Number.isNaN(t1) || t1 < t0) return null;
  const ms = t1 - t0;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} 秒`;
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins} 分 ${secs} 秒`;
}

const CHECK_WORDS: Record<string, string> = {
  smoke: "能不能打开",
  contract: "填写后能不能存下来",
  ui: "页面显示正不正常",
};
const VERDICT_WORDS: Record<string, string> = {
  pass: "正常",
  fail: "有问题",
  abstain: "没查清",
};

export function checkNameWord(name: string): string {
  return CHECK_WORDS[name] ?? "这一项检查";
}

function stepSentence(stepKey: string, phase: "started" | "completed" | "failed", agent: string | null): string | null {
  const who = agentInfo(agent)?.name ?? "";
  const base = stepKey.replace(/\.\d+$/, "");
  const table: Record<string, [string, string]> = {
    "mike.route": [`${who} 正在理解你的要求`, `${who} 已经理解你的要求`],
    "emma.prd": [`${who} 正在写产品计划`, `${who} 写好了产品计划`],
    "bob.spec": [`${who} 正在安排数据怎么存放`, `${who} 定好了搭建方案`],
    "alex.build": [`${who} 正在动手搭建`, `${who} 搭建完成`],
    "alex.repair": [`${who} 正在修检查发现的问题`, `${who} 修好了, 重新检查`],
    "alex.deliver": [`${who} 正在收尾保存`, `新的一版已经保存好`],
    "qa.smoke": [`检查员正在看应用能不能打开`, `应用能正常打开`],
    "qa.contract": [`检查员正在试填一条内容，看能不能存下来`, `填写和保存都正常`],
    "qa.ui": [`检查员正在看页面显示是否正常`, `页面显示正常`],
    "qa.judge": [`检查员正在汇总检查结果`, `检查完成`],
  };
  const pair = table[base];
  if (!pair) return null;
  if (phase === "failed") return `${pair[0].replace("正在", "在")}时出了问题`;
  return phase === "started" ? pair[0] : pair[1];
}

/** 交错延迟 (DESIGN 交错规范): 非均匀 45/90 交替步进, 只投前 6 条,
 * 总偏移上限 270ms; 第 7 条起不交错。 */
export function staggerDelayMs(index: number): number {
  if (index <= 0 || index >= 6) return 0;
  let total = 0;
  for (let i = 1; i <= index; i++) total += i % 2 === 1 ? 45 : 90;
  return Math.min(total, 270);
}

export interface TimelineEntry {
  seq: number;
  text: string;
  agent: string | null;
  state: "doing" | "done" | "failed" | "waiting" | "info";
  ts: string;
  stepKey?: string;
  progress?: boolean;
  chars?: number;
  progressBase?: string;
}

type MakeEntry = (text: string, state: TimelineEntry["state"], agent?: string | null) => TimelineEntry;
type EventHandler = (e: EventEnvelope, d: Record<string, unknown>, mk: MakeEntry) => TimelineEntry | null;

const ARTIFACT_LABELS: Record<string, [string, string]> = {
  prd: ["产品计划已经存好", "emma"],
  spec: ["搭建方案已经存好", "bob"],
  qa_report: ["检查记录已经存好", "qa"],
};

const RUN_COMPLETED_ENTRIES: Record<string, [string, TimelineEntry["state"]]> = {
  succeeded: ["全部完成", "done"],
  succeeded_with_issues: ["完成，有几项还没查清", "done"],
  cancelled: ["已经停下来了", "info"],
  failed: ["这次没做成", "failed"],
};

function stepEntry(
  e: EventEnvelope,
  d: Record<string, unknown>,
  mk: MakeEntry,
  phase: "started" | "completed" | "failed",
  state: TimelineEntry["state"],
): TimelineEntry | null {
  const key = String(d.stepKey ?? "");
  const sentence = stepSentence(key, phase, e.agent);
  return sentence ? { ...mk(sentence, state), stepKey: key } : null;
}

const EVENT_HANDLERS: Record<string, EventHandler> = {
  "run.created": (e, d, mk) => {
    const req = typeof d.requirement === "string" ? d.requirement : "";
    return mk(req ? `开始了：${req}` : "开始了", "doing", typeof d.leadAgent === "string" ? d.leadAgent : e.agent);
  },
  "step.started": (e, d, mk) => stepEntry(e, d, mk, "started", "doing"),
  "step.completed": (e, d, mk) => stepEntry(e, d, mk, "completed", "done"),
  "step.failed": (e, d, mk) => stepEntry(e, d, mk, "failed", "failed"),
  "step.progress": (e, d, mk) => {
    const key = String(d.stepKey ?? "");
    const base = stepSentence(key, "started", e.agent);
    if (!base) return null;
    const chars = typeof d.chars === "number" ? d.chars : 0;
    return {
      ...mk(`${base} · 已生成约 ${chars.toLocaleString("zh-CN")} 字`, "doing"),
      stepKey: key,
      progress: true,
      chars,
      progressBase: base,
    };
  },
  "artifact.created": (_e, d, mk) => {
    const pair = typeof d.kind === "string" ? ARTIFACT_LABELS[d.kind] : undefined;
    return pair ? mk(pair[0], "done", pair[1]) : null;
  },
  "approval.required": (e, d, mk) => {
    if (d.kind === "prd") return mk("Emma 写好了产品计划，请你确认", "waiting", "emma");
    if (d.kind === "spec") return mk("Bob 定好了搭建方案，请你确认", "waiting", "bob");
    return mk("有一处改动需要你确认", "waiting", e.agent);
  },
  "approval.decided": (_e, d, mk) => {
    if (d.auto === true) return mk("已按你的设置自动确认，继续往下做", "done", null);
    if (d.decision === "approve") return mk("你已确认，继续往下做", "done", null);
    if (d.decision === "reject") return mk("你没有通过这一项", "failed", null);
    return mk("你提出了修改意见", "info", null);
  },
  "approval.timeout": (_e, _d, mk) => mk("等确认等得有点久，先停在这里等你回来", "waiting", null),
  "sandbox.status": (_e, d, mk) => (d.status === "ready" ? mk("预览已经准备好", "done", "alex") : null),
  "preview.ready": (_e, _d, mk) => mk("应用已经可以试用了", "done", "qa"),
  "qa.judged": (_e, d, mk) => {
    if (d.status === "pass") return mk("检查通过了", "done", "qa");
    if (d.status === "fail") return mk("检查发现了问题", "failed", "qa");
    const n = typeof d.unknownCount === "number" ? d.unknownCount : 0;
    return mk(`检查有 ${n} 项没查清，先记下来了`, "waiting", "qa");
  },
  "version.created": (_e, d, mk) => mk(`第 ${String(d.versionNo ?? "")} 版已经保存`, "done", "alex"),
  "version.rolled_back": (_e, d, mk) => mk(`已经回到第 ${String(d.targetVersionNo ?? "")} 版`, "done", null),
  "publish.scanned": (_e, d, mk) => (
    d.decision === "blocked"
      ? mk("发布前检查发现需要注意的地方，先拦下了", "failed", null)
      : mk("发布前检查通过", "done", null)
  ),
  "publish.live": (_e, d, mk) => mk(`第 ${String(d.versionNo ?? "")} 版已经发布成功`, "done", null),
  "file.uploaded": (_e, _d, mk) => mk("你上传了一个参考文件", "info", null),
  "run.completed": (_e, d, mk) => {
    const pair = typeof d.status === "string" ? RUN_COMPLETED_ENTRIES[d.status] : undefined;
    return pair ? mk(pair[0], pair[1], null) : null;
  },
};

/** 事件 → 人话条目; 返回 null 表示该事件不进普通视图 (对话已覆盖或纯记录类) */
export function humanizeEvent(e: EventEnvelope): TimelineEntry | null {
  const handler = EVENT_HANDLERS[e.type];
  if (!handler) return null;
  const d = (e.data ?? {}) as Record<string, unknown>;
  const mk: MakeEntry = (text, state, agent = e.agent) => ({ seq: e.seq, text, agent, state, ts: e.ts });
  return handler(e, d, mk);
}

const SCAN_RULE_WORDS: Record<string, string> = {
  "private-key-block": "私钥内容",
  "sk-key-literal": "疑似密钥字符串",
  "aws-access-key": "疑似云服务访问密钥",
  "github-token": "疑似 GitHub 令牌",
  "bearer-literal": "疑似登录凭证",
  "connection-string-password": "连接串里带了密码",
  "secret-assignment": "疑似把密钥写进了代码",
  "own-secret-value": "平台凭据被写进了文件",
  "encoded-secret": "疑似把密钥藏进了编码内容",
  "high-entropy-string": "疑似随机生成的密钥串",
  "token-prefix-literal": "疑似服务令牌",
  "cross-schema-access": "引用了别的应用的数据",
  "platform-table-access": "直接碰了平台内部数据",
  "direct-db-driver": "绕过平台直接连数据库",
  "db-connection-string": "写了数据库连接地址",
  "scan-incomplete": "有内容没能完成检查",
};

const SCAN_SEVERITY_WORDS: Record<string, string> = {
  critical: "严重问题",
  high: "需要注意",
  medium: "提醒",
  low: "小提醒",
};

export function scanSeverityWord(severity: string): string {
  return SCAN_SEVERITY_WORDS[severity] ?? "需要注意";
}

export function scanRuleWord(rule: string): string {
  return SCAN_RULE_WORDS[rule] ?? "需要注意的内容";
}

/** 验收标准 EARS 句式 → 人话呈现 (UI-06 / B13) */
export function humanizeAcceptance(line: string): string {
  const trimmed = line.trim();
  const whenShall = /^WHEN\s+(.+?)[,，]\s*THE\s+APP\s+SHALL\s+(.+)$/i.exec(trimmed);
  if (whenShall) return humanizeMessage(`当${whenShall[1]!.trim()}时，应用会${whenShall[2]!.trim()}`);
  const ifShall = /^IF\s+(.+?)[,，]\s*THE\s+APP\s+SHALL\s+(.+)$/i.exec(trimmed);
  if (ifShall) return humanizeMessage(`如果${ifShall[1]!.trim()}，应用会${ifShall[2]!.trim()}`);
  const shallOnly = /^THE\s+APP\s+SHALL\s+(.+)$/i.exec(trimmed);
  if (shallOnly) return humanizeMessage(`应用会${shallOnly[1]!.trim()}`);
  return humanizeMessage(trimmed.replace(/\b(?:WHEN|THE APP SHALL|SHALL)\b/gi, "").replace(/\s{2,}/g, " ").trim());
}

/** 失败原因提取并人话清洗 (UI-14) */
export function humanizeError(err: unknown): string {
  if (!err) return "生成过程中遇到了一点意外，可以修改要求后再试一次。";
  if (typeof err === "string") return humanizeMessage(err);
  if (typeof err === "object" && "message" in err && typeof (err as { message?: unknown }).message === "string") {
    return humanizeMessage((err as { message: string }).message);
  }
  return "生成过程中遇到了一点意外，可以修改要求后再试一次。";
}

/** 对话消息原文 → 人话呈现 (后端原文不动, 仅呈现层转换) */
export function humanizeMessage(content: string): string {
  let s = content;
  let m: RegExpExecArray | null;
  if ((m = /^PRD 已生成: (.*)$/.exec(s))) return `产品计划写好了：${m[1]}`;
  if ((m = /^Spec 已生成: ([^,]+), 实体 ([^ ]+) \((\d+) 字段\), 文件计划 \d+ 项。$/.exec(s))) {
    return `搭建方案定好了：${m[1]}，会记录「${m[2]}」的 ${m[3]} 项信息。`;
  }
  if ((m = /^QA 判定 (\w+): (.+?)(?: \(unknown (\d+) 项单列\))?。$/.exec(s))) {
    const parts = m[2]!.split(", ").map((kv) => {
      const [name, verdict] = kv.split("=");
      return `${CHECK_WORDS[name ?? ""] ?? "这一项"}：${VERDICT_WORDS[verdict ?? ""] ?? ""}`;
    });
    const head = m[1] === "pass" ? "检查通过了" : m[1] === "fail" ? "检查发现了问题" : "检查做完了";
    const tail = m[3] ? `另有 ${m[3]} 项没查清，先记下来了，不算失败。` : "";
    return `${head}。${parts.join("；")}。${tail}`;
  }
  s = s.replace(/^澄清一下: /, "先问你一下：");
  s = s.replace(/^需要更多信息: /, "还差一点信息：");
  s = s.replace("澄清回合已按自动模式跳过, 使用默认字段继续。", "你没有补充，我先按常见的记录内容继续了。");
  s = s.replace("(跳过澄清, 使用默认字段)", "（跳过这一步，按常见的记录内容来）");
  s = s.replace(/^(PRD|Spec) 已被拒绝/, (_x, k: string) => `${k === "PRD" ? "产品计划" : "搭建方案"}没有通过`);
  s = s.replace(/^已回滚到版本 (\d+) \(仅代码面, 数据保持不变\)。可从该版本继续对话迭代。/,
    "已经回到第 $1 版了。你填过的内容都还在，可以接着提新要求。");
  s = s.replace(/^回滚到版本 (\d+)[:：]?\s*/, "回到第 $1 版：");
  s = s.replace(/^生成完成 \(带未决项\): (.+?) 已启动预览 \(版本 (\d+)\); QA 有 (\d+) 项证据不足 \(abstain\) 已单列记录, 未作失败处理。$/,
    "做好了（有几项还没查清）：$1 已经完成（第 $2 版），可以在右边试用。检查时有 $3 项没查清，先记下来了，不算失败。");
  s = s.replace(/^生成完成: (.+?) 已启动预览 \(版本 (\d+)\), 可在右侧预览中交互, 数据已持久化。$/,
    "做好了！$1 已经完成（第 $2 版），可以在右边试用，填的内容都会存下来。");
  s = s.replace("审批等待超时, 已释放本项目的生成名额 (本 run 仍可继续审批, 或提交新需求)。",
    "等确认等得有点久了。你回来后点确认还能继续，也可以重新提一个新要求。");
  s = s.replace("已按用户要求停止本次生成。", "已经停下来了。");
  s = s.replace(/主导路由与解说, 其余环节由团队按分工协作/, "带头安排这一轮，其余环节由团队按分工协作");
  // 兜底术语替换 (具体句式未覆盖时)
  s = s.replaceAll("PRD", "产品计划").replaceAll("Spec", "搭建方案").replaceAll("QA", "检查")
    .replaceAll("abstain", "没查清").replaceAll("版本 ", "第 ").replace(/第 (\d+)(?![ 版\d])/g, "第 $1 版");
  return s;
}

/** 版本卡检查结果一行人话 */
export function versionCheckWord(testResult: unknown): string {
  if (!testResult || typeof testResult !== "object") return "检查结果：没有记录";
  const tr = testResult as { status?: string; unknownCount?: number };
  if (tr.status === "pass") return "检查结果：全部通过";
  if (tr.status === "fail") return "检查结果：发现问题";
  if (tr.status === "abstain") return `检查结果：有 ${tr.unknownCount ?? 0} 项没查清`;
  return "检查结果：没有记录";
}
