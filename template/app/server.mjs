// 生成应用模板运行时 (简单核子进程形态): 零依赖 node:http 服务。
// 职责: 托管应用单页 (web/index.html) + 把 /api/items CRUD 代理到平台内部
// 数据 API (数据落项目专属 PG schema, 由平台托管访问)。
// 与生产形态 (Docker 沙箱直连项目库) 的差异登记在 docs/STATUS.md 与定案路线图:
// 本批为子进程隔离形态, 数据访问经平台内部 API; Docker 形态在 P2 按 v3 第八章落地。
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const PORT = Number(process.env.APP_PORT ?? 0);
const APP_DIR = process.env.APP_DIR ?? process.cwd();
const PROJECT_ID = process.env.PROJECT_ID ?? "";
const APP_TOKEN = process.env.APP_TOKEN ?? "";
const PLATFORM = process.env.PLATFORM_INTERNAL_URL ?? "";

async function proxy(req, res, idPart) {
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  const body = chunks.length ? Buffer.concat(chunks).toString("utf8") : undefined;
  try {
    const upstream = await fetch(`${PLATFORM}/internal/apps/${PROJECT_ID}/data${idPart}`, {
      method: req.method,
      headers: { "content-type": "application/json", "x-app-token": APP_TOKEN },
      body: body === "" ? undefined : body,
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, { "content-type": "application/json" });
    res.end(text);
  } catch (e) {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "UPSTREAM_UNAVAILABLE", message: String(e) } }));
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }
  if (url.pathname === "/api/items" || url.pathname.startsWith("/api/items/")) {
    const idPart = url.pathname.slice("/api/items".length);
    await proxy(req, res, idPart);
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
