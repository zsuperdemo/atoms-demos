import { AppError, type MeDTO, type UserDTO } from "@atoms/shared";
import type { Settings } from "../config/settings.js";
import type { UsersRepo } from "../db/repositories/users.repo.js";
import { toUserDTO, type UserRow } from "../db/repositories/users.repo.js";
import type { SessionsRepo } from "../db/repositories/sessions.repo.js";
import type { ProjectsRepo } from "../db/repositories/projects.repo.js";
import { hashEquals, hmacSha256, randomToken, sha256 } from "../lib/crypto.js";
import type { PasswordHasher } from "../lib/password.js";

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
    private readonly hasher: PasswordHasher,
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

  async register(
    input: { email: string; password: string; name: string },
    meta: { ip: string | null; userAgent: string | null },
  ): Promise<IssuedSession> {
    const existing = await this.users.findByEmail(input.email);
    if (existing) throw new AppError("EMAIL_TAKEN", "该邮箱已注册");
    const passwordHash = await this.hasher.hash(input.password);
    const user = await this.users.create({
      email: input.email,
      passwordHash,
      name: input.name,
      role: "user",
    });
    return this.issueSession(user, meta);
  }

  async login(
    input: { email: string; password: string },
    meta: { ip: string | null; userAgent: string | null },
  ): Promise<IssuedSession> {
    const user = await this.users.findByEmail(input.email);
    if (!user || !user.password_hash) {
      throw new AppError("INVALID_CREDENTIALS", "邮箱或密码不正确");
    }
    const valid = await this.hasher.verify(user.password_hash, input.password);
    if (!valid) throw new AppError("INVALID_CREDENTIALS", "邮箱或密码不正确");
    return this.issueSession(user, meta);
  }

  async guest(meta: { ip: string | null; userAgent: string | null }): Promise<IssuedSession> {
    const expires = new Date(Date.now() + this.settings.auth.guestTtlDays * 86400_000);
    const user = await this.users.create({
      email: null,
      passwordHash: null,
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
    return hashEquals(sha256(presented), ctx.csrfHash);
  }

  async logout(ctx: SessionContext): Promise<void> {
    await this.sessions.deleteByIdHash(ctx.sessionIdHash);
  }

  async me(ctx: SessionContext): Promise<MeDTO> {
    const [activeRuns, usedCny] = await Promise.all([
      this.projects.countActiveRuns(ctx.user.id),
      this.projects.sumCostToday(ctx.user.id),
    ]);
    return {
      user: toUserDTO(ctx.user),
      csrfToken: this.csrfTokenFor(ctx.sessionIdHash),
      quota: {
        dailyBudgetCny: Number(ctx.user.daily_budget_cny),
        usedCny,
        activeRuns,
      },
    };
  }
}
