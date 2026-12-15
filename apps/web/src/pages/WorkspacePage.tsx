import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  ApprovalDTO, ArtifactDTO, EventEnvelope, FileDTO, MessageDTO,
  ProjectDetailDTO, ProjectSummaryDTO, PublishAnywayReason, RunDTO, ScanFindingDTO,
} from "@atoms/shared";
import { EVENT_TYPES } from "@atoms/shared/events";
import { LEAD_AGENTS, RUN_TERMINAL_STATUSES } from "@atoms/shared";

/** 可被 @ 指定的主导候选集 (entropy EG-04): 派生自 shared LEAD_AGENTS
 * 单点, 本页不再以「排除 qa」的反面口径自维护一份名单。 */
const LEAD_SET: ReadonlySet<string> = new Set<string>(LEAD_AGENTS);
import { api, ApiClientError } from "../lib/api.js";
import { useTweenedNumber } from "../lib/useTweenedNumber.js";
import {
  AGENTS, agentInfo, fieldTypeWord, humanizeEvent, humanizeMessage, previewStatusWord,
  relativeTime, scanRuleWord, scanSeverityWord, staggerDelayMs, stageIndex, statusSentence, versionCheckWord, STAGES,
} from "../lib/humanize.js";

/** 发布成功徽记 (DESIGN 发布成功反馈序): 弹出走弹簧采样曲线 (全站唯一
 * 过冲面); 对勾先描边生长, 后与实心对勾交叉落定。celebrate 类只在本
 * 会话内发布首次出现时挂上 (见 WorkspacePage 的 publishGate), 动画结束
 * 即摘除 — 重进页签或重开已发布项目时静态全形呈现, 不重复庆祝。 */
function PublishBadge({ celebrate, onDone }: { celebrate: boolean; onDone: () => void }) {
  return (
    <span className={`live-badge${celebrate ? " celebrate" : ""}`} aria-hidden="true"
      onAnimationEnd={celebrate ? onDone : undefined}>
      <svg width="17" height="17" viewBox="0 0 24 24">
        <path className="badge-check-stroke" d="M4.5 12.5 9.5 17.5 19.5 6.5" fill="none"
          stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" pathLength={100} />
        <path className="badge-check-fill" d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="currentColor" />
      </svg>
    </span>
  );
}

/** 流式进度句: 字数以 ola 律补间平滑跟随目标值 (DESIGN 流式呈现规范);
 * 补间只改呈现, 条目 text 的终值口径不变。 */
function ProgressText({ base, chars }: { base: string; chars: number }) {
  const shown = useTweenedNumber(chars);
  return <>{base} · 已生成约 {Math.round(shown).toLocaleString("zh-CN")} 字</>;
}

function CheckGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.5 4.8 9 10 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
  );
}

function CrossGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
  );
}

const EXAMPLES = ["做一个待办清单应用", "做一个记账本应用", "做一个图书管理应用", "做一个留言板应用"];
/** 终态集合派生自 shared 单点真源 (全链路梳理 A-02), 本页不再自维护字面副本。 */
const TERMINAL: readonly string[] = RUN_TERMINAL_STATUSES;

interface PrdShape { title?: string; summary?: string }
interface SpecShape {
  core?: {
    appName?: string;
    entity?: { label?: string; fields?: { label?: string; key?: string }[] };
  };
}

function Avatar({ agentKey, size = 28 }: { agentKey: string | null; size?: number }) {
  const info = agentInfo(agentKey);
  if (!info) return null;
  return (
    <span className="avatar" style={{ background: info.colorVar, width: size, height: size }} aria-hidden="true">
      {info.name[0]}
    </span>
  );
}

