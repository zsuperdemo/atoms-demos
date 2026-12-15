import type {
  ProjectDetailDTO, PublishAnywayReason, PublishDiffDTO, ScanFindingDTO, VersionDTO,
} from "@atoms/shared";
import { api } from "../lib/api.js";
import { fieldTypeWord, humanizeMessage, relativeTime, versionCheckWord } from "../lib/humanize.js";
import { FindingList } from "./FindingList.js";
import { PublishBadge } from "./Glyphs.js";

const ANYWAY_OPTIONS: [PublishAnywayReason, string][] = [
  ["fix-later", "先发布, 之后我会处理"],
  ["false-positive", "这不是问题, 是误报"],
  ["urgent", "急着用, 先发布"],
];

function PublishDiffCard({
  publishDiff,
  liveVer,
  nextVer,
}: {
  publishDiff?: PublishDiffDTO | null;
  liveVer?: VersionDTO;
  nextVer?: VersionDTO;
}) {
  if (publishDiff) {
    const items: string[] = [
      `共更新 ${publishDiff.versionsAhead} 个版本`,
    ];
    if (publishDiff.toSummary) items.push(`新版说明：${humanizeMessage(publishDiff.toSummary)}`);
    if (publishDiff.fromSummary) items.push(`当前线上：${humanizeMessage(publishDiff.fromSummary)}`);
    items.push(`检查对比：线上${versionCheckWord(publishDiff.fromCheck)}，新版${versionCheckWord(publishDiff.toCheck)}`);
    for (const f of publishDiff.addedFields) items.push(`新增记录项「${f.label}」（${fieldTypeWord(f.type)}）`);
    for (const f of publishDiff.removedFields) items.push(`去掉记录项「${f.label}」`);
    for (const f of publishDiff.changedFields) {
      items.push(`「${f.label}」的填法从${fieldTypeWord(f.fromType)}改为${fieldTypeWord(f.toType)}`);
    }
    if (publishDiff.appNameChanged) items.push("更新了应用名称");
    if (publishDiff.primaryColorChanged) items.push("调整了应用主题色");
    if (publishDiff.pageChanged) items.push("更新了页面文件");
    return (
      <div className="publish-diff" aria-label="相对线上版本的变化">
        <div className="publish-diff-title">
          第 <span className="mono">{publishDiff.toVersionNo}</span> 版相对当前线上第{" "}
          <span className="mono">{publishDiff.fromVersionNo}</span> 版的变化
        </div>
        <ul className="publish-diff-list">
          {items.map((line, i) => <li key={i}>{line}</li>)}
        </ul>
      </div>
    );
  }
  if (!liveVer || !nextVer) return null;
  const ahead = Math.max(1, nextVer.no - liveVer.no);
  return (
    <div className="publish-diff" aria-label="相对线上版本的变化">
      <div className="publish-diff-title">
        第 <span className="mono">{nextVer.no}</span> 版相对当前线上第{" "}
        <span className="mono">{liveVer.no}</span> 版的变化
      </div>
      <ul className="publish-diff-list">
        <li>共更新 {ahead} 个版本</li>
        <li>新版说明：{humanizeMessage(nextVer.summary)}</li>
        <li>当前线上：{humanizeMessage(liveVer.summary)}</li>
        <li>检查对比：线上{versionCheckWord(liveVer.testResult)}，新版{versionCheckWord(nextVer.testResult)}</li>
      </ul>
    </div>
  );
}

