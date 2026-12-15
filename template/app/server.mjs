// 生成应用模板运行时 (简单核子进程形态): 零依赖 node:http 服务。
// 职责: 托管应用单页 (web/index.html) + 把 /api/items CRUD 代理到平台内部
// 数据 API (数据落项目专属 PG schema, 由平台托管访问)。
// 与生产形态 (Docker 沙箱直连项目库) 的差异登记在 docs/STATUS.md 与定案路线图:
// 本批为子进程隔离形态, 数据访问经平台内部 API; Docker 形态在 P2 按 v3 第八章落地。
//
// B3 沙箱常驻池: 进程可由池以未绑定态预启, 经 /__bind (须带进程级
// POOL_SECRET) 绑定到项目后才服务该项目; /__unbind 解绑回空白态。
// 运行时不缓存任何应用数据 (数据全经平台 API 按 token 隔离, 页面文件
// 逐请求现读 APP_DIR), 故解绑即无状态残留, 跨项目复用不串扰。
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const PORT = Number(process.env.APP_PORT ?? 0);
const POOL_SECRET = process.env.SANDBOX_POOL_SECRET ?? "";
let APP_DIR = process.env.APP_DIR ?? process.cwd();
let PROJECT_ID = process.env.PROJECT_ID ?? "";
let APP_TOKEN = process.env.APP_TOKEN ?? "";
let PLATFORM = process.env.PLATFORM_INTERNAL_URL ?? "";

const MAX_BODY_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 15_000;

function isSafeIdPart(idPart) {
  if (idPart === "") return true;
  if (!idPart.startsWith("/")) return false;
  const seg = idPart.slice(1);
  if (seg.includes("/") || seg.includes("\\") || seg.includes("..")) return false;
  try {
    const decoded = decodeURIComponent(seg);
    if (decoded.includes("/") || decoded.includes("\\") || decoded.includes("..")) return false;
  } catch {
    return false;
  }
  return true;
}

async function readBoundedBody(req) {
  const chunks = [];
  let total = 0;
  for await (const ch of req) {
    total += ch.length;
    if (total > MAX_BODY_BYTES) return { tooLarge: true, body: undefined };
    chunks.push(ch);
  }
  const body = chunks.length ? Buffer.concat(chunks).toString("utf8") : undefined;
  return { tooLarge: false, body };
}

async function proxy(req, res, idPart, search) {
  if (!isSafeIdPart(idPart)) {
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "VALIDATION_FAILED", message: "非法的记录路径" } }));
    return;
  }
  const { tooLarge, body } = await readBoundedBody(req);
  if (tooLarge) {
    res.writeHead(413, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "PAYLOAD_TOO_LARGE", message: "请求体超过 1MB 上限" } }));
    return;
  }
  try {
    const upstream = await fetch(`${PLATFORM}/internal/apps/${PROJECT_ID}/data${idPart}${search}`, {
      method: req.method,
      headers: { "content-type": "application/json", "x-app-token": APP_TOKEN },
      body: body === "" ? undefined : body,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, { "content-type": "application/json" });
    res.end(text);
  } catch (e) {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "UPSTREAM_UNAVAILABLE", message: String(e) } }));
  }
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    // projectId 回带 (审查 F3-4): 平台据此校验应答者身份, 防端口被无关
    // 进程占用时把其 200 误判为本沙箱就绪。
    res.end(JSON.stringify({ status: "ok", bound: PROJECT_ID !== "", projectId: PROJECT_ID }));
    return;
  }
  if (url.pathname === "/__bind" || url.pathname === "/__unbind") {
    // 池控制面: 无进程级 secret 一律拒绝 (fail-closed); 非池进程
    // (POOL_SECRET 为空) 永不接受绑定变更。
    if (req.method !== "POST" || POOL_SECRET === "" || req.headers["x-pool-secret"] !== POOL_SECRET) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "POOL_CONTROL_FORBIDDEN" } }));
      return;
    }
    if (url.pathname === "/__unbind") {
      PROJECT_ID = "";
      APP_TOKEN = "";
      PLATFORM = "";
      APP_DIR = process.cwd();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "unbound" }));
      return;
    }
    try {
      const body = JSON.parse(await readBody(req));
      PROJECT_ID = String(body.projectId ?? "");
      APP_TOKEN = String(body.appToken ?? "");
      PLATFORM = String(body.platformInternalUrl ?? "");
      APP_DIR = String(body.appDir ?? process.cwd());
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "bound", projectId: PROJECT_ID }));
    } catch {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "BAD_BIND_BODY" } }));
    }
    return;
  }
  if (url.pathname === "/api/items" || url.pathname.startsWith("/api/items/")) {
    if (PROJECT_ID === "") {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "RUNTIME_UNBOUND", message: "runtime not bound to a project" } }));
      return;
    }
    const idPart = url.pathname.slice("/api/items".length);
    await proxy(req, res, idPart, url.search);
    return;
  }
  if (url.pathname === "/" && req.method === "GET") {
    try {
      const html = await readFile(path.join(APP_DIR, "web", "index.html"), "utf8");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("app page not generated yet");
    }
    return;
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`app-runtime listening on 127.0.0.1:${PORT} project=${PROJECT_ID}`);
});

// 孤儿自清: 平台进程退出后本进程已无意义, 自行退出防端口与进程泄漏
// (池进程与冷启进程同适用)。两种系统两种表现都要认: POSIX 下孤儿被
// init 收养, ppid 会变; Windows 不改挂父进程, ppid 永远是启动时的值,
// 只能探测那个进程是否还在 (信号 0 只探测不投递; EPERM = 在但无权)。
const bootPpid = process.ppid;
function parentGone() {
  if (process.ppid !== bootPpid) return true;
  try {
    process.kill(bootPpid, 0);
    return false;
  } catch (e) {
    return e?.code !== "EPERM";
  }
}
setInterval(() => {
  if (parentGone()) process.exit(0);
}, 1000).unref();
