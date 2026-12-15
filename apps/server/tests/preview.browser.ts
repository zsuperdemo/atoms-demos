/**
 * 预览/发布面的真实浏览器验收 (真实 PG + 真实 HTTP + 真实沙箱 + 真实 Chromium)。
 *
 * 反代把生成应用挂在平台同源路径下, 隔离靠响应头 CSP sandbox 与注入的
 * 地址桥接 — 两者的效果只有浏览器说了算 (不透明源、跨源预检、cookie
 * 作用域都是浏览器行为), HTTP 层断言替代不了。本套件以访客打开发布
 * 链接的形态 (顶层标签页直开, 不经工作区) 逐项验:
 *   - 应用页面能渲染、能用页面自己的写法 (根绝对地址) 读写本项目数据;
 *   - 页面落在不透明源, 读不到平台会话 cookie;
 *   - 绕开桥接直接调平台接口: 读不到数据, 冒用会话的写请求不生效;
 *   - 平台重启 (沙箱随之退出) 后同一地址仍可打开且数据仍在。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { bootSuite, createCheck, makeClient, sleep, type Session, type SuiteHandle } from "./harness.js";
import { chromeBin, chromeHeadlessArgs, killByCommandLine, scratchPath, tmpLog } from "./pg-env.js";

const PG_PORT = 55447;
const HTTP_PORT = 18093;
const CDP_PORT = 9227;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const DATA_DIR = scratchPath("atoms-pg-data-preview-browser");
const PROJECTS_DIR = scratchPath("atoms-projects-preview-browser");
const PROFILE_DIR = scratchPath("atoms-chrome-preview-browser");

const { check, bump, finish } = createCheck();
const { guest, api, waitRunStatus } = makeClient(BASE);

// ---------------- 最小 CDP 客户端 ----------------
class Cdp {
  private ws!: WebSocket;
  private seq = 0;
  private readonly pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  readonly exceptions: string[] = [];

  async connect(): Promise<void> {
    let url = "";
    for (let i = 0; i < 100 && !url; i++) {
      url = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)
        .then(async (r) => ((await r.json()) as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl)
        .catch(() => "");
      if (!url) await sleep(200);
    }
    if (!url) throw new Error("浏览器调试端口未就绪");
    this.ws = new WebSocket(url);
    await new Promise<void>((res, rej) => {
      this.ws.addEventListener("open", () => res(), { once: true });
      this.ws.addEventListener("error", () => rej(new Error("ws error")), { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data)) as {
        id?: number; method?: string; result?: Record<string, unknown>; error?: { message: string };
        params?: { exceptionDetails?: { text?: string; exception?: { description?: string } } };
      };
      if (m.id !== undefined && this.pending.has(m.id)) {
        const p = this.pending.get(m.id)!;
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message));
        else p.resolve(m.result ?? {});
      }
      if (m.method === "Runtime.exceptionThrown") {
        const d = m.params?.exceptionDetails;
        this.exceptions.push(d?.exception?.description ?? d?.text ?? "?");
      }
    });
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  async ev<T>(expr: string, sessionId: string, contextId?: number): Promise<T> {
    const r = await this.send("Runtime.evaluate", {
      expression: expr, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}),
    }, sessionId) as { result?: { value?: T }; exceptionDetails?: { text?: string; exception?: { description?: string } } };
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? "evaluate failed");
    }
    return r.result?.value as T;
  }

  close(): void {
    this.ws.close();
  }
}

async function waitFor<T>(fn: () => Promise<T>, timeoutMs = 20_000): Promise<T | null> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const v = await fn();
      if (v) return v;
    } catch { /* 页面未就绪 */ }
    await sleep(300);
  }
  return null;
}

const SUITE_CFG = {
  pgPort: PG_PORT, dataDir: DATA_DIR, httpPort: HTTP_PORT, dbName: "atoms_preview_browser",
  projectsDir: PROJECTS_DIR, sandboxStart: 19700, sandboxEnd: 19719,
  pgLogFile: tmpLog("pg-preview-browser.log"),
};

