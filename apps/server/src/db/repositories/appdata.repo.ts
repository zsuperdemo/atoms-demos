import type { Db } from "../pool.js";
import { AppError, type Spec, type VersionDTO } from "@atoms/shared";
import { appSchemaName } from "../../codegen/codegen.js";

type Entity = Spec["core"]["entity"];
type Field = Entity["fields"][number];

interface VersionRow {
  no: number; summary: string; branch: string | null; test_result: unknown;
  preview_url: string | null; commit_sha: string; run_id: string | null;
  anchor_message_id: string | null; created_at: Date;
}

const toVersionDTO = (r: VersionRow): VersionDTO => ({
  no: r.no, summary: r.summary, branch: r.branch, testResult: r.test_result ?? null,
  previewUrl: r.preview_url, commitSha: r.commit_sha, runId: r.run_id,
  anchorMessageId: r.anchor_message_id ?? null,
  createdAt: r.created_at.toISOString(),
});

const IDENT = /^[a-z][a-z0-9_]*$/;

function assertIdent(name: string, what: string): string {
  if (!IDENT.test(name)) throw new AppError("INTERNAL", `${what} 标识不合法: ${name}`);
  return name;
}

/** 值规范化 (B4): 按 Spec 字段类型把外部输入收敛为入库规范形, 非法即 422。 */
function coerce(field: Field, value: unknown): unknown {
  if (value === undefined || value === null || value === "") {
    if (field.required) throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 必填`);
    return null;
  }
  switch (field.type) {
    case "text":
      return String(value).slice(0, 2000);
    case "integer": {
      const n = Number(value);
      if (!Number.isInteger(n)) throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为整数`);
      return n;
    }
    case "decimal": {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为数字`);
      return n;
    }
    case "boolean":
      return value === true || value === "true" || value === 1;
    case "date": {
      const s = String(value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为 YYYY-MM-DD`);
      return s;
    }
  }
}

/**
 * 生成应用数据面: 项目专属 schema 内的单实体 CRUD + 项目 settings/版本账。
 * 表名与字段名只来自经 Zod 校验的 Spec (标识正则钉死), 值一律参数化。
 */
export class AppDataRepo {
  constructor(private readonly db: Db) {}

  async applySchemaSql(sql: string): Promise<void> {
    await this.db.query(sql);
  }

  async getProjectSettings(projectId: string): Promise<Record<string, unknown> | null> {
    const { rows } = await this.db.query<{ settings: Record<string, unknown> }>(
      "select settings from projects where id = $1 and deleted_at is null",
      [projectId],
    );
    return rows[0]?.settings ?? null;
  }

  async updateProjectSettings(projectId: string, settings: Record<string, unknown>): Promise<void> {
    await this.db.query("update projects set settings = $2::jsonb, updated_at = now() where id = $1", [
      projectId,
      JSON.stringify(settings),
    ]);
  }

  async setProjectStatus(projectId: string, status: string): Promise<void> {
    await this.db.query("update projects set status = $2, updated_at = now() where id = $1", [projectId, status]);
  }

  async createVersion(input: {
    projectId: string;
    commitSha: string;
    migrationNo: number;
    runId: string | null;
    summary: string;
    branch: string | null;
    testResult: unknown;
    previewUrl: string | null;
    source?: "agent" | "restore";
    anchorMessageId?: string | null;
  }): Promise<number> {
    const { rows } = await this.db.query<{ no: number }>(
      `insert into versions (project_id, no, commit_sha, migration_no, run_id, source, summary, branch, test_result, preview_url, anchor_message_id)
       select $1, coalesce(max(no), 0) + 1, $2, $3, $4, $9, $5, $6, $7::jsonb, $8, $10
         from versions where project_id = $1
       returning no`,
      [input.projectId, input.commitSha, input.migrationNo, input.runId, input.summary,
       input.branch, JSON.stringify(input.testResult), input.previewUrl,
       input.source ?? "agent", input.anchorMessageId ?? null],
    );
    return rows[0]!.no;
  }

  async setVersionAnchor(projectId: string, no: number, messageId: string): Promise<void> {
    await this.db.query(
      "update versions set anchor_message_id = $3 where project_id = $1 and no = $2",
      [projectId, no, messageId],
    );
  }

  async getVersion(projectId: string, no: number): Promise<VersionDTO | null> {
    const { rows } = await this.db.query<VersionRow>(
      "select * from versions where project_id = $1 and no = $2",
      [projectId, no],
    );
    return rows[0] ? toVersionDTO(rows[0]) : null;
  }

  async listVersions(projectId: string): Promise<VersionDTO[]> {
    const { rows } = await this.db.query<VersionRow>(
      "select * from versions where project_id = $1 order by no asc",
      [projectId],
    );
    return rows.map(toVersionDTO);
  }

