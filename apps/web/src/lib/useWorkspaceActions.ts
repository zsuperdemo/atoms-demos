import { useEffect, useRef, useState } from "react";
import type { ApprovalDTO, PublishAnywayReason, ScanFindingDTO } from "@atoms/shared";
import { api, ApiClientError, randomUuid } from "./api.js";
import type { useWorkspaceData } from "./useWorkspaceData.js";

type WsData = ReturnType<typeof useWorkspaceData>;
type GuardedRunner = (fallback: string, fn: () => Promise<void>) => Promise<void>;

function errMsg(err: unknown, fallback: string): string {
  return err instanceof ApiClientError ? err.message : fallback;
}

function usePublishAction(projectId: string, ws: WsData, runGuarded: GuardedRunner) {
  const [publishWarnings, setPublishWarnings] = useState<ScanFindingDTO[] | null>(null);
  const [anywayReason, setAnywayReason] = useState<PublishAnywayReason | null>(null);
  const [anywayNote, setAnywayNote] = useState("");

  async function publish(confirmAnyway: boolean, versionNo?: number) {
    ws.setError(null);
    await runGuarded("发布没有成功, 请再试一次", async () => {
      const result = await api.publish(projectId, {
        confirmAnyway,
        versionNo,
        anywayReason: confirmAnyway ? anywayReason ?? undefined : undefined,
        anywayNote: confirmAnyway && anywayNote.trim() ? anywayNote.trim() : undefined,
      });
      if (result.status === "blocked") {
        ws.setPublishBlocked({ versionNo: result.versionNo, findings: result.findings });
        setPublishWarnings(null);
        return;
      }
      ws.setPublishBlocked(null);
      setAnywayReason(null);
      setAnywayNote("");
      setPublishWarnings(result.decision === "warnings" && result.findings.length > 0 ? result.findings : null);
    });
  }

  return { publishWarnings, anywayReason, setAnywayReason, anywayNote, setAnywayNote, publish };
}

