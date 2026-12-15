import { open, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Context, MiddlewareHandler } from "hono";
import { PREVIEW_PREFIX } from "../lib/preview-url.js";

/**
 * 前端构建产物托管 (单端口形态): 设了 WEB_DIST_DIR 时, 平台进程在同一端口
 * 上同时提供界面与 API — 部署只需暴露一个端口, 浏览器与 API 天然同源
 * (无需另起静态服务与反代, 也不必为 Origin 校验配 PUBLIC_ORIGIN)。
 * 未设置时本中间件不挂载, 开发模式照旧由 vite 提供界面。
 *
 * 只接 GET/HEAD 且只在前面的路由都未命中时兜底: 有扩展名的路径按文件
 * 取, 取不到 404; 无扩展名的路径回 index.html (单页应用入口)。
 */
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".mp4": "video/mp4",
  ".vtt": "text/vtt; charset=utf-8",
};

/** 平台自有路径前缀: 这些路径未命中时应得到 API 形态的 404, 不回界面。 */
const RESERVED = ["/api/", "/internal/", `${PREVIEW_PREFIX}/`, "/healthz", "/readyz"];

interface ByteRange {
  start: number;
  end: number;
}

/** 解析单个 HTTP Range 头 (bytes=<start>-<end> / <start>- / -<suffix>); 非法或越界返回 null。 */
function parseByteRange(header: string, size: number): ByteRange | null {
  if (size <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return null;
  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd === "" ? size - 1 : Math.min(Number(rawEnd), size - 1);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
  if (start < 0 || start >= size || start > end) return null;
  return { start, end };
}

/** 按字节区间精准读取切片, 避免大视频整文件加载进内存。 */
async function readRangeSlice(target: string, start: number, end: number): Promise<Uint8Array<ArrayBuffer>> {
  const length = end - start + 1;
  const handle = await open(target, "r");
  try {
    const buf = new Uint8Array(new ArrayBuffer(length));
    const { bytesRead } = await handle.read(buf, 0, length, start);
    return bytesRead === length ? buf : buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function respondWithRange(
  c: Context,
  target: string,
  size: number,
  rangeHeader: string,
  baseHeaders: Record<string, string>,
): Promise<Response> {
  const range = parseByteRange(rangeHeader, size);
  if (!range) {
    return c.body(null, 416, { ...baseHeaders, "content-range": `bytes */${size}` });
  }
  const length = range.end - range.start + 1;
  const headers: Record<string, string> = {
    ...baseHeaders,
    "content-range": `bytes ${range.start}-${range.end}/${size}`,
    "content-length": String(length),
  };
  if (c.req.method === "HEAD") return c.body(null, 206, headers);
  return c.body(await readRangeSlice(target, range.start, range.end), 206, headers);
}

export function staticWeb(distDir: string): MiddlewareHandler {
  const root = path.resolve(distDir);
  return async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
    const pathname = new URL(c.req.url).pathname;
    if (RESERVED.some((p) => pathname === p || pathname.startsWith(p))) return next();
    let rel: string;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return next();
    }
    const ext = path.extname(rel).toLowerCase();
    const target = ext ? path.resolve(root, `.${rel}`) : path.join(root, "index.html");
    // 路径封闭: 解析后必须仍在 dist 根内 (挡 ../ 穿越)。
    if (target !== root && !target.startsWith(root + path.sep)) return next();
    const info = await stat(target).catch(() => null);
    if (!info?.isFile()) return next();
    const type = TYPES[path.extname(target).toLowerCase()] ?? "application/octet-stream";
    const headers: Record<string, string> = {
      "content-type": type,
      "accept-ranges": "bytes",
      "x-content-type-options": "nosniff",
      // 构建产物文件名带内容哈希 (vite assets/), 可长缓存; 入口页每次取新。
      "cache-control": pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    };
    const rangeHeader = c.req.header("range");
    if (rangeHeader) return respondWithRange(c, target, info.size, rangeHeader, headers);
    headers["content-length"] = String(info.size);
    if (c.req.method === "HEAD") return c.body(null, 200, headers);
    return c.body(await readFile(target), 200, headers);
  };
}
