import { Hono } from "hono";
import { PREVIEW_PREFIX, projectIdFromSlug } from "../lib/preview-url.js";
import type { PreviewService, UpstreamState } from "../services/preview.service.js";

/**
 * 预览/发布面反代: 浏览器经平台同源路径 /p/<slug>/... 访问生成应用,
 * 平台转发到该项目沙箱的本机回环端口 (口径见 lib/preview-url.ts)。
 *
 * 同源带来的隔离问题在响应头上解决, 不靠嵌入方自觉:
 * - 生成应用是模型产出的页面, 与平台页同源时其脚本可带着用户会话调平台
 *   API。所有反代响应一律加 `Content-Security-Policy: sandbox ...`
 *   (不含 allow-same-origin): 文档无论在 iframe 里还是被单独打开, 都落在
 *   不透明源 — 读不到平台 cookie / 存储, 对平台 API 的请求是跨源请求
 *   (平台 API 不发 CORS 头, 写操作另有 Origin 与 CSRF 双检)。
 * - 不透明源下应用调自己的接口也成了跨源请求, 故反代面自答 CORS
 *   (允许任意源、不带凭据)。访问凭据是地址里的 slug (项目 id + 主密钥
 *   派生的访问键, 与「拿到链接即可使用」的发布语义一致), 不是 cookie。
 * - 平台会话 cookie 不转发给沙箱, 沙箱的 set-cookie 不回传浏览器。
 *
 * 生成页以站点根路径调接口 (fetch("/api/items")), 挂到 /p/<slug>/ 下会打到
 * 平台自己的 /api。反代在 HTML 头部注入一段桥接脚本, 把根相对地址改写到
 * 本项目前缀下 — 不要求模型改写法, 既有项目也无需重新生成。
 */

const APP_CSP = "sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads";
const MAX_BODY_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 15_000;

/** 桥接脚本源码: base 为 "/p/<slug>" (slug 已过形状与访问键校验, 只含
 * hex 与连字符; 仍经 JSON.stringify 内嵌, 不拼接裸串)。 */
export function previewBridgeSource(base: string): string {
  return `(function(){var B=${JSON.stringify(base)};` +
    `function inside(p){return p===B||p.indexOf(B+"/")===0}` +
    `function fix(u){if(typeof u!=="string")return u;` +
    `if(u.charAt(0)==="/"&&u.charAt(1)!=="/")return inside(u.split(/[?#]/)[0])?u:B+u;` +
    `if(/^https?:/i.test(u)){try{var p=new URL(u);if(p.host===location.host&&!inside(p.pathname))return B+p.pathname+p.search+p.hash}catch(e){}}` +
    `return u}` +
    `var f=window.fetch;if(f){window.fetch=function(i,o){` +
    `if(typeof i==="string")i=fix(i);` +
    `else if(typeof URL!=="undefined"&&i instanceof URL)i=fix(i.href);` +
    `else if(i&&typeof i.url==="string"){var n=fix(i.url);if(n!==i.url)i=new Request(n,i)}` +
    `return f.call(this,i,o)}}` +
    `var X=window.XMLHttpRequest;if(X){var op=X.prototype.open;X.prototype.open=function(){` +
    `arguments[1]=fix(arguments[1]);return op.apply(this,arguments)}}` +
    `var N=typeof navigator!=="undefined"?navigator:null;if(N&&typeof N.sendBeacon==="function"){` +
    `var sb=N.sendBeacon;N.sendBeacon=function(u,d){return sb.call(this,fix(u),d)}}` +
    `})();`;
}

/** 在 HTML 头部注入桥接脚本: 须先于页面自身脚本执行, 故紧随 <head> 开标签;
 * 无 <head> 时退到 doctype / <html> 之后, 再无则置于文首。 */
