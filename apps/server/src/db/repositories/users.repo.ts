import type { Db } from "../pool.js";
import type { UserDTO, UserRole } from "@atoms/shared";

export interface UserRow {
  id: string;
  email: string | null;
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

  async findById(id: string): Promise<UserRow | null> {
    const { rows } = await this.db.query<UserRow>("select * from users where id = $1", [id]);
    return rows[0] ?? null;
  }

  async create(input: {
    email: string | null;
    name: string;
    role: UserRole;
    guestExpiresAt?: Date;
  }): Promise<UserRow> {
    const { rows } = await this.db.query<UserRow>(
      `insert into users (email, name, role, guest_expires_at)
       values ($1, $2, $3, $4) returning *`,
      [input.email, input.name, input.role, input.guestExpiresAt ?? null],
    );
    return rows[0]!;
  }
}
