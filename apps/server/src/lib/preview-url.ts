import { hashEquals, hmacSha256 } from "./crypto.js";

/**
 * 预览/发布面的公开地址单点。
 *
 * 生成应用的沙箱进程只监听平台本机回环 (127.0.0.1:<端口>), 那个地址只有
 * 平台进程自己够得着 — 浏览器一旦不在平台同机 (compose / 远程主机 /
 * HTTPS 域名), 直连回环的预览 iframe 与发布链接全部打不开。故对浏览器
 * 一律给平台同源的相对路径 /p/<slug>/, 由平台反代到沙箱 (http/preview.ts);
 * 回环直连地址只作平台内部面 (QA 探针取证、反代上游)。
 *
 * 相对路径而非绝对 URL: 同一条记录在 vite 开发代理 (:5173)、单端口形态
 * (:8080)、反向代理后的域名下都成立, 不依赖 PUBLIC_ORIGIN 配置。
 *
 * slug = <projectId>-<访问键>。应用页落在不透明源 (见 http/preview.ts),
 * 带不了会话 cookie, 访问凭据只能在地址里; 而项目 id 只有 8 位 hex
 * (32 bit), 单凭它可被枚举。访问键由平台主密钥对项目 id 做 HMAC 派生
 * (取 64 bit), 不落库、可由 id 无状态复算, 与应用令牌同一派生口径
 * (域分隔前缀不同, 两者互不可推)。
 */
export const PREVIEW_PREFIX = "/p";

const SLUG_RE = /^([0-9a-f]{8})-([0-9a-f]{16})$/;

function previewKeyFor(masterKey: Buffer, projectId: string): string {
  return hmacSha256(masterKey, Buffer.from(`preview:${projectId}`, "utf8")).toString("hex").slice(0, 16);
}

export function previewSlugFor(masterKey: Buffer, projectId: string): string {
  return `${projectId}-${previewKeyFor(masterKey, projectId)}`;
}

/** 项目预览/发布面的公开路径 (带尾斜杠: 应用页内相对地址以此为基)。 */
export function previewPathFor(masterKey: Buffer, projectId: string): string {
  return `${PREVIEW_PREFIX}/${previewSlugFor(masterKey, projectId)}/`;
}

/** 反代入口校验: 形状不符或访问键不对一律返回 null (调用方按不存在处置,
 * 不区分「id 不存在」与「键不对」, 不给枚举者信号)。 */
export function projectIdFromSlug(masterKey: Buffer, slug: string): string | null {
  const m = SLUG_RE.exec(slug);
  if (!m) return null;
  const projectId = m[1]!;
  const expected = Buffer.from(previewKeyFor(masterKey, projectId), "utf8");
  return hashEquals(expected, Buffer.from(m[2]!, "utf8")) ? projectId : null;
}