async function prepareBrowserProject(s: Session): Promise<string> {
  const created = await api<{ data: { project: { id: string } } }>(s, "POST", "/api/projects", {
    clientId: crypto.randomUUID(), name: "隔离实测",
  });
  const pid = created.json.data.project.id;
  const run = await api<{ data: { run: { id: string } } }>(s, "POST", `/api/projects/${pid}/runs`, {
    clientId: crypto.randomUUID(), requirement: "做一个待办清单应用, 可以添加、完成和删除待办事项", autoApprove: true,
  });
  const status = await waitRunStatus(s, pid, run.json.data.run.id, ["succeeded"], 120_000);
  check("生成 run 成功", status === "succeeded", status);
  const detail = await api<{ data: { preview: { url: string | null } } }>(s, "GET", `/api/projects/${pid}/detail`);
  const previewPath = detail.json.data.preview.url ?? "";
  check("拿到预览地址", previewPath.startsWith("/p/"), previewPath);
  return previewPath;
}

async function launchBrowserTab(cdp: Cdp, s: Session): Promise<{ chrome: ChildProcess; tab: string }> {
  await rm(PROFILE_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await mkdir(PROFILE_DIR, { recursive: true });
  const bin = chromeBin();
  const chrome = spawn(bin, [
    ...chromeHeadlessArgs(bin), `--remote-debugging-port=${CDP_PORT}`, "--remote-debugging-address=127.0.0.1",
    `--user-data-dir=${PROFILE_DIR}`, "--no-first-run", "--no-default-browser-check", "--no-sandbox",
    "--disable-gpu", "--window-size=1280,900", "about:blank",
  ], { stdio: "ignore" });
  await cdp.connect();
  const target = await cdp.send("Target.createTarget", { url: "about:blank" }) as { targetId: string };
  const att = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true }) as { sessionId: string };
  const tab = att.sessionId;
  await cdp.send("Page.enable", {}, tab);
  await cdp.send("Runtime.enable", {}, tab);
  await cdp.send("Network.enable", {}, tab);
  const [cookieName, cookieValue] = s.cookie.split("=");
  await cdp.send("Network.setCookie", {
    name: cookieName, value: cookieValue, domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Lax",
  }, tab);
  return { chrome, tab };
}

