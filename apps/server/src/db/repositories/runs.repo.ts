import { randomUUID } from "node:crypto";
import type { Db } from "../pool.js";
import {
  AppError,
  LEAD_AGENTS,
  RUN_TERMINAL_STATUSES,
  type ApprovalDTO,
  type ArtifactDTO,
  type LeadAgent,
  type MessageDTO,
  type RunDTO,
  type RunStatus,
} from "@atoms/shared";

interface RunRow {
  id: string;
  project_id: string;
  kind: RunDTO["kind"];
  status: RunStatus;
  requirement: string | null;
  slot_released: boolean;
  error: unknown;
  state: Record<string, unknown> | null;
  step_count?: number | string | null;
  created_at: Date;
  started_at: Date | null;
  ended_at: Date | null;
}

/** 主导智能体投影 (N11): 真源为 runs.state.leadAgent, 非法/缺失回落 mike (默认路由)。 */
const leadOf = (state: Record<string, unknown> | null): LeadAgent => {
  const raw = state?.["leadAgent"];
  return typeof raw === "string" && (LEAD_AGENTS as readonly string[]).includes(raw)
    ? (raw as LeadAgent)
    : "mike";
};

const RUN_SELECT = `select r.*, (select count(*)::int from run_steps s where s.run_id = r.id and s.status = 'completed') as step_count from runs r`;

const stepCountOf = (r: RunRow): number => {
  if (typeof r.step_count === "number" && Number.isFinite(r.step_count)) return r.step_count;
  if (typeof r.step_count === "string" && /^\d+$/.test(r.step_count)) return Number(r.step_count);
  const raw = r.state?.["stepCount"];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
};

const toRunDTO = (r: RunRow): RunDTO => ({
  id: r.id,
  projectId: r.project_id,
  kind: r.kind,
  status: r.status,
  leadAgent: leadOf(r.state),
  destructiveChanges: Array.isArray(r.state?.["pendingDestructive"])
    ? (r.state["pendingDestructive"] as RunDTO["destructiveChanges"])
    : null,
  requirement: r.requirement,
  slotReleased: r.slot_released,
  stepCount: stepCountOf(r),
  error: r.error ?? null,
  createdAt: r.created_at.toISOString(),
  startedAt: r.started_at?.toISOString() ?? null,
  endedAt: r.ended_at?.toISOString() ?? null,
});

/** 消息行 → DTO (D4: 三处内联映射收敛为单点, 与 toRunDTO 同模式)。 */
interface MessageRow {
  id: string; project_id: string; run_id: string | null;
  role: MessageDTO["role"]; agent: MessageDTO["agent"]; content: string; created_at: Date;
}

const toMessageDTO = (r: MessageRow): MessageDTO => ({
  id: r.id, projectId: r.project_id, runId: r.run_id, role: r.role,
  agent: r.agent, content: r.content, createdAt: r.created_at.toISOString(),
});

/** 工件行 → DTO (D4: 三处内联映射收敛为单点)。 */
interface ArtifactRow {
  id: string; run_id: string; kind: ArtifactDTO["kind"]; version: number; content: unknown; created_at: Date;
}

const toArtifactDTO = (r: ArtifactRow): ArtifactDTO => ({
  id: r.id, runId: r.run_id, kind: r.kind, version: r.version,
  content: r.content, createdAt: r.created_at.toISOString(),
});

const isUniqueViolation = (e: unknown, constraint: string): boolean =>
  typeof e === "object" && e !== null && (e as { code?: string; constraint?: string }).code === "23505" &&
  (e as { constraint?: string }).constraint === constraint;

export class RunsRepo {
  constructor(private readonly db: Db) {}

  async create(input: {
    projectId: string;
    kind: RunDTO["kind"];
    requirement: string;
    clientId: string;
    budgetCny: number;
  }): Promise<RunDTO> {
    try {
      const { rows } = await this.db.query<RunRow>(
        `insert into runs (project_id, kind, status, requirement, client_id, budget_cny)
         values ($1, $2, 'queued', $3, $4, $5) returning *`,
        [input.projectId, input.kind, input.requirement, input.clientId, input.budgetCny],
      );
      return toRunDTO(rows[0]!);
    } catch (e) {
      // E3 幂等: 同 clientId 重复提交返回既有 run
      if (isUniqueViolation(e, "runs_client_id_per_project")) {
        const existing = await this.findByClientId(input.projectId, input.clientId);
        if (existing) return existing;
      }
      if (isUniqueViolation(e, "runs_one_active_per_project")) {
        throw new AppError("RUN_ACTIVE", "该项目已有进行中的生成任务");
      }
      throw e;
    }
  }