function PublishBlockedCard({
  blocked,
  anywayReason,
  anywayNote,
  busy,
  onReasonChange,
  onNoteChange,
  onRecheck,
  onConfirmAnyway,
}: {
  blocked: { versionNo: number; findings: ScanFindingDTO[] };
  anywayReason: PublishAnywayReason | null;
  anywayNote: string;
  busy: boolean;
  onReasonChange: (r: PublishAnywayReason) => void;
  onNoteChange: (note: string) => void;
  onRecheck: () => void;
  onConfirmAnyway: () => void;
}) {
  const hasIncomplete = blocked.findings.some((f) => f.rule === "scan-incomplete");
  return (
    <div className="publish-blocked" role="alert">
      <p>
        发布前检查发现 {blocked.findings.length} 处需要注意的地方, 先拦下了第{" "}
        <span className="mono">{blocked.versionNo}</span> 版的发布：
      </p>
      <FindingList items={blocked.findings} />
      <div className="row-gap">
        <button type="button" className="btn-secondary" disabled={busy} onClick={onRecheck}>
          我已处理, 重新检查
        </button>
      </div>
      {hasIncomplete ? (
        <p className="small muted">有内容没能完成检查, 补齐之后才能发布 — 这一项不能跳过。</p>
      ) : (
        <div className="anyway-box">
          <p className="small">仍然要发布的话, 先选一个理由:</p>
          <div className="anyway-reasons" role="radiogroup" aria-label="放行理由">
            {ANYWAY_OPTIONS.map(([value, label]) => (
              <label key={value} className="anyway-reason">
                <input
                  type="radio"
                  name="anyway-reason"
                  value={value}
                  checked={anywayReason === value}
                  onChange={() => onReasonChange(value)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <input
            className="anyway-note"
            type="text"
            maxLength={500}
            placeholder="补充说明 (可不填)"
            aria-label="放行补充说明"
            value={anywayNote}
            onChange={(e) => onNoteChange(e.target.value)}
          />
          <div className="row-gap">
            <button
              type="button"
              className="btn-text danger"
              disabled={busy || !anywayReason}
              onClick={onConfirmAnyway}
            >
              确认仍然发布
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PublishStatusSection({
  detail,
  celebrate,
  onCelebrateDone,
  busy,
  publishBtnClass,
  onPublish,
}: {
  detail: ProjectDetailDTO | null;
  celebrate: boolean;
  onCelebrateDone: () => void;
  busy: boolean;
  publishBtnClass: string;
  onPublish: (confirmAnyway: boolean, versionNo?: number) => void;
}) {
  if (!detail?.publish) {
    return (
      <>
        <p className="small muted">发布前会先做一次安全检查, 通过了才能发布。</p>
        <button
          type="button"
          className={publishBtnClass}
          disabled={busy || !detail?.latestVersionNo}
          onClick={() => onPublish(false)}
        >
          发布应用
        </button>
      </>
    );
  }
  const hasNewerThanLive = detail.latestVersionNo !== null && detail.latestVersionNo > detail.publish.versionNo;
  const liveVer = detail.versions.find((v) => v.no === detail.publish!.versionNo);
  const nextVer = hasNewerThanLive ? detail.versions.find((v) => v.no === detail.latestVersionNo) : undefined;
  return (
    <>
      <div className={`publish-live${celebrate ? " celebrate" : ""}`}>
        <PublishBadge celebrate={celebrate} onDone={onCelebrateDone} />
        <div>
          <div className="live-title">已经发布成功</div>
          <p className="small">
            第 <span className="mono">{detail.publish.versionNo}</span> 版：
            {detail.publish.url
              ? <a href={detail.publish.url} target="_blank" rel="noreferrer">打开应用</a>
              : "（没有地址）"}
            <span className="muted mono"> {new Date(detail.publish.publishedAt).toLocaleString()}</span>
          </p>
          {hasNewerThanLive && (
            <button type="button" className={publishBtnClass} disabled={busy} onClick={() => onPublish(false)}>
              发布第 <span className="mono">{detail.latestVersionNo}</span> 版
            </button>
          )}
        </div>
      </div>
      {hasNewerThanLive && (
        <PublishDiffCard publishDiff={detail.publishDiff} liveVer={liveVer} nextVer={nextVer} />
      )}
    </>
  );
}

function PublishAlertsSection({
  detail,
  publishBlocked,
  publishWarnings,
  anywayReason,
  anywayNote,
  busy,
  onReasonChange,
  onNoteChange,
  onPublish,
}: {
  detail: ProjectDetailDTO | null;
  publishBlocked: { versionNo: number; findings: ScanFindingDTO[] } | null;
  publishWarnings: ScanFindingDTO[] | null;
  anywayReason: PublishAnywayReason | null;
  anywayNote: string;
  busy: boolean;
  onReasonChange: (r: PublishAnywayReason) => void;
  onNoteChange: (note: string) => void;
  onPublish: (confirmAnyway: boolean, versionNo?: number) => void;
}) {
  return (
    <>
      {detail?.scanAlert && (
        <div className="publish-blocked" role="alert">
          <p>已经发布的版本里发现了 {detail.scanAlert.criticalCount} 处严重问题, 建议尽快处理。</p>
          <p className="small muted">应用还在正常提供服务, 不会自动下线; 处理后重新发布即可。</p>
        </div>
      )}
      {detail && detail.openFindings.length > 0 && (
        <div className="publish-warnings" role="status">
          <p>有 {detail.openFindings.length} 处问题等着处理 (之前发布时先放行了):</p>
          <FindingList items={detail.openFindings} />
          <p className="small muted">处理掉之后, 下次发布检查时会自动从这份清单里划掉。</p>
        </div>
      )}
      {publishBlocked && (
        <PublishBlockedCard
          blocked={publishBlocked}
          anywayReason={anywayReason}
          anywayNote={anywayNote}
          busy={busy}
          onReasonChange={onReasonChange}
          onNoteChange={onNoteChange}
          onRecheck={() => onPublish(false)}
          onConfirmAnyway={() => onPublish(true, publishBlocked.versionNo)}
        />
      )}
      {publishWarnings && (
        <div className="publish-warnings" role="status">
          <p>发布成功，另外有 {publishWarnings.length} 处需要留意：</p>
          <FindingList items={publishWarnings} />
          <p className="small muted">这些问题没有拦住这次发布，建议之后处理掉。</p>
        </div>
      )}
    </>
  );
}

function VersionCardItem({
  projectId,
  version,
  isLatest,
  busy,
  onRollback,
  onInspectCode,
}: {
  projectId: string;
  version: VersionDTO;
  isLatest: boolean;
  busy: boolean;
  onRollback: (no: number) => void;
  onInspectCode: (no: number) => void;
}) {
  return (
    <div className={`version-card${isLatest ? " latest" : ""}`}>
      <div className="version-head">
        <h3>第 <span className="mono">{version.no}</span> 版</h3>
        {isLatest && <span className="latest-badge">最新</span>}
      </div>
      <p className="small">{humanizeMessage(version.summary)}</p>
      {version.branch && <p className="small muted mono">保存位置：{version.branch}</p>}
      <div className="version-meta small muted">
        <span>{versionCheckWord(version.testResult)}</span>
        <span className="mono">{relativeTime(version.createdAt)}</span>
      </div>
      <div className="row-gap">
        {version.previewUrl && (
          <a className="btn-text linklike" href={version.previewUrl} target="_blank" rel="noreferrer">
            打开这一版
          </a>
        )}
        <button type="button" className="btn-text" onClick={() => onInspectCode(version.no)}>
          查看源码
        </button>
        <a className="btn-text linklike" href={api.versionExportUrl(projectId, version.no)} download>
          下载代码
        </a>
        {!isLatest && (
          <button type="button" className="btn-text" disabled={busy} onClick={() => onRollback(version.no)}>
            回到这一版
          </button>
        )}
      </div>
      {!isLatest && (
        <p className="small muted">
          回到旧版本不会删掉你填过的内容；但如果新版本改过要记录的信息项（比如多记了一项），回到旧版本后，那些多出来的内容在旧版本里看不到。
        </p>
      )}
    </div>
  );
}

export function VersionPublishPane({
  projectId,
  detail,
  celebrate,
  onCelebrateDone,
  publishBlocked,
  publishWarnings,
  anywayReason,
  anywayNote,
  busy,
  isPublishPrimary,
  onReasonChange,
  onNoteChange,
  onPublish,
  onRollback,
  onInspectCode,
}: {
  projectId: string;
  detail: ProjectDetailDTO | null;
  celebrate: boolean;
  onCelebrateDone: () => void;
  publishBlocked: { versionNo: number; findings: ScanFindingDTO[] } | null;
  publishWarnings: ScanFindingDTO[] | null;
  anywayReason: PublishAnywayReason | null;
  anywayNote: string;
  busy: boolean;
  isPublishPrimary: boolean;
  onReasonChange: (r: PublishAnywayReason) => void;
  onNoteChange: (note: string) => void;
  onPublish: (confirmAnyway: boolean, versionNo?: number) => void;
  onRollback: (no: number) => void;
  onInspectCode: (no: number) => void;
}) {
  const publishBtnClass = isPublishPrimary ? "primary" : "btn-secondary";
  return (
    <div className="tab-panel" role="tabpanel" id="panel-version" aria-labelledby="tab-version">
      <div className="section-label">发布</div>
      <PublishStatusSection
        detail={detail}
        celebrate={celebrate}
        onCelebrateDone={onCelebrateDone}
        busy={busy}
        publishBtnClass={publishBtnClass}
        onPublish={onPublish}
      />
      <PublishAlertsSection
        detail={detail}
        publishBlocked={publishBlocked}
        publishWarnings={publishWarnings}
        anywayReason={anywayReason}
        anywayNote={anywayNote}
        busy={busy}
        onReasonChange={onReasonChange}
        onNoteChange={onNoteChange}
        onPublish={onPublish}
      />
      <div className="section-label" style={{ marginTop: "var(--space-6)" }}>全部版本</div>
      {detail && detail.versions.length > 0 ? (
        detail.versions.map((v) => (
          <VersionCardItem
            key={v.no}
            projectId={projectId}
            version={v}
            isLatest={detail.latestVersionNo === v.no}
            busy={busy}
            onRollback={onRollback}
            onInspectCode={onInspectCode}
          />
        ))
      ) : (
        <p className="muted small">还没有版本。做好后, 每一版都会存放在这里, 随时可以回到任何一版。</p>
      )}
    </div>
  );
}
