import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { MeDTO, ProjectSummaryDTO } from "@atoms/shared";
import { api, ApiClientError, setCsrf } from "./lib/api.js";
import { ProjectListPage } from "./pages/ProjectListPage.js";
import { WorkspacePage } from "./pages/WorkspacePage.js";
import "./styles/tokens.css";
import "./styles/app.css";

// 无账号体系 (2026-12-15 用户终局令): 应用打开即直接使用, 不设登录
// 注册。会话由静默匿名 (guest) 机制自动建立, 用户无感知; 服务端亦无
// 注册/登录接口 (EG-06 已删除), 本文件不预设任何账号路径。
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
      } catch (err) {
        // 只在确实未登录 (401) 时新建访客会话 (审查 F5-11): 旧实现对
        // 任何失败 (网络抖动/服务端 500) 都新建 guest, 会悄悄换掉用户
        // 身份且掩盖真实故障; 其余错误进错误视图如实呈现。
        if (!(err instanceof ApiClientError && err.http === 401)) throw err;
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
  if (view.kind === "error") {
    return (
      <div style={{ padding: 24 }}>
        <p className="error-text" role="alert">{view.message}</p>
        <button type="button" className="btn-secondary"
          onClick={() => { setView({ kind: "loading" }); void boot(); }}>
          重新加载
        </button>
      </div>
    );
  }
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
