import { useEffect, useRef, useState } from "react";
import type {
  ApprovalDTO, ArtifactDTO, EventEnvelope, ProjectDetailDTO, QaReport, RunDTO,
} from "@atoms/shared";
import { RUN_TERMINAL_STATUSES } from "@atoms/shared";
import {
  agentInfo, checkNameWord, formatDuration, humanizeError, relativeTime, statusSentence,
  type TimelineEntry,
} from "../lib/humanize.js";
import { Avatar, CheckGlyph, CrossGlyph, ProgressText } from "./Glyphs.js";
import { ArchivedPlanCard, PlanConfirmCard, type PrdShape, type SpecShape } from "./PlanConfirmCard.js";

const TERMINAL_SET = new Set<string>(RUN_TERMINAL_STATUSES);

function StatusBanner({
  status,
  activeRun,
  qaReport,
  onFocusComposer,
}: {
  status: string | null;
  activeRun: RunDTO | null;
  qaReport?: QaReport;
  onFocusComposer: () => void;
}) {
  if (status === "repairing") {
    return (
      <div className="status-banner tone-info" role="status">
        <p>检查员发现了一处小问题，Alex 正在自动修复并重新检查，无需你操作。</p>
      </div>
    );
  }
  if (status === "failed") {
    return (
      <div className="status-banner tone-error" role="alert">
        <p>{humanizeError(activeRun?.error)}</p>
        <div>
          <button type="button" className="btn-secondary" onClick={onFocusComposer}>
            修改要求再试一次
          </button>
        </div>
      </div>
    );
  }
  if (status === "succeeded_with_issues") {
    const abstained = (qaReport?.checks ?? []).filter((c) => c.verdict === "abstain");
    return (
      <div className="status-banner tone-warning" role="status">
        <p>已先保留应用，你也可以直接在右边亲自点一遍确认。</p>
        {abstained.length > 0 && (
          <ul className="plan-list">
            {abstained.map((c) => <li key={c.name}>{checkNameWord(c.name)}：暂时没查清</li>)}
          </ul>
        )}
      </div>
    );
  }
  return null;
}

function TimelineStateIcon({ state }: { state: TimelineEntry["state"] }) {
  if (state === "doing") return <span className="spinner" />;
  if (state === "done") return <CheckGlyph />;
  if (state === "failed") return <CrossGlyph />;
  if (state === "waiting") return <>!</>;
  return <>•</>;
}

function TimelineHeader({
  loaded,
  status,
  activeRun,
  leadKey,
  runActive,
  isTerminal,
  demoMode,
  durationLabel,
  completedSteps,
}: {
  loaded: boolean;
  status: string | null;
  activeRun: RunDTO | null;
  leadKey: string | null;
  runActive: boolean;
  isTerminal: boolean;
  demoMode: boolean;
  durationLabel: string | null;
  completedSteps: number;
}) {
  return (
    <>
      {!loaded ? (
        <p className="muted" role="status">正在打开这个应用…</p>
      ) : (
        <h2 className="status-headline">{statusSentence(status)}</h2>
      )}
      {activeRun && (
        <p className="small muted" style={{ margin: "0 0 var(--space-3)" }}>
          这一轮由 {agentInfo(leadKey)?.name ?? "Mike"} 带头
          {leadKey && leadKey !== "mike" ? "（你指定的）" : ""}
          {runActive && (
            <span>
              {" — "}
              {demoMode ? "演示模式通常几秒完成" : "通常需要 30–60 秒，做好会自动刷新预览"}
            </span>
          )}
        </p>
      )}
      {isTerminal && (durationLabel || completedSteps > 0) && (
        <div className="timeline-facts mono" aria-label="本次完成摘要">
          {durationLabel && <span className="fact-item">总耗时 {durationLabel}</span>}
          {completedSteps > 0 && <span className="fact-item">完成 {completedSteps} 步</span>}
        </div>
      )}
    </>
  );
}

function TimelineList({
  timeline,
  batchDelays,
}: {
  timeline: TimelineEntry[];
  batchDelays: Map<number, number> | null;
}) {
  return (
    <ul className="timeline">
      {timeline.map((t) => (
        <li
          key={t.seq}
          className="tl-entry"
          style={{ animationDelay: `${batchDelays?.get(t.seq) ?? 0}ms` }}
        >
          <span className="tl-avatar">
            {t.agent ? (
              <Avatar agentKey={t.agent} size={26} />
            ) : (
              <span className={`tl-state state-${t.state}`} aria-hidden="true">
                <TimelineStateIcon state={t.state} />
              </span>
            )}
          </span>
          <span className="tl-text">
            {t.agent && (
              <span className={`tl-state state-${t.state}`} aria-hidden="true">
                <TimelineStateIcon state={t.state} />
              </span>
            )}
            {t.progress && t.chars !== undefined && t.progressBase ? (
              <ProgressText base={t.progressBase} chars={t.chars} />
            ) : (
              t.text
            )}
          </span>
          <span className="tl-time mono">{relativeTime(t.ts)}</span>
        </li>
      ))}
      {timeline.length === 0 && <li className="muted">还没有开始。说一句话, 进度会出现在这里。</li>}
    </ul>
  );
}