function useRunLauncher(
  projectId: string,
  ws: WsData,
  busy: boolean,
  setBusy: (b: boolean) => void,
) {
  const [requirement, setRequirement] = useState("");
  const [chosenLead, setChosenLead] = useState<string | null>(null);
  const [autoApprove, setAutoApprove] = useState(false);
  const runIntentRef = useRef<{ key: string; clientId: string } | null>(null);

  async function startRun(text: string, lead?: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    ws.setError(null);
    const key = `${text}::${lead ?? ""}::${autoApprove ? 1 : 0}`;
    if (runIntentRef.current?.key !== key) {
      runIntentRef.current = { key, clientId: randomUuid() };
    }
    try {
      const { run } = await api.createRun(projectId, text, autoApprove, lead, runIntentRef.current.clientId);
      runIntentRef.current = null;
      ws.runIdRef.current = run.id;
      await ws.refresh();
      return true;
    } catch (err) {
      ws.setError(errMsg(err, "没有开始成功, 请再试一次"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitRequirement() {
    if (!requirement.trim()) return;
    if (await startRun(requirement.trim(), chosenLead ?? undefined)) {
      setRequirement("");
      setChosenLead(null);
    }
  }

  return {
    requirement, setRequirement, chosenLead, setChosenLead,
    autoApprove, setAutoApprove, startRun, submitRequirement,
  };
}

function buildRevisedRequirement(baseRequirement: string | null, feedback: string): string {
  const base = (baseRequirement ?? "").trim();
  return base ? `${base}\n修改要求：${feedback}` : feedback;
}

function useApprovalActions(
  ctx: {
    projectId: string;
    ws: WsData;
    pendingApproval: ApprovalDTO | null;
    chosenLead: string | null;
    autoApprove: boolean;
    busy: boolean;
    setBusy: (b: boolean) => void;
    runGuarded: GuardedRunner;
  },
) {
  const { projectId, ws, pendingApproval, chosenLead, autoApprove, busy, setBusy, runGuarded } = ctx;
  const chainApproveRef = useRef<{ runId: string; armed: boolean }>({ runId: "", armed: false });

  async function decide(decision: "approve" | "reject", target?: "prd" | "spec", feedback?: string) {
    if (!pendingApproval || !ws.activeRun) return;
    const wasPrdGate = pendingApproval.kind === "prd";
    const runId = ws.activeRun.id;
    await runGuarded("没有提交成功, 请再试一次", async () => {
      await api.decide(projectId, runId, pendingApproval.id, decision, target, feedback);
      chainApproveRef.current = decision === "approve" && wasPrdGate
        ? { runId, armed: true }
        : { runId: "", armed: false };
    });
  }

  async function reviseWithFeedback(target: "prd" | "spec" | undefined, feedback: string) {
    const trimmed = feedback.trim();
    if (!pendingApproval || !ws.activeRun || !trimmed || busy) return;
    const nextReq = buildRevisedRequirement(ws.activeRun.requirement, trimmed);
    const lead = chosenLead ?? ws.activeRun.leadAgent;
    setBusy(true);
    ws.setError(null);
    chainApproveRef.current.armed = false;
    try {
      await api.decide(projectId, ws.activeRun.id, pendingApproval.id, "reject", target, trimmed);
      const { run } = await api.createRun(projectId, nextReq, autoApprove, lead);
      ws.runIdRef.current = run.id;
    } catch (err) {
      ws.setError(errMsg(err, "按修改意见重拟失败, 请再试一次"));
    } finally {
      await ws.refresh();
      setBusy(false);
    }
  }

  useEffect(() => {
    const chain = chainApproveRef.current;
    if (pendingApproval?.kind === "spec" && ws.activeRun && chain.armed && chain.runId === ws.activeRun.id) {
      chain.armed = false;
      void decide("approve");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingApproval?.id]);

  return { decide, reviseWithFeedback };
}

function useAuxiliaryActions(projectId: string, ws: WsData, runGuarded: GuardedRunner) {
  const [answerText, setAnswerText] = useState("");
  const [previewNonce, setPreviewNonce] = useState(0);
  const [restartingPreview, setRestartingPreview] = useState(false);
  const [uploading, setUploading] = useState(false);

  async function answer(skip: boolean) {
    if (!ws.activeRun) return;
    if (!skip && !answerText.trim()) {
      ws.setError("先写下你的回答, 或者点「跳过这一步」");
      return;
    }
    const runId = ws.activeRun.id;
    await runGuarded("回答没有提交成功, 请再试一次", async () => {
      await api.answer(projectId, runId, skip ? null : answerText.trim() || null);
      setAnswerText("");
    });
  }

  async function stop() {
    if (!ws.activeRun) return;
    const runId = ws.activeRun.id;
    await runGuarded("没有停下来, 请再试一次", () => api.stopRun(projectId, runId).then(() => undefined));
  }

  async function rollback(no: number) {
    ws.setError(null);
    await runGuarded("没有回成功, 请再试一次", () => api.rollbackVersion(projectId, no).then(() => undefined));
  }

  async function upload(file: File) {
    ws.setError(null);
    setUploading(true);
    try {
      await api.uploadFile(projectId, file);
      await ws.refresh();
    } catch (err) {
      ws.setError(errMsg(err, "文件没有传上去, 请再试一次"));
    } finally {
      setUploading(false);
    }
  }

  function restartPreview() {
    setRestartingPreview(true);
    void api.restartSandbox(projectId)
      .then(() => { setPreviewNonce((n) => n + 1); return ws.refresh(); })
      .catch((err: unknown) => ws.setError(errMsg(err, "预览没有重新打开, 请再试一次")))
      .finally(() => setRestartingPreview(false));
  }

  return {
    answerText, setAnswerText, previewNonce, restartingPreview, uploading,
    answer, stop, rollback, upload, restartPreview,
  };
}

/** 工作区命令操作集合: 发起生成、审批、按意见重拟、澄清、停止、回滚、发布、上传、重启预览 */
export function useWorkspaceActions(
  projectId: string,
  ws: WsData,
  pendingApproval: ApprovalDTO | null,
) {
  const [busy, setBusy] = useState(false);

  async function runGuarded(fallback: string, fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      await ws.refresh();
    } catch (err) {
      ws.setError(errMsg(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  const launcher = useRunLauncher(projectId, ws, busy, setBusy);
  const approval = useApprovalActions({
    projectId, ws, pendingApproval,
    chosenLead: launcher.chosenLead,
    autoApprove: launcher.autoApprove,
    busy, setBusy, runGuarded,
  });
  const pub = usePublishAction(projectId, ws, runGuarded);
  const aux = useAuxiliaryActions(projectId, ws, runGuarded);

  return { ...launcher, ...approval, ...pub, ...aux, busy };
}
