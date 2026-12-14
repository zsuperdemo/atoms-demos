import type { Db } from "../pool.js";
import type { UserDTO, UserRole } from "@atoms/shared";

export interface UserRow {
  id: string;
  email: string | null;
  password_hash: string | null;
  name: string;
  role: UserRole;
  daily_budget_cny: string;
  guest_expires_at: Date | null;
  created_at: Date;
}

export function toUserDTO(r: UserRow): UserDTO {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    createdAt: r.created_at.toISOString(),
  };
}

export class UsersRepo {
  constructor(private readonly db: Db) {}

  async findByEmail(email: string): Promise<UserRow | null> {
    const { rows } = await this.db.query<UserRow>(
      "select * from users where email = $1",
      [email],
    );
    return rows[0] ?? null;
  }

  async findById(id: string): Promise<UserRow | null> {
    const { rows } = await this.db.query<UserRow>("select * from users where id = $1", [id]);
    return rows[0] ?? null;
  }

  async create(input: {
    email: string | null;
    passwordHash: string | null;
    name: string;
    role: UserRole;
    guestExpiresAt?: Date;
  }): Promise<UserRow> {
    const { rows } = await this.db.query<UserRow>(
      `insert into users (email, password_hash, name, role, guest_expires_at)
       values ($1, $2, $3, $4, $5) returning *`,
      [input.email, input.passwordHash, input.name, input.role, input.guestExpiresAt ?? null],
    );
    return rows[0]!;
  }
}
