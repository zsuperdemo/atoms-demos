import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type {
  EventEnvelope, FileDTO, MeDTO, MessageDTO, ProjectSummaryDTO,
} from "@atoms/shared";
import { LEAD_AGENTS } from "@atoms/shared";
import {
  AGENTS, agentInfo, agentWorkState, humanizeMessage, relativeTime, STAGES, type AgentInfo,
} from "../lib/humanize.js";
import { Avatar, CheckGlyph } from "./Glyphs.js";

const LEAD_SET: ReadonlySet<string> = new Set<string>(LEAD_AGENTS);
const EXAMPLES = ["做一个待办清单应用", "做一个记账本应用", "做一个图书管理应用", "做一个留言板应用"];

function MentionListbox({
  candidates,
  clampedIndex,
  onPick,
}: {
  candidates: AgentInfo[];
  clampedIndex: number;
  onPick: (key: string) => void;
}) {
  return (
    <ul
      id="mention-listbox"
      role="listbox"
      className="mention-popup"
      aria-label="指定这一轮由谁带头"
    >
      {candidates.map((a, i) => {
        const selected = i === clampedIndex;
        return (
          <li key={a.key} role="none">
            <button
              id={`mention-opt-${a.key}`}
              type="button"
              role="option"
              aria-selected={selected}
              className={selected ? "mention-active" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(a.key)}
            >
              <Avatar agentKey={a.key} size={22} /> @{a.name}
              <span className="muted small">{a.role}（这一轮由这位带头）</span>
            </button>
          </li>
        );
      })}
      {candidates.length === 0 && (
        <li className="small muted" role="option" aria-selected={false} aria-disabled="true">
          没有找到这位成员
        </li>
      )}
    </ul>
  );
}

function handleComposerKey(
  e: React.KeyboardEvent<HTMLTextAreaElement>,
  ctx: {
    mentionQuery: string | null;
    candidates: AgentInfo[];
    activeCandidate?: AgentInfo;
    busy: boolean;
    canSubmit: boolean;
    onClose: () => void;
    onMove: (delta: number) => void;
    onPick: (key: string) => void;
    onSubmit: () => void;
  },
) {
  if (e.nativeEvent.isComposing) return;
  if (ctx.mentionQuery === null) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !ctx.busy && ctx.canSubmit) {
      e.preventDefault();
      ctx.onSubmit();
    }
    return;
  }
  if (e.key === "Escape") { ctx.onClose(); e.preventDefault(); return; }
  if (ctx.candidates.length === 0) return;
  if (e.key === "ArrowDown") { ctx.onMove(1); e.preventDefault(); }
  else if (e.key === "ArrowUp") { ctx.onMove(-1); e.preventDefault(); }
  else if (e.key === "Enter" && !e.shiftKey && ctx.activeCandidate) {
    ctx.onPick(ctx.activeCandidate.key);
    e.preventDefault();
  }
}

