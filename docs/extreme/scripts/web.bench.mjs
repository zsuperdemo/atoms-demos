/**
 * 前端加载基准 (2026-12-15): 自起 PG 集群 + 平台服务 + web dist 静态面 (同源 /api 代理),
 * chrome-headless-shell + CDP 实测导航计时。产物 docs/extreme/raw/perf-web.json。
 * 前置: apps/web/dist 已构建 (本脚本不构建)。
 */
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, readdir, rm, mkdir, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import path from "node:path";

const execFileP = promisify(execFile);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const PG_BIN = "/opt/atoms-pg/native/bin";
const PG_PORT = 55438;
const DATA_DIR = "/tmp/atoms-pg-data-webbench";
const HTTP_PORT = 18088;
const WEB_PORT = 14173;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const PROJECTS_DIR = "/tmp/atoms-projects-webbench";
const CHROME = "/home/hatch/.cache/ms-playwright/chromium_headless_shell-8127/chrome-headless-shell-linux64/chrome-headless-shell";
const CDP_PORT = 9224;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stats = (xs) => { const a = [...xs].sort((x, y) => x - y); const q = (p) => a[Math.min(a.length - 1, Math.floor(p * a.length))]; return { n: a.length, min: a[0], p50: q(0.5), p95: q(0.95), max: a[a.length - 1], mean: a.reduce((s, v) => s + v, 0) / a.length, samples: a }; };

// --- 静态面 + /api 代理 ---
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };
const webServer = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${WEB_PORT}`);
  if (url.pathname.startsWith("/api/") || url.pathname === "/healthz") {
    try {
      const up = await fetch(`${BASE}${url.pathname}${url.search}`, { method: req.method, headers: { cookie: req.headers.cookie ?? "", "content-type": req.headers["content-type"] ?? "application/json", "x-atoms-csrf": req.headers["x-atoms-csrf"] ?? "" }, body: ["GET", "HEAD"].includes(req.method) ? undefined : await new Promise((r) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => r(Buffer.concat(c))); }) });
      const buf = Buffer.from(await up.arrayBuffer());
      res.writeHead(up.status, { "content-type": up.headers.get("content-type") ?? "application/json", ...(up.headers.get("set-cookie") ? { "set-cookie": up.headers.get("set-cookie") } : {}) });
      res.end(buf);
    } catch { res.writeHead(502); res.end("proxy error"); }
    return;
  }
  let p = path.join(ROOT, "apps/web/dist", url.pathname === "/" ? "index.html" : url.pathname);
  try {
    const buf = await readFile(p);
    res.writeHead(200, { "content-type": MIME[path.extname(p)] ?? "application/octet-stream" });
    res.end(buf);
  } catch {
    const buf = await readFile(path.join(ROOT, "apps/web/dist/index.html"));
    res.writeHead(200, { "content-type": "text/html" });
    res.end(buf);
  }
});

// --- 极简 CDP 客户端 (全局 WebSocket) ---
class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && this.pending.has(msg.id)) { const { resolve, reject } = this.pending.get(msg.id); this.pending.delete(msg.id); msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result); } }; }
  send(method, params = {}) { const id = ++this.id; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async evaluate(expr) { const r = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); return r.result?.value; }
}

async function initBenchDatabase() {
  await rm(DATA_DIR, { recursive: true, force: true });
  await rm(PROJECTS_DIR, { recursive: true, force: true });
  await mkdir(DATA_DIR, { recursive: true });
  await execFileP("chown", ["-R", "atomspg:atomspg", DATA_DIR]);
  const asPg = (bin, args) => execFileP("runuser", ["-u", "atomspg", "--", bin, ...args]);
  await asPg(`${PG_BIN}/initdb`, ["-D", DATA_DIR, "-U", "postgres", "--auth=trust", "--no-instructions"]);
  await asPg(`${PG_BIN}/pg_ctl`, ["-D", DATA_DIR, "-o", `-p ${PG_PORT} -k /tmp`, "-l", "/tmp/atoms-pg-webbench.log", "start"]);
  const { default: pgPkg } = await import(path.join(ROOT, "apps/server/node_modules/pg/lib/index.js"));
  const adm = new pgPkg.Client(`postgres://postgres@127.0.0.1:${PG_PORT}/postgres`);
  await adm.connect();
  await adm.query("create database atoms_webbench");
  await adm.end();
  const migDir = path.join(ROOT, "apps/server/migrations");
  const mc = new pgPkg.Client(`postgres://postgres@127.0.0.1:${PG_PORT}/atoms_webbench`);
  await mc.connect();
  for (const f of (await readdir(migDir)).filter((x) => !x.startsWith(".") && x.endsWith(".sql")).sort()) {
    await mc.query(await readFile(path.join(migDir, f), "utf8"));
  }
  await mc.end();
}

