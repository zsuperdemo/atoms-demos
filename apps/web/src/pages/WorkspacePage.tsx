import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MeDTO, ProjectSummaryDTO } from "@atoms/shared";
import { api } from "../lib/api.js";
import { useWorkspaceActions } from "../lib/useWorkspaceActions.js";
import { useWorkspaceData } from "../lib/useWorkspaceData.js";
import { AgentRail } from "../components/AgentRail.js";
import { DetailedLogPane } from "../components/DetailedLogPane.js";
import { PreviewPane, type DeviceKind } from "../components/PreviewPane.js";
import { TimelinePane } from "../components/TimelinePane.js";
import { VersionPublishPane } from "../components/VersionPublishPane.js";

type SideTab = "preview" | "version" | "records";
const TAB_ORDER: readonly SideTab[] = ["preview", "version", "records"];
const TAB_LABELS: Record<SideTab, string> = {
  preview: "预览",
  version: "版本",
  records: "详细记录",
};

function SideTabBar({ tab, onChange }: { tab: SideTab; onChange: (t: SideTab) => void }) {
  const tabsRef = useRef<HTMLDivElement>(null);
  const [tabInk, setTabInk] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const btn = tabsRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${tab}"]`);
      if (btn) setTabInk({ x: btn.offsetLeft, w: btn.offsetWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [tab]);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const cur = TAB_ORDER.indexOf(tab);
    const next = e.key === "Home" ? 0
      : e.key === "End" ? TAB_ORDER.length - 1
      : (cur + (e.key === "ArrowRight" ? 1 : -1) + TAB_ORDER.length) % TAB_ORDER.length;
    const target = TAB_ORDER[next]!;
    onChange(target);
    requestAnimationFrame(() => {
      tabsRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${target}"]`)?.focus();
    });
    e.preventDefault();
  }

  return (
    <div className="tabs" role="tablist" aria-label="右栏页签" ref={tabsRef} onKeyDown={onKeyDown}>
      {TAB_ORDER.map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          id={`tab-${t}`}
          data-tab={t}
          aria-selected={tab === t}
          aria-controls={`panel-${t}`}
          tabIndex={tab === t ? 0 : -1}
          className={tab === t ? "tab active" : "tab"}
          onClick={() => onChange(t)}
        >
          {TAB_LABELS[t]}
        </button>
      ))}
      {tabInk && (
        <span
          className="tab-indicator"
          aria-hidden="true"
          style={{ transform: `translateX(${tabInk.x}px) scaleX(${tabInk.w})` }}
        />
      )}
    </div>
  );
}

function resolvePrimaryOwner(
  inClarify: boolean,
  hasPendingApproval: boolean,
  canPublishNow: boolean,
): "clarify" | "approval" | "publish" | "composer" {
  if (inClarify) return "clarify";
  if (hasPendingApproval) return "approval";
  if (canPublishNow) return "publish";
  return "composer";
}