export function WorkspacePage({
  project,
  onBack,
}: {
  project: ProjectSummaryDTO;
  onBack: () => void;
}) {
  const [detail, setDetail] = useState<ProjectDetailDTO | null>(null);
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [events, setEvents] = useState<EventEnvelope[]>([]);
  const [runDetail, setRunDetail] = useState<{ run: RunDTO; artifacts: ArtifactDTO[]; approvals: ApprovalDTO[] } | null>(null);
  const [requirement, setRequirement] = useState("");
  const [chosenLead, setChosenLead] = useState<string | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  // @ 浮层键盘活动项 (全链路梳理 F-UI-11): 上下键移动、Enter 选中、
  // Escape 关闭; 索引随候选集变化钳制。
  const [mentionIndex, setMentionIndex] = useState(0);
  const [autoApprove, setAutoApprove] = useState(false);
  const [answerText, setAnswerText] = useState("");
  const [files, setFiles] = useState<FileDTO[]>([]);
  const [tab, setTab] = useState<"preview" | "version" | "records">("preview");
  // 页签指示器旅行 (DESIGN 状态过渡规范): 指示器为独立元素, 按当前页签
  // 按钮的实测位置以 transform + width 过渡旅行, 不逐页签各自显隐。
  const tabsRef = useRef<HTMLDivElement>(null);
  const [tabInk, setTabInk] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const root = tabsRef.current;
      const btn = root?.querySelector<HTMLButtonElement>(`[data-tab="${tab}"]`);
      if (btn) setTabInk({ x: btn.offsetLeft, w: btn.offsetWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [tab]);
  const [device, setDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [logs, setLogs] = useState<string[]>([]);
  const [publishBlocked, setPublishBlocked] = useState<{ versionNo: number; findings: ScanFindingDTO[] } | null>(null);
  // E-07 分级发布: 无 critical 直接发布时, 发现以「需要留意」清单随
  // 成功面呈现 (decision = warnings); 干净发布则为空。
  const [publishWarnings, setPublishWarnings] = useState<ScanFindingDTO[] | null>(null);
  // E-08 放行治理: 理由必选 (未选时确认发布按钮禁用), 补充说明选填。
  const [anywayReason, setAnywayReason] = useState<PublishAnywayReason | null>(null);
  const [anywayNote, setAnywayNote] = useState("");
  const [previewNonce, setPreviewNonce] = useState(0);
  // 发布庆祝门: 首次加载即已存在的发布不庆祝; 本会话内发布从无到有
  // 只庆祝一次, 动画结束摘除 celebrate (反馈序一次性口径)。
  const publishGateRef = useRef({ baselineDone: false, hadPublish: false, celebrated: false });
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    const g = publishGateRef.current;
    if (!detail) return;
    if (!g.baselineDone) {
      g.baselineDone = true;
      g.hadPublish = !!detail.publish;
      return;
    }
    if (detail.publish && !g.hadPublish && !g.celebrated) {
      g.celebrated = true;
      setCelebrate(true);
    }
    g.hadPublish = !!detail.publish;
  }, [detail]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 计划确认合并授权 (全链路梳理 F-UI-01): 用户在计划卡上一次确认即
  // 授权本轮两道门 — 方案审批单出现后按同一授权自动提交一次同意,
  // 服务端两道顺序门与判定面不变; 驳回任一面即撤销授权。
  const chainApproveRef = useRef<{ runId: string; armed: boolean }>({ runId: "", armed: false });
  const lastSeq = useRef(0);
  const runIdRef = useRef<string | null>(null);

  const activeRun = runDetail?.run ?? detail?.activeRun ?? null;
  // 终态恢复: 无进行中 run 时, 状态从事件重放中最后一条 run.status/run.completed 派生。
  // detail.activeRun 只含进行中 run, 已完成项目重新进入时若只看 activeRun 会误显
  // 「还没有开始」且阶段刻度全未完成 (UI 全链路 X03 实测缺陷, 呈现层修复, 不动后端契约)
  const replayedStatus = useMemo(() => {
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i];
      if (e && (e.type === "run.status" || e.type === "run.completed")) {
        return (e.data as { status?: string } | null)?.status ?? null;
      }
    }
    return null;
  }, [events]);
  const status = activeRun?.status ?? replayedStatus;
  const pendingApproval = runDetail?.approvals.find((a) => a.decision === null) ?? null;
  const prdArtifact = runDetail?.artifacts.find((a) => a.kind === "prd");
  const specArtifact = runDetail?.artifacts.find((a) => a.kind === "spec");

  // refresh 串行化 + 尾随合并 (审查 F5-4): 旧实现每个事件发一次并发
  // refresh 且无序号保护, 慢响应后到会把新状态覆回旧值。同一时刻只跑
  // 一个, 期间的调用合并为尾随一次; 串行保证响应不乱序。
  const refreshGate = useRef({ running: false, pending: false });
  const publishBlockedRef = useRef<typeof publishBlocked>(null);
  publishBlockedRef.current = publishBlocked;
  const refresh = useCallback(async () => {
    const gate = refreshGate.current;
    if (gate.running) {
      gate.pending = true;
      return;
    }
    gate.running = true;
    try {
      const [d, m, f] = await Promise.all([
        api.projectDetail(project.id),
        api.projectMessages(project.id),
        api.listFiles(project.id),
      ]);
      setDetail(d);
      setMessages(m.items);
      setFiles(f.items);
      setError(null);
      // 被拦版本已被新版本取代时, 拦截提示随之失效 (审查 F5-3):
      // 否则用户会对着旧版本的发现点「仍然发布」, 发的却是新版本。
      const blocked = publishBlockedRef.current;
      if (blocked && d.latestVersionNo !== blocked.versionNo) setPublishBlocked(null);
      // 回落定位 (审查 F5-6): 无活跃 run 时用服务端给出的最近 run,
      // 已终结项目的计划卡/审批面重进可见, 不再只剩本地 ref。
      const rid = d.activeRun?.id ?? d.lastRunId ?? runIdRef.current;
      if (rid) {
        const rd = await api.getRun(project.id, rid);
        runIdRef.current = rd.run.id;
        setRunDetail(rd);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "加载失败, 请刷新页面重试");
    } finally {
      gate.running = false;
      if (gate.pending) {
        gate.pending = false;
        void refresh();
      }
    }
  }, [project.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 实时进度: 数据事件按 seq 消费, 心跳帧不入列
  useEffect(() => {
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    const onEvent = (ev: MessageEvent) => {
      try {
        const env = JSON.parse(ev.data as string) as EventEnvelope;
        if (typeof env.seq === "number") {
          lastSeq.current = Math.max(lastSeq.current, env.seq);
          setEvents((prev) => {
            if (prev.some((p) => p.seq === env.seq)) return prev;
            // 进度事件入列时同 stepKey 就地折叠 (审查 F5-5c): 旧实现先
            // slice(-120) 再在渲染层折叠, 高频进度会把早期关键事件
            // 挤出窗口; 入列折叠后窗口留给真正不同的事件。
            const entry = humanizeEvent(env);
            let base = prev;
            if (entry?.progress && entry.stepKey) {
              base = prev.filter((p) => {
                const pe = humanizeEvent(p);
                return !(pe?.progress && pe.stepKey === entry.stepKey);
              });
            }
            return [...base, env].slice(-120);
          });
          void refresh();
        }
      } catch { /* 非数据帧忽略 */ }
    };
    const connect = () => {
      if (disposed) return;
      es = new EventSource(`/api/projects/${project.id}/events?after=${lastSeq.current}`);
      // 连接被服务端/代理彻底关闭时手动重连 (审查 F5-5b): 旧实现无
      // onerror, CLOSED 后页面静默停更, 只剩定时刷新兜底且无人知晓。
      es.onerror = () => {
        if (es && es.readyState === EventSource.CLOSED && !disposed) {
          es.close();
          retryTimer = setTimeout(connect, 3_000);
        }
      };
      for (const t of EVENT_TYPES) es.addEventListener(t, onEvent);
    };
    connect();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      es?.close();
    };
  }, [project.id, refresh]);

  // 进行中时定时刷新兜底
  useEffect(() => {
    if (!status || TERMINAL.includes(status)) return;
    const t = setInterval(() => void refresh(), 2500);
    return () => clearInterval(t);
  }, [status, refresh]);

  useEffect(() => {
    if (tab !== "records") return;
    void api.sandboxLogs(project.id).then((r) => setLogs(r.lines)).catch(() => undefined);
  }, [tab, project.id, status]);

  function onRequirementChange(v: string) {
    setRequirement(v);
    const m = /(?:^|\s)@([a-zA-Z]*)$/.exec(v);
    setMentionQuery(m ? (m[1] ?? "") : null);
    setMentionIndex(0);
  }

  function pickMention(key: string) {
    setChosenLead(key);
    setRequirement((prev) => prev.replace(/(^|\s)@[a-zA-Z]*$/, "$1").replace(/\s+$/, ""));
    setMentionQuery(null);
  }

  // 发起意图的 clientId (审查 F4-5/F5-10): 同一意图重试复用同一
  // clientId, 服务端幂等据此去重; 成功后作废, 下一次提交是新意图。
  const runIntentRef = useRef<{ key: string; clientId: string } | null>(null);

  async function startRun(text: string, lead?: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    const key = `${text}::${lead ?? ""}::${autoApprove ? 1 : 0}`;
    if (runIntentRef.current?.key !== key) {
      runIntentRef.current = { key, clientId: crypto.randomUUID() };
    }
    try {
      const { run } = await api.createRun(project.id, text, autoApprove, lead, runIntentRef.current.clientId);
      runIntentRef.current = null;
      runIdRef.current = run.id;
      await refresh();
      return true;
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "没有开始成功, 请再试一次");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitRequirement(e: React.FormEvent) {
    e.preventDefault();
    if (!requirement.trim()) return;
    // 生成没开始成功时保留输入 (审查 F5-8): 旧实现无条件清空, 用户
    // 失败后要重打一遍需求。成功才清。
    const ok = await startRun(requirement.trim(), chosenLead ?? undefined);
    if (ok) {
      setRequirement("");
      setChosenLead(null);
      setMentionQuery(null);
    }
  }

  async function decide(decision: "approve" | "reject", target?: "prd" | "spec") {
    if (!pendingApproval || !activeRun) return;
    const wasPrdGate = pendingApproval.kind === "prd";
    setBusy(true);
    try {
      await api.decide(project.id, activeRun.id, pendingApproval.id, decision, target);
      if (decision === "approve" && wasPrdGate) {
        chainApproveRef.current = { runId: activeRun.id, armed: true };
      }
      if (decision === "reject") chainApproveRef.current.armed = false;
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "没有提交成功, 请再试一次");
    } finally {
      setBusy(false);
    }
  }

  // 合并授权的第二段: 方案审批单出现且授权在册时自动提交同意 (仅一次,
  // 提交前先撤销授权防重入); 用户在方案写好前改主意仍可从对话提出。
  useEffect(() => {
    if (pendingApproval?.kind === "spec" && activeRun
      && chainApproveRef.current.armed && chainApproveRef.current.runId === activeRun.id) {
      chainApproveRef.current.armed = false;
      void decide("approve");
    }
    // decide 每次渲染重建, 触发条件只认审批单 id 变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingApproval?.id]);

  async function answer(skip: boolean) {
    if (!activeRun) return;
    // 空回答不等于跳过 (审查 F5-12): 旧实现把空文本折算为 null, 与
    // 「跳过」同路提交, 用户误点即丢一轮澄清。空时在前端拦下点名。
    if (!skip && !answerText.trim()) {
      setError("先写下你的回答, 或者点「跳过这一步」");
      return;
    }
    setBusy(true);
    try {
      await api.answer(project.id, activeRun.id, skip ? null : answerText.trim() || null);
      setAnswerText("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "回答没有提交成功, 请再试一次");
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!activeRun) return;
    setBusy(true);
    try {
      await api.stopRun(project.id, activeRun.id);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "没有停下来, 请再试一次");
    } finally {
      setBusy(false);
    }
  }

  async function rollback(no: number) {
    setBusy(true);
    setError(null);
    try {
      await api.rollbackVersion(project.id, no);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "没有回成功, 请再试一次");
    } finally {
      setBusy(false);
    }
  }

  async function publish(confirmAnyway: boolean, versionNo?: number) {
    setBusy(true);
    setError(null);
    try {
      // 「仍然发布」必须绑定被拦截的那一版 (审查 F5-3): 旧实现不带
      // versionNo, 服务端按当前最新版发布 — 拦截后又生成新版本时,
      // 用户确认的是旧版的风险, 发布的却是没检查过的新版。
      // E-08: 放行同时带理由枚举与补充说明 (理由未选时按钮禁用,
      // 到不了这里; 服务端再校验一层)。
      const result = await api.publish(project.id, {
        confirmAnyway, versionNo,
        anywayReason: confirmAnyway ? anywayReason ?? undefined : undefined,
        anywayNote: confirmAnyway && anywayNote.trim() ? anywayNote.trim() : undefined,
      });
      if (result.status === "blocked") {
        setPublishBlocked({ versionNo: result.versionNo, findings: result.findings });
        setPublishWarnings(null);
      } else {
        setPublishBlocked(null);
        setAnywayReason(null);
        setAnywayNote("");
        // warnings 直发的发现进提醒清单; publish_anyway 的发现已入
        // 待复扫清单 (detail.openFindings), 不在此重复呈现。
        setPublishWarnings(result.decision === "warnings" && result.findings.length > 0 ? result.findings : null);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "发布没有成功, 请再试一次");
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    setError(null);
    try {
      await api.uploadFile(project.id, file);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "文件没有传上去, 请再试一次");
    }
  }

  // 阶段刻度兜底 (审查 F5-13): failed/cancelled 时 stageIndex 为 -1,
  // 刻度会全显「未开始」, 与实际进度矛盾; 用事件流见过的最大阶段兜底。
  const maxStageSeen = useMemo(() => {
    let m = -1;
    for (const e of events) {
      if (e.type === "run.status" || e.type === "run.completed") {
        const s = stageIndex((e.data as { status?: string } | null)?.status ?? null);
        if (s > m) m = s;
      }
    }
    return m;
  }, [events]);
  const rawStage = stageIndex(status);
  const curStage = rawStage >= 0 ? rawStage : maxStageSeen;
  const leadKey = activeRun?.leadAgent ?? null;
  const previewUrl = detail?.preview.url ?? null;
  const inClarify = status === "answering" && messages.some((m) => m.content.startsWith("澄清一下"));
  const timelineAll = events.map(humanizeEvent).filter((x) => x !== null);
  // B4 进度折叠: 同一步的进度条目只保留最新一条, 且该步已有更晚条目
  // (完成/失败/后续进度) 时让位, 不让历史进度刷屏。
  const lastIdxByStep = new Map<string, number>();
  timelineAll.forEach((t, i) => { if (t.stepKey) lastIdxByStep.set(t.stepKey, i); });
  const timeline = timelineAll.filter((t, i) => !t.progress || lastIdxByStep.get(t.stepKey ?? "") === i);
  // 历史上的「正在」条目在后续条目出现后即视为已完成, 不许永久转圈
  for (let i = 0; i < timeline.length - 1; i++) {
    if (timeline[i]!.state === "doing") timeline[i] = { ...timeline[i]!, state: "done" };
  }
  // 初始批量交错 (DESIGN 交错规范): 仅首次非空时间线的前 6 条按
  // staggerDelayMs 错峰入场; 之后实时到达的条目不在表中, 延迟为 0。
  const batchDelaysRef = useRef<Map<number, number> | null>(null);
  if (batchDelaysRef.current === null && timeline.length > 0) {
    batchDelaysRef.current = new Map(
      timeline.slice(0, 6).map((t, i) => [t.seq, staggerDelayMs(i)]),
    );
  }
  const runActive = activeRun !== null && !TERMINAL.includes(activeRun.status);
  const prd = prdArtifact?.content as PrdShape | undefined;
  const spec = specArtifact?.content as SpecShape | undefined;
  const specFields = spec?.core?.entity?.fields ?? [];

  return (
    <div className="workspace">
      <aside className="ws-rail" aria-label="对话">
        <button type="button" className="btn-text on-dark" onClick={onBack}>← 全部应用</button>
        <h2 className="rail-title">{project.name}</h2>
        <p className="rail-status">最近动静 · {relativeTime(project.updatedAt)}</p>

        <div className="agent-group" aria-label="为你工作的团队">
          {AGENTS.map((a) => (
            <span key={a.key} className={`agent-chip${leadKey === a.key ? " lead" : ""}`}>
              <Avatar agentKey={a.key} size={24} />
              <span>{a.name}</span>
              <span className="agent-role">{a.role}</span>
              {leadKey === a.key && <span className="lead-tag">带头</span>}
            </span>
          ))}
        </div>

        <div className="rail-label rail-label-stage">做到哪一步了</div>
        <ol className="stage-scale">
          {STAGES.map((s, i) => {
            const state = status === "succeeded" || status === "succeeded_with_issues" || i < curStage
              ? "done" : i === curStage ? "active" : "todo";
            return (
              <li key={s.key} className={`stage-${state}`}>
                <span className="stage-dot" aria-hidden="true">{state === "done" ? <CheckGlyph /> : ""}</span>
                <span>{s.label}</span>
              </li>
            );
          })}
        </ol>

        <div className="rail-label rail-label-chat">对话</div>
        <div className="msg-list">
          {messages.map((m) => {
            const info = agentInfo(m.agent);
            return (
              <div key={m.id} className={`msg ${m.role}`}>
                {m.role !== "user" && info && (
                  <div className="msg-head">
                    <Avatar agentKey={m.agent} size={22} />
                    <span>{info.name}</span>
                    <span className="msg-role">{info.role}</span>
                  </div>
                )}
                {m.role === "user" && <div className="msg-head mine"><span>我</span></div>}
                <p>{m.role === "user" ? m.content : humanizeMessage(m.content)}</p>
              </div>
            );
          })}
          {messages.length === 0 && <p className="rail-hint">还没有对话。在下面说一句话, 就可以开始做应用了。</p>}
        </div>

        {inClarify && activeRun && (
          <div className="clarify-box">
            <div className="clarify-title">Mike 想先问你一下</div>
            <input
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              placeholder="把你的想法写在这里"
              aria-label="回答问题"
            />
            <div className="row-gap">
              <button type="button" className="primary" disabled={busy} onClick={() => void answer(false)}>回答, 继续</button>
              <button type="button" className="btn-text" disabled={busy} onClick={() => void answer(true)}>跳过这一步</button>
            </div>
          </div>
        )}

        <form onSubmit={submitRequirement} className="req-form">
          <div className="mention-wrap">
            <textarea
              placeholder="例如: 做一个记账本, 能记下每天花了多少钱"
              value={requirement}
              onChange={(e) => onRequirementChange(e.target.value)}
              onKeyDown={(e) => {
                if (mentionQuery === null) return;
                const cands = AGENTS.filter((a) => LEAD_SET.has(a.key)
                  && a.name.toLowerCase().startsWith(mentionQuery.toLowerCase()));
                if (e.key === "Escape") { setMentionQuery(null); e.preventDefault(); return; }
                if (cands.length === 0) return;
                if (e.key === "ArrowDown") { setMentionIndex((i) => (i + 1) % cands.length); e.preventDefault(); }
                if (e.key === "ArrowUp") { setMentionIndex((i) => (i - 1 + cands.length) % cands.length); e.preventDefault(); }
                if (e.key === "Enter" && !e.shiftKey) {
                  const pick = cands[Math.min(mentionIndex, cands.length - 1)];
                  if (pick) { pickMention(pick.key); e.preventDefault(); }
                }
              }}
              aria-label="说出你想做的应用"
              rows={3}
            />
            {mentionQuery !== null && (
              <ul className="mention-popup" aria-label="指定这一轮由谁带头">
                {AGENTS.filter((a) => LEAD_SET.has(a.key) && a.name.toLowerCase().startsWith(mentionQuery.toLowerCase())).map((a, i) => (
                  <li key={a.key}>
                    <button type="button" className={i === mentionIndex ? "mention-active" : undefined} onClick={() => pickMention(a.key)}>
                      <Avatar agentKey={a.key} size={22} /> @{a.name}
                      <span className="muted small"> · {a.role}（这一轮由这位带头）</span>
                    </button>
                  </li>
                ))}
                {AGENTS.every((a) => !LEAD_SET.has(a.key) || !a.name.toLowerCase().startsWith(mentionQuery.toLowerCase())) && (
                  <li className="small muted">没有找到这位成员</li>
                )}
              </ul>
            )}
          </div>
          {chosenLead && (
            <div className="row-gap small on-dark-row">
              <span className="agent-chip lead">
                <Avatar agentKey={chosenLead} size={22} />
                <span>这一轮由 {agentInfo(chosenLead)?.name} 带头</span>
              </span>
              <button type="button" className="btn-text on-dark" onClick={() => setChosenLead(null)}>取消</button>
            </div>
          )}
          <label className="switch-row">
            <input type="checkbox" checked={autoApprove} onChange={(e) => setAutoApprove(e.target.checked)} />
            <span>计划写好后自动开始, 不用等我确认</span>
          </label>
          <button className="primary btn-lg btn-block" type="submit" disabled={busy || !requirement.trim()}>
            {runActive ? "再提一个新要求" : "开始生成"} →
          </button>
          {runActive && (
            <button type="button" className="btn-text on-dark" disabled={busy} onClick={() => void stop()}>停下来</button>
          )}
        </form>
        <div className="example-row">
          {EXAMPLES.map((x) => (
            <button key={x} type="button" className="chip on-dark-chip" disabled={busy}
              onClick={() => void startRun(x)}>{x}</button>
          ))}
        </div>

        <div className="rail-label rail-label-files" style={{ marginTop: "var(--space-4)" }}>参考文件（可选）</div>
        <input
          type="file"
          accept=".png,.jpg,.jpeg,.md,.txt,.csv"
          aria-label="上传参考文件"
          className="file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = "";
          }}
        />
        <ul className="file-list small">
          {files.map((f) => (
            <li key={f.id}>{f.name} · {f.sizeBytes < 1024 ? `${f.sizeBytes} B` : `${(f.sizeBytes / 1024).toFixed(1)} KB`}</li>
          ))}
        </ul>
        {error && <div className="error-text" role="alert">{error}</div>}
      </aside>

      <main className="ws-main" aria-label="进度">
        {detail === null && !error ? (
          <p className="muted" role="status">正在打开这个应用…</p>
        ) : (
          <h2 className="status-headline">{statusSentence(status)}</h2>
        )}
        {activeRun && (
          <p className="small muted" style={{ margin: "0 0 var(--space-4)" }}>
            这一轮由 {agentInfo(leadKey)?.name ?? "Mike"} 带头
            {leadKey && leadKey !== "mike" ? "（你指定的）" : ""}
          </p>
        )}

        {pendingApproval && (
          <section className="approval-card" aria-label="请你确认">
            <div className="approval-eyebrow">请你确认</div>
            <h3>{pendingApproval.kind === "prd" ? "产品计划" : pendingApproval.kind === "spec" ? "搭建方案" : "一处改动"}</h3>
            {pendingApproval.kind === "prd" && prd && (
              <p className="approval-body">{prd.title} — {prd.summary}</p>
            )}
            {pendingApproval.kind === "prd" && (
              <div className="approval-sub">
                <div className="plan-label">搭建方案</div>
                {spec ? (
                  <p className="approval-body">
                    {spec.core?.appName}：会记录「{spec.core?.entity?.label}」的 {specFields.length} 项信息
                  </p>
                ) : (
                  <p className="approval-body muted">
                    方案还在写。你确认这份计划后, 方案写好会按这次确认直接开始搭建, 不用再确认一次。
                  </p>
                )}
              </div>
            )}
            {pendingApproval.kind === "spec" && spec && (
              <p className="approval-body">
                {spec.core?.appName}：会记录「{spec.core?.entity?.label}」的 {specFields.length} 项信息
                {specFields.length > 0 && (
                  <span className="field-chips">
                    {specFields.map((f, i) => <span key={i} className="field-chip">{f.label ?? f.key}</span>)}
                  </span>
                )}
              </p>
            )}
            {pendingApproval.kind === "destructive_migration" && (
              <div className="approval-body">
                <p>这次改动会动到你已经填过的内容：</p>
                <ul>
                  {(activeRun?.destructiveChanges ?? []).map((ch) => (
                    <li key={ch.name}>
                      {ch.kind === "field_removed"
                        ? `去掉「${ch.label}」这一项，之前填的内容就看不到了`
                        : `把「${ch.label}」的填法从${fieldTypeWord(ch.fromType)}改成${fieldTypeWord(ch.toType)}，之前填的内容可能对不上`}
                    </li>
                  ))}
                </ul>
                <p>确认后才继续；也可以选择不删这些，其他改动照常做。</p>
              </div>
            )}
            {pendingApproval.deadlineAt && (
              <p className="small muted">请在 {new Date(pendingApproval.deadlineAt).toLocaleTimeString()} 前确认</p>
            )}
            <button type="button" className="primary btn-lg btn-block" disabled={busy} onClick={() => void decide("approve")}>
              {pendingApproval.kind === "destructive_migration" ? "确认, 照新方案做" : "确认, 开始搭建"}
            </button>
            <div className="row-gap approval-secondary">
              <button type="button" className="btn-text" disabled={busy}
                onClick={() => void decide("reject",
                  pendingApproval.kind === "spec" ? "spec" : pendingApproval.kind === "prd" ? "prd" : undefined)}>
                {pendingApproval.kind === "destructive_migration" ? "不删这些, 其他照做" : "这份不对, 重写"}
              </button>
              {pendingApproval.kind === "spec" && prdArtifact && (
                <button type="button" className="btn-text" disabled={busy} onClick={() => void decide("reject", "prd")}>
                  计划也要改
                </button>
              )}
            </div>
          </section>
        )}

        {!pendingApproval && (prdArtifact || specArtifact) && (
          <section className="plan-card" aria-label="计划和方案">
            <div className="plan-block">
              <div className="plan-label">产品计划</div>
              {prd
                ? <p>{prd.title} — {prd.summary}</p>
                : <p className="muted">还没有写好。</p>}
            </div>
            <div className="plan-block">
              <div className="plan-label">搭建方案</div>
              {spec
                ? (
                  <p>
                    {spec.core?.appName}：会记录「{spec.core?.entity?.label}」的 {specFields.length} 项信息
                    {specFields.length > 0 && (
                      <span className="field-chips">
                        {specFields.map((f, i) => <span key={i} className="field-chip">{f.label ?? f.key}</span>)}
                      </span>
                    )}
                  </p>
                )
                : <p className="muted">计划确认后, 方案会写在这里。</p>}
            </div>
          </section>
        )}

        {!pendingApproval && !prdArtifact && !specArtifact && (
          <section className="plan-card plan-empty">
            <p>在左边说一句话, 这里会一步步告诉你做到哪了。</p>
            <p className="small muted">先写计划给你确认, 确认后才动手搭建, 不会自作主张。</p>
          </section>
        )}

        <div className="section-label">进度</div>
        <ul className="timeline">
          {timeline.map((t) => (
            <li key={t.seq} className="tl-entry"
              style={{ animationDelay: `${batchDelaysRef.current?.get(t.seq) ?? 0}ms` }}>
              <span className="tl-avatar">
                {t.agent
                  ? <Avatar agentKey={t.agent} size={26} />
                  : <span className={`tl-state state-${t.state}`} aria-hidden="true">
                      {t.state === "done" ? <CheckGlyph /> : t.state === "failed" ? <CrossGlyph /> : t.state === "waiting" ? "!" : "•"}
                    </span>}
              </span>
              <span className="tl-text">
                {t.agent && <span className={`tl-state state-${t.state}`} aria-hidden="true">
                  {t.state === "doing" ? <span className="spinner" /> : t.state === "done" ? <CheckGlyph /> : t.state === "failed" ? <CrossGlyph /> : t.state === "waiting" ? "!" : "•"}
                </span>}
                {t.progress && t.chars !== undefined && t.progressBase
                  ? <ProgressText base={t.progressBase} chars={t.chars} />
                  : t.text}
              </span>
              <span className="tl-time">{relativeTime(t.ts)}</span>
            </li>
          ))}
          {timeline.length === 0 && <li className="muted">还没有开始。说一句话, 进度会出现在这里。</li>}
        </ul>
      </main>

      <aside className="ws-side" aria-label="预览和版本">
        <div className="tabs" role="tablist" aria-label="右栏页签" ref={tabsRef}
          onKeyDown={(e) => {
            // 页签方向键漫游 (全链路梳理 F-UI-11, WAI-ARIA tabs 模式):
            // 左右键在页签间移动并直接激活, Home/End 跳首尾。
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
            const order = ["preview", "version", "records"] as const;
            const cur = order.indexOf(tab);
            const next = e.key === "Home" ? 0
              : e.key === "End" ? order.length - 1
              : (cur + (e.key === "ArrowRight" ? 1 : -1) + order.length) % order.length;
            const target = order[next]!;
            setTab(target);
            requestAnimationFrame(() => {
              tabsRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${target}"]`)?.focus();
            });
            e.preventDefault();
          }}>
          <button type="button" role="tab" id="tab-preview" data-tab="preview" aria-selected={tab === "preview"} aria-controls="panel-preview" tabIndex={tab === "preview" ? 0 : -1} className={tab === "preview" ? "tab active" : "tab"} onClick={() => setTab("preview")}>预览</button>
          <button type="button" role="tab" id="tab-version" data-tab="version" aria-selected={tab === "version"} aria-controls="panel-version" tabIndex={tab === "version" ? 0 : -1} className={tab === "version" ? "tab active" : "tab"} onClick={() => setTab("version")}>版本</button>
          <button type="button" role="tab" id="tab-records" data-tab="records" aria-selected={tab === "records"} aria-controls="panel-records" tabIndex={tab === "records" ? 0 : -1} className={tab === "records" ? "tab active" : "tab"} onClick={() => setTab("records")}>详细记录</button>
          {tabInk && (
            <span className="tab-indicator" aria-hidden="true"
              style={{ transform: `translateX(${tabInk.x}px)`, width: tabInk.w }} />
          )}
        </div>

        {tab === "preview" && (
          <div className="tab-panel" role="tabpanel" id="panel-preview" aria-labelledby="tab-preview">
            <div className="row-gap small device-row">
              <span className="muted">看多大屏幕</span>
              {(["desktop", "tablet", "mobile"] as const).map((d) => (
                <button key={d} type="button" className={device === d ? "seg active" : "seg"} onClick={() => setDevice(d)}>
                  {d === "desktop" ? "电脑" : d === "tablet" ? "平板" : "手机"}
                </button>
              ))}
            </div>
            <div className="device-frame" data-device={device}>
              <div className="device-notch" aria-hidden="true" />
              {previewUrl
                ? (
                  // 生成应用是不可信内容且与平台同源: sandbox 不给
                  // allow-same-origin, 它读不到平台会话、也调不动平台接口
                  // (服务端响应另带同口径 CSP, 新标签页直接打开同样受限)。
                  <iframe
                    key={`${detail?.latestVersionNo ?? 0}:${previewUrl}:${previewNonce}`}
                    title="应用预览" src={previewUrl}
                    sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
                  />
                )
                : <div className="device-empty">做好后, 应用会出现在这里, 可以直接点着试用</div>}
            </div>
            <div className="row-gap preview-foot">
              <span className="small muted">现在的状态：{previewStatusWord(detail?.preview.status)}</span>
              {previewUrl && (
                <button type="button" className="btn-text" onClick={() => {
                  // 重启失败要留痕 (审查 F5-9): 旧实现无 catch, 失败时
                  // 无提示且 iframe 不重挂, 用户以为已重启。成功后以
                  // nonce 强制 iframe 重新挂载到新进程。
                  void api.restartSandbox(project.id)
                    .then(() => {
                      setPreviewNonce((n) => n + 1);
                      return refresh();
                    })
                    .catch((err: unknown) => {
                      setError(err instanceof ApiClientError ? err.message : "预览没有重新打开, 请再试一次");
                    });
                }}>
                  重新打开预览
                </button>
              )}
            </div>
          </div>
        )}

        {tab === "version" && (
          <div className="tab-panel" role="tabpanel" id="panel-version" aria-labelledby="tab-version">
            <div className="section-label">发布</div>
            {detail?.publish ? (
              <div className={`publish-live${celebrate ? " celebrate" : ""}`}>
                <PublishBadge celebrate={celebrate} onDone={() => setCelebrate(false)} />
                <div>
                  <div className="live-title">已经发布成功</div>
                  <p className="small">
                    第 {detail.publish.versionNo} 版：
                    {detail.publish.url
                      ? <a href={detail.publish.url} target="_blank" rel="noreferrer">打开应用</a>
                      : "（没有地址）"}
                    <span className="muted"> · {new Date(detail.publish.publishedAt).toLocaleString()}</span>
                  </p>
                  {detail.latestVersionNo !== null && detail.latestVersionNo > detail.publish.versionNo && (
                    <button type="button" className="primary" disabled={busy}
                      onClick={() => void publish(false)}>
                      发布第 {detail.latestVersionNo} 版
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <p className="small muted">发布前会先做一次安全检查, 通过了才能发布。</p>
                <button type="button" className={pendingApproval ? "btn-secondary" : "primary"} disabled={busy || !detail?.latestVersionNo}
                  onClick={() => void publish(false)}>
                  发布应用
                </button>
              </>
            )}
            {detail?.scanAlert && (
              <div className="publish-blocked" role="alert">
                <p>已经发布的版本里发现了 {detail.scanAlert.criticalCount} 处严重问题, 建议尽快处理。</p>
                <p className="small muted">应用还在正常提供服务, 不会自动下线; 处理后重新发布即可。</p>
              </div>
            )}

            {detail && detail.openFindings.length > 0 && (
              <div className="publish-warnings" role="status">
                <p>有 {detail.openFindings.length} 处问题等着处理 (之前发布时先放行了):</p>
                <ul className="small findings">
                  {detail.openFindings.map((f, i) => (
                    <li key={i}>
                      {scanSeverityWord(f.severity)} · {scanRuleWord(f.rule)} · {f.file.split("/").pop() ?? f.file}
                      <details className="finding-tech">
                        <summary className="small muted">技术细节</summary>
                        <span className="mono small muted">{f.file} · {f.snippet}</span>
                      </details>
                    </li>
                  ))}
                </ul>
                <p className="small muted">处理掉之后, 下次发布检查时会自动从这份清单里划掉。</p>
              </div>
            )}

            {publishBlocked && (
              <div className="publish-blocked" role="alert">
                <p>发布前检查发现 {publishBlocked.findings.length} 处需要注意的地方, 先拦下了第 {publishBlocked.versionNo} 版的发布：</p>
                <ul className="small findings">
                  {publishBlocked.findings.map((f, i) => (
                    <li key={i}>
                      {scanSeverityWord(f.severity)} · {scanRuleWord(f.rule)} · {f.file.split("/").pop() ?? f.file}
                      <details className="finding-tech">
                        <summary className="small muted">技术细节</summary>
                        <span className="mono small muted">{f.file} · {f.snippet}</span>
                      </details>
                    </li>
                  ))}
                </ul>
                <div className="row-gap">
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => void publish(false)}>
                    我已处理, 重新检查
                  </button>
                </div>
                {publishBlocked.findings.some((f) => f.rule === "scan-incomplete") ? (
                  <p className="small muted">有内容没能完成检查, 补齐之后才能发布 — 这一项不能跳过。</p>
                ) : (
                  <div className="anyway-box">
                    <p className="small">仍然要发布的话, 先选一个理由:</p>
                    <div className="anyway-reasons" role="radiogroup" aria-label="放行理由">
                      {([
                        ["fix-later", "先发布, 之后我会处理"],
                        ["false-positive", "这不是问题, 是误报"],
                        ["urgent", "急着用, 先发布"],
                      ] as [PublishAnywayReason, string][]).map(([value, label]) => (
                        <label key={value} className="anyway-reason">
                          <input type="radio" name="anyway-reason" value={value}
                            checked={anywayReason === value}
                            onChange={() => setAnywayReason(value)} />
                          {label}
                        </label>
                      ))}
                    </div>
                    <input className="anyway-note" type="text" maxLength={500}
                      placeholder="补充说明 (可不填)" aria-label="放行补充说明"
                      value={anywayNote} onChange={(e) => setAnywayNote(e.target.value)} />
                    <div className="row-gap">
                      <button type="button" className="btn-text danger" disabled={busy || !anywayReason}
                        onClick={() => void publish(true, publishBlocked.versionNo)}>
                        确认仍然发布
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {publishWarnings && (
              <div className="publish-warnings" role="status">
                <p>发布成功，另外有 {publishWarnings.length} 处需要留意：</p>
                <ul className="small findings">
                  {publishWarnings.map((f, i) => (
                    <li key={i}>
                      {scanSeverityWord(f.severity)} · {scanRuleWord(f.rule)} · {f.file.split("/").pop() ?? f.file}
                      <details className="finding-tech">
                        <summary className="small muted">技术细节</summary>
                        <span className="mono small muted">{f.file} · {f.snippet}</span>
                      </details>
                    </li>
                  ))}
                </ul>
                <p className="small muted">这些问题没有拦住这次发布，建议之后处理掉。</p>
              </div>
            )}

            <div className="section-label" style={{ marginTop: "var(--space-6)" }}>全部版本</div>
            {detail && detail.versions.length > 0 ? (
              detail.versions.map((v) => {
                const isLatest = detail.latestVersionNo === v.no;
                return (
                  <div key={v.no} className={`version-card${isLatest ? " latest" : ""}`}>
                    <div className="version-head">
                      <h3>第 {v.no} 版</h3>
                      {isLatest && <span className="latest-badge">最新</span>}
                    </div>
                    <p className="small">{v.summary}</p>
                    {v.branch && <p className="small muted mono">分支 {v.branch}</p>}
                    <p className="small muted">{versionCheckWord(v.testResult)} · {relativeTime(v.createdAt)}</p>
                    <div className="row-gap">
                      {v.previewUrl && <a className="btn-text linklike" href={v.previewUrl} target="_blank" rel="noreferrer">打开这一版</a>}
                      <a className="btn-text linklike" href={api.versionExportUrl(project.id, v.no)} download>下载代码</a>
                      {!isLatest && (
                        <button type="button" className="btn-text" disabled={busy} onClick={() => void rollback(v.no)}>
                          回到这一版
                        </button>
                      )}
                    </div>
                    {!isLatest && <p className="small muted">回到旧版本不会删掉你填过的内容；但如果新版本改过要记录的信息项（比如多记了一项），回到旧版本后，那些多出来的内容在旧版本里看不到。</p>}
                  </div>
                );
              })
            ) : (
              <p className="muted small">还没有版本。做好后, 每一版都会存放在这里, 随时可以回到任何一版。</p>
            )}
          </div>
        )}

        {tab === "records" && (
          <div className="tab-panel" role="tabpanel" id="panel-records" aria-labelledby="tab-records">
            <p className="small muted">这里是给懂技术的人看的原始记录, 平时不用看。</p>
            <div className="section-label">原始事件</div>
            <ul className="raw-events mono small">
              {events.map((e) => (
                <li key={e.seq}>
                  #{e.seq} {e.type}{e.agent ? ` · ${e.agent}` : ""} · {new Date(e.ts).toLocaleTimeString()}
                  {e.type === "step.failed" && typeof (e.data as { errorSummary?: unknown })?.errorSummary === "string"
                    ? ` · ${(e.data as { errorSummary: string }).errorSummary}`
                    : ""}
                </li>
              ))}
              {events.length === 0 && <li className="muted">暂无记录。</li>}
            </ul>
            <div className="section-label">运行输出</div>
            <pre className="console-box small">{logs.length ? logs.join("\n") : "暂无运行输出。"}</pre>
          </div>
        )}
      </aside>
    </div>
  );
}