async function runBrowserIsolationChecks(
  cdp: Cdp, tab: string, s: Session, previewPath: string, open: () => Promise<boolean>,
): Promise<string> {
  check("发布地址顶层直开: 应用页面渲染出表单", await open());
  const origin = await cdp.ev<string>("window.origin", tab);
  check("页面落在不透明源 (响应级 CSP sandbox 生效)", origin === "null", origin);
  const cookieRead = await cdp.ev<string>(
    "(() => { try { return 'value:' + document.cookie; } catch (e) { return 'threw:' + e.name; } })()", tab);
  check("应用脚本读不到平台会话 cookie", cookieRead.startsWith("threw:") || cookieRead === "value:", cookieRead);

  const marker = `实测-${Date.now()}`;
  const post = await cdp.ev<{ status: number; url: string }>(
    `fetch("/api/items", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: ${JSON.stringify(marker)}, done: false }) }).then((r) => ({ status: r.status, url: r.url }))`, tab);
  check("页面内根绝对地址写入 201 (桥接改写 + 不透明源的跨源预检通过)", post.status === 201, JSON.stringify(post));
  check("请求实际落在本项目前缀下", post.url.includes(`${previewPath}api/items`), post.url);
  const listed = await cdp.ev<string>(`fetch("/api/items").then((r) => r.text())`, tab);
  check("页面内读回刚写入的数据", listed.includes(marker));
  const viaXhr = await cdp.ev<number>(
    `new Promise((res) => { const x = new XMLHttpRequest(); x.open("GET", "/api/items"); x.onloadend = () => res(x.status); x.send(); })`, tab);
  check("XHR 写法同样被桥接到本项目", viaXhr === 200, String(viaXhr));

  const typed = await cdp.ev<boolean>(
    `(() => { const i = document.querySelector('form input[type="text"], form input:not([type])'); if (!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, ${JSON.stringify(`${marker}-表单`)}); i.dispatchEvent(new Event("input", { bubbles: true })); i.form.requestSubmit(); return true; })()`, tab);
  const appeared = typed && !!(await waitFor(
    () => cdp.ev<boolean>(`document.body.innerText.includes(${JSON.stringify(`${marker}-表单`)})`, tab), 8000));
  check("用页面表单提交后新条目出现在列表", appeared);

  const tree = await cdp.send("Page.getFrameTree", {}, tab) as { frameTree: { frame: { id: string } } };
  const world = await cdp.send("Page.createIsolatedWorld", { frameId: tree.frameTree.frame.id, worldName: "probe" }, tab) as { executionContextId: number };
  const steal = await cdp.ev<string>(
    `(async () => { try { const r = await fetch(${JSON.stringify(`${BASE}/api/projects`)}, { credentials: "include" }); return "status:" + r.status + ":" + (await r.text()).slice(0, 60); } catch (e) { return "blocked:" + e.name; } })()`,
    tab, world.executionContextId);
  check("绕开桥接读平台接口: 拿不到平台数据", steal.startsWith("blocked:") || /^status:40[13]/.test(steal), steal);
  const forged = JSON.stringify({ clientId: "00000000-0000-4000-8000-000000000000", name: "被冒名创建" });
  const forge = await cdp.ev<string>(
    `(async () => { const out = []; try { const r = await fetch(${JSON.stringify(`${BASE}/api/projects`)}, { method: "POST", mode: "no-cors", credentials: "include", headers: { "content-type": "text/plain" }, body: ${JSON.stringify(forged)} }); out.push("fetch:" + r.type); } catch (e) { out.push("fetch-blocked:" + e.name); } out.push("beacon:" + navigator.sendBeacon(${JSON.stringify(`${BASE}/api/projects`)}, new Blob([${JSON.stringify(forged)}], { type: "text/plain" }))); return out.join(","); })()`,
    tab, world.executionContextId);
  await sleep(800);
  const mine = await api<{ data: { items: { name: string }[] } }>(s, "GET", "/api/projects");
  check("冒用会话的写请求不生效 (项目列表里没有被冒名创建的项目)",
    mine.status === 200 && !mine.json.data.items.some((p) => p.name === "被冒名创建"), forge);
  check("应用页面自身没有未捕获异常", cdp.exceptions.length === 0, cdp.exceptions.join(" | ").slice(0, 300));
  return marker;
}

async function main(): Promise<void> {
  const suite: SuiteHandle = await bootSuite(SUITE_CFG);
  let chrome: ChildProcess | null = null;
  const cdp = new Cdp();
  try {
    const s = await guest();
    const previewPath = await prepareBrowserProject(s);
    const launched = await launchBrowserTab(cdp, s);
    chrome = launched.chrome;
    const tab = launched.tab;
    const open = async (): Promise<boolean> => {
      await cdp.send("Page.navigate", { url: `${BASE}${previewPath}` }, tab);
      return !!(await waitFor(() => cdp.ev<boolean>("!!document.querySelector('form')", tab)));
    };
    const marker = await runBrowserIsolationChecks(cdp, tab, s, previewPath, open);
    await suite.restartServer();
    const t0 = Date.now();
    check("平台重启后同一发布地址仍可打开 (沙箱就地唤醒)", await open(), `${Date.now() - t0}ms`);
    const again = await cdp.ev<string>(`fetch("/api/items").then((r) => r.text())`, tab);
    check("重启后数据仍在", again.includes(marker) && again.includes(`${marker}-表单`));
  } catch (e) {
    bump();
    console.log(`  FAIL 套件异常 — ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
  } finally {
    try { cdp.close(); } catch { /* 未连接 */ }
    chrome?.kill();
    await killByCommandLine(PROFILE_DIR);
    await suite.stop().catch(() => undefined);
    await rm(PROFILE_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => undefined);
  }
  finish("PREVIEW BROWSER");
}

await main();
