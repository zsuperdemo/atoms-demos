import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ArtifactDTO, MeDTO, ProjectSummaryDTO } from "@atoms/shared";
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

function latestArtifact(
  artifacts: ArtifactDTO[] | undefined,
  kind: ArtifactDTO["kind"],
): ArtifactDTO | undefined {
  return artifacts?.filter((a) => a.kind === kind).at(-1);
}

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

function useSandboxLogs(projectId: string, active: boolean, status: string | null) {
  const [logs, setLogs] = useState<string[]>([]);
  const [refreshingLogs, setRefreshingLogs] = useState(false);

  const fetchLogs = useCallback(() => {
    setRefreshingLogs(true);
    void api.sandboxLogs(projectId)
      .then((r) => setLogs(r.lines))
      .catch(() => undefined)
      .finally(() => setRefreshingLogs(false));
  }, [projectId]);

  useEffect(() => {
    if (active) fetchLogs();
  }, [active, status, fetchLogs]);

  return { logs, refreshingLogs, fetchLogs };
}

function SidePanelContent({
  projectId,
  tab,
  device,
  onDeviceChange,
  ws,
  act,
  primaryOwner,
  logs,
  refreshingLogs,
  onRefreshLogs,
  inspectVersionNo,
  onSelectInspectVersion,
  onInspectCode,
}: {
  projectId: string;
  tab: SideTab;
  device: DeviceKind;
  onDeviceChange: (d: DeviceKind) => void;
  ws: ReturnType<typeof useWorkspaceData>;
  act: ReturnType<typeof useWorkspaceActions>;
  primaryOwner: "clarify" | "approval" | "publish" | "composer";
  logs: string[];
  refreshingLogs: boolean;
  onRefreshLogs: () => void;
  inspectVersionNo: number | null;
  onSelectInspectVersion: (no: number) => void;
  onInspectCode: (no: number) => void;
}) {
  if (tab === "preview") {
    return (
      <PreviewPane
        device={device}
        onDeviceChange={onDeviceChange}
        previewUrl={ws.detail?.preview.url ?? null}
        previewStatus={ws.detail?.preview.status}
        latestVersionNo={ws.detail?.latestVersionNo ?? null}
        previewNonce={act.previewNonce}
        restartingPreview={act.restartingPreview}
        onRestartPreview={act.restartPreview}
      />
    );
  }
  if (tab === "version") {
    return (
      <VersionPublishPane
        projectId={projectId}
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
        onInspectCode={onInspectCode}
      />
    );
  }
  return (
    <DetailedLogPane
      projectId={projectId}
      versions={ws.detail?.versions ?? []}
      latestVersionNo={ws.detail?.latestVersionNo ?? null}
      inspectVersionNo={inspectVersionNo}
      onSelectInspectVersion={onSelectInspectVersion}
      events={ws.events}
      logs={logs}
      refreshingLogs={refreshingLogs}
      onRefreshLogs={onRefreshLogs}
    />
  );
}

function WorkspaceLeftRail({
  project,
  platform,
  ws,
  act,
  inClarify,
  primaryOwner,
  composerRef,
  onBack,
}: {
  project: ProjectSummaryDTO;
  platform: MeDTO["platform"];
  ws: ReturnType<typeof useWorkspaceData>;
  act: ReturnType<typeof useWorkspaceActions>;
  inClarify: boolean;
  primaryOwner: "clarify" | "approval" | "publish" | "composer";
  composerRef: React.RefObject<HTMLTextAreaElement>;
  onBack: () => void;
}) {
  return (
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
  );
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
  const [inspectVersionNo, setInspectVersionNo] = useState<number | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const { logs, refreshingLogs, fetchLogs } = useSandboxLogs(project.id, tab === "records", ws.status);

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
  const artifacts = ws.runDetail?.artifacts;

  return (
    <div className="workspace">
      <WorkspaceLeftRail
        project={project}
        platform={platform}
        ws={ws}
        act={act}
        inClarify={inClarify}
        primaryOwner={primaryOwner}
        composerRef={composerRef}
        onBack={onBack}
      />
      <TimelinePane
        detail={ws.detail}
        error={ws.error}
        status={ws.status}
        activeRun={ws.activeRun}
        leadKey={ws.activeRun?.leadAgent ?? null}
        demoMode={platform.demoMode}
        pendingApproval={pendingApproval}
        prdArtifact={latestArtifact(artifacts, "prd")}
        specArtifact={latestArtifact(artifacts, "spec")}
        qaArtifact={latestArtifact(artifacts, "qa_report")}
        events={ws.events}
        timeline={ws.timeline}
        batchDelays={ws.batchDelays}
        busy={act.busy}
        isApprovalPrimary={primaryOwner === "approval"}
        onDecide={(d, target, fb) => void act.decide(d, target, fb)}
        onRevise={(target, fb) => void act.reviseWithFeedback(target, fb)}
        onRetryLoad={() => void ws.refresh()}
        onBack={onBack}
        onFocusComposer={() => composerRef.current?.focus()}
      />
      <aside className="ws-side" aria-label="预览和版本">
        <SideTabBar tab={tab} onChange={setTab} />
        <SidePanelContent
          projectId={project.id}
          tab={tab}
          device={device}
          onDeviceChange={setDevice}
          ws={ws}
          act={act}
          primaryOwner={primaryOwner}
          logs={logs}
          refreshingLogs={refreshingLogs}
          onRefreshLogs={fetchLogs}
          inspectVersionNo={inspectVersionNo}
          onSelectInspectVersion={setInspectVersionNo}
          onInspectCode={(no) => { setInspectVersionNo(no); setTab("records"); }}
        />
      </aside>
    </div>
  );
}
