import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { MeDTO, ProjectSummaryDTO } from "@atoms/shared";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { api, ApiClientError, setCsrf } from "./lib/api.js";
import { ProjectListPage } from "./pages/ProjectListPage.js";
import { WorkspacePage } from "./pages/WorkspacePage.js";
import "./styles/tokens.css";
import "./styles/app.css";

// 无账号体系 (2026-12-15 用户终局令): 应用打开即直接使用, 不设登录注册。
// 会话由静默匿名 (guest) 机制自动建立, 用户无感知。

type Route = { kind: "projects" } | { kind: "workspace"; projectId: string };

function parseRoute(pathname: string): Route {
  const m = /^\/projects\/([0-9a-f]{8})\/?$/.exec(pathname);
  return m ? { kind: "workspace", projectId: m[1]! } : { kind: "projects" };
}

function pathOf(route: Route): string {
  return route.kind === "workspace" ? `/projects/${route.projectId}` : "/";
}

const PRODUCT_NAME = "应用工坊";

type Boot =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; me: MeDTO };

let bootInFlight: Promise<MeDTO> | null = null;

function bootSession(): Promise<MeDTO> {
  if (!bootInFlight) {
    // POST /api/auth/guest 幂等复用已有有效会话, 首访静默建访客会话, 避免首屏多余 401 报错
    bootInFlight = (async () => {
      const g = await api.guest();
      setCsrf(g.csrfToken);
      return await api.me();
    })().finally(() => {
      bootInFlight = null;
    });
  }
  return bootInFlight;
}

function App() {
  const [boot, setBoot] = useState<Boot>({ kind: "loading" });
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));
  const [opened, setOpened] = useState<ProjectSummaryDTO | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function navigate(next: Route, mode: "push" | "replace" = "push") {
    const path = pathOf(next);
    if (path !== window.location.pathname) {
      if (mode === "replace") window.history.replaceState(null, "", path);
      else window.history.pushState(null, "", path);
    }
    setRoute(next);
  }

  async function start() {
    try {
      const me = await bootSession();
      setCsrf(me.csrfToken);
      setBoot({ kind: "ready", me });
    } catch {
      setBoot({ kind: "error", message: "服务暂不可用, 请稍后刷新重试" });
    }
  }

  useEffect(() => {
    void start();
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const ready = boot.kind === "ready";
  const wantedId = route.kind === "workspace" ? route.projectId : null;
  const project = opened && opened.id === wantedId ? opened : null;

  useEffect(() => {
    if (!ready || !wantedId || project) return;
    let stale = false;
    api.projectDetail(wantedId)
      .then((d) => { if (!stale) setOpened(d.project); })
      .catch((err) => {
        if (stale) return;
        const gone = err instanceof ApiClientError && (err.http === 404 || err.http === 403);
        setNotice(gone
          ? "这个应用在这里打不开: 它可能已经不在了, 或者不是在这个浏览器里做的。"
          : "应用没有打开成功, 请稍后再试。");
        navigate({ kind: "projects" }, "replace");
      });
    return () => { stale = true; };
  }, [ready, wantedId, project]);

  useEffect(() => {
    document.title = project ? `${project.name} - ${PRODUCT_NAME}` : PRODUCT_NAME;
  }, [project]);

  if (boot.kind === "loading") return <p className="muted app-boot">加载中…</p>;
  if (boot.kind === "error") {
    return (
      <div className="app-boot">
        <p className="error-text" role="alert">{boot.message}</p>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => { setBoot({ kind: "loading" }); void start(); }}
        >
          重新加载
        </button>
      </div>
    );
  }
  if (route.kind === "workspace") {
    if (!project) return <p className="muted app-boot">正在打开应用…</p>;
    return (
      <WorkspacePage
        key={project.id}
        project={project}
        platform={boot.me.platform}
        onBack={() => navigate({ kind: "projects" })}
      />
    );
  }
  return (
    <>
      {notice && (
        <div className="app-notice" role="alert">
          <span>{notice}</span>
          <button type="button" className="btn-text" onClick={() => setNotice(null)}>知道了</button>
        </div>
      )}
      <ProjectListPage
        me={boot.me}
        onOpen={(p) => {
          setNotice(null);
          setOpened(p);
          navigate({ kind: "workspace", projectId: p.id });
        }}
      />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