  async findByClientId(projectId: string, clientId: string): Promise<RunDTO | null> {
    const { rows } = await this.db.query<RunRow>(
      `${RUN_SELECT} where r.project_id = $1 and r.client_id = $2`,
      [projectId, clientId],
    );
    return rows[0] ? toRunDTO(rows[0]) : null;
  }

  async get(id: string): Promise<RunDTO | null> {
    const { rows } = await this.db.query<RunRow>(`${RUN_SELECT} where r.id = $1`, [id]);
    return rows[0] ? toRunDTO(rows[0]) : null;
  }

  async getActive(projectId: string): Promise<RunDTO | null> {
    const { rows } = await this.db.query<RunRow>(
      `${RUN_SELECT} where r.project_id = $1 and not r.slot_released
         and r.status not in ('succeeded','succeeded_with_issues','failed','cancelled')
       order by r.created_at desc limit 1`,
      [projectId],
    );
    return rows[0] ? toRunDTO(rows[0]) : null;
  }

  /** 最近一次 run 的 id (含已终结与已释放名额者): 详情回落定位用 (F5-6)。 */
  async latestRunId(projectId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ id: string }>(
      "select id from runs where project_id = $1 order by created_at desc limit 1",
      [projectId],
    );
    return rows[0]?.id ?? null;
  }

  async setStatus(id: string, status: RunStatus, error?: unknown): Promise<void> {
    const terminal = (RUN_TERMINAL_STATUSES as readonly string[]).includes(status);
    // 终态吸收 (审查 F1-1/F2-6): 已落终态的 run 不再被任何写者改写状态 —
    // 迟到的管线段、遗留审批与并发收口在 DB 层统一失效, 不靠调用方自觉。
    await this.db.query(
      `update runs set status = $2,
         started_at = coalesce(started_at, case when $2 <> 'queued' then now() else null end),
         ended_at = case when $3 then now() else ended_at end,
         error = coalesce($4::jsonb, error)
       where id = $1
         and status not in ('succeeded','succeeded_with_issues','failed','cancelled')`,
      [id, status, terminal, error === undefined ? null : JSON.stringify(error)],
    );
  }

  /** 全部非终态 run (启动回收面, 审查 F1-13): 归属筛选由调用方按状态集做。 */
  async listNonTerminal(): Promise<RunDTO[]> {
    const { rows } = await this.db.query<RunRow>(
      `${RUN_SELECT}
       where r.status not in ('succeeded','succeeded_with_issues','failed','cancelled')
       order by r.created_at asc`,
    );
    return rows.map(toRunDTO);
  }

  /** 收回名额: 若已有其他活跃 run 占名额, 唯一索引抛 23505, 调用方按 SLOT_LOST 处置。 */
  async markSlotAcquired(id: string): Promise<void> {
    await this.db.query("update runs set slot_released = false where id = $1", [id]);
  }

  async getState(id: string): Promise<Record<string, unknown>> {
    const { rows } = await this.db.query<{ state: Record<string, unknown> }>(
      "select state from runs where id = $1",
      [id],
    );
    return rows[0]?.state ?? {};
  }

  async updateState(id: string, state: Record<string, unknown>): Promise<void> {
    await this.db.query("update runs set state = $2::jsonb where id = $1", [id, JSON.stringify(state)]);
  }

  /** 增量合并 run state (C-存疑-3): 避免多路径并发写回 state 时互相覆盖。 */
  async patchState(id: string, patch: Record<string, unknown>): Promise<void> {
    await this.db.query(
      "update runs set state = coalesce(state, '{}'::jsonb) || $2::jsonb where id = $1",
      [id, JSON.stringify(patch)],
    );
  }

  /** 记账金额落账 (G-05): usage 折算后累加进 runs.cost_cny, 供 sumCostToday 汇总。 */
  async addCostCny(id: string, amount: number): Promise<void> {
    await this.db.query("update runs set cost_cny = cost_cny + $2 where id = $1", [id, amount]);
  }

  /** 原子释放名额 (BE-P1-13): 仅首次从 false -> true 返回 true, 防重叠 sweep 重复发事件。 */
  async markSlotReleased(id: string): Promise<boolean> {
    const { rows } = await this.db.query<{ id: string }>(
      "update runs set slot_released = true where id = $1 and not slot_released returning id",
      [id],
    );
    return rows.length > 0;
  }

  // ---- messages ----
  async appendMessage(input: {
    projectId: string;
    runId: string | null;
    role: MessageDTO["role"];
    agent: MessageDTO["agent"];
    content: string;
  }): Promise<MessageDTO> {
    const { rows } = await this.db.query<MessageRow>(
      `insert into messages (id, project_id, run_id, role, agent, content)
       values ($1, $2, $3, $4, $5, $6) returning *`,
      [randomUUID(), input.projectId, input.runId, input.role, input.agent, input.content],
    );
    return toMessageDTO(rows[0]!);
  }

  async listMessages(projectId: string, limit = 200): Promise<MessageDTO[]> {
    // 审查 F2-3: 取最新 limit 条再正序返回 — 旧实现 asc+limit 在消息数
    // 超过上限后永远只返回最早一批, 最新对话从详情面消失。
    const { rows } = await this.db.query<MessageRow>(
      `select * from (
         select * from messages where project_id = $1
          order by created_at desc, id desc limit $2
       ) recent order by created_at asc, id asc`,
      [projectId, limit],
    );
    return rows.map(toMessageDTO);
  }

  // ---- artifacts ----
  async createArtifact(input: {
    projectId: string;
    runId: string;
    kind: ArtifactDTO["kind"];
    content: unknown;
  }): Promise<ArtifactDTO> {
    // max+1 竞态 (审查 F2-7): 与 createVersion 同口径, 23505 有界重试。
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { rows } = await this.db.query<ArtifactRow>(
          `insert into artifacts (project_id, run_id, kind, version, content)
           select $1, $2, $3, coalesce(max(version), 0) + 1, $4::jsonb
             from artifacts where project_id = $1 and kind = $3
           returning *`,
          [input.projectId, input.runId, input.kind, JSON.stringify(input.content)],
        );
        return toArtifactDTO(rows[0]!);
      } catch (e) {
        if ((e as { code?: string })?.code !== "23505") throw e;
        lastErr = e;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  async listArtifacts(runId: string): Promise<ArtifactDTO[]> {
    const { rows } = await this.db.query<ArtifactRow>(
      "select * from artifacts where run_id = $1 order by created_at asc",
      [runId],
    );
    return rows.map(toArtifactDTO);
  }

  /** 按 id 取工件 (审批续跑的绑定消费面, 审查 F1-5: 续跑只许消费审批单
   * 绑定的那一份工件, 不按项目取最新, 防迟到批准串用其他 run 的产出)。 */
  async getArtifact(id: string): Promise<ArtifactDTO | null> {
    const { rows } = await this.db.query<ArtifactRow>(
      "select * from artifacts where id = $1",
      [id],
    );
    const r = rows[0];
    return r ? toArtifactDTO(r) : null;
  }

  async latestArtifact(projectId: string, kind: ArtifactDTO["kind"]): Promise<ArtifactDTO | null> {
    const { rows } = await this.db.query<ArtifactRow>(
      "select * from artifacts where project_id = $1 and kind = $2 order by version desc limit 1",
      [projectId, kind],
    );
    const r = rows[0];
    return r ? toArtifactDTO(r) : null;
  }

  // ---- approvals ----
  async createApproval(input: {
    runId: string;
    kind: ApprovalDTO["kind"];
    artifactId: string | null;
    deadlineAt: Date;
  }): Promise<ApprovalDTO> {
    const { rows } = await this.db.query<{
      id: string; run_id: string; kind: ApprovalDTO["kind"]; artifact_id: string | null;
      decision: ApprovalDTO["decision"]; feedback: string | null; auto: boolean;
      deadline_at: Date | null; decided_at: Date | null; created_at: Date;
    }>(
      `insert into approvals (run_id, kind, artifact_id, deadline_at)
       values ($1, $2, $3, $4) returning *`,
      [input.runId, input.kind, input.artifactId, input.deadlineAt],
    );
    return toApprovalDTO(rows[0]!);
  }

  async getApproval(id: string): Promise<ApprovalDTO | null> {
    const { rows } = await this.db.query<{
      id: string; run_id: string; kind: ApprovalDTO["kind"]; artifact_id: string | null;
      decision: ApprovalDTO["decision"]; feedback: string | null; auto: boolean;
      deadline_at: Date | null; decided_at: Date | null; created_at: Date;
    }>("select * from approvals where id = $1", [id]);
    return rows[0] ? toApprovalDTO(rows[0]) : null;
  }

  async listApprovals(runId: string): Promise<ApprovalDTO[]> {
    const { rows } = await this.db.query<{
      id: string; run_id: string; kind: ApprovalDTO["kind"]; artifact_id: string | null;
      decision: ApprovalDTO["decision"]; feedback: string | null; auto: boolean;
      deadline_at: Date | null; decided_at: Date | null; created_at: Date;
    }>("select * from approvals where run_id = $1 order by created_at asc", [runId]);
    return rows.map(toApprovalDTO);
  }

  /** 决策落账: 只许对未决策单落账, 重复决策返回 null (调用方给 409)。 */
  async decideApproval(id: string, decision: "approve" | "reject", feedback: string | null, auto: boolean): Promise<ApprovalDTO | null> {
    const { rows } = await this.db.query<{
      id: string; run_id: string; kind: ApprovalDTO["kind"]; artifact_id: string | null;
      decision: ApprovalDTO["decision"]; feedback: string | null; auto: boolean;
      deadline_at: Date | null; decided_at: Date | null; created_at: Date;
    }>(
      `update approvals set decision = $2, feedback = $3, auto = $4, decided_at = now()
       where id = $1 and decision is null returning *`,
      [id, decision, feedback, auto],
    );
    return rows[0] ? toApprovalDTO(rows[0]) : null;
  }

  /** 已超时未决策且 run 尚未释放名额的审批单 (G1 扫描面)。 */
  async findTimedOutApprovals(): Promise<ApprovalDTO[]> {
    const { rows } = await this.db.query<{
      id: string; run_id: string; kind: ApprovalDTO["kind"]; artifact_id: string | null;
      decision: ApprovalDTO["decision"]; feedback: string | null; auto: boolean;
      deadline_at: Date | null; decided_at: Date | null; created_at: Date;
    }>(
      `select a.* from approvals a join runs r on r.id = a.run_id
       where a.decision is null and a.deadline_at is not null and a.deadline_at < now()
         and not r.slot_released
         and r.status in ('awaiting_prd','awaiting_spec','awaiting_destructive')`,
    );
    return rows.map(toApprovalDTO);
  }

  // ---- run_steps ----
  async recordStep(input: {
    runId: string;
    stepKey: string;
    agent: string;
    kind: "llm" | "tool" | "gate";
    status: "started" | "completed" | "failed";
    output?: unknown;
    errorClass?: string | null;
  }): Promise<void> {
    await this.db.query(
      `insert into run_steps (run_id, step_key, agent, kind, status, output, error_class, ended_at)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7, case when $5 = 'started' then null else now() end)
       on conflict (run_id, step_key) do update
         set status = excluded.status, output = excluded.output,
             error_class = excluded.error_class, ended_at = excluded.ended_at`,
      [input.runId, input.stepKey, input.agent, input.kind, input.status,
       input.output === undefined ? null : JSON.stringify(input.output), input.errorClass ?? null],
    );
  }
}

function toApprovalDTO(r: {
  id: string; run_id: string; kind: ApprovalDTO["kind"]; artifact_id: string | null;
  decision: ApprovalDTO["decision"]; feedback: string | null; auto: boolean;
  deadline_at: Date | null; decided_at: Date | null; created_at: Date;
}): ApprovalDTO {
  return {
    id: r.id, runId: r.run_id, kind: r.kind, artifactId: r.artifact_id,
    decision: r.decision, feedback: r.feedback, auto: r.auto,
    deadlineAt: r.deadline_at?.toISOString() ?? null,
    decidedAt: r.decided_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
  };
}
