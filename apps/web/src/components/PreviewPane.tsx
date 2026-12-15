import { previewStatusWord } from "../lib/humanize.js";

export type DeviceKind = "desktop" | "tablet" | "mobile";

const DEVICES: { key: DeviceKind; label: string }[] = [
  { key: "desktop", label: "电脑" },
  { key: "tablet", label: "平板" },
  { key: "mobile", label: "手机" },
];

const VIEWPORT_LABELS: Record<DeviceKind, string> = {
  desktop: "桌面自适应",
  tablet: "平板 768px",
  mobile: "手机 390px",
};

function statusDotTone(status: string | undefined): string {
  if (status === "running") return "tone-done";
  if (status === "starting") return "tone-busy";
  if (status === "error") return "tone-error";
  return "";
}

function DeviceBezelBar({
  previewUrl,
  previewStatus,
  device,
  restartingPreview,
  onRestartPreview,
}: {
  previewUrl: string;
  previewStatus: string | undefined;
  device: DeviceKind;
  restartingPreview: boolean;
  onRestartPreview: () => void;
}) {
  return (
    <div className="device-bar" aria-label="预览地址与视口状态">
      <span className={`device-live-dot ${statusDotTone(previewStatus)}`} aria-hidden="true" />
      <span className="device-url-pill mono" title={previewUrl}>{previewUrl}</span>
      <span className="device-vp-label mono">{VIEWPORT_LABELS[device]}</span>
      <button
        type="button"
        className="device-bar-btn"
        disabled={restartingPreview}
        onClick={onRestartPreview}
        aria-label="刷新预览"
      >
        {restartingPreview ? "刷新中…" : "刷新"}
      </button>
    </div>
  );
}

function PreviewFrameBody({
  previewUrl,
  previewStatus,
  latestVersionNo,
  previewNonce,
  restartingPreview,
  onRestartPreview,
}: {
  previewUrl: string | null;
  previewStatus: string | undefined;
  latestVersionNo: number | null;
  previewNonce: number;
  restartingPreview: boolean;
  onRestartPreview: () => void;
}) {
  if (previewStatus === "error") {
    return (
      <div className="device-empty">
        <div className="device-empty-box">
          <p>预览暂时没启动起来</p>
          <button
            type="button"
            className="btn-secondary"
            disabled={restartingPreview}
            onClick={onRestartPreview}
          >
            {restartingPreview ? "正在重新打开…" : "重新打开预览"}
          </button>
        </div>
      </div>
    );
  }
  if (previewStatus === "starting" && !previewUrl) {
    return (
      <div className="device-empty" role="status">
        <div className="device-empty-box">
          <span className="spinner" aria-hidden="true" />
          <p>正在唤醒应用预览…</p>
        </div>
      </div>
    );
  }
  if (!previewUrl) {
    return <div className="device-empty">做好后, 应用会出现在这里, 可以直接点着试用</div>;
  }
  // 生成应用是不可信内容且与平台同源: sandbox 不给 allow-same-origin
  return (
    <iframe
      key={`${latestVersionNo ?? 0}:${previewUrl}:${previewNonce}`}
      title="应用预览"
      src={previewUrl}
      sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
    />
  );
}

export function PreviewPane({
  device,
  onDeviceChange,
  previewUrl,
  previewStatus,
  latestVersionNo,
  previewNonce,
  restartingPreview,
  onRestartPreview,
}: {
  device: DeviceKind;
  onDeviceChange: (d: DeviceKind) => void;
  previewUrl: string | null;
  previewStatus: string | undefined;
  latestVersionNo: number | null;
  previewNonce: number;
  restartingPreview: boolean;
  onRestartPreview: () => void;
}) {
  return (
    <div className="tab-panel" role="tabpanel" id="panel-preview" aria-labelledby="tab-preview">
      <div className="row-gap small device-row" role="group" aria-label="切换预览屏幕大小">
        <span className="muted">看多大屏幕</span>
        {DEVICES.map((d) => (
          <button
            key={d.key}
            type="button"
            className={device === d.key ? "seg active" : "seg"}
            aria-pressed={device === d.key}
            onClick={() => onDeviceChange(d.key)}
          >
            {d.label}
          </button>
        ))}
      </div>
      <div className="device-frame" data-device={device}>
        <div className="device-notch" aria-hidden="true" />
        {previewUrl && (
          <DeviceBezelBar
            previewUrl={previewUrl}
            previewStatus={previewStatus}
            device={device}
            restartingPreview={restartingPreview}
            onRestartPreview={onRestartPreview}
          />
        )}
        <PreviewFrameBody
          previewUrl={previewUrl}
          previewStatus={previewStatus}
          latestVersionNo={latestVersionNo}
          previewNonce={previewNonce}
          restartingPreview={restartingPreview}
          onRestartPreview={onRestartPreview}
        />
      </div>
      <div className="row-gap preview-foot">
        <span className="small muted">现在的状态：{previewStatusWord(previewStatus)}</span>
        {previewUrl && (
          <div className="row-gap">
            <a className="btn-text linklike" href={previewUrl} target="_blank" rel="noreferrer">
              新窗口打开
            </a>
            <button
              type="button"
              className="btn-text"
              disabled={restartingPreview}
              onClick={onRestartPreview}
            >
              {restartingPreview ? "正在重新打开…" : "重新打开预览"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
