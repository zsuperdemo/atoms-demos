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

// 地址即位置: 首页是 "/", 某个应用的工作区是 "/projects/<id>"。刷新留在
// 原处、浏览器前进后退可用、工作区地址可收藏。不引路由库 — 只有两个
// 位置, 一个解析函数加 history 接口足够。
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

function App() {
  const [boot, setBoot] = useState<Boot>({ kind: "loading" });
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));
  // 当前工作区的项目对象: 从列表点进来时已在手, 刷新/直接打开地址/前进
  // 后退时按 id 现取。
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
      .then((d) => {
        if (!stale) setOpened(d.project);
      })
      .catch((err) => {
        if (stale) return;
        // 访客身份跟着浏览器走: 别人的链接、换了浏览器、或应用已不在,
        // 都是「这里打不开」— 说人话并回首页, 不停在空白页。
        const gone = err instanceof ApiClientError && (err.http === 404 || err.http === 403);
        setNotice(gone
          ? "这个应用在这里打不开: 它可能已经不在了, 或者不是在这个浏览器里做的。"
          : "应用没有打开成功, 请稍后再试。");
        navigate({ kind: "projects" }, "replace");
      });
    return () => {
      stale = true;
    };
  }, [ready, wantedId, project]);

  useEffect(() => {
    document.title = project ? `${project.name} · ${PRODUCT_NAME}` : PRODUCT_NAME;
  }, [project]);

  if (boot.kind === "loading") return <p className="muted app-boot">加载中…</p>;
  if (boot.kind === "error") {
    return (
      <div className="app-boot">
        <p className="error-text" role="alert">{boot.message}</p>
        <button type="button" className="btn-secondary"
          onClick={() => { setBoot({ kind: "loading" }); void start(); }}>
          重新加载
        </button>
      </div>
    );
  }
  if (route.kind === "workspace") {
    if (!project) return <p className="muted app-boot">正在打开应用…</p>;
    return (
      <WorkspacePage
        // 换项目即换一份工作区状态 (前进后退在两个应用之间切换时不串台)
        key={project.id}
        project={project}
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
    <App />
  </StrictMode>,
);
