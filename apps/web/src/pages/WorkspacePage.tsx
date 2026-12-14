import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ApprovalDTO, ArtifactDTO, EventEnvelope, FileDTO, MessageDTO,
  ProjectDetailDTO, ProjectSummaryDTO, RunDTO,
} from "@atoms/shared";
import { api, ApiClientError } from "../lib/api.js";

const STAGES: { key: string; label: string; statuses: string[] }[] = [
  { key: "route", label: "路由", statuses: ["queued", "routing", "answering"] },
  { key: "prd", label: "PRD", statuses: ["planning_prd", "awaiting_prd"] },
  { key: "spec", label: "Spec", statuses: ["planning_spec", "awaiting_spec"] },
  { key: "build", label: "编码", statuses: ["building", "awaiting_destructive"] },
  { key: "verify", label: "验证", statuses: ["verifying", "repairing"] },
  { key: "deliver", label: "交付", statuses: ["delivering", "succeeded", "succeeded_with_issues"] },
];

const AGENTS = [
  { key: "mike", name: "Mike", role: "路由" },
  { key: "emma", name: "Emma", role: "PRD" },
  { key: "bob", name: "Bob", role: "架构" },
  { key: "alex", name: "Alex", role: "编码" },
] as const;

const EXAMPLES = ["做一个待办事项应用", "做一个记账本应用", "做一个图书管理应用", "做一个留言板应用", "做一个库存管理应用"];

const TERMINAL = ["succeeded", "succeeded_with_issues", "failed", "cancelled"];

function stageIndex(status: string | null): number {
  if (!status) return -1;
  return STAGES.findIndex((s) => s.statuses.includes(status));
}

function agentForStatus(status: string | null): string | null {
  switch (status) {
    case "routing": case "answering": case "queued": return "mike";
    case "planning_prd": case "awaiting_prd": return "emma";
    case "planning_spec": case "awaiting_spec": return "bob";
    case "building": case "delivering": return "alex";
    default: return null;
  }
}

