import { hashEquals, hmacSha256 } from "./crypto.js";

/** 项目应用令牌: 由平台主密钥对项目 id 做 HMAC 派生, 不落库、不进日志。
 *  HMAC 与常量时间比较的实现真源在 lib/crypto (arch.fitness R9 钉住),
 *  本模块只封装令牌的派生语义与校验。 */
export function appTokenFor(masterKey: Buffer, projectId: string): string {
  return hmacSha256(masterKey, Buffer.from(`app:${projectId}`, "utf8")).toString("hex");
}

export function verifyAppToken(masterKey: Buffer, projectId: string, presented: string | null): boolean {
  if (!presented) return false;
  const expected = Buffer.from(appTokenFor(masterKey, projectId), "utf8");
  const got = Buffer.from(presented, "utf8");
  return hashEquals(expected, got);
}