export function WorkspacePage({
  project,
  platform,
  onBack,
}: {
  project: ProjectSummaryDTO;
  platform: MeDTO["platform"];
  onBack: () => void;
}) {
  const ws = useWorkspaceData(project.id);
  const pendingApproval = ws.runDetail?.approvals.find((a) => a.decision === null) ?? null;
  const act = useWorkspaceActions(project.id, ws, pendingApproval);

  const [tab, setTab] = useState<SideTab>("preview");
  const [device, setDevice] = useState<DeviceKind>("desktop");
  const [logs, setLogs] = useState<string[]>([]);
  const [refreshingLogs, setRefreshingLogs] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const fetchLogs = () => {
    setRefreshingLogs(true);
    void api.sandboxLogs(project.id)
      .then((r) => setLogs(r.lines))
      .catch(() => undefined)
      .finally(() => setRefreshingLogs(false));
  };

  useEffect(() => {
    if (tab === "records") fetchLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, project.id, ws.status]);

  const inClarify = !!(ws.activeRun && ws.status === "answering"
    && ws.messages.some((m) => m.content.startsWith("澄清一下")));
  const hasNewerVersion = !ws.detail?.publish
    ? !!ws.detail?.latestVersionNo
    : ws.detail.latestVersionNo !== null && ws.detail.latestVersionNo > ws.detail.publish.versionNo;
  const primaryOwner = resolvePrimaryOwner(
    inClarify,
    !!pendingApproval,
    tab === "version" && !ws.runActive && hasNewerVersion,
  );

  return (
    <div className="workspace">
      <AgentRail
        project={project}
        platform={platform}
        status={ws.status}
        curStage={ws.curStage}
        leadKey={ws.activeRun?.leadAgent ?? null}
        events={ws.events}
        messages={ws.messages}
        inClarify={inClarify}
        answerText={act.answerText}
        onAnswerTextChange={act.setAnswerText}
        onAnswer={(skip) => void act.answer(skip)}
        textareaRef={composerRef}
        requirement={act.requirement}
        chosenLead={act.chosenLead}
        autoApprove={act.autoApprove}
        runActive={ws.runActive}
        busy={act.busy}
        uploading={act.uploading}
        primaryOwner={primaryOwner}
        files={ws.files}
        error={ws.error}
        onBack={onBack}
        onRequirementChange={act.setRequirement}
        onChooseLead={act.setChosenLead}
        onAutoApproveChange={act.setAutoApprove}
        onSubmitRequirement={() => void act.submitRequirement()}
        onStartExample={(text) => void act.startRun(text)}
        onStop={() => void act.stop()}
        onUpload={(file) => void act.upload(file)}
      />

      <TimelinePane
        detail={ws.detail}
        error={ws.error}
        status={ws.status}
        activeRun={ws.activeRun}
        leadKey={ws.activeRun?.leadAgent ?? null}
        demoMode={platform.demoMode}
        pendingApproval={pendingApproval}
        prdArtifact={ws.runDetail?.artifacts.find((a) => a.kind === "prd")}
        specArtifact={ws.runDetail?.artifacts.find((a) => a.kind === "spec")}
        qaArtifact={ws.runDetail?.artifacts.find((a) => a.kind === "qa_report")}
        events={ws.events}
        timeline={ws.timeline}
        batchDelays={ws.batchDelays}
        busy={act.busy}
        isApprovalPrimary={primaryOwner === "approval"}
        onDecide={(d, target, fb) => void act.decide(d, target, fb)}
        onRetryLoad={() => void ws.refresh()}
        onBack={onBack}
        onFocusComposer={() => composerRef.current?.focus()}
      />

      <aside className="ws-side" aria-label="预览和版本">
        <SideTabBar tab={tab} onChange={setTab} />
        {tab === "preview" && (
          <PreviewPane
            device={device}
            onDeviceChange={setDevice}
            previewUrl={ws.detail?.preview.url ?? null}
            previewStatus={ws.detail?.preview.status}
            latestVersionNo={ws.detail?.latestVersionNo ?? null}
            previewNonce={act.previewNonce}
            restartingPreview={act.restartingPreview}
            onRestartPreview={act.restartPreview}
          />
        )}
        {tab === "version" && (
          <VersionPublishPane
            projectId={project.id}
            detail={ws.detail}
            celebrate={ws.celebrate}
            onCelebrateDone={() => ws.setCelebrate(false)}
            publishBlocked={ws.publishBlocked}
            publishWarnings={act.publishWarnings}
            anywayReason={act.anywayReason}
            anywayNote={act.anywayNote}
            busy={act.busy}
            isPublishPrimary={primaryOwner === "publish"}
            onReasonChange={act.setAnywayReason}
            onNoteChange={act.setAnywayNote}
            onPublish={(anyway, ver) => void act.publish(anyway, ver)}
            onRollback={(no) => void act.rollback(no)}
          />
        )}
        {tab === "records" && (
          <DetailedLogPane
            events={ws.events}
            logs={logs}
            refreshingLogs={refreshingLogs}
            onRefreshLogs={fetchLogs}
          />
        )}
      </aside>
    </div>
  );
}
