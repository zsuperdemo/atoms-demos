import { createCipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function sha256(data: string | Buffer): Buffer {
  return createHash("sha256").update(data).digest();
}

/** 生成 URL-safe 随机令牌 (会话 / CSRF 共用)。 */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function hashEquals(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** AES-256-GCM 加密 (项目数据库密码落库用), 输出 iv|tag|ciphertext 拼接。 */
export function encryptSecret(key: Buffer, plaintext: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function randomHex(bytes: number): string {
  return randomBytes(bytes).toString("hex");
}

/** HMAC-SHA256 (Buffer 密钥), 供 CSRF 令牌派生。 */
export function hmacSha256(key: Buffer, data: Buffer): Buffer {
  return createHmac("sha256", key).update(data).digest();
}
