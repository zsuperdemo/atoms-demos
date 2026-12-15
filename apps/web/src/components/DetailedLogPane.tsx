import { useState } from "react";
import type { EventEnvelope, VersionDTO } from "@atoms/shared";
import { SourceInspector } from "./SourceInspector.js";

export function DetailedLogPane({
  projectId,
  versions,
  latestVersionNo,
  inspectVersionNo,
  onSelectInspectVersion,
  events,
  logs,
  refreshingLogs,
  onRefreshLogs,
}: {
  projectId: string;
  versions: VersionDTO[];
  latestVersionNo: number | null;
  inspectVersionNo: number | null;
  onSelectInspectVersion: (no: number) => void;
  events: EventEnvelope[];
  logs: string[];
  refreshingLogs: boolean;
  onRefreshLogs: () => void;
}) {
  const [copyMsg, setCopyMsg] = useState<string | null>(null);

  async function copyLogs() {
    const text = logs.join("\n");
    if (!text) return;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("clipboard unavailable");
      }
      await navigator.clipboard.writeText(text);
      setCopyMsg("已复制运行输出");
    } catch {
      setCopyMsg("浏览器未允许自动复制，请选中下方内容手动复制");
    }
  }

  return (
    <div className="tab-panel" role="tabpanel" id="panel-records" aria-labelledby="tab-records">
      <p className="small muted">这里是给懂技术的人看的源码与原始记录, 平时不用看。</p>

      <SourceInspector
        projectId={projectId}
        versions={versions}
        latestVersionNo={latestVersionNo}
        selectedVersionNo={inspectVersionNo}
        onSelectVersion={onSelectInspectVersion}
      />

      <div className="records-head">
        <div className="section-label">原始事件（<span className="mono">{events.length}</span> 条）</div>
      </div>
      <div className="raw-events-box">
        <ul className="raw-events mono small">
          {events.map((e) => (
            <li key={e.seq}>
              #{e.seq} {e.type}{e.agent ? ` [${e.agent}]` : ""} {new Date(e.ts).toLocaleTimeString()}
              {e.type === "step.failed" && typeof (e.data as { errorSummary?: unknown })?.errorSummary === "string"
                ? ` — ${(e.data as { errorSummary: string }).errorSummary}`
                : ""}
            </li>
          ))}
          {events.length === 0 && <li className="muted">暂无记录。</li>}
        </ul>
      </div>

      <div className="records-head">
        <div className="section-label">运行输出（<span className="mono">{logs.length}</span> 行）</div>
        <div className="row-gap">
          <button
            type="button"
            className="btn-text"
            aria-label="刷新输出"
            disabled={refreshingLogs}
            onClick={onRefreshLogs}
          >
            {refreshingLogs ? "正在刷新…" : "刷新输出"}
          </button>
          <button
            type="button"
            className="btn-text"
            disabled={logs.length === 0}
            onClick={() => void copyLogs()}
          >
            复制日志
          </button>
        </div>
      </div>
      <pre className="console-box small mono">{logs.length ? logs.join("\n") : "暂无运行输出。"}</pre>
      {copyMsg && <p className="copy-feedback" role="status">{copyMsg}</p>}
    </div>
  );
}
