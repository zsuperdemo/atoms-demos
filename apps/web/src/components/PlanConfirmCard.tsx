import { useState } from "react";
import type { ApprovalDTO, ArtifactDTO, DestructiveChangeDTO } from "@atoms/shared";
import { fieldTypeWord, humanizeAcceptance, humanizeMessage } from "../lib/humanize.js";

export interface PrdShape {
  title?: string;
  summary?: string;
  features?: string[];
  acceptance?: string[];
}

export interface SpecShape {
  core?: {
    appName?: string;
    entity?: { label?: string; fields?: { label?: string; key?: string; name?: string }[] };
  };
}

function PrdDetails({ prd }: { prd: PrdShape }) {
  const features = (prd.features ?? []).slice(0, 8);
  const acceptance = (prd.acceptance ?? []).slice(0, 8);
  return (
    <>
      <p className="approval-body">
        {prd.title}{prd.summary ? ` — ${humanizeMessage(prd.summary)}` : ""}
      </p>
      {features.length > 0 && (
        <div className="approval-sub">
          <div className="plan-label">包含的功能</div>
          <ul className="plan-list">
            {features.map((item, i) => <li key={i}>{humanizeMessage(item)}</li>)}
          </ul>
        </div>
      )}
      {acceptance.length > 0 && (
        <div className="approval-sub">
          <div className="plan-label">做好后会这样检查</div>
          <ul className="plan-list">
            {acceptance.map((line, i) => <li key={i}>{humanizeAcceptance(line)}</li>)}
          </ul>
        </div>
      )}
    </>
  );
}

function SpecSummary({ spec }: { spec: SpecShape }) {
  const fields = spec.core?.entity?.fields ?? [];
  return (
    <p className="approval-body">
      {spec.core?.appName}：会记录「{spec.core?.entity?.label}」的 {fields.length} 项信息
      {fields.length > 0 && (
        <span className="field-chips">
          {fields.map((f, i) => <span key={i} className="field-chip">{f.label ?? f.key ?? f.name}</span>)}
        </span>
      )}
    </p>
  );
}

function DestructiveBody({ changes }: { changes: DestructiveChangeDTO[] }) {
  return (
    <div className="approval-body">
      <p>这次改动会动到你已经填过的内容：</p>
      <ul>
        {changes.map((ch) => (
          <li key={ch.name}>
            {ch.kind === "field_removed"
              ? `去掉「${ch.label}」这一项，之前填的内容就看不到了`
              : `把「${ch.label}」的填法从${fieldTypeWord(ch.fromType)}改成${fieldTypeWord(ch.toType)}，之前填的内容可能对不上`}
          </li>
        ))}
      </ul>
      <p>确认后才继续；也可以选择不删这些，其他改动照常做。</p>
    </div>
  );
}

function ApprovalContent({
  kind,
  prd,
  spec,
  destructiveChanges,
}: {
  kind: ApprovalDTO["kind"];
  prd?: PrdShape;
  spec?: SpecShape;
  destructiveChanges: DestructiveChangeDTO[];
}) {
  if (kind === "destructive_migration") return <DestructiveBody changes={destructiveChanges} />;
  if (kind === "prd") {
    return (
      <>
        {prd && <PrdDetails prd={prd} />}
        <div className="approval-sub">
          <div className="plan-label">搭建方案</div>
          {spec ? <SpecSummary spec={spec} /> : (
            <p className="approval-body muted">
              方案还在写。你确认这份计划后, 方案写好会按这次确认直接开始搭建, 不用再确认一次。
            </p>
          )}
        </div>
      </>
    );
  }
  if (!spec) return null;
  return (
    <>
      <SpecSummary spec={spec} />
      <div className="approval-sub">
        <div className="plan-label">做好后会这样检查</div>
        <ul className="plan-list">
          <li>检查应用能否正常打开并显示页面</li>
          <li>检查填写记录后能否正确保存并展示</li>
          {(prd?.acceptance ?? []).slice(0, 4).map((line, i) => (
            <li key={i}>{humanizeAcceptance(line)}</li>
          ))}
        </ul>
      </div>
    </>
  );
}

function RejectFeedbackSection({
  kind,
  hasPrdArtifact,
  busy,
  onReject,
  onRevise,
}: {
  kind: ApprovalDTO["kind"];
  hasPrdArtifact: boolean;
  busy: boolean;
  onReject: (target: "prd" | "spec" | undefined, feedback: string | undefined) => void;
  onRevise?: (target: "prd" | "spec" | undefined, feedback: string) => void;
}) {
  const [feedback, setFeedback] = useState("");
  const isDestructive = kind === "destructive_migration";
  const defaultTarget = kind === "spec" ? "spec" : kind === "prd" ? "prd" : undefined;
  const trimmed = feedback.trim();

  function submitReject(target?: "prd" | "spec") {
    onReject(target, trimmed || undefined);
    setFeedback("");
  }

  function submitRevise() {
    if (!trimmed || !onRevise) return;
    onRevise(defaultTarget, trimmed);
    setFeedback("");
  }

  return (
    <div className="approval-reject-box">
      {!isDestructive && (
        <input
          type="text"
          className="approval-reject-input"
          maxLength={500}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="说说哪里不对，比如：把金额改成整数、多加一个备注（可不填）"
          aria-label="修改意见（可选）"
        />
      )}
      <div className="row-gap">
        {!isDestructive && trimmed.length > 0 && onRevise && (
          <button type="button" className="btn-secondary" disabled={busy} onClick={submitRevise}>
            按修改意见重拟
          </button>
        )}
        <button type="button" className="btn-text" disabled={busy} onClick={() => submitReject(defaultTarget)}>
          {isDestructive ? "不删这些, 其他照做" : "这份不对, 重写"}
        </button>
        {kind === "spec" && hasPrdArtifact && (
          <button type="button" className="btn-text" disabled={busy} onClick={() => submitReject("prd")}>
            计划也要改
          </button>
        )}
      </div>
    </div>
  );
}