  async latestVersion(projectId: string): Promise<VersionDTO | null> {
    const { rows } = await this.db.query<VersionRow>(
      "select * from versions where project_id = $1 order by no desc limit 1",
      [projectId],
    );
    return rows[0] ? toVersionDTO(rows[0]) : null;
  }

  // ---- 发布面 (deployments: one_live 唯一索引为硬约束) ----
  async latestLiveDeployment(projectId: string): Promise<{ versionNo: number; url: string | null; liveAt: Date | null; createdAt: Date } | null> {
    const { rows } = await this.db.query<{
      version_no: number; url: string | null; live_at: Date | null; created_at: Date;
    }>(
      "select version_no, url, live_at, created_at from deployments where project_id = $1 and status = 'live' order by created_at desc limit 1",
      [projectId],
    );
    return rows[0] ? { versionNo: rows[0].version_no, url: rows[0].url, liveAt: rows[0].live_at, createdAt: rows[0].created_at } : null;
  }

  async publishVersion(projectId: string, versionNo: number, url: string | null): Promise<void> {
    await this.db.query(
      "update deployments set status = 'superseded' where project_id = $1 and status = 'live'",
      [projectId],
    );
    await this.db.query(
      `insert into deployments (project_id, version_no, status, url, live_at)
       values ($1, $2, 'live', $3, now())`,
      [projectId, versionNo, url],
    );
  }

  async recordSecurityScan(input: {
    projectId: string;
    versionNo: number;
    findings: unknown;
    decision: "clean" | "blocked" | "publish_anyway" | "resolved";
  }): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      `insert into security_scans (project_id, version_no, findings, decision)
       values ($1, $2, $3::jsonb, $4) returning id`,
      [input.projectId, input.versionNo, JSON.stringify(input.findings), input.decision],
    );
    return rows[0]!.id;
  }

  async listSecurityScans(projectId: string): Promise<{ id: string; versionNo: number; findings: unknown; decision: string; createdAt: string }[]> {
    const { rows } = await this.db.query<{
      id: string; version_no: number; findings: unknown; decision: string; created_at: Date;
    }>(
      "select * from security_scans where project_id = $1 order by created_at asc",
      [projectId],
    );
    return rows.map((r) => ({
      id: r.id, versionNo: r.version_no, findings: r.findings, decision: r.decision,
      createdAt: r.created_at.toISOString(),
    }));
  }

  async setCurrentVersion(projectId: string, no: number): Promise<void> {
    await this.db.query("update projects set current_version_no = $2, updated_at = now() where id = $1", [
      projectId,
      no,
    ]);
  }

  private tableOf(projectId: string, entity: Entity): string {
    return `${appSchemaName(projectId)}.${assertIdent(entity.table, "表名")}`;
  }

  private presentFields(entity: Entity, data: Record<string, unknown>): { cols: string[]; vals: unknown[] } {
    const cols: string[] = [];
    const vals: unknown[] = [];
    for (const f of entity.fields) {
      if (f.name === "id" || f.name === "created_at" || f.name === "updated_at") continue;
      if (!(f.name in data) && !f.required) continue;
      cols.push(assertIdent(f.name, "字段名"));
      vals.push(coerce(f, data[f.name]));
    }
    return { cols, vals };
  }

  async listRows(projectId: string, entity: Entity): Promise<Record<string, unknown>[]> {
    const { rows } = await this.db.query(
      `select * from ${this.tableOf(projectId, entity)} order by id asc limit 200`,
    );
    return rows as Record<string, unknown>[];
  }

  async insertRow(projectId: string, entity: Entity, data: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { cols, vals } = this.presentFields(entity, data);
    if (cols.length === 0) throw new AppError("VALIDATION_FAILED", "没有可保存的字段");
    const placeholders = vals.map((_, i) => `$${i + 1}`).join(", ");
    const { rows } = await this.db.query(
      `insert into ${this.tableOf(projectId, entity)} (${cols.join(", ")}) values (${placeholders}) returning *`,
      vals,
    );
    return rows[0] as Record<string, unknown>;
  }

  async updateRow(
    projectId: string,
    entity: Entity,
    id: number,
    data: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const { cols, vals } = this.presentFields(entity, { ...Object.fromEntries(entity.fields.map((f) => [f.name, data[f.name]])) });
    if (cols.length === 0) throw new AppError("VALIDATION_FAILED", "没有可更新的字段");
    const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(", ");
    const { rows } = await this.db.query(
      `update ${this.tableOf(projectId, entity)} set ${sets}, updated_at = now() where id = $${vals.length + 1} returning *`,
      [...vals, id],
    );
    return (rows[0] as Record<string, unknown>) ?? null;
  }

  async deleteRow(projectId: string, entity: Entity, id: number): Promise<boolean> {
    const { rowCount } = await this.db.query(`delete from ${this.tableOf(projectId, entity)} where id = $1`, [id]);
    return (rowCount ?? 0) > 0;
  }
}
