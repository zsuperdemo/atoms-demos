import type { Db } from "../pool.js";
import { AppError, type PublishAnywayReason, type ScanFindingDTO, type Spec, type VersionDTO } from "@atoms/shared";
import { appSchemaName } from "../../codegen/codegen.js";

type Entity = Spec["core"]["entity"];
type Field = Entity["fields"][number];

interface VersionRow {
  no: number; summary: string; branch: string | null; test_result: unknown;
  preview_url: string | null; commit_sha: string; run_id: string | null;
  anchor_message_id: string | null; created_at: Date;
}

/** E-08 账本行 (scan_finding_ledger 的 repo 内部形状; 对外 DTO 只取
 * ScanFindingDTO 字段, state/reason 为治理内态)。 */
export interface FindingLedgerRow extends ScanFindingDTO {
  state: "open" | "baselined";
  reason: PublishAnywayReason;
  note: string | null;
  versionNo: number;
  scanId: string | null;
  createdAt: string;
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

function coerceInteger(field: Field, value: unknown): number {
  if (typeof value === "boolean" || Array.isArray(value)) {
    throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为整数`);
  }
  if (typeof value === "string" && !/^-?\d+$/.test(value.trim())) {
    throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为整数`);
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < -2_147_483_648 || n > 2_147_483_647) {
    throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为整数 (int4 范围)`);
  }
  return n;
}

function coerceDecimal(field: Field, value: unknown): number {
  if (typeof value === "boolean" || Array.isArray(value)) {
    throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为数字`);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为数字`);
  return n;
}

function coerceBoolean(field: Field, value: unknown): boolean {
  if (value === true || value === "true" || value === 1) return true;
  if (value === false || value === "false" || value === 0) return false;
  throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为布尔值`);
}

function coerceDate(field: Field, value: unknown): string {
  const s = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 须为 YYYY-MM-DD`);
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 不是真实日历日期`);
  }
  return s;
}

