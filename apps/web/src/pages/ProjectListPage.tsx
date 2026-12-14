import { useEffect, useState } from "react";
import type { MeDTO, ProjectSummaryDTO } from "@atoms/shared";
import { api, ApiClientError } from "../lib/api.js";

export function ProjectListPage({
  me,
  onOpen,
  onLogout,
}: {
  me: MeDTO;
  onOpen: (p: ProjectSummaryDTO) => void;
  onLogout: () => void;
}) {
  const [items, setItems] = useState<ProjectSummaryDTO[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const r = await api.listProjects();
      setItems(r.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "加载失败");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await api.createProject(name.trim());
      setName("");
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "创建失败");
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>项目</h1>
        <div className="small muted">
          {me.user.name}
          {me.user.role === "guest" ? "（访客）" : ""} ·{" "}
          <button type="button" onClick={onLogout}>退出</button>
        </div>
      </div>
      <form className="create-row" onSubmit={create}>
        <input
          placeholder="新项目名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="新项目名称"
        />
        <button className="primary" type="submit">新建项目</button>
      </form>
      {error && <div className="error-text" role="alert">{error}</div>}
      {items === null && <p className="muted">加载中…</p>}
      {items !== null && items.length === 0 && (
        <div className="empty">
          <p>还没有项目。</p>
          <p className="small">新建一个项目，然后用一句话描述你想做的应用。</p>
        </div>
      )}
      {items?.map((p) => (
        <button key={p.id} className="project-row" onClick={() => onOpen(p)}>
          <span>{p.name}</span>
          <span className="label mono">{p.id} · {p.status}</span>
        </button>
      ))}
    </div>
  );
}
