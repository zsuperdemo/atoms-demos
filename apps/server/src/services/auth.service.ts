import type { MeDTO, UserDTO } from "@atoms/shared";
import type { Settings } from "../config/settings.js";
import type { UsersRepo } from "../db/repositories/users.repo.js";
import { toUserDTO, type UserRow } from "../db/repositories/users.repo.js";
import type { SessionsRepo } from "../db/repositories/sessions.repo.js";
import type { ProjectsRepo } from "../db/repositories/projects.repo.js";
import { hashEquals, hmacSha256, randomToken, sha256 } from "../lib/crypto.js";

export interface SessionContext {
  sessionIdHash: Buffer;
  csrfHash: Buffer;
  user: UserRow;
}

export interface IssuedSession {
  cookieToken: string;
  csrfToken: string;
  user: UserDTO;
}

export class AuthService {
  constructor(
    private readonly users: UsersRepo,
    private readonly sessions: SessionsRepo,
    private readonly projects: ProjectsRepo,
    private readonly settings: Settings,
  ) {}

  private async issueSession(
    user: UserRow,
    meta: { ip: string | null; userAgent: string | null },
  ): Promise<IssuedSession> {
    const cookieToken = randomToken(32);
    const csrfToken = this.csrfTokenFor(sha256(cookieToken));
    const expiresAt = new Date(Date.now() + this.settings.server.sessionTtlDays * 86400_000);
    await this.sessions.create({
      idHash: sha256(cookieToken),
      csrfHash: sha256(csrfToken),
      userId: user.id,
      expiresAt,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { cookieToken, csrfToken, user: toUserDTO(user) };
  }

  async guest(meta: { ip: string | null; userAgent: string | null }): Promise<IssuedSession> {
    const expires = new Date(Date.now() + this.settings.auth.guestTtlDays * 86400_000);
    const user = await this.users.create({
      email: null,
      name: "访客",
      role: "guest",
      guestExpiresAt: expires,
    });
    return this.issueSession(user, meta);
  }

  async resolveSession(cookieToken: string): Promise<SessionContext | null> {
    const idHash = sha256(cookieToken);
    const row = await this.sessions.findByIdHash(idHash);
    if (!row) return null;
    const user = await this.users.findById(row.user_id);
    if (!user) return null;
    if (user.role === "guest" && user.guest_expires_at && user.guest_expires_at < new Date()) {
      return null;
    }
    return { sessionIdHash: idHash, csrfHash: row.csrf_hash, user };
  }

  /** CSRF 令牌由 HMAC(MASTER_KEY, sessionIdHash) 派生: 服务端可重算原文, 库里只存哈希。 */
  csrfTokenFor(sessionIdHash: Buffer): string {
    return hmacSha256(this.settings.storage.masterKey, sessionIdHash).toString("base64url");
  }

  verifyCsrf(ctx: SessionContext, presented: string | null): boolean {
    if (!presented) return false;
    // 单点真源 (审查 F6-11): 期望令牌一律按当前主密钥现派生比对 —
    // 旧实现与签发时落库的 csrf_hash 比对, 主密钥轮换后 me() 按新密钥
    // 下发的令牌永远对不上旧哈希, 存量会话的全部写请求被 403。
    // 落库的 csrf_hash 只作签发留痕, 不再作校验真源。
    const expected = this.csrfTokenFor(ctx.sessionIdHash);
    return hashEquals(Buffer.from(presented), Buffer.from(expected));
  }

  async logout(ctx: SessionContext): Promise<void> {
    await this.sessions.deleteByIdHash(ctx.sessionIdHash);
  }

  async me(ctx: SessionContext): Promise<MeDTO> {
    const [activeRuns, usedCny] = await Promise.all([
      this.projects.countActiveRuns(ctx.user.id),
      this.projects.sumCostToday(ctx.user.id),
    ]);
    const demoMode = this.settings.llm.provider === "fake";
    return {
      user: toUserDTO(ctx.user),
      csrfToken: this.csrfTokenFor(ctx.sessionIdHash),
      quota: {
        dailyBudgetCny: Number(ctx.user.daily_budget_cny),
        usedCny,
        activeRuns,
      },
      platform: {
        demoMode,
        engineLabel: demoMode ? "内置示例生成器" : this.settings.llm.model,
      },
    };
  }
}