function MentionComposer({
  textareaRef,
  requirement,
  chosenLead,
  autoApprove,
  runActive,
  busy,
  isPrimary,
  onRequirementChange,
  onChooseLead,
  onAutoApproveChange,
  onSubmit,
  onStop,
}: {
  textareaRef: RefObject<HTMLTextAreaElement>;
  requirement: string;
  chosenLead: string | null;
  autoApprove: boolean;
  runActive: boolean;
  busy: boolean;
  isPrimary: boolean;
  onRequirementChange: (v: string) => void;
  onChooseLead: (k: string | null) => void;
  onAutoApproveChange: (v: boolean) => void;
  onSubmit: () => void;
  onStop: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return AGENTS.filter((a) => LEAD_SET.has(a.key) && a.name.toLowerCase().startsWith(q));
  }, [mentionQuery]);

  const clampedIndex = mentionCandidates.length > 0 ? Math.min(mentionIndex, mentionCandidates.length - 1) : 0;
  const activeCandidate = mentionQuery !== null ? mentionCandidates[clampedIndex] : undefined;
  const activeOptId = activeCandidate ? `mention-opt-${activeCandidate.key}` : undefined;

  useEffect(() => {
    if (activeOptId) document.getElementById(activeOptId)?.scrollIntoView({ block: "nearest" });
  }, [activeOptId]);

  useEffect(() => {
    if (mentionQuery === null) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) setMentionQuery(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [mentionQuery]);

  function handleChange(v: string) {
    onRequirementChange(v);
    const m = /(?:^|\s)@([a-zA-Z]*)$/.exec(v);
    setMentionQuery(m ? (m[1] ?? "") : null);
    setMentionIndex(0);
  }

  function pickMention(key: string) {
    onChooseLead(key);
    onRequirementChange(requirement.replace(/(^|\s)@[a-zA-Z]*$/, "$1").replace(/\s+$/, ""));
    setMentionQuery(null);
  }

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); setMentionQuery(null); onSubmit(); }}
      className="req-form"
    >
      <div
        className="mention-wrap"
        ref={wrapRef}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMentionQuery(null);
        }}
      >
        <textarea
          ref={textareaRef}
          placeholder="例如: 做一个记账本, 能记下每天花了多少钱"
          value={requirement}
          maxLength={2000}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={mentionQuery !== null}
          aria-controls={mentionQuery !== null ? "mention-listbox" : undefined}
          aria-activedescendant={activeOptId}
          aria-label="说出你想做的应用"
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={(e) => handleComposerKey(e, {
            mentionQuery,
            candidates: mentionCandidates,
            activeCandidate,
            busy,
            canSubmit: !!requirement.trim(),
            onClose: () => setMentionQuery(null),
            onMove: (delta) => setMentionIndex((i) => (i + delta + mentionCandidates.length) % mentionCandidates.length),
            onPick: pickMention,
            onSubmit,
          })}
          rows={3}
        />
        {mentionQuery !== null && (
          <MentionListbox candidates={mentionCandidates} clampedIndex={clampedIndex} onPick={pickMention} />
        )}
      </div>

      {chosenLead && (
        <div className="row-gap small on-dark-row">
          <span className="agent-chip lead">
            <Avatar agentKey={chosenLead} size={22} />
            <span>这一轮由 {agentInfo(chosenLead)?.name} 带头</span>
          </span>
          <button type="button" className="btn-text on-dark" onClick={() => onChooseLead(null)}>取消</button>
        </div>
      )}

      <label className="switch-row">
        <input type="checkbox" checked={autoApprove} onChange={(e) => onAutoApproveChange(e.target.checked)} />
        <span>计划写好后自动开始, 不用等我确认</span>
      </label>

      <button
        className={`${isPrimary ? "primary" : "btn-secondary on-dark"} btn-lg btn-block`}
        type="submit"
        disabled={busy || !requirement.trim()}
      >
        {runActive ? "再提一个新要求" : "开始生成"}
      </button>
      {runActive && (
        <button type="button" className="btn-text on-dark" disabled={busy} onClick={onStop}>停下来</button>
      )}
    </form>
  );
}

