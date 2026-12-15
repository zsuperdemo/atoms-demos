import { StrictMode, useCallback, useEffect, useState } from "react";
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

function useAppRoute() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));

  const navigate = useCallback((next: Route, mode: "push" | "replace" = "push") => {
    const path = pathOf(next);
    if (path !== window.location.pathname) {
      if (mode === "replace") window.history.replaceState(null, "", path);
      else window.history.pushState(null, "", path);
    }
    setRoute(next);
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return { route, navigate };
}

function useSessionBoot() {
  const [boot, setBoot] = useState<Boot>({ kind: "loading" });

  const reload = useCallback(async () => {
    setBoot({ kind: "loading" });
    try {
      const me = await bootSession();
      setCsrf(me.csrfToken);
      setBoot({ kind: "ready", me });
    } catch {
      setBoot({ kind: "error", message: "服务暂不可用, 请稍后刷新重试" });
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { boot, reload };
}

function useWorkspaceProject(
  ready: boolean,
  wantedId: string | null,
  onInvalid: (msg: string) => void,
) {
  const [opened, setOpened] = useState<ProjectSummaryDTO | null>(null);
  const project = opened && opened.id === wantedId ? opened : null;

  useEffect(() => {
    if (!ready || !wantedId || project) return;
    let stale = false;
    api.projectDetail(wantedId)
      .then((d) => { if (!stale) setOpened(d.project); })
      .catch((err) => {
        if (stale) return;
        const gone = err instanceof ApiClientError && (err.http === 404 || err.http === 403);
        onInvalid(gone
          ? "这个应用在这里打不开: 它可能已经不在了, 或者不是在这个浏览器里做的。"
          : "应用没有打开成功, 请稍后再试。");
      });
    return () => { stale = true; };
  }, [ready, wantedId, project, onInvalid]);

  useEffect(() => {
    document.title = project ? `${project.name} - ${PRODUCT_NAME}` : PRODUCT_NAME;
  }, [project]);

  return { project, setOpened };
}

function BootErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="app-boot">
      <h1 className="sr-only">{PRODUCT_NAME}</h1>
      <p className="error-text" role="alert">{message}</p>
      <button type="button" className="btn-secondary" onClick={onRetry}>
        重新加载
      </button>
    </main>
  );
}

function App() {
  const { boot, reload } = useSessionBoot();
  const { route, navigate } = useAppRoute();
  const [notice, setNotice] = useState<string | null>(null);

  const handleInvalidProject = useCallback((msg: string) => {
    setNotice(msg);
    navigate({ kind: "projects" }, "replace");
  }, [navigate]);

  const wantedId = route.kind === "workspace" ? route.projectId : null;
  const { project, setOpened } = useWorkspaceProject(boot.kind === "ready", wantedId, handleInvalidProject);

  if (boot.kind === "loading") {
    return <main className="app-boot" aria-busy="true"><h1 className="sr-only">{PRODUCT_NAME}</h1><p className="muted">加载中…</p></main>;
  }
  if (boot.kind === "error") {
    return <BootErrorView message={boot.message} onRetry={() => void reload()} />;
  }
  if (route.kind === "workspace") {
    if (!project) return <main className="app-boot" aria-busy="true"><h1 className="sr-only">{PRODUCT_NAME}</h1><p className="muted">正在打开应用…</p></main>;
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