async function waitForServerAndSeedProject() {
  let healthy = false;
  for (let i = 0; i < 60 && !healthy; i++) {
    try { healthy = (await fetch(`${BASE}/healthz`, { signal: AbortSignal.timeout(2_000) })).ok; } catch { /* wait for server boot */ }
    if (!healthy) await sleep(500);
  }
  if (!healthy) throw new Error("server not healthy");
  const g = await fetch(`${BASE}/api/auth/guest`, { method: "POST", signal: AbortSignal.timeout(5_000) });
  const cookie = (g.headers.get("set-cookie") ?? "").split(";")[0];
  const csrf = (await g.json()).data.csrfToken;
  const api = async (method, p, body) => {
    const r = await fetch(`${BASE}${p}`, {
      method,
      headers: { cookie, "content-type": "application/json", ...(method !== "GET" ? { "x-atoms-csrf": csrf } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const proj = await api("POST", "/api/projects", { clientId: crypto.randomUUID(), name: "BENCH-工作区" });
  const pid = proj.json.data.project.id;
  const rr = await api("POST", `/api/projects/${pid}/runs`, { clientId: crypto.randomUUID(), requirement: "做一个待办事项应用", autoApprove: true });
  const runId = rr.json.data.run.id;
  for (let i = 0; i < 120; i++) {
    const d = await api("GET", `/api/projects/${pid}/runs/${runId}`);
    if (["succeeded", "failed"].includes(d.json.data.run.status)) break;
    await sleep(500);
  }
  return pid;
}

async function openCdpPage() {
  let cdp;
  for (let i = 0; i < 40 && !cdp; i++) {
    try {
      const ver = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`, { signal: AbortSignal.timeout(2_000) })).json();
      const ws = new WebSocket(ver.webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      cdp = new Cdp(ws);
    } catch { await sleep(500); }
  }
  if (!cdp) throw new Error("cdp not ready");
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(2_000) })).json();
  const pageWsUrl = targets.find((t) => t.type === "page")?.webSocketDebuggerUrl;
  const pws = new WebSocket(pageWsUrl);
  await new Promise((res, rej) => { pws.onopen = res; pws.onerror = rej; });
  const page = new Cdp(pws);
  await page.send("Page.enable");
  await page.send("Network.enable");
  await page.send("Network.setCacheDisabled", { cacheDisabled: true });
  return page;
}

async function measureNavigations(page, urlPath, readyExpr, n = 5) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    await page.send("Page.navigate", { url: `http://127.0.0.1:${WEB_PORT}${urlPath}` });
    const t0 = Date.now();
    let readyMs = -1;
    for (let k = 0; k < 100; k++) {
      const ok = await page.evaluate(readyExpr).catch(() => false);
      if (ok) { readyMs = Date.now() - t0; break; }
      await sleep(100);
    }
    const timing = await page.evaluate(`(() => { const n = performance.getEntriesByType('navigation')[0]; const fcp = performance.getEntriesByName('first-contentful-paint')[0]; return n ? { domContentLoaded: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), responseEnd: Math.round(n.responseEnd), fcp: fcp ? Math.round(fcp.startTime) : -1 } : null; })()`);
    rows.push({ readyMs, ...timing });
  }
  return rows;
}

function summarizeRows(rows) {
  return {
    rows,
    readyMs: stats(rows.map((r) => r.readyMs)),
    domContentLoaded: stats(rows.map((r) => r.domContentLoaded)),
    load: stats(rows.map((r) => r.load)),
    fcp: stats(rows.map((r) => r.fcp)),
  };
}

async function main() {
  await initBenchDatabase();
  const server = spawn("node", ["--import", "tsx", "src/index.ts"], {
    cwd: path.join(ROOT, "apps/server"),
    env: { ...process.env, DATABASE_URL: `postgres://postgres@127.0.0.1:${PG_PORT}/atoms_webbench`, MASTER_KEY: Buffer.alloc(32, 7).toString("base64"), PORT: String(HTTP_PORT), PROJECTS_DIR, SANDBOX_PORT_START: "19400", SANDBOX_PORT_END: "19499", PLATFORM_INTERNAL_URL: BASE },
  });
  server.stderr?.on("data", (d) => process.stdout.write(`[server:err] ${d}`));
  await new Promise((r) => webServer.listen(WEB_PORT, r));
  const chrome = spawn(CHROME, ["--remote-debugging-port=" + CDP_PORT, "--remote-debugging-address=127.0.0.1", "--no-sandbox", "--disable-gpu", "--window-size=1440,900", `--user-data-dir=/tmp/atoms-webbench-chrome`, "about:blank"], { cwd: "/tmp" });
  try {
    const pid = await waitForServerAndSeedProject();
    const page = await openCdpPage();
    await page.send("Page.navigate", { url: `http://127.0.0.1:${WEB_PORT}/` });
    await sleep(1500);
    await page.evaluate(`fetch('/api/auth/guest', { method: 'POST' }).then(r => r.text())`);
    await sleep(500);
    const list = await measureNavigations(page, "/", `document.body && document.body.innerText.includes('说一句话')`);
    const ws2 = await measureNavigations(page, `/projects/${pid}`, `document.body && (document.body.innerText.includes('待办') || document.body.innerText.includes('做'))`);
    const out = {
      env: { node: process.version, at: new Date().toISOString(), viewport: "1440x900", cacheDisabled: true },
      projectList: summarizeRows(list),
      workspace: summarizeRows(ws2),
    };
    await writeFile(path.join(ROOT, "docs/extreme/raw/perf-web.json"), JSON.stringify(out, null, 2));
    console.log(JSON.stringify({ listReady: out.projectList.readyMs, wsReady: out.workspace.readyMs }, null, 1));
  } finally {
    chrome.kill("SIGTERM");
    server.kill("SIGTERM");
    webServer.close();
    await execFileP("pkill", ["-f", PROJECTS_DIR]).catch(() => undefined);
    await execFileP("runuser", ["-u", "atomspg", "--", `${PG_BIN}/pg_ctl`, "-D", DATA_DIR, "stop", "-m", "fast"]).catch(() => undefined);
  }
}
void main();