function useAutoFollow(signal: string, runActive: boolean) {
  const mainRef = useRef<HTMLElement>(null);
  const autoFollowRef = useRef(true);
  const jumpingRef = useRef(false);
  const jumpTimerRef = useRef<number | null>(null);
  const lastScrollTopRef = useRef(0);
  const prevSignalRef = useRef("");
  const [unread, setUnread] = useState(0);

  function clearJumpGuard() {
    jumpingRef.current = false;
    if (jumpTimerRef.current !== null) {
      window.clearTimeout(jumpTimerRef.current);
      jumpTimerRef.current = null;
    }
  }

  function scrollToBottom() {
    const el = mainRef.current;
    if (!el) return;
    jumpingRef.current = true;
    autoFollowRef.current = true;
    // 同步直落到底, 消除 smooth 动画中间帧触发 onScroll 误判为「用户上滚」的竞态
    el.scrollTop = el.scrollHeight;
    lastScrollTopRef.current = el.scrollTop;
    setUnread(0);
    if (jumpTimerRef.current !== null) window.clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = window.setTimeout(() => {
      jumpingRef.current = false;
      jumpTimerRef.current = null;
    }, 250);
  }

  function handleScroll() {
    const el = mainRef.current;
    if (!el) return;
    const top = el.scrollTop;
    const nearBottom = el.scrollHeight - top - el.clientHeight <= 48;
    const scrolledUp = top < lastScrollTopRef.current - 4;
    lastScrollTopRef.current = top;
    if (nearBottom) {
      clearJumpGuard();
      autoFollowRef.current = true;
      setUnread(0);
      return;
    }
    if (scrolledUp) {
      clearJumpGuard();
      autoFollowRef.current = false;
      return;
    }
    if (!jumpingRef.current) {
      autoFollowRef.current = false;
    }
  }

  useEffect(() => () => clearJumpGuard(), []);

  useEffect(() => {
    if (prevSignalRef.current === signal) return;
    const hadBefore = prevSignalRef.current !== "";
    prevSignalRef.current = signal;
    if (!hadBefore || !runActive) return;
    if (autoFollowRef.current) scrollToBottom();
    else setUnread((n) => n + 1);
  }, [signal, runActive]);

  return { mainRef, unread, scrollToBottom, handleScroll };
}

export function TimelinePane({
  detail,
  error,
  status,
  activeRun,
  leadKey,
  demoMode,
  pendingApproval,
  prdArtifact,
  specArtifact,
  qaArtifact,
  events,
  timeline,
  batchDelays,
  busy,
  isApprovalPrimary,
  onDecide,
  onRevise,
  onRetryLoad,
  onBack,
  onFocusComposer,
}: {
  detail: ProjectDetailDTO | null;
  error: string | null;
  status: string | null;
  activeRun: RunDTO | null;
  leadKey: string | null;
  demoMode: boolean;
  pendingApproval: ApprovalDTO | null;
  prdArtifact?: ArtifactDTO;
  specArtifact?: ArtifactDTO;
  qaArtifact?: ArtifactDTO;
  events: EventEnvelope[];
  timeline: TimelineEntry[];
  batchDelays: Map<number, number> | null;
  busy: boolean;
  isApprovalPrimary: boolean;
  onDecide: (decision: "approve" | "reject", target?: "prd" | "spec", feedback?: string) => void;
  onRevise: (target: "prd" | "spec" | undefined, feedback: string) => void;
  onRetryLoad: () => void;
  onBack: () => void;
  onFocusComposer: () => void;
}) {
  const runActive = activeRun !== null && !TERMINAL_SET.has(activeRun.status);
  const isTerminal = status !== null && TERMINAL_SET.has(status);
  const lastEntry = timeline[timeline.length - 1];
  const signal = `${timeline.length}:${lastEntry?.seq ?? 0}:${lastEntry?.chars ?? 0}`;
  const { mainRef, unread, scrollToBottom, handleScroll } = useAutoFollow(signal, runActive);

  if (detail === null && error) {
    return (
      <main className="ws-main" aria-label="进度" ref={mainRef}>
        <section className="error-recovery-card" role="alert">
          <h2>应用没有打开成功</h2>
          <p className="error-text">{error}</p>
          <div className="row-gap">
            <button type="button" className="primary" onClick={onRetryLoad}>重新加载</button>
            <button type="button" className="btn-secondary" onClick={onBack}>返回全部应用</button>
          </div>
        </section>
      </main>
    );
  }

  const prd = prdArtifact?.content as PrdShape | undefined;
  const spec = specArtifact?.content as SpecShape | undefined;
  const qaReport = qaArtifact?.content as QaReport | undefined;
  const durationLabel = isTerminal ? formatDuration(activeRun?.startedAt, activeRun?.endedAt, events) : null;
  const completedSteps = activeRun?.stepCount ?? timeline.filter((t) => t.state === "done").length;

  return (
    <main className="ws-main" aria-label="进度" ref={mainRef} onScroll={handleScroll}>
      <TimelineHeader
        loaded={detail !== null}
        status={status}
        activeRun={activeRun}
        leadKey={leadKey}
        runActive={runActive}
        isTerminal={isTerminal}
        demoMode={demoMode}
        durationLabel={durationLabel}
        completedSteps={completedSteps}
      />

      <StatusBanner
        status={status}
        activeRun={activeRun}
        qaReport={qaReport}
        onFocusComposer={onFocusComposer}
      />

      {pendingApproval ? (
        <PlanConfirmCard
          pendingApproval={pendingApproval}
          prd={prd}
          spec={spec}
          hasPrdArtifact={!!prdArtifact}
          destructiveChanges={activeRun?.destructiveChanges ?? []}
          busy={busy}
          isPrimary={isApprovalPrimary}
          onDecide={onDecide}
          onRevise={onRevise}
        />
      ) : (
        <ArchivedPlanCard prdArtifact={prdArtifact} specArtifact={specArtifact} prd={prd} spec={spec} />
      )}

      <div className="section-label">进度</div>
      <TimelineList timeline={timeline} batchDelays={batchDelays} />

      {unread > 0 && (
        <div className="follow-latest-wrap">
          <button type="button" className="btn-secondary follow-latest-btn" onClick={scrollToBottom}>
            有新进度，回到最新
          </button>
        </div>
      )}
    </main>
  );
}
