import { useState } from "react";
import { api, setCsrf, ApiClientError } from "../lib/api.js";

export function LoginPage({ onAuthed }: { onAuthed: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r =
        mode === "login"
          ? await api.login(email, password)
          : await api.register(email, password, name || email.split("@")[0]!);
      setCsrf(r.csrfToken);
      onAuthed();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "请求失败");
    } finally {
      setBusy(false);
    }
  }

  async function guest() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.guest();
      setCsrf(r.csrfToken);
      onAuthed();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "请求失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div>
          <h1>Atoms-Demo</h1>
          <p className="muted small">一句话需求，智能体生成可运行的全栈应用。</p>
        </div>
        <form onSubmit={submit}>
          {mode === "register" && (
            <input placeholder="名称" value={name} onChange={(e) => setName(e.target.value)} />
          )}
          <input
            placeholder="邮箱"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            placeholder="密码（至少 8 位）"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <div className="error-text" role="alert">{error}</div>}
          <button className="primary" type="submit" disabled={busy}>
            {mode === "login" ? "登录" : "注册"}
          </button>
          <button
            type="button"
            onClick={() => setMode(mode === "login" ? "register" : "login")}
            disabled={busy}
          >
            {mode === "login" ? "没有账号，去注册" : "已有账号，去登录"}
          </button>
        </form>
        <div className="divider" />
        <button type="button" onClick={guest} disabled={busy}>
          以访客身份进入
        </button>
      </div>
    </div>
  );
}
