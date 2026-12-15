import { useEffect, useMemo, useState } from "react";
import type { VersionDTO, VersionFileDTO, VersionFilesResponseDTO } from "@atoms/shared";
import { api, ApiClientError } from "../lib/api.js";

const PREFERRED_ORDER = [
  "app.json",
  "db/schema.sql",
  "web/api.d.ts",
  "web/index.html",
  "server.mjs",
];

function sortSourceFiles(files: VersionFileDTO[]): VersionFileDTO[] {
  return [...files].sort((a, b) => {
    const ia = PREFERRED_ORDER.indexOf(a.path);
    const ib = PREFERRED_ORDER.indexOf(b.path);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.path.localeCompare(b.path);
  });
}

function countLines(content: string): number {
  if (!content) return 0;
  return content.split("\n").length;
}

function useVersionFiles(projectId: string, versionNo: number | null) {
  const [data, setData] = useState<VersionFilesResponseDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (versionNo === null) {
      setData(null);
      setError(null);
      return;
    }
    let stale = false;
    setLoading(true);
    setError(null);
    api.versionFiles(projectId, versionNo)
      .then((res) => { if (!stale) setData(res); })
      .catch((err) => {
        if (!stale) setError(err instanceof ApiClientError ? err.message : "源码读取失败，请稍后重试");
      })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [projectId, versionNo, nonce]);

  return { data, loading, error, retry: () => setNonce((n) => n + 1) };
}

function SourceCodeViewer({
  files,
  activePath,
  onSelectPath,
}: {
  files: VersionFileDTO[];
  activePath: string;
  onSelectPath: (p: string) => void;
}) {
  const [copyMsg, setCopyMsg] = useState<string | null>(null);
  const activeFile = files.find((f) => f.path === activePath) ?? files[0] ?? null;

  useEffect(() => {
    setCopyMsg(null);
  }, [activeFile?.path]);

  async function copySource() {
    if (!activeFile) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(activeFile.content);
      setCopyMsg("已复制源码");
    } catch {
      setCopyMsg("浏览器未允许自动复制，请选中下方内容手动复制");
    }
  }

  if (!activeFile) {
    return <p className="small muted">当前版本没有可展示的源码文件。</p>;
  }

  return (
    <>
      <div className="source-pill-row" role="group" aria-label="选择源码文件">
        {files.map((f) => (
          <button
            key={f.path}
            type="button"
            className={f.path === activeFile.path ? "source-pill mono active" : "source-pill mono"}
            aria-pressed={f.path === activeFile.path}
            onClick={() => onSelectPath(f.path)}
          >
            {f.path}
          </button>
        ))}
      </div>
      <div className="source-toolbar">
        <span className="source-meta small muted">
          <span className="mono">{activeFile.path}</span>
          <span className="source-line-badge mono">{countLines(activeFile.content)} 行</span>
        </span>
        <button type="button" className="btn-text" onClick={() => void copySource()}>
          复制源码
        </button>
      </div>
      <pre className="source-code-box mono small"><code>{activeFile.content}</code></pre>
      {copyMsg && <p className="copy-feedback" role="status">{copyMsg}</p>}
    </>
  );
}

function SourceInspectorBody({
  activeVerNo,
  loading,
  error,
  files,
  selectedPath,
  onSelectPath,
  onRetry,
}: {
  activeVerNo: number | null;
  loading: boolean;
  error: string | null;
  files: VersionFileDTO[];
  selectedPath: string;
  onSelectPath: (p: string) => void;
  onRetry: () => void;
}) {
  if (activeVerNo === null) {
    return <p className="small muted">还没有生成版本，做好后可在这里查看应用源码和数据结构。</p>;
  }
  if (loading) {
    return <p className="small muted" role="status">正在读取源码文件…</p>;
  }
  if (error) {
    return (
      <div className="row-gap">
        <span className="error-text" role="alert">{error}</span>
        <button type="button" className="btn-secondary" onClick={onRetry}>重新读取</button>
      </div>
    );
  }
  return <SourceCodeViewer files={files} activePath={selectedPath} onSelectPath={onSelectPath} />;
}

export function SourceInspector({
  projectId,
  versions,
  latestVersionNo,
  selectedVersionNo,
  onSelectVersion,
}: {
  projectId: string;
  versions: VersionDTO[];
  latestVersionNo: number | null;
  selectedVersionNo: number | null;
  onSelectVersion: (no: number) => void;
}) {
  const activeVerNo = selectedVersionNo ?? latestVersionNo ?? versions[0]?.no ?? null;
  const { data, loading, error, retry } = useVersionFiles(projectId, activeVerNo);
  const [selectedPath, setSelectedPath] = useState("");
  const sortedFiles = useMemo(() => sortSourceFiles(data?.files ?? []), [data]);

  useEffect(() => {
    if (sortedFiles.length > 0 && !sortedFiles.some((f) => f.path === selectedPath)) {
      setSelectedPath(sortedFiles[0]!.path);
    }
  }, [sortedFiles, selectedPath]);

  return (
    <section className="source-inspector" aria-label="生成源码与数据结构">
      <div className="records-head">
        <div className="section-label">
          生成源码与数据结构{activeVerNo !== null ? `（第 ${activeVerNo} 版）` : ""}
        </div>
      </div>
      {versions.length > 1 && (
        <div className="source-pill-row" role="group" aria-label="切换查看版本">
          {versions.map((v) => (
            <button
              key={v.no}
              type="button"
              className={activeVerNo === v.no ? "seg active" : "seg"}
              aria-pressed={activeVerNo === v.no}
              onClick={() => onSelectVersion(v.no)}
            >
              第 <span className="mono">{v.no}</span> 版
            </button>
          ))}
        </div>
      )}
      <SourceInspectorBody
        activeVerNo={activeVerNo}
        loading={loading}
        error={error}
        files={sortedFiles}
        selectedPath={selectedPath}
        onSelectPath={setSelectedPath}
        onRetry={retry}
      />
    </section>
  );
}
