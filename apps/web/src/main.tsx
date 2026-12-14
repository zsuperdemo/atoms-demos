import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { MeDTO, ProjectSummaryDTO } from "@atoms/shared";
import { api, setCsrf } from "./lib/api.js";
import { LoginPage } from "./pages/LoginPage.js";
import { ProjectListPage } from "./pages/ProjectListPage.js";
import { WorkspacePage } from "./pages/WorkspacePage.js";
import "./styles/tokens.css";
import "./styles/app.css";

type View =
  | { kind: "loading" }
  | { kind: "login" }
  | { kind: "projects"; me: MeDTO }
  | { kind: "workspace"; me: MeDTO; project: ProjectSummaryDTO };

function App() {
  const [view, setView] = useState<View>({ kind: "loading" });

  async function refreshMe() {
    try {
      const me = await api.me();
      setCsrf(me.csrfToken);
      setView({ kind: "projects", me });
    } catch {
      setView({ kind: "login" });
    }
  }

  useEffect(() => {
    void refreshMe();
  }, []);

  async function logout() {
    await api.logout().catch(() => undefined);
    setCsrf(null);
    setView({ kind: "login" });
  }

  if (view.kind === "loading") return <p className="muted" style={{ padding: 24 }}>加载中…</p>;
  if (view.kind === "login") return <LoginPage onAuthed={() => void refreshMe()} />;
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
      onLogout={() => void logout()}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