function FileUploader({
  files,
  uploading,
  onUpload,
}: {
  files: FileDTO[];
  uploading: boolean;
  onUpload: (f: File) => void;
}) {
  return (
    <>
      <div className="rail-label rail-label-files" style={{ marginTop: "var(--space-4)" }}>参考文件（可选）</div>
      <div className="file-picker-wrap">
        <label className={`file-picker${uploading ? " is-uploading" : ""}`}>
          <input
            type="file"
            accept=".png,.jpg,.jpeg,.md,.txt,.csv"
            aria-label="上传参考文件"
            className="sr-only"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUpload(f);
              e.target.value = "";
            }}
          />
          <span>{uploading ? "正在上传…" : "选择参考文件"}</span>
        </label>
        <p className="file-picker-hint">支持图片、文档或表格（png/jpg/md/txt/csv）</p>
      </div>
      <ul className="file-list small">
        {files.map((f) => (
          <li key={f.id}>
            <span>{f.name}</span>
            <span className="mono">{f.sizeBytes < 1024 ? `${f.sizeBytes} B` : `${(f.sizeBytes / 1024).toFixed(1)} KB`}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function AgentRail({
  project,
  platform,
  status,
  curStage,
  leadKey,
  events,
  messages,
  inClarify,
  answerText,
  onAnswerTextChange,
  onAnswer,
  textareaRef,
  requirement,
  chosenLead,
  autoApprove,
  runActive,
  busy,
  uploading,
  primaryOwner,
  files,
  error,
  onBack,
  onRequirementChange,
  onChooseLead,
  onAutoApproveChange,
  onSubmitRequirement,
  onStartExample,
  onStop,
  onUpload,
}: {
  project: ProjectSummaryDTO;
  platform: MeDTO["platform"];
  status: string | null;
  curStage: number;
  leadKey: string | null;
  events: EventEnvelope[];
  messages: MessageDTO[];
  inClarify: boolean;
  answerText: string;
  onAnswerTextChange: (v: string) => void;
  onAnswer: (skip: boolean) => void;
  textareaRef: RefObject<HTMLTextAreaElement>;
  requirement: string;
  chosenLead: string | null;
  autoApprove: boolean;
  runActive: boolean;
  busy: boolean;
  uploading: boolean;
  primaryOwner: "clarify" | "approval" | "publish" | "composer";
  files: FileDTO[];
  error: string | null;
  onBack: () => void;
  onRequirementChange: (v: string) => void;
  onChooseLead: (k: string | null) => void;
  onAutoApproveChange: (v: boolean) => void;
  onSubmitRequirement: () => void;
  onStartExample: (text: string) => void;
  onStop: () => void;
  onUpload: (f: File) => void;
}) {
  return (
    <aside className="ws-rail" aria-label="对话">
      <button type="button" className="btn-text on-dark rail-back" onClick={onBack}>← 全部应用</button>
      <h2 className="rail-title">{project.name}</h2>
      {platform.demoMode ? (
        <div className="rail-platform is-demo" role="note">
          <span className="rail-platform-tag">演示模式</span>
          <span>固定示例，不花钱</span>
        </div>
      ) : platform.engineLabel ? (
        <div className="rail-platform" role="note">
          <span>当前引擎：{platform.engineLabel}</span>
        </div>
      ) : null}
      <p className="rail-status">最近动静 <span className="mono">{relativeTime(project.updatedAt)}</span></p>

      <div className="agent-group" aria-label="为你工作的团队">
        {AGENTS.map((a) => {
          const ws = agentWorkState(a.key, status, events);
          const cls = [
            "agent-chip",
            leadKey === a.key ? "lead" : "",
            ws === "working" ? "agent-working" : ws === "done" ? "agent-done" : "",
          ].filter(Boolean).join(" ");
          return (
            <span key={a.key} className={cls}>
              <Avatar agentKey={a.key} size={24} />
              <span>{a.name}</span>
              <span className="agent-role">{a.role}</span>
              {leadKey === a.key && <span className="lead-tag">带头</span>}
              {ws === "working" && (
                <span className="agent-state-mark" aria-label="正在工作">
                  <span className="spinner" aria-hidden="true" />
                </span>
              )}
              {ws === "done" && (
                <span className="agent-state-mark is-done" aria-label="已完成">
                  <CheckGlyph />
                </span>
              )}
            </span>
          );
        })}
      </div>

      <div className="rail-label rail-label-stage">做到哪一步了</div>
      <ol className="stage-scale">
        {STAGES.map((s, i) => {
          const state = status === "succeeded" || status === "succeeded_with_issues" || i < curStage
            ? "done"
            : i === curStage
              ? "active"
              : "todo";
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

      {inClarify && (
        <div className="clarify-box">
          <div className="clarify-title">Mike 想先问你一下</div>
          <input
            value={answerText}
            maxLength={500}
            onChange={(e) => onAnswerTextChange(e.target.value)}
            placeholder="把你的想法写在这里"
            aria-label="回答问题"
          />
          <div className="row-gap">
            <button
              type="button"
              className={primaryOwner === "clarify" ? "primary" : "btn-secondary on-dark"}
              disabled={busy}
              onClick={() => onAnswer(false)}
            >
              回答, 继续
            </button>
            <button type="button" className="btn-text" disabled={busy} onClick={() => onAnswer(true)}>
              跳过这一步
            </button>
          </div>
        </div>
      )}

      <MentionComposer
        textareaRef={textareaRef}
        requirement={requirement}
        chosenLead={chosenLead}
        autoApprove={autoApprove}
        runActive={runActive}
        busy={busy}
        isPrimary={primaryOwner === "composer"}
        onRequirementChange={onRequirementChange}
        onChooseLead={onChooseLead}
        onAutoApproveChange={onAutoApproveChange}
        onSubmit={onSubmitRequirement}
        onStop={onStop}
      />

      <div className="example-row">
        {EXAMPLES.map((x) => (
          <button
            key={x}
            type="button"
            className="chip on-dark-chip"
            disabled={busy}
            onClick={() => onStartExample(x)}
          >
            {x}
          </button>
        ))}
      </div>

      <FileUploader files={files} uploading={uploading} onUpload={onUpload} />
      {error && <div className="error-text" role="alert">{error}</div>}
    </aside>
  );
}