const APPROVAL_TITLES: Record<ApprovalDTO["kind"], string> = {
  prd: "产品计划",
  spec: "搭建方案",
  destructive_migration: "一处改动",
};

export function PlanConfirmCard({
  pendingApproval,
  prd,
  spec,
  hasPrdArtifact,
  destructiveChanges,
  busy,
  isPrimary,
  onDecide,
  onRevise,
}: {
  pendingApproval: ApprovalDTO;
  prd?: PrdShape;
  spec?: SpecShape;
  hasPrdArtifact: boolean;
  destructiveChanges: DestructiveChangeDTO[];
  busy: boolean;
  isPrimary: boolean;
  onDecide: (decision: "approve" | "reject", target?: "prd" | "spec", feedback?: string) => void;
  onRevise?: (target: "prd" | "spec" | undefined, feedback: string) => void;
}) {
  const isDestructive = pendingApproval.kind === "destructive_migration";
  return (
    <section className="approval-card" aria-label="请你确认">
      <div className="approval-eyebrow">请你确认</div>
      <h3>{APPROVAL_TITLES[pendingApproval.kind]}</h3>
      <ApprovalContent
        kind={pendingApproval.kind}
        prd={prd}
        spec={spec}
        destructiveChanges={destructiveChanges}
      />
      {pendingApproval.deadlineAt && (
        <p className="small muted">
          请在 <span className="mono">{new Date(pendingApproval.deadlineAt).toLocaleTimeString()}</span> 前确认
        </p>
      )}
      <button
        type="button"
        className={`${isPrimary ? "primary" : "btn-secondary"} btn-lg btn-block`}
        disabled={busy}
        onClick={() => onDecide("approve")}
      >
        {isDestructive ? "确认, 照新方案做" : "确认, 开始搭建"}
      </button>
      <RejectFeedbackSection
        kind={pendingApproval.kind}
        hasPrdArtifact={hasPrdArtifact}
        busy={busy}
        onReject={(target, fb) => onDecide("reject", target, fb)}
        onRevise={onRevise}
      />
    </section>
  );
}

export function ArchivedPlanCard({
  prdArtifact,
  specArtifact,
  prd,
  spec,
}: {
  prdArtifact?: ArtifactDTO;
  specArtifact?: ArtifactDTO;
  prd?: PrdShape;
  spec?: SpecShape;
}) {
  if (!prdArtifact && !specArtifact) {
    return (
      <section className="plan-card plan-empty">
        <p>在左边说一句话, 这里会一步步告诉你做到哪了。</p>
        <p className="small muted">先写计划给你确认, 确认后才动手搭建, 不会自作主张。</p>
      </section>
    );
  }
  const features = (prd?.features ?? []).slice(0, 8);
  const acceptance = (prd?.acceptance ?? []).slice(0, 8);
  const fields = spec?.core?.entity?.fields ?? [];

  return (
    <section className="plan-card" aria-label="计划和方案">
      <div className="plan-block">
        <div className="plan-label">产品计划</div>
        {prd ? (
          <>
            <p>{prd.title}{prd.summary ? ` — ${humanizeMessage(prd.summary)}` : ""}</p>
            {features.length > 0 && (
              <ul className="plan-list">
                {features.map((item, i) => <li key={i}>{humanizeMessage(item)}</li>)}
              </ul>
            )}
          </>
        ) : (
          <p className="muted">还没有写好。</p>
        )}
      </div>
      {acceptance.length > 0 && (
        <div className="plan-block">
          <div className="plan-label">做好后会这样检查</div>
          <ul className="plan-list">
            {acceptance.map((line, i) => <li key={i}>{humanizeAcceptance(line)}</li>)}
          </ul>
        </div>
      )}
      <div className="plan-block">
        <div className="plan-label">搭建方案</div>
        {spec ? (
          <p>
            {spec.core?.appName}：会记录「{spec.core?.entity?.label}」的 {fields.length} 项信息
            {fields.length > 0 && (
              <span className="field-chips">
                {fields.map((f, i) => <span key={i} className="field-chip">{f.label ?? f.key ?? f.name}</span>)}
              </span>
            )}
          </p>
        ) : (
          <p className="muted">计划确认后, 方案会写在这里。</p>
        )}
      </div>
    </section>
  );
}
