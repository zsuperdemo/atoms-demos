/**
 * 预览反代单元 (无 PG): 访问键派生与校验 / 桥接脚本注入位置 / 桥接脚本
 * 改写行为 (vm 内执行真实脚本源码) / 反代路由对真实上游 HTTP 的转发、
 * 隔离响应头、CORS、陈旧账本唤醒重发、各不可用形态 / 上游生命周期
 * (解析、单飞唤醒、构建期让路、访问记账节流、闲置回收) / 单端口界面托管。
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import vm from "node:vm";
import { Hono } from "hono";
import { injectPreviewBridge, previewBridgeSource, previewRoutes } from "../src/http/preview.js";
import { previewPathFor, previewSlugFor, projectIdFromSlug } from "../src/lib/preview-url.js";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadSettings } from "../src/config/settings.js";
import { createApp, type AppDeps } from "../src/http/app.js";
import { staticWeb } from "../src/http/static.js";
import { PreviewService, type PreviewDeps, type UpstreamState } from "../src/services/preview.service.js";

let failures = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) console.log(`PASS ${name}`);
  else {
    failures++;
    console.log(`FAIL ${name} ${extra}`);
  }
}

const KEY = Buffer.alloc(32, 7);
const OTHER_KEY = Buffer.alloc(32, 9);
const PID = "a1b2c3d4";
const SLUG = previewSlugFor(KEY, PID);
const BASE = `/p/${SLUG}`;

// ---------- 1. 访问键 ----------
{
  check("slug 形状为 <8hex>-<16hex>", /^[0-9a-f]{8}-[0-9a-f]{16}$/.test(SLUG), SLUG);
  check("slug 可解回项目 id", projectIdFromSlug(KEY, SLUG) === PID);
  check("公开路径带尾斜杠", previewPathFor(KEY, PID) === `${BASE}/`);
  check("同一项目派生稳定 (无状态可复算)", previewSlugFor(KEY, PID) === SLUG);
  check("不同项目访问键不同", previewSlugFor(KEY, "ffffffff").slice(9) !== SLUG.slice(9));
  check("换主密钥后旧 slug 失效", projectIdFromSlug(OTHER_KEY, SLUG) === null);
  const tampered = `${SLUG.slice(0, -1)}${SLUG.endsWith("0") ? "1" : "0"}`;
  check("访问键错一位即拒", projectIdFromSlug(KEY, tampered) === null);
  check("只有项目 id 没有访问键被拒", projectIdFromSlug(KEY, PID) === null);
  check("他项目 id 配本项目访问键被拒", projectIdFromSlug(KEY, `ffffffff-${SLUG.slice(9)}`) === null);
  check("形状不符被拒 (大写/超长/路径穿越)",
    projectIdFromSlug(KEY, SLUG.toUpperCase()) === null
    && projectIdFromSlug(KEY, `${SLUG}0`) === null
    && projectIdFromSlug(KEY, "../etc/passwd") === null);
}

// ---------- 2. 注入位置 ----------
{
  const tagStart = "<script>(function(){var B=";
  const withHead = injectPreviewBridge(`<!doctype html><html><head><title>t</title></head><body></body></html>`, BASE);
  check("紧随 <head> 开标签注入", withHead.includes(`<head>${tagStart}`));
  const headAttr = injectPreviewBridge(`<html><head lang="zh"><meta charset="utf-8"></head></html>`, BASE);
  check("带属性的 <head> 同样命中", headAttr.includes(`<head lang="zh">${tagStart}`));
  const headerOnly = injectPreviewBridge(`<html><body><header>x</header></body></html>`, BASE);
  check("<header> 不被误认作 <head> (退到 <html> 后)", headerOnly.startsWith(`<html>${tagStart}`));
  const doctypeOnly = injectPreviewBridge(`<!DOCTYPE html><div>x</div>`, BASE);
  check("无 head/html 时退到 doctype 后", doctypeOnly.startsWith(`<!DOCTYPE html>${tagStart}`));
  const bare = injectPreviewBridge(`<div>x</div>`, BASE);
  check("裸片段置于文首", bare.startsWith(tagStart) && bare.endsWith("<div>x</div>"));
  check("页面原文一字不改", withHead.replace(/<script>\(function\(\)\{var B=.*?<\/script>/s, "")
    === `<!doctype html><html><head><title>t</title></head><body></body></html>`);
  check("脚本源码不含可提前闭合标签的序列", !previewBridgeSource(BASE).includes("</"));
}

// ---------- 3. 桥接脚本行为 (vm 执行真实源码) ----------
{
  const calls: unknown[] = [];
  const xhrCalls: unknown[][] = [];
  class FakeRequest {
    url: string;
    from: unknown;
    constructor(url: string, from?: unknown) {
      this.url = url;
      this.from = from;
    }
  }
  class FakeXhr {
    open(...args: unknown[]) {
      xhrCalls.push(args);
    }
  }
  const win: Record<string, unknown> = {
    fetch(input: unknown) {
      calls.push(input);
      return "ret";
    },
    XMLHttpRequest: FakeXhr,
  };
  const ctx = vm.createContext({ window: win, location: { host: "demo.example:8080" }, URL, Request: FakeRequest });
  vm.runInContext(previewBridgeSource(BASE), ctx);
  const f = win["fetch"] as (i: unknown, o?: unknown) => unknown;
  const sent = (input: unknown): unknown => {
    calls.length = 0;
    f(input);
    return calls[0];
  };
  check("根相对地址改写到项目前缀下", sent("/api/items") === `${BASE}/api/items`);
  check("带查询串的根相对地址改写", sent("/api/items?x=1#h") === `${BASE}/api/items?x=1#h`);
  check("已在前缀下的地址不重复改写", sent(`${BASE}/api/items`) === `${BASE}/api/items`);
  check("前缀本身不改写", sent(BASE) === BASE);
  check("仅前缀同头的他项目路径仍改写 (不串项目)", sent(`${BASE}x/api`) === `${BASE}${BASE}x/api`);
  check("相对地址不动 (本就落在前缀下)", sent("api/items") === "api/items");
  check("协议相对地址不动", sent("//cdn.example/x.js") === "//cdn.example/x.js");
  check("同主机绝对地址改写",
    sent("http://demo.example:8080/api/items?q=1") === `${BASE}/api/items?q=1`);
  check("他主机绝对地址不动", sent("https://other.example/api/items") === "https://other.example/api/items");
  check("URL 对象改写", sent(new URL("http://demo.example:8080/api/items/3")) === `${BASE}/api/items/3`);
  const req = sent(new FakeRequest("http://demo.example:8080/api/items")) as FakeRequest;
  check("Request 对象换址重建并保留原请求",
    req instanceof FakeRequest && req.url === `${BASE}/api/items` && req.from instanceof FakeRequest);
  const kept = new FakeRequest(`http://demo.example:8080${BASE}/api/items`);
  check("已在前缀下的 Request 原样透传", sent(kept) === kept);
  check("fetch 返回值原样透传", f("/x") === "ret");
  new (win["XMLHttpRequest"] as typeof FakeXhr)().open("POST", "/api/items", true);
  check("XHR open 的地址同样改写且其余实参不动",
    xhrCalls[0]?.[0] === "POST" && xhrCalls[0]?.[1] === `${BASE}/api/items` && xhrCalls[0]?.[2] === true);
}

// ---------- 4. 反代路由 (真实上游 HTTP) ----------
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function startUpstream(): Promise<{ server: Server; port: number; seen: { method: string; url: string; headers: IncomingMessage["headers"]; body: string }[] }> {
  const seen: { method: string; url: string; headers: IncomingMessage["headers"]; body: string }[] = [];
  const server = createServer((req, res) => {
    void readBody(req).then((body) => {
      seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
      if (req.url === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "set-cookie": "leak=1" });
        res.end("<!doctype html><html><head><title>应用</title></head><body>hi</body></html>");
        return;
      }
      if (req.url?.startsWith("/api/items") && req.method === "DELETE") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.url?.startsWith("/api/items")) {
        res.writeHead(req.method === "POST" ? 201 : 200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: { echo: body, q: req.url } }));
        return;
      }
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: (server.address() as AddressInfo).port, seen }));
  });
}

function closedPort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

function fakeService(resolveTo: () => UpstreamState, wakeTo: () => UpstreamState): { svc: PreviewService; wakes: string[]; resolves: string[] } {
  const wakes: string[] = [];
  const resolves: string[] = [];
  const svc = {
    resolve: async (id: string) => {
      resolves.push(id);
      return resolveTo();
    },
    wake: async (id: string) => {
      wakes.push(id);
      return wakeTo();
    },
  } as unknown as PreviewService;
  return { svc, wakes, resolves };
}

async function checkRouteHappyPaths(
  app: Hono,
  up: Awaited<ReturnType<typeof startUpstream>>,
  resolves: string[],
  wakes: string[],
): Promise<void> {
  const home = await app.request(`${BASE}/`, { headers: { cookie: "sid=platform-session" } });
  const html = await home.text();
  check("首页经反代 200", home.status === 200, String(home.status));
  check("首页注入了本项目前缀的桥接脚本", html.includes(`var B="${BASE}"`) && html.includes("<title>应用</title>"));
  check("响应带 CSP sandbox 且不含 allow-same-origin",
    (home.headers.get("content-security-policy") ?? "").startsWith("sandbox ")
    && !(home.headers.get("content-security-policy") ?? "").includes("allow-same-origin"));
  check("响应带跨源许可与 nosniff / no-store",
    home.headers.get("access-control-allow-origin") === "*"
    && home.headers.get("x-content-type-options") === "nosniff"
    && home.headers.get("cache-control") === "no-store");
  check("上游 set-cookie 不回传浏览器", home.headers.get("set-cookie") === null);
  check("平台会话 cookie 不转发给沙箱", up.seen.at(-1)?.headers.cookie === undefined);
  check("解析到的是 slug 对应的项目 id", resolves.at(-1) === PID);

  const post = await app.request(`${BASE}/api/items?from=ui`, {
    method: "POST", headers: { "content-type": "application/json", cookie: "sid=x", authorization: "Bearer t" },
    body: JSON.stringify({ title: "买菜" }),
  });
  const postBody = (await post.json()) as { data: { echo: string; q: string } };
  const lastSeen = up.seen.at(-1);
  check("POST 状态码透传 201", post.status === 201, String(post.status));
  check("请求体与查询串原样到达上游", postBody.data.echo === JSON.stringify({ title: "买菜" }) && postBody.data.q === "/api/items?from=ui");
  check("只转发 content-type/accept, 凭据类请求头不下传",
    lastSeen?.headers["content-type"] === "application/json"
    && lastSeen?.headers.cookie === undefined && lastSeen?.headers.authorization === undefined);
  check("JSON 响应不被注入脚本", !JSON.stringify(postBody).includes("<script>"));

  const del = await app.request(`${BASE}/api/items/3`, { method: "DELETE" });
  check("204 空响应透传", del.status === 204 && (await del.text()) === "");

  const pre = await app.request(`${BASE}/api/items`, {
    method: "OPTIONS", headers: { "access-control-request-headers": "content-type,x-custom" },
  });
  const seenBefore = up.seen.length;
  check("预检由反代自答 204 且不打到上游", pre.status === 204 && up.seen.length === seenBefore);
  check("预检回显请求头并许可写方法",
    pre.headers.get("access-control-allow-headers") === "content-type,x-custom"
    && (pre.headers.get("access-control-allow-methods") ?? "").includes("DELETE"));

  const redirect = await app.request(BASE);
  check("无尾斜杠 308 到带尾斜杠", redirect.status === 308 && redirect.headers.get("location") === `${BASE}/`);
  check("健康路径下没有发生唤醒", wakes.length === 0);
}

async function checkRouteGuardsAndFallback(
  app: Hono,
  mount: (svc: PreviewService) => Hono,
  up: Awaited<ReturnType<typeof startUpstream>>,
  resolves: string[],
  ready: UpstreamState,
): Promise<void> {
  const bad = await app.request(`/p/${PID}-0000000000000000/`);
  const seenAfterBad = up.seen.length;
  check("访问键不对 404 且不解析上游", bad.status === 404 && resolves.at(-1) === PID && up.seen.length === seenAfterBad);
  const resolvesBeforeBare = resolves.length;
  const bare = await app.request(`/p/${PID}/`);
  check("只有项目 id 的地址 404, 不进账本查询", bare.status === 404 && resolves.length === resolvesBeforeBare);

  const big = await app.request(`${BASE}/api/items`, {
    method: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(1024 * 1024 + 1),
  });
  check("超限请求体 413", big.status === 413, String(big.status));

  const dead = await closedPort();
  const stale = fakeService(() => ({ kind: "ready", port: dead }), () => ready);
  const healed = await mount(stale.svc).request(`${BASE}/api/items`);
  check("账本陈旧时唤醒后重发成功", healed.status === 200 && stale.wakes.length === 1, `${healed.status} wakes=${stale.wakes.length}`);

  const stillDead = fakeService(() => ({ kind: "ready", port: dead }), () => ({ kind: "ready", port: dead }));
  const failed = await mount(stillDead.svc).request(`${BASE}/`);
  check("唤醒后仍连不上 503 (只唤醒一次, 不循环)", failed.status === 503 && stillDead.wakes.length === 1);

  const absent = fakeService(() => ({ kind: "absent" }), () => ({ kind: "absent" }));
  check("没有可运行版本 404", (await mount(absent.svc).request(`${BASE}/`)).status === 404);
  const building = fakeService(() => ({ kind: "unavailable", reason: "building" }), () => ready);
  const b = await mount(building.svc).request(`${BASE}/`);
  check("构建进行中 503 且提示页同样带隔离头",
    b.status === 503 && (b.headers.get("content-security-policy") ?? "").startsWith("sandbox "));
}

async function routeChecks(): Promise<void> {
  const up = await startUpstream();
  const mount = (svc: PreviewService) => new Hono().route("/p", previewRoutes(svc, KEY));
  try {
    const ready: UpstreamState = { kind: "ready", port: up.port };
    const { svc, wakes, resolves } = fakeService(() => ready, () => ready);
    const app = mount(svc);
    await checkRouteHappyPaths(app, up, resolves, wakes);
    await checkRouteGuardsAndFallback(app, mount, up, resolves, ready);
  } finally {
    await new Promise<void>((r) => up.server.close(() => r()));
  }
}

await routeChecks();

// ---------- 5. 上游生命周期 (PreviewService, 协作者为内存替身) ----------
interface LifecycleWorld {
  row: { status: string; port: number | null } | null;
  hasVersion: boolean;
  activeStatus: string | null;
  idle: string[];
  restarts: { id: string; opts: { appToken: string; platformInternalUrl: string } }[];
  touches: string[];
  stops: string[];
  restartFails: boolean;
  stillIdleAtStop: boolean;
  restartGate: Promise<void> | null;
}

function makeLifecycleWorld(
  defaultSettings: ReturnType<typeof loadSettings>,
  over: Partial<LifecycleWorld> = {},
  s = defaultSettings,
) {
  const w: LifecycleWorld = {
    row: null, hasVersion: true, activeStatus: null, idle: [], restarts: [], touches: [], stops: [],
    restartFails: false, stillIdleAtStop: true, restartGate: null, ...over,
  };
  const deps = {
    settings: s,
    sandboxesRepo: {
      get: async () => (w.row ? { ...w.row, url: null, pid: null, workdir: null } : null),
      touch: async (id: string) => { w.touches.push(id); },
      listIdle: async () => w.idle,
      markAllStopped: async () => 3,
    },
    sandbox: {
      restart: async (id: string, opts: { appToken: string; platformInternalUrl: string }) => {
        w.restarts.push({ id, opts });
        if (w.restartGate) await w.restartGate;
        if (w.restartFails) throw new Error("spawn failed");
        return { port: 19555, previewUrl: "http://127.0.0.1:19555/", workdir: "/x" };
      },
      stopIfIdle: async (id: string) => {
        if (!w.stillIdleAtStop) return false;
        w.stops.push(id);
        return true;
      },
    },
    appData: { latestVersion: async () => (w.hasVersion ? { no: 1 } : null) },
    runs: { getActive: async () => (w.activeStatus ? { status: w.activeStatus } : null) },
  } as unknown as PreviewDeps;
  return { w, svc: new PreviewService(deps) };
}

async function checkResolveAndSingleFlight(settings: ReturnType<typeof loadSettings>): Promise<void> {
  const mk = (over: Partial<LifecycleWorld> = {}, s = settings) => makeLifecycleWorld(settings, over, s);
  {
    const { w, svc } = mk({ row: { status: "ready", port: 19123 } });
    const st = await svc.resolve(PID);
    check("账本在线直接给上游端口, 不重启", st.kind === "ready" && st.port === 19123 && w.restarts.length === 0);
    await svc.resolve(PID);
    await svc.resolve(PID);
    await new Promise((r) => setTimeout(r, 10));
    check("访问记账节流: 连续三次访问只写库一次", w.touches.length === 1, String(w.touches.length));
  }
  {
    const { w, svc } = mk({ row: { status: "stopped", port: 19123 } });
    const st = await svc.resolve(PID);
    check("账本停止态就地唤醒", st.kind === "ready" && st.port === 19555 && w.restarts.length === 1);
    check("唤醒用的启动参数取自平台配置 (应用令牌非空 + 平台内部地址)",
      (w.restarts[0]?.opts.appToken.length ?? 0) > 0
      && w.restarts[0]?.opts.platformInternalUrl === "http://127.0.0.1:18999");
  }
  {
    const { svc } = mk({ row: null, hasVersion: false });
    check("没有任何版本的项目: absent, 不尝试启动", (await svc.resolve(PID)).kind === "absent");
  }
  for (const busy of ["building", "verifying", "repairing", "delivering"]) {
    const { w, svc } = mk({ row: { status: "stopped", port: null }, activeStatus: busy });
    const st = await svc.resolve(PID);
    check(`构建链 ${busy} 期间不插手唤醒`,
      st.kind === "unavailable" && st.reason === "building" && w.restarts.length === 0);
  }
  {
    const { w, svc } = mk({ row: { status: "stopped", port: null }, activeStatus: "awaiting_approval" });
    check("等待用户决策期间照常唤醒 (旧版仍可用)", (await svc.resolve(PID)).kind === "ready" && w.restarts.length === 1);
  }
  {
    const { svc } = mk({ row: { status: "error", port: null }, restartFails: true });
    const st = await svc.resolve(PID);
    check("唤醒失败如实报不可用, 不抛出", st.kind === "unavailable" && st.reason === "wake-failed");
  }
  {
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    const { w, svc } = mk({ row: { status: "stopped", port: null }, restartGate: gate });
    const burst = [svc.resolve(PID), svc.resolve(PID), svc.wake(PID), svc.resolve(PID)];
    await new Promise((r) => setTimeout(r, 20));
    open();
    const out = await Promise.all(burst);
    check("并发访问合并为一次唤醒 (单飞)", w.restarts.length === 1 && out.every((s) => s.kind === "ready"),
      `restarts=${w.restarts.length}`);
    await svc.wake(PID);
    check("上一轮结束后再唤醒是新的一次", w.restarts.length === 2);
  }
}

async function lifecycleChecks(): Promise<void> {
  const settings = loadSettings({
    DATABASE_URL: "postgres://x@127.0.0.1:1/x", MASTER_KEY: KEY.toString("base64"),
    SANDBOX_IDLE_STOP_MS: "600000", PORT: "18999",
  });
  await checkResolveAndSingleFlight(settings);
  const mk = (over: Partial<LifecycleWorld> = {}, s = settings) => makeLifecycleWorld(settings, over, s);
  {
    const { w, svc } = mk({ idle: ["aaaaaaaa", "bbbbbbbb"] });
    check("闲置回收: 逐个停掉闲置项目", (await svc.sweepIdle()) === 2 && w.stops.join() === "aaaaaaaa,bbbbbbbb");
  }
  {
    const { w, svc } = mk({ idle: ["aaaaaaaa"], activeStatus: "verifying" });
    check("闲置回收不碰构建中的项目", (await svc.sweepIdle()) === 0 && w.stops.length === 0);
  }
  {
    const { w, svc } = mk({ idle: ["aaaaaaaa"], stillIdleAtStop: false });
    check("驱动锁内复核不再闲置时不计入回收数", (await svc.sweepIdle()) === 0 && w.stops.length === 0);
  }
  {
    const off = loadSettings({
      DATABASE_URL: "postgres://x@127.0.0.1:1/x", MASTER_KEY: KEY.toString("base64"), SANDBOX_IDLE_STOP_MS: "0",
    });
    const { w, svc } = mk({ idle: ["aaaaaaaa"] }, off);
    check("阈值为 0 时关闭回收", (await svc.sweepIdle()) === 0 && w.stops.length === 0);
  }
  {
    const { svc } = mk();
    check("启动对账返回改记行数", (await svc.reconcileOnBoot()) === 3);
  }
}
await lifecycleChecks();

async function checkStaticMediaRange(app: Hono, total: number): Promise<void> {
  const full = await app.request("/media/demo.mp4");
  check("mp4 完整响应 200 且声明 video/mp4 与 accept-ranges: bytes",
    full.status === 200 && full.headers.get("content-type") === "video/mp4"
    && full.headers.get("accept-ranges") === "bytes");
  const partial = await app.request("/media/demo.mp4", { headers: { range: "bytes=0-9" } });
  const slice = await partial.text();
  check("Range 字节分段 206 返回准确切片与 Content-Range",
    partial.status === 206 && partial.headers.get("content-range") === `bytes 0-9/${total}`
    && slice === "0123456789" && slice.length === 10, `${partial.status} ${slice}`);
  const oob = await app.request("/media/demo.mp4", { headers: { range: "bytes=9999-10000" } });
  check("越界 Range 返回 416 与字节总数",
    oob.status === 416 && oob.headers.get("content-range") === `bytes */${total}`, String(oob.status));
}

// ---------- 6. 单端口界面托管 ----------
async function staticChecks(): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), "atoms-static-"));
  const dist = path.join(root, "dist");
  try {
    await mkdir(path.join(dist, "assets"), { recursive: true });
    await mkdir(path.join(dist, "media"), { recursive: true });
    const mp4Body = Buffer.from("0123456789abcdefghij");
    await writeFile(path.join(dist, "index.html"), "<!doctype html><title>界面入口</title>");
    await writeFile(path.join(dist, "assets", "app-abc123.js"), "console.log(1)");
    await writeFile(path.join(dist, "media", "demo.mp4"), mp4Body);
    await writeFile(path.join(root, "secret.txt"), "outside-dist");
    const app = new Hono();
    app.get("/api/ping", (c) => c.json({ ok: true }));
    app.use("*", staticWeb(dist));
    app.all("*", (c) => c.json({ fallthrough: true }, 404));

    const home = await app.request("/");
    check("根路径回界面入口", home.status === 200 && (await home.text()).includes("界面入口")
      && (home.headers.get("content-type") ?? "").startsWith("text/html"));
    check("入口页不长缓存", home.headers.get("cache-control") === "no-cache");
    const deep = await app.request("/projects/a1b2c3d4");
    check("前端路由路径回界面入口 (刷新不 404)", deep.status === 200 && (await deep.text()).includes("界面入口"));
    const asset = await app.request("/assets/app-abc123.js");
    check("带哈希的构建产物按类型返回且长缓存",
      asset.status === 200 && (asset.headers.get("content-type") ?? "").startsWith("text/javascript")
      && (asset.headers.get("cache-control") ?? "").includes("immutable"));
    const head = await app.request("/assets/app-abc123.js", { method: "HEAD" });
    check("HEAD 不带响应体", head.status === 200 && (await head.text()) === "");
    await checkStaticMediaRange(app, mp4Body.length);
    check("不存在的资源文件 404, 不拿入口页顶替", (await app.request("/assets/missing.js")).status === 404);
    check("平台接口不被界面兜底截走", ((await (await app.request("/api/ping")).json()) as { ok: boolean }).ok === true);
    check("未命中的接口路径仍是接口形态 404", (await app.request("/api/nope")).status === 404
      && (await app.request("/p/whatever/x")).status === 404 && (await app.request("/internal/x")).status === 404);
    check("写请求不走界面托管", (await app.request("/", { method: "POST" })).status === 404);
    const escaped = await app.request("/..%2Fsecret.txt");
    check("编码的上级目录穿越取不到 dist 之外的文件", !(await escaped.text()).includes("outside-dist"));
    const escaped2 = await app.request("/assets/..%2F..%2Fsecret.txt");
    check("多级穿越同样被封闭", !(await escaped2.text()).includes("outside-dist"));

    let named = "";
    try {
      loadSettings({
        DATABASE_URL: "postgres://x@127.0.0.1:1/x", MASTER_KEY: KEY.toString("base64"),
        WEB_DIST_DIR: path.join(root, "no-such-dist"),
      });
    } catch (e) {
      named = (e as Error).message;
    }
    check("界面目录没有入口页时启动期点名拒绝", named.includes("WEB_DIST_DIR"), named);
    const ok = loadSettings({
      DATABASE_URL: "postgres://x@127.0.0.1:1/x", MASTER_KEY: KEY.toString("base64"), WEB_DIST_DIR: dist,
    });
    check("界面目录有效时进入配置, 未设置时为 null",
      ok.server.webDistDir === path.resolve(dist)
      && loadSettings({ DATABASE_URL: "postgres://x@127.0.0.1:1/x", MASTER_KEY: KEY.toString("base64") }).server.webDistDir === null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
await staticChecks();

// ---------- 7. 多源 PUBLIC_ORIGIN 与 x-forwarded-proto 校验 ----------
async function originChecks(): Promise<void> {
  const mkApp = (publicOrigin?: string) => {
    const settings = loadSettings({
      DATABASE_URL: "postgres://x@127.0.0.1:1/x",
      MASTER_KEY: KEY.toString("base64"),
      ...(publicOrigin ? { PUBLIC_ORIGIN: publicOrigin } : {}),
    });
    const deps = {
      settings,
      auth: {
        guest: async () => ({ user: { id: "u1", isGuest: true }, cookieToken: "tok", csrfToken: "csrf" }),
      },
    } as unknown as AppDeps;
    return createApp(deps);
  };
  const multi = mkApp("https://a.example.com,http://106.55.197.201");
  const r1 = await multi.request("http://127.0.0.1:8080/api/auth/guest", {
    method: "POST", headers: { origin: "https://a.example.com" },
  });
  const r2 = await multi.request("http://127.0.0.1:8080/api/auth/guest", {
    method: "POST", headers: { origin: "http://106.55.197.201" },
  });
  const r3 = await multi.request("http://127.0.0.1:8080/api/auth/guest", {
    method: "POST", headers: { origin: "https://evil.example.com" },
  });
  check("逗号分隔 PUBLIC_ORIGIN 接受首个 HTTPS 源", r1.status === 201, String(r1.status));
  check("逗号分隔 PUBLIC_ORIGIN 接受次个 HTTP IP 源", r2.status === 201, String(r2.status));
  check("逗号分隔 PUBLIC_ORIGIN 拒绝未授权 Origin (403)", r3.status === 403, String(r3.status));

  const fwd = mkApp();
  const f1 = await fwd.request("http://demo.local/api/auth/guest", {
    method: "POST", headers: { origin: "https://demo.local", "x-forwarded-proto": "https" },
  });
  const f2 = await fwd.request("http://demo.local/api/auth/guest", {
    method: "POST", headers: { origin: "https://evil.example.com", "x-forwarded-proto": "https" },
  });
  check("未设 PUBLIC_ORIGIN 时认可 x-forwarded-proto 对应的 HTTPS Origin", f1.status === 201, String(f1.status));
  check("未设 PUBLIC_ORIGIN 时仍拒绝跨主机 Origin (403)", f2.status === 403, String(f2.status));
}
await originChecks();
console.log(failures === 0 ? "\nPREVIEW UNIT ALL GREEN" : `\n${failures} FAILURES`);
// 不调 process.exit: Windows 上在连接句柄收尾中途强退会触发 libuv 断言 (退出码被污染)。
// 上游已关闭, 事件循环自然排空后按 exitCode 退出。
process.exitCode = failures === 0 ? 0 : 1;
