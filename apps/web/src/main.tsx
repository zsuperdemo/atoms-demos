import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { MeDTO, ProjectSummaryDTO } from "@atoms/shared";
import { api, setCsrf } from "./lib/api.js";
import { ProjectListPage } from "./pages/ProjectListPage.js";
import { WorkspacePage } from "./pages/WorkspacePage.js";
import "./styles/tokens.css";
import "./styles/app.css";

// 规格变更 (2026-12-14 用户令): 无登录/注册状态 — 应用打开即直接使用。
// 会话由静默匿名 (guest) 机制自动建立, 用户无感知; P0 邮箱密码接口保留在
// 服务端代码中但不接入界面, 不作为任何功能的使用的前提。
type View =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "projects"; me: MeDTO }
  | { kind: "workspace"; me: MeDTO; project: ProjectSummaryDTO };

function App() {
  const [view, setView] = useState<View>({ kind: "loading" });

  async function boot() {
    try {
      let me: MeDTO;
      try {
        me = await api.me();
      } catch {
        const g = await api.guest();
        setCsrf(g.csrfToken);
        me = await api.me();
      }
      setCsrf(me.csrfToken);
      setView({ kind: "projects", me });
    } catch {
      setView({ kind: "error", message: "服务暂不可用, 请稍后刷新重试" });
    }
  }

  useEffect(() => {
    void boot();
  }, []);

  if (view.kind === "loading") return <p className="muted" style={{ padding: 24 }}>加载中…</p>;
  if (view.kind === "error") return <p className="error-text" style={{ padding: 24 }} role="alert">{view.message}</p>;
  if (view.kind === "workspace") {
    return (
      <WorkspacePage
        project={view.project}
        onBack={() => setView({ kind: "projects", me: view.me })}
      />
    );
  }
  return (
    <ProjectListPage
      me={view.me}
      onOpen={(project) => setView({ kind: "workspace", me: view.me, project })}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
