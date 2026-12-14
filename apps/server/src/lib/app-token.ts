import { createHmac, timingSafeEqual } from "node:crypto";

/** 项目应用令牌: 由平台主密钥对项目 id 做 HMAC 派生, 不落库、不进日志。 */
export function appTokenFor(masterKey: Buffer, projectId: string): string {
  return createHmac("sha256", masterKey).update(`app:${projectId}`).digest("hex");
}

export function verifyAppToken(masterKey: Buffer, projectId: string, presented: string | null): boolean {
  if (!presented) return false;
  const expected = Buffer.from(appTokenFor(masterKey, projectId), "utf8");
  const got = Buffer.from(presented, "utf8");
  return expected.length === got.length && timingSafeEqual(expected, got);
}
