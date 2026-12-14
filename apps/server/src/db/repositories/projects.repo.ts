import type { Db } from "../pool.js";
import type { ProjectSummaryDTO } from "@atoms/shared";

interface ProjectRow {
  id: string;
  name: string;
  status: ProjectSummaryDTO["status"];
  current_version_no: number | null;
  created_at: Date;
  updated_at: Date;
}

const toDTO = (r: ProjectRow): ProjectSummaryDTO => ({
  id: r.id,
  name: r.name,
  status: r.status,
  currentVersionNo: r.current_version_no,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

export class ProjectsRepo {
  constructor(private readonly db: Db) {}

  async findByClientId(ownerId: string, clientId: string): Promise<ProjectSummaryDTO | null> {
    const { rows } = await this.db.query<ProjectRow>(
      "select * from projects where owner_id = $1 and client_id = $2 and deleted_at is null",
      [ownerId, clientId],
    );
    return rows[0] ? toDTO(rows[0]) : null;
  }

  async create(input: {
    id: string;
    ownerId: string;
    name: string;
    templateId: string | null;
    clientId: string;
    dbRole: string;
    dbPasswordEnc: Buffer;
  }): Promise<ProjectSummaryDTO> {
    const { rows } = await this.db.query<ProjectRow>(
      `insert into projects (id, owner_id, name, template_id, client_id, db_role, db_password_enc)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [input.id, input.ownerId, input.name, input.templateId, input.clientId, input.dbRole, input.dbPasswordEnc],
    );
    return toDTO(rows[0]!);
  }

  async getById(id: string): Promise<ProjectSummaryDTO | null> {
    const { rows } = await this.db.query<ProjectRow>(
      "select * from projects where id = $1 and deleted_at is null",
      [id],
    );
    return rows[0] ? toDTO(rows[0]) : null;
  }

  async findOwned(ownerId: string, id: string): Promise<ProjectSummaryDTO | null> {
    const { rows } = await this.db.query<ProjectRow>(
      "select * from projects where id = $1 and owner_id = $2 and deleted_at is null",
      [id, ownerId],
    );
    return rows[0] ? toDTO(rows[0]) : null;
  }

  async listByOwner(ownerId: string, limit = 50): Promise<ProjectSummaryDTO[]> {
    const { rows } = await this.db.query<ProjectRow>(
      `select * from projects where owner_id = $1 and deleted_at is null
       order by updated_at desc limit $2`,
      [ownerId, limit],
    );
    return rows.map(toDTO);
  }

  async countActiveRuns(ownerId: string): Promise<number> {
    const { rows } = await this.db.query<{ n: string }>(
      `select count(*)::text as n from runs r join projects p on p.id = r.project_id
       where p.owner_id = $1
         and r.status not in ('succeeded','succeeded_with_issues','failed','cancelled')`,
      [ownerId],
    );
    return Number(rows[0]?.n ?? 0);
  }

  async sumCostToday(ownerId: string): Promise<number> {
    const { rows } = await this.db.query<{ s: string | null }>(
      `select coalesce(sum(r.cost_cny), 0)::text as s from runs r join projects p on p.id = r.project_id
       where p.owner_id = $1 and r.created_at >= date_trunc('day', now())`,
      [ownerId],
    );
    return Number(rows[0]?.s ?? 0);
  }
}