export function injectPreviewBridge(html: string, base: string): string {
  const tag = `<script>${previewBridgeSource(base)}</script>`;
  for (const re of [/<head(?:\s[^>]*)?>/i, /<html(?:\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const m = re.exec(html);
    if (m) {
      const at = m.index + m[0].length;
      return html.slice(0, at) + tag + html.slice(at);
    }
  }
  return tag + html;
}

function baseHeaders(): Headers {
  return new Headers({
    "content-security-policy": APP_CSP,
    "access-control-allow-origin": "*",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
  });
}

function notice(status: number, title: string, hint: string): Response {
  const headers = baseHeaders();
  headers.set("content-type", "text/html; charset=utf-8");
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;` +
    `font:16px/1.6 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#f7f4ee;color:#1f2a2a}` +
    `main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0;color:#5b6767}` +
    `</style></head><body><main><h1>${title}</h1><p>${hint}</p></main></body></html>`;
  return new Response(html, { status, headers });
}

function unavailable(state: Exclude<UpstreamState, { kind: "ready" }>): Response {
  if (state.kind === "absent") return notice(404, "这个应用还不存在", "地址可能不对, 或者应用还没有做好。");
  return state.reason === "building"
    ? notice(503, "应用正在更新", "新的一版正在搭建, 稍等片刻再刷新。")
    : notice(503, "应用暂时打不开", "稍后刷新再试一次。");
}

function rewriteLocation(location: string, base: string): string {
  if (location.startsWith("/") && !location.startsWith("//")) {
    const pathPart = location.split(/[?#]/)[0] ?? "";
    if (pathPart === base || pathPart.startsWith(`${base}/`)) return location;
    return `${base}${location}`;
  }
  return location;
}

async function readProxyBody(
  method: string,
  req: { header: (name: string) => string | undefined; arrayBuffer: () => Promise<ArrayBuffer> },
): Promise<{ body?: ArrayBuffer; tooLarge?: boolean }> {
  if (method === "GET" || method === "HEAD") return {};
  const declared = Number(req.header("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { tooLarge: true };
  const body = await req.arrayBuffer();
  if (body.byteLength > MAX_BODY_BYTES) return { tooLarge: true };
  return { body };
}

async function fetchUpstreamWithWake(
  preview: PreviewService,
  id: string,
  method: string,
  send: (port: number) => Promise<Response>,
): Promise<{ ok: true; upstream: Response } | { ok: false; response: Response }> {
  let state = await preview.resolve(id);
  if (state.kind !== "ready") return { ok: false, response: unavailable(state) };
  try {
    return { ok: true, upstream: await send(state.port) };
  } catch (e) {
    const code = (e as { cause?: { code?: string } }).cause?.code;
    const neverArrived = code === "ECONNREFUSED";
    const safeToRepeat = code === "ECONNRESET" && (method === "GET" || method === "HEAD");
    if (!neverArrived && !safeToRepeat) {
      return { ok: false, response: notice(504, "应用没有及时回应", "稍后刷新再试一次。") };
    }
    state = await preview.wake(id);
    if (state.kind !== "ready") return { ok: false, response: unavailable(state) };
    try {
      return { ok: true, upstream: await send(state.port) };
    } catch {
      return { ok: false, response: unavailable({ kind: "unavailable", reason: "wake-failed" }) };
    }
  }
}

export function previewRoutes(preview: PreviewService, masterKey: Buffer) {
  const r = new Hono();

  r.all("/:slug", (c) => {
    const slug = c.req.param("slug");
    if (!projectIdFromSlug(masterKey, slug)) return unavailable({ kind: "absent" });
    return c.redirect(`${PREVIEW_PREFIX}/${slug}/`, 308);
  });

  r.all("/:slug/*", async (c) => {
    const slug = c.req.param("slug");
    const id = projectIdFromSlug(masterKey, slug);
    if (!id) return unavailable({ kind: "absent" });
    const method = c.req.method;
    if (method === "OPTIONS") {
      const headers = baseHeaders();
      headers.set("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      headers.set("access-control-allow-headers", c.req.header("access-control-request-headers") ?? "content-type");
      headers.set("access-control-max-age", "600");
      return new Response(null, { status: 204, headers });
    }

    const base = `${PREVIEW_PREFIX}/${slug}`;
    const url = new URL(c.req.url);
    const rest = url.pathname.slice(base.length) || "/";
    const parsedBody = await readProxyBody(method, c.req);
    if (parsedBody.tooLarge) return notice(413, "内容太大了", "一次提交的内容超过了上限。");

    const forward = new Headers();
    for (const name of ["content-type", "accept"]) {
      const v = c.req.header(name);
      if (v) forward.set(name, v);
    }
    const send = (port: number): Promise<Response> =>
      fetch(`http://127.0.0.1:${port}${rest}${url.search}`, {
        method, headers: forward, body: parsedBody.body, redirect: "manual",
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });

    const fetched = await fetchUpstreamWithWake(preview, id, method, send);
    if (!fetched.ok) return fetched.response;
    const { upstream } = fetched;

    const headers = baseHeaders();
    const ctype = upstream.headers.get("content-type");
    if (ctype) headers.set("content-type", ctype);
    const loc = upstream.headers.get("location");
    if (loc) headers.set("location", rewriteLocation(loc, base));
    if (method === "HEAD" || upstream.status === 204 || upstream.status === 304) {
      return new Response(null, { status: upstream.status, headers });
    }
    if (ctype?.toLowerCase().includes("text/html")) {
      return new Response(injectPreviewBridge(await upstream.text(), base), { status: upstream.status, headers });
    }
    return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers });
  });

  return r;
}