interface PrdShape { title?: string; summary?: string }
interface SpecShape { core?: { appName?: string; entity?: { label?: string; fields?: unknown[] } } }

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
  const [autoApprove, setAutoApprove] = useState(false);
  const [answerText, setAnswerText] = useState("");
  const [files, setFiles] = useState<FileDTO[]>([]);
  const [tab, setTab] = useState<"preview" | "console" | "version">("preview");
  const [device, setDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [logs, setLogs] = useState<string[]>([]);
  const [publishBlocked, setPublishBlocked] = useState<{ versionNo: number; findings: { file: string; rule: string; snippet: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastSeq = useRef(0);
  const runIdRef = useRef<string | null>(null);

  const activeRun = runDetail?.run ?? detail?.activeRun ?? null;
  const status = activeRun?.status ?? null;
  const pendingApproval = runDetail?.approvals.find((a) => a.decision === null) ?? null;
  const prdArtifact = runDetail?.artifacts.find((a) => a.kind === "prd");
  const specArtifact = runDetail?.artifacts.find((a) => a.kind === "spec");

  const refresh = useCallback(async () => {
    try {
      const [d, m, f] = await Promise.all([
        api.projectDetail(project.id),
        api.projectMessages(project.id),
        api.listFiles(project.id),
      ]);
      setDetail(d);
      setMessages(m.items);
      setFiles(f.items);
      const rid = d.activeRun?.id ?? runIdRef.current;
      if (rid) {
        const rd = await api.getRun(project.id, rid);
        runIdRef.current = rd.run.id;
        setRunDetail(rd);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "加载失败");
    }
  }, [project.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // SSE 时间线 (B3 消费点): 数据事件按 seq 消费, heartbeat 不入列 (D6)
  useEffect(() => {
    const es = new EventSource(`/api/projects/${project.id}/events?after=${lastSeq.current}`);
    const onEvent = (ev: MessageEvent) => {
      try {
        const env = JSON.parse(ev.data as string) as EventEnvelope;
        if (typeof env.seq === "number") {
          lastSeq.current = Math.max(lastSeq.current, env.seq);
          setEvents((prev) => (prev.some((p) => p.seq === env.seq) ? prev : [...prev, env].slice(-120)));
          void refresh();
        }
      } catch { /* 非数据帧忽略 */ }
    };
    const types = ["run.created", "run.status", "step.started", "step.completed", "step.failed",
      "message.created", "artifact.created", "approval.required", "approval.decided",
      "approval.timeout", "sandbox.status", "preview.ready", "version.created", "run.completed", "file.uploaded",
      "qa.judged", "version.rolled_back", "publish.scanned", "publish.live"];
    for (const t of types) es.addEventListener(t, onEvent);
    return () => es.close();
  }, [project.id, refresh]);

  // 活跃 run 轮询兜底 (SSE 之外的第二取证面)
  useEffect(() => {
    if (!status || TERMINAL.includes(status)) return;
    const t = setInterval(() => void refresh(), 2500);
    return () => clearInterval(t);
  }, [status, refresh]);

  useEffect(() => {
    if (tab !== "console") return;
    void api.sandboxLogs(project.id).then((r) => setLogs(r.lines)).catch(() => undefined);
  }, [tab, project.id, status]);

  // @ 候选浮层 (N11): 输入末尾出现 @片段 时给出主导智能体候选
  function onRequirementChange(v: string) {
    setRequirement(v);
    const m = /(?:^|\s)@([a-zA-Z]*)$/.exec(v);
    setMentionQuery(m ? (m[1] ?? "") : null);
  }

  function pickMention(key: string) {
    setChosenLead(key);
    setRequirement((prev) => prev.replace(/(^|\s)@[a-zA-Z]*$/, "$1").replace(/\s+$/, ""));
    setMentionQuery(null);
  }

  async function submitRequirement(e: React.FormEvent) {
    e.preventDefault();
    if (!requirement.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { run } = await api.createRun(project.id, requirement.trim(), autoApprove, chosenLead ?? undefined);
      runIdRef.current = run.id;
      setRequirement("");
      setChosenLead(null);
      setMentionQuery(null);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "提交失败");
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: "approve" | "reject", target?: "prd" | "spec") {
    if (!pendingApproval || !activeRun) return;
    setBusy(true);
    try {
      await api.decide(project.id, activeRun.id, pendingApproval.id, decision, target);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "决策失败");
    } finally {
      setBusy(false);
    }
  }

  async function answer(skip: boolean) {
    if (!activeRun) return;
    setBusy(true);
    try {
      await api.answer(project.id, activeRun.id, skip ? null : answerText.trim() || null);
      setAnswerText("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "回答失败");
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
      setError(err instanceof ApiClientError ? err.message : "停止失败");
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
      setError(err instanceof ApiClientError ? err.message : "回滚失败");
    } finally {
      setBusy(false);
    }
  }

  async function publish(confirmAnyway: boolean) {
    setBusy(true);
    setError(null);
    try {
      const result = await api.publish(project.id, { confirmAnyway });
      if (result.status === "blocked") {
        setPublishBlocked({ versionNo: result.versionNo, findings: result.findings });
      } else {
        setPublishBlocked(null);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "发布失败");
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
      setError(err instanceof ApiClientError ? err.message : "上传失败");
    }
  }

  const curStage = stageIndex(status);
  const leadAgent = agentForStatus(status);
  const previewUrl = detail?.preview.url ?? null;
  const version = detail?.latestVersion ?? null;
  const inClarify = status === "answering" && messages.some((m) => m.content.startsWith("澄清一下"));

  return (
    <div className="workspace">
      <aside className="ws-col" aria-label="对话与阶段">
        <button type="button" onClick={onBack}>← 返回项目列表</button>
        <h2 style={{ fontSize: "var(--text-h2)" }}>{project.name}</h2>

        <div className="agent-group" aria-label="智能体团队">
          {AGENTS.map((a) => (
            <span key={a.key} className={`agent-chip${leadAgent === a.key ? " lead" : ""}`} title={`${a.name} · ${a.role}`}>
              <span className="avatar">{a.name[0]}</span>
              <span className="small">{a.name}</span>
            </span>
          ))}
          <span className="small muted">QA 于验证阶段判定</span>
        </div>

        <div className="label">生成阶段</div>
        <ol className="stage-scale">
          {STAGES.map((s, i) => (
            <li key={s.key} className={i === curStage ? "active" : i < curStage || status === "succeeded" ? "done" : undefined}>
              <span className="mono">{String(i + 1).padStart(2, "0")}</span>
              <span>{s.label}</span>
              {i === curStage && status ? <span className="small muted"> · {status}</span> : null}
            </li>
          ))}
        </ol>

        <div className="label">对话</div>
        <div className="msg-list">
          {messages.map((m) => (
            <div key={m.id} className={`msg ${m.role}`}>
              <span className="small muted">{m.role === "user" ? "我" : m.agent ?? m.role}</span>
              <p>{m.content}</p>
            </div>
          ))}
          {messages.length === 0 && <p className="muted small">暂无对话。在下方输入一句话需求开始生成。</p>}
        </div>

        {inClarify && activeRun && (
          <div className="clarify-box">
            <div className="label">澄清回合</div>
            <input
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              placeholder="回复澄清问题, 或直接跳过"
              aria-label="澄清回答"
            />
            <div className="row-gap">
              <button type="button" className="primary" disabled={busy} onClick={() => void answer(false)}>回答并继续</button>
              <button type="button" disabled={busy} onClick={() => void answer(true)}>跳过</button>
            </div>
          </div>
        )}

        <form onSubmit={submitRequirement} className="req-form">
          <div className="mention-wrap">
            <input
              placeholder="例如：做一个待办事项应用（可 @Bob 指定本轮主导）"
              value={requirement}
              onChange={(e) => onRequirementChange(e.target.value)}
              aria-label="需求输入"
            />
            {mentionQuery !== null && (
              <ul className="mention-popup" aria-label="指定主导智能体">
                {AGENTS.filter((a) => a.name.toLowerCase().startsWith(mentionQuery.toLowerCase())).map((a) => (
                  <li key={a.key}>
                    <button type="button" onClick={() => pickMention(a.key)}>
                      <span className="avatar">{a.name[0]}</span> @{a.name}
                      <span className="muted small"> · {a.role}（本轮主导）</span>
                    </button>
                  </li>
                ))}
                {AGENTS.every((a) => !a.name.toLowerCase().startsWith(mentionQuery.toLowerCase())) && (
                  <li className="small muted">无匹配的智能体</li>
                )}
              </ul>
            )}
          </div>
          {chosenLead && (
            <div className="row-gap small">
              <span className="agent-chip lead">
                <span className="avatar">{(AGENTS.find((a) => a.key === chosenLead)?.name ?? "?")[0]}</span>
                <span>本轮主导: {AGENTS.find((a) => a.key === chosenLead)?.name}</span>
              </span>
              <button type="button" onClick={() => setChosenLead(null)}>取消指定</button>
            </div>
          )}
          <div className="row-gap small">
            <label>
              模型档位{" "}
              <select aria-label="模型档位" defaultValue="standard">
                <option value="standard">标准档（当前实现）</option>
              </select>
            </label>
            <label>
              <input type="checkbox" checked={autoApprove} onChange={(e) => setAutoApprove(e.target.checked)} />{" "}
              自动确认计划
            </label>
          </div>
          <div className="row-gap">
            <button className="primary" type="submit" disabled={busy || !requirement.trim()}>开始生成</button>
            {activeRun && !TERMINAL.includes(activeRun.status) && (
              <button type="button" disabled={busy} onClick={() => void stop()}>停止</button>
            )}
          </div>
        </form>
        <div className="example-row">
          {EXAMPLES.map((x) => (
            <button key={x} type="button" className="chip" onClick={() => setRequirement(x)}>{x}</button>
          ))}
        </div>

        <div className="label" style={{ marginTop: "var(--space-4)" }}>参考文件</div>
        <input
          type="file"
          accept=".png,.jpg,.md,.txt,.csv"
          aria-label="上传参考文件"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = "";
          }}
        />
        <ul className="file-list small">
          {files.map((f) => (
            <li key={f.id}>{f.name} · {f.sizeBytes} B</li>
          ))}
        </ul>
        {error && <div className="error-text" role="alert">{error}</div>}
      </aside>

      <main className="ws-col" aria-label="计划确认与时间线">
        <div className="label" style={{ marginBottom: "var(--space-3)" }}>计划确认面</div>
        {(prdArtifact || specArtifact) ? (
          <div className="plan-panel">
            <section>
              <h3>PRD 摘要 {prdArtifact ? "" : "(待生成)"}</h3>
              {prdArtifact ? (
                <p className="small">
                  {String((prdArtifact.content as PrdShape).title ?? "")} — {String((prdArtifact.content as PrdShape).summary ?? "")}
                </p>
              ) : <p className="small muted">PRD 确认后生成 Spec。</p>}
            </section>
            <section>
              <h3>Spec 摘要 {specArtifact ? "" : "(待生成)"}</h3>
              {specArtifact ? (
                <p className="small">
                  {String((specArtifact.content as SpecShape).core?.appName ?? "")} · 实体{" "}
                  {String((specArtifact.content as SpecShape).core?.entity?.label ?? "")} ·{" "}
                  {((specArtifact.content as SpecShape).core?.entity?.fields ?? []).length} 字段
                </p>
              ) : <p className="small muted">尚未生成。</p>}
            </section>
            {pendingApproval && (
              <div className="approval-actions">
                <p className="small">
                  待确认: {pendingApproval.kind === "prd" ? "PRD" : "Spec"}
                  {pendingApproval.deadlineAt ? ` · 截止 ${new Date(pendingApproval.deadlineAt).toLocaleTimeString()}` : ""}
                </p>
                <div className="row-gap">
                  <button type="button" className="primary" disabled={busy} onClick={() => void decide("approve")}>确认放行</button>
                  <button type="button" disabled={busy} onClick={() => void decide("reject", pendingApproval.kind === "spec" ? "spec" : "prd")}>驳回本项</button>
                  {pendingApproval.kind === "spec" && prdArtifact && (
                    <button type="button" disabled={busy} onClick={() => void decide("reject", "prd")}>驳回 PRD</button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="muted small">提交需求后, PRD 与 Spec 摘要将在此同屏呈现, 一次确认放行, 可分项驳回。</p>
        )}

        <div className="label" style={{ margin: "var(--space-4) 0 var(--space-2)" }}>时间线</div>
        {activeRun && (
          <p className="small muted" style={{ margin: "0 0 var(--space-2)" }}>
            本轮主导: {AGENTS.find((a) => a.key === activeRun.leadAgent)?.name ?? activeRun.leadAgent}
            {activeRun.leadAgent === "mike" ? "（默认路由）" : "（@ 指定）"}
          </p>
        )}
        <ul className="timeline small">
          {events.map((e) => (
            <li key={e.seq}>
              <span className="mono muted">#{e.seq}</span> {e.type}
              {e.agent ? <span className="muted"> · {e.agent}</span> : null}
            </li>
          ))}
          {events.length === 0 && <li className="muted">暂无事件。</li>}
        </ul>
      </main>

      <aside className="ws-col" aria-label="预览与版本">
        <div className="row-gap" role="tablist" aria-label="右栏页签">
          <button type="button" className={tab === "preview" ? "primary" : ""} onClick={() => setTab("preview")}>预览</button>
          <button type="button" className={tab === "console" ? "primary" : ""} onClick={() => setTab("console")}>Console</button>
          <button type="button" className={tab === "version" ? "primary" : ""} onClick={() => setTab("version")}>版本</button>
        </div>

        {tab === "preview" && (
          <div>
            <div className="row-gap small" style={{ margin: "var(--space-3) 0" }}>
              <span className="muted">设备</span>
              {(["desktop", "tablet", "mobile"] as const).map((d) => (
                <button key={d} type="button" className={device === d ? "primary" : ""} onClick={() => setDevice(d)}>
                  {d === "desktop" ? "桌面" : d === "tablet" ? "平板" : "手机"}
                </button>
              ))}
              {previewUrl && (
                <button type="button" onClick={() => void api.restartSandbox(project.id).then(() => refresh())}>重启预览</button>
              )}
            </div>
            {previewUrl ? (
              <div className="ws-preview-frame" data-device={device}>
                <iframe title="应用预览" src={previewUrl} />
              </div>
            ) : (
              <div className="ws-preview">生成后在此实时预览</div>
            )}
            {detail?.preview.status && <p className="small muted">沙箱状态: {detail.preview.status}</p>}
          </div>
        )}

        {tab === "console" && (
          <pre className="console-box small">{logs.length ? logs.join("\n") : "暂无运行时输出。"}</pre>
        )}

        {tab === "version" && (
          <div>
            {detail && detail.versions.length > 0 ? (
              <>
                {detail.versions.map((v) => (
                  <div key={v.no} className="version-card">
                    <h3>版本 {v.no}{detail.latestVersionNo === v.no ? "（当前）" : ""}</h3>
                    <p className="small">{v.summary}</p>
                    <dl className="small">
                      <dt>Git 分支</dt><dd className="mono">{v.branch ?? "—"}</dd>
                      <dt>提交</dt><dd className="mono">{v.commitSha.slice(0, 8)}</dd>
                      <dt>测试结果</dt>
                      <dd>{v.testResult ? JSON.stringify(v.testResult) : "—"}</dd>
                      <dt>预览链接</dt>
                      <dd>{v.previewUrl ? <a href={v.previewUrl} target="_blank" rel="noreferrer">{v.previewUrl}</a> : "—"}</dd>
                      <dt>对话锚点</dt>
                      <dd>{v.anchorMessageId ? "已记录（回滚后可从此继续迭代）" : "—"}</dd>
                    </dl>
                    {detail.latestVersionNo !== v.no && (
                      <button type="button" disabled={busy} onClick={() => void rollback(v.no)}>
                        回滚到此版本（仅代码，数据不变）
                      </button>
                    )}
                  </div>
                ))}
                <div className="label" style={{ marginTop: "var(--space-4)" }}>发布</div>
                {detail.publish ? (
                  <p className="small">
                    已发布版本 {detail.publish.versionNo}：
                    {detail.publish.url
                      ? <a href={detail.publish.url} target="_blank" rel="noreferrer">{detail.publish.url}</a>
                      : "（无地址）"}
                    <span className="muted"> · {new Date(detail.publish.publishedAt).toLocaleString()}</span>
                  </p>
                ) : (
                  <p className="small muted">尚未发布。发布前会先做安全扫描。</p>
                )}
                <button type="button" className="primary" disabled={busy} onClick={() => void publish(false)}>
                  发布当前版本
                </button>
                {publishBlocked && (
                  <div className="error-text" role="alert" style={{ marginTop: "var(--space-3)" }}>
                    <p>安全扫描拦下版本 {publishBlocked.versionNo} 的发布，发现 {publishBlocked.findings.length} 项：</p>
                    <ul className="small">
                      {publishBlocked.findings.map((f, i) => (
                        <li key={i} className="mono">{f.file} · {f.rule} · {f.snippet}</li>
                      ))}
                    </ul>
                    <div className="row-gap">
                      <button type="button" disabled={busy} onClick={() => void publish(false)}>
                        已处理问题，重新扫描发布（Resolve All）
                      </button>
                      <button type="button" disabled={busy} onClick={() => void publish(true)}>
                        仍要发布（Publish Anyway，留痕）
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="muted small">暂无版本。生成交付后在此呈现版本卡（描述 / 分支 / 测试结果 / 预览链接）。</p>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
