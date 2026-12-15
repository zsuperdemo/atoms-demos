import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ApprovalDTO, ArtifactDTO, EventEnvelope, FileDTO, MessageDTO,
  ProjectDetailDTO, RunDTO, ScanFindingDTO,
} from "@atoms/shared";
import { RUN_TERMINAL_STATUSES } from "@atoms/shared";
import { EVENT_TYPES } from "@atoms/shared/events";
import { api, ApiClientError } from "./api.js";
import { humanizeEvent, stageIndex, staggerDelayMs, type TimelineEntry } from "./humanize.js";

const TERMINAL: readonly string[] = RUN_TERMINAL_STATUSES;

export interface RunDetailState {
  run: RunDTO;
  artifacts: ArtifactDTO[];
  approvals: ApprovalDTO[];
}

function buildTimeline(events: EventEnvelope[]): TimelineEntry[] {
  const all = events.map(humanizeEvent).filter((x): x is TimelineEntry => x !== null);
  const lastIdxByStep = new Map<string, number>();
  all.forEach((t, i) => { if (t.stepKey) lastIdxByStep.set(t.stepKey, i); });
  const folded = all.filter((t, i) => !t.progress || lastIdxByStep.get(t.stepKey ?? "") === i);
  for (let i = 0; i < folded.length - 1; i++) {
    if (folded[i]!.state === "doing") folded[i] = { ...folded[i]!, state: "done" };
  }
  return folded;
}

function mergeEvent(prev: EventEnvelope[], env: EventEnvelope): EventEnvelope[] {
  if (prev.some((p) => p.seq === env.seq)) return prev;
  const entry = humanizeEvent(env);
  let base = prev;
  if (entry?.progress && entry.stepKey) {
    base = prev.filter((p) => {
      const pe = humanizeEvent(p);
      return !(pe?.progress && pe.stepKey === entry.stepKey);
    });
  }
  return [...base, env].slice(-120);
}

function deriveStatusAndStage(events: EventEnvelope[], activeRun: RunDTO | null) {
  let replayedStatus: string | null = null;
  let maxStage = -1;
  for (const e of events) {
    if (e.type === "run.status" || e.type === "run.completed") {
      const st = (e.data as { status?: string } | null)?.status ?? null;
      if (st) replayedStatus = st;
      const s = stageIndex(st);
      if (s > maxStage) maxStage = s;
    }
  }
  const status = activeRun?.status ?? replayedStatus;
  const rawStage = stageIndex(status);
  return { status, curStage: rawStage >= 0 ? rawStage : maxStage };
}

function usePublishCelebration(detail: ProjectDetailDTO | null) {
  const gateRef = useRef({ baselineDone: false, hadPublish: false, celebrated: false });
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    const g = gateRef.current;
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
  return { celebrate, setCelebrate };
}

function useEventStream(projectId: string, onNewEvent: (env: EventEnvelope) => void) {
  const lastSeq = useRef(0);
  const cbRef = useRef(onNewEvent);
  cbRef.current = onNewEvent;
  useEffect(() => {
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    const onEvent = (ev: MessageEvent) => {
      try {
        const env = JSON.parse(ev.data as string) as EventEnvelope;
        if (typeof env.seq === "number") {
          lastSeq.current = Math.max(lastSeq.current, env.seq);
          cbRef.current(env);
        }
      } catch { /* 非数据帧忽略 */ }
    };
    const connect = () => {
      if (disposed) return;
      es = new EventSource(`/api/projects/${projectId}/events?after=${lastSeq.current}`);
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
  }, [projectId]);
}

async function fetchWorkspaceSnapshot(projectId: string, fallbackRunId: string | null) {
  const [detail, messages, files] = await Promise.all([
    api.projectDetail(projectId),
    api.projectMessages(projectId),
    api.listFiles(projectId),
  ]);
  const rid = detail.activeRun?.id ?? detail.lastRunId ?? fallbackRunId;
  const runDetail = rid ? await api.getRun(projectId, rid) : null;
  return { detail, messages: messages.items, files: files.items, runDetail };
}

function useBatchDelays(timeline: TimelineEntry[]): Map<number, number> | null {
  const batchDelaysRef = useRef<Map<number, number> | null>(null);
  if (batchDelaysRef.current === null && timeline.length > 0) {
    batchDelaysRef.current = new Map(timeline.slice(0, 6).map((t, i) => [t.seq, staggerDelayMs(i)]));
  }
  return batchDelaysRef.current;
}

/** 工作区数据同步、SSE 订阅、状态派生与时间线构造 */
export function useWorkspaceData(projectId: string) {
  const [detail, setDetail] = useState<ProjectDetailDTO | null>(null);
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [events, setEvents] = useState<EventEnvelope[]>([]);
  const [files, setFiles] = useState<FileDTO[]>([]);
  const [runDetail, setRunDetail] = useState<RunDetailState | null>(null);
  const [publishBlocked, setPublishBlocked] = useState<{ versionNo: number; findings: ScanFindingDTO[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runIdRef = useRef<string | null>(null);
  const refreshGate = useRef({ running: false, pending: false });
  const publishBlockedRef = useRef<typeof publishBlocked>(null);
  publishBlockedRef.current = publishBlocked;
  const { celebrate, setCelebrate } = usePublishCelebration(detail);

  const refresh = useCallback(async () => {
    const gate = refreshGate.current;
    if (gate.running) { gate.pending = true; return; }
    gate.running = true;
    try {
      const snap = await fetchWorkspaceSnapshot(projectId, runIdRef.current);
      setDetail(snap.detail);
      setMessages(snap.messages);
      setFiles(snap.files);
      setError(null);
      const blocked = publishBlockedRef.current;
      if (blocked && snap.detail.latestVersionNo !== blocked.versionNo) setPublishBlocked(null);
      if (snap.runDetail) {
        runIdRef.current = snap.runDetail.run.id;
        setRunDetail(snap.runDetail);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "加载失败, 请刷新页面重试");
    } finally {
      gate.running = false;
      if (gate.pending) { gate.pending = false; void refresh(); }
    }
  }, [projectId]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEventStream(projectId, (env) => {
    setEvents((prev) => mergeEvent(prev, env));
    void refresh();
  });

  const activeRun = runDetail?.run ?? detail?.activeRun ?? null;
  const { status, curStage } = useMemo(() => deriveStatusAndStage(events, activeRun), [events, activeRun]);

  useEffect(() => {
    if (!status || TERMINAL.includes(status)) return;
    const t = setInterval(() => void refresh(), 2500);
    return () => clearInterval(t);
  }, [status, refresh]);

  const timeline = useMemo(() => buildTimeline(events), [events]);
  const batchDelays = useBatchDelays(timeline);
  const runActive = activeRun !== null && !TERMINAL.includes(activeRun.status);

  return {
    detail, messages, events, files, runDetail, activeRun, status,
    curStage, runActive, timeline, batchDelays,
    publishBlocked, setPublishBlocked, celebrate, setCelebrate,
    error, setError, refresh, runIdRef,
  };
}
