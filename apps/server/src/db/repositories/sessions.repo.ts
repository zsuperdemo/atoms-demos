import type { Db } from "../pool.js";

export interface SessionRow {
  id_hash: Buffer;
  csrf_hash: Buffer;
  user_id: string;
  expires_at: Date;
  created_at: Date;
}

export class SessionsRepo {
  constructor(private readonly db: Db) {}

  async create(input: {
    idHash: Buffer;
    csrfHash: Buffer;
    userId: string;
    expiresAt: Date;
    ip: string | null;
    userAgent: string | null;
  }): Promise<void> {
    await this.db.query(
      `insert into sessions (id_hash, csrf_hash, user_id, expires_at, ip, user_agent)
       values ($1, $2, $3, $4, $5, $6)`,
      [input.idHash, input.csrfHash, input.userId, input.expiresAt, input.ip, input.userAgent],
    );
  }

  async findByIdHash(idHash: Buffer): Promise<SessionRow | null> {
    const { rows } = await this.db.query<SessionRow>(
      "select * from sessions where id_hash = $1 and expires_at > now()",
      [idHash],
    );
    return rows[0] ?? null;
  }

  async deleteByIdHash(idHash: Buffer): Promise<void> {
    await this.db.query("delete from sessions where id_hash = $1", [idHash]);
  }
}