/** 值规范化 (B4): 按 Spec 字段类型把外部输入收敛为入库规范形, 非法即 422。 */
function coerce(field: Field, value: unknown): unknown {
  if (typeof value === "string" && value.trim() === "") value = "";
  if (value === undefined || value === null || value === "") {
    if (field.required) throw new AppError("VALIDATION_FAILED", `字段 ${field.label} 必填`);
    return null;
  }
  switch (field.type) {
    case "text":
      return String(value).replace(/\0/g, "").slice(0, 2000);
    case "integer":
      return coerceInteger(field, value);
    case "decimal":
      return coerceDecimal(field, value);
    case "boolean":
      return coerceBoolean(field, value);
    case "date":
      return coerceDate(field, value);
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
    // max+1 竞态 (审查 F2-7): 并发插入可同算出同一 no 撞唯一约束 —
    // 23505 时重算重试 (有界 3 次), 不把瞬时竞争暴露为 500。
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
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
      } catch (e) {
        if ((e as { code?: string })?.code !== "23505") throw e;
        lastErr = e;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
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
    // 显式事务 (审查 F2-2): 旧实现两条独立语句无事务 — 中途失败会留下
    // 「旧 live 已 superseded、新 live 未插入」的无 live 空窗, 违反
    // one_live 不变量。注: 单语句 CTE 形态不可用 — 同语句内 INSERT 的
    // 部分唯一索引检查看不到 CTE UPDATE 的效果, 会误撞 deployments_one_live
    // (H4 实测), 故用专用连接的显式事务。
    const client = await this.db.connect();
    try {
      await client.query("begin");
      await client.query(
        "update deployments set status = 'superseded' where project_id = $1 and status = 'live'",
        [projectId],
      );
      await client.query(
        `insert into deployments (project_id, version_no, status, url, live_at)
         values ($1, $2, 'live', $3, now())`,
        [projectId, versionNo, url],
      );
      await client.query("commit");
    } catch (e) {
      await client.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  async recordSecurityScan(input: {
    projectId: string;
    versionNo: number;
    findings: unknown;
    decision: "clean" | "blocked" | "publish_anyway" | "resolved" | "warnings";
    /** E-08: 放行留痕 — 仅 decision = publish_anyway 时由服务层带入 */
    anywayReason?: PublishAnywayReason | null;
    anywayNote?: string | null;
  }): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      `insert into security_scans (project_id, version_no, findings, decision, anyway_reason, anyway_note)
       values ($1, $2, $3::jsonb, $4, $5, $6) returning id`,
      [input.projectId, input.versionNo, JSON.stringify(input.findings), input.decision,
        input.anywayReason ?? null, input.anywayNote ?? null],
    );
    return rows[0]!.id;
  }

  /**
   * E-08 发现账本 (scan_finding_ledger): 放行过的发现按指纹登记 —
   * open = 待复扫清单 (fix-later/urgent), baselined = 已确认误报
   * (false-positive, 后续扫描按指纹过滤)。销账 = 行删除, 由服务层在
   * 每次扫描后以「open 项不在本次原始发现中」对账执行。
   */
  async upsertFindingLedger(input: {
    projectId: string;
    findings: ScanFindingDTO[];
    state: "open" | "baselined";
    reason: PublishAnywayReason;
    note: string | null;
    scanId: string;
    versionNo: number;
  }): Promise<void> {
    for (const f of input.findings) {
      await this.db.query(
        `insert into scan_finding_ledger
           (project_id, finding_hash, rule, file, snippet, severity, category,
            state, reason, note, version_no, scan_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         on conflict (project_id, finding_hash) do update set
           state = excluded.state, reason = excluded.reason,
           note = excluded.note, version_no = excluded.version_no,
           scan_id = excluded.scan_id, updated_at = now()`,
        [input.projectId, f.hash, f.rule, f.file, f.snippet, f.severity, f.category,
          input.state, input.reason, input.note, input.versionNo, input.scanId],
      );
    }
  }

  async listFindingLedger(projectId: string): Promise<FindingLedgerRow[]> {
    const { rows } = await this.db.query<{
      finding_hash: string; rule: string; file: string; snippet: string;
      severity: ScanFindingDTO["severity"]; category: ScanFindingDTO["category"];
      state: "open" | "baselined"; reason: PublishAnywayReason;
      note: string | null; version_no: number; scan_id: string | null;
      created_at: Date;
    }>(
      `select finding_hash, rule, file, snippet, severity, category, state,
              reason, note, version_no, scan_id, created_at
         from scan_finding_ledger where project_id = $1
        order by created_at asc`,
      [projectId],
    );
    return rows.map((r) => ({
      hash: r.finding_hash, rule: r.rule, file: r.file, snippet: r.snippet,
      severity: r.severity, category: r.category, state: r.state,
      reason: r.reason, note: r.note, versionNo: r.version_no,
      scanId: r.scan_id, createdAt: r.created_at.toISOString(),
    }));
  }

  /** 销账: 删除指定指纹的账本行 (open 复扫通过时由服务层调用)。 */
  async deleteFindingLedger(projectId: string, hashes: string[]): Promise<void> {
    if (hashes.length === 0) return;
    await this.db.query(
      "delete from scan_finding_ledger where project_id = $1 and finding_hash = any($2)",
      [projectId, hashes],
    );
  }

  async listSecurityScans(projectId: string): Promise<{
    id: string;
    versionNo: number;
    findings: unknown;
    decision: string;
    anywayReason: PublishAnywayReason | null;
    anywayNote: string | null;
    createdAt: string;
  }[]> {
    const { rows } = await this.db.query<{
      id: string;
      version_no: number;
      findings: unknown;
      decision: string;
      anyway_reason: PublishAnywayReason | null;
      anyway_note: string | null;
      created_at: Date;
    }>(
      "select * from security_scans where project_id = $1 order by created_at asc",
      [projectId],
    );
    return rows.map((r) => ({
      id: r.id,
      versionNo: r.version_no,
      findings: r.findings,
      decision: r.decision,
      anywayReason: r.anyway_reason ?? null,
      anywayNote: r.anyway_note ?? null,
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
    return `"${appSchemaName(projectId)}"."${assertIdent(entity.table, "表名")}"`;
  }

  private presentFields(
    entity: Entity, data: Record<string, unknown>, partial = false,
  ): { cols: string[]; vals: unknown[] } {
    const cols: string[] = [];
    const vals: unknown[] = [];
    for (const f of entity.fields) {
      if (f.name === "id" || f.name === "created_at" || f.name === "updated_at") continue;
      // 部分更新 (审查 F2-1): 未提交的字段一律不进 SET 子句 — 旧实现给
      // updateRow 喂全字段名对象, 未提交的可选字段被写成 NULL、必填字段
      // 误报必填, 部分更新实际是整行覆写。
      if (!(f.name in data) && (partial || !f.required)) continue;
      cols.push(assertIdent(f.name, "字段名"));
      vals.push(coerce(f, data[f.name]));
    }
    return { cols, vals };
  }

  async listRowsPage(
    projectId: string,
    entity: Entity,
    opts: { limit?: number; offset?: number; order?: "asc" | "desc" } = {},
  ): Promise<{ items: Record<string, unknown>[]; total: number; truncated: boolean }> {
    const limit = Math.min(1000, Math.max(1, Math.trunc(opts.limit ?? 200)));
    const offset = Math.max(0, Math.trunc(opts.offset ?? 0));
    const dir = opts.order === "desc" ? "desc" : "asc";
    const table = this.tableOf(projectId, entity);
    const [{ rows }, { rows: countRows }] = await Promise.all([
      this.db.query(`select * from ${table} order by id ${dir} limit $1 offset $2`, [limit, offset]),
      this.db.query<{ cnt: string }>(`select count(*)::text as cnt from ${table}`),
    ]);
    const total = Number(countRows[0]?.cnt ?? 0);
    return {
      items: rows as Record<string, unknown>[],
      total,
      truncated: offset + rows.length < total,
    };
  }

  async listRows(projectId: string, entity: Entity): Promise<Record<string, unknown>[]> {
    const page = await this.listRowsPage(projectId, entity);
    return page.items;
  }

  async getRow(projectId: string, entity: Entity, id: number): Promise<Record<string, unknown> | null> {
    const { rows } = await this.db.query(
      `select * from ${this.tableOf(projectId, entity)} where id = $1`,
      [id],
    );
    return (rows[0] as Record<string, unknown>) ?? null;
  }

  async insertRow(projectId: string, entity: Entity, data: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { cols, vals } = this.presentFields(entity, data);
    if (cols.length === 0) throw new AppError("VALIDATION_FAILED", "没有可保存的字段");
    const placeholders = vals.map((_, i) => `$${i + 1}`).join(", ");
    const quotedCols = cols.map((c) => `"${c}"`).join(", ");
    const { rows } = await this.db.query(
      `insert into ${this.tableOf(projectId, entity)} (${quotedCols}) values (${placeholders}) returning *`,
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
    const { cols, vals } = this.presentFields(entity, data, true);
    if (cols.length === 0) throw new AppError("VALIDATION_FAILED", "没有可更新的字段");
    const sets = cols.map((c, i) => `"${c}" = $${i + 1}`).join(", ");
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
