import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  AppError,
  LEAD_AGENT_NAMES,
  prdSchema,
  specSchema,
  type ApprovalDTO,
  type CreateRunInput,
  type EventEnvelope,
  type EventType,
  type LeadAgent,
  type LifecyclePhase,
  type Prd,
  type QaCheckResult,
  type QaReport,
  type RunDTO,
  type RunStatus,
  type Spec,
  type VersionDTO,
} from "@atoms/shared";
import { costCnyFor, type Settings } from "../config/settings.js";
import type { RunsRepo } from "../db/repositories/runs.repo.js";
import type { EventsRepo } from "../db/repositories/events.repo.js";
import type { AppDataRepo } from "../db/repositories/appdata.repo.js";
import type { EventBusPort } from "../events/bus.js";
import type { LLMProviderPort } from "../agents/ports.js";
import type { QaJudgePort } from "../agents/qa.js";
import { routeRequirement } from "../agents/mike.js";
import {
  runCodegen, codegenAddedColumnsSql, codegenDestructiveChanges, stripDestructiveChanges,
  type DestructiveChange,
} from "../codegen/codegen.js";
import { appTokenFor } from "../lib/app-token.js";
import type { SandboxDriverPort } from "../sandbox/sandbox.service.js";

const execFileP = promisify(execFile);

/** 用户主动停止 (N06): 阶段边界协作式取消, 不强杀进行中的原子步。 */
class StopSignal extends Error {
  constructor() {
    super("STOP_REQUESTED");
  }
}

/**
 * @ 指定解析 (N11): 需求文本开头的 @Mike/@Emma/@Bob/@Alex (大小写不敏感,
 * 后接空白/标点/结尾) 指定本轮主导智能体; 显式 leadAgent 字段优先于文本解析。
 * 解析只认开头位置, 正文中间出现的 @ 不触发 (避免误指定)。
 */
const LEAD_MENTION_RE = /^@(mike|emma|bob|alex)(?=[\s,，。、:：;；]|$)/i;
export function parseLeadMention(requirement: string): LeadAgent | null {
  const m = LEAD_MENTION_RE.exec(requirement.trim());
  return m ? (m[1]!.toLowerCase() as LeadAgent) : null;
}

/** Mike 澄清回合 (N01): 路由后、PRD 前; 确定性规则给出 0-1 个问题 (真实供应商后扩 0-3)。 */
export function clarifyQuestions(requirement: string): string[] {
  const t = requirement.trim();
  if (t.length >= 8) return [];
  return ["这个应用主要记录哪些字段? 可直接回复字段名, 或跳过使用默认字段。"];
}

/** 状态 → 生命周期相位投影 (定案 4.3, 与 docs/state-machine.md 同源)。 */
export function phaseOf(status: RunStatus): LifecyclePhase {
  switch (status) {
    case "queued":
      return "starting";
    case "succeeded":
    case "succeeded_with_issues":
    case "cancelled":
      return "stopped";
    case "failed":
      return "failed";
    default:
      return "running";
  }
}

export interface RunnerDeps {
  settings: Settings;
  runs: RunsRepo;
  events: EventsRepo;
  bus: EventBusPort;
  appData: AppDataRepo;
  provider: LLMProviderPort;
  sandbox: SandboxDriverPort;
  qa: QaJudgePort;
}

/**
 * 生成管线编排 (简单核): queued → routing → planning_prd → awaiting_prd →
 * planning_spec → awaiting_spec → building → verifying → delivering → succeeded。
 * 阶段处理器直写本类方法; 回调注册面 (定案 4.4) 在 P2 随执行模式增多再抽。
 */
export class RunnerService {
  private sweepTimer: NodeJS.Timeout | null = null;
  private readonly executing = new Set<string>();
  private readonly stopRequested = new Set<string>();
  private readonly stepCounts = new Map<string, number>();
  private readonly usageByRun = new Map<string, { calls: number; promptTokens: number; completionTokens: number; model: string }>();

  constructor(private readonly deps: RunnerDeps) {}

  private get settings(): Settings {
    return this.deps.settings;
  }

  private platformInternalUrl(): string {
    return `http://127.0.0.1:${this.settings.server.port}`;
  }

  private async emit(
    projectId: string,
    runId: string | null,
    type: EventType,
    agent: "mike" | "emma" | "bob" | "alex" | "qa" | null,
    data: unknown,
  ): Promise<void> {
    const env = await this.deps.events.append({ projectId, runId, type, agent, data });
    this.deps.bus.publish(env);
  }

  private async setStatus(run: RunDTO, status: RunStatus): Promise<void> {
    await this.deps.runs.setStatus(run.id, status);
    run.status = status;
    await this.emit(run.projectId, run.id, "run.status", null, { status, phase: phaseOf(status) });
  }

  // ---------- run 创建 (E3 幂等) ----------
  async createRun(
    projectId: string,
    input: CreateRunInput,
    referenceFiles: { name: string; ext: string; sizeBytes: number }[] = [],
  ): Promise<RunDTO> {
    const existing = await this.deps.runs.findByClientId(projectId, input.clientId);
    if (existing) return existing;
    // kind 由项目现状派生 (B2 单点): 已有版本 → 对话迭代 run (在基线上增量), 否则新建
    const latest = await this.deps.appData.latestVersion(projectId);
    const run = await this.deps.runs.create({
      projectId,
      kind: latest ? "iterate" : "create",
      requirement: input.requirement,
      clientId: input.clientId,
      budgetCny: this.settings.pipeline.runBudgetCny,
    });
    const autoApprove = input.autoApprove ?? this.settings.pipeline.autoApprove;
    // 主导智能体 (N11): 显式字段 > 需求文本 @ 前缀 > 缺省 mike; leadSpecified 记是否经用户指定
    const mentioned = parseLeadMention(input.requirement);
    const lead: LeadAgent = input.leadAgent ?? mentioned ?? "mike";
    const leadSpecified = input.leadAgent !== undefined || mentioned !== null;
    // run 上下文: 审批模式与参考文件摘要+引用 (N07: 不整文件塞入, 只记摘要)
    await this.deps.runs.updateState(run.id, { autoApprove, referenceFiles, leadAgent: lead, leadSpecified });
    await this.deps.runs.appendMessage({
      projectId, runId: run.id, role: "user", agent: null, content: input.requirement,
    });
    await this.emit(projectId, run.id, "run.created", lead, { requirement: input.requirement, leadAgent: lead });
    await this.emit(projectId, run.id, "message.created", null, { role: "user" });
    void this.execute(run.id, autoApprove).catch((e) => {
      console.error(`[runner] execute ${run.id} crashed`, e);
    });
    // 回读一次: DTO 的 leadAgent 投影自 state, 须在 updateState 后取
    return (await this.deps.runs.get(run.id)) ?? run;
  }

  // ---------- 主链 ----------
  private async execute(runId: string, autoApprove: boolean): Promise<void> {
    if (this.executing.has(runId)) return;
    this.executing.add(runId);
    try {
      const run = await this.deps.runs.get(runId);
      if (!run || run.status !== "queued") return;
      // 本轮主导 (N11): @ 指定者担任路由与解说; 路由规则本身不变, 只是执行与署名归属主导者
      const lead: LeadAgent = run.leadAgent;
      const leadState = await this.deps.runs.getState(run.id);
      const leadSpecified = leadState["leadSpecified"] === true;
      await this.setStatus(run, "routing");
      const decision = await this.step(run, "mike.route", lead, "llm", async () =>
        routeRequirement(run.requirement ?? "", run.kind === "iterate"),
      );
      this.checkStop(run.id);
      if (leadSpecified) {
        await this.deps.runs.appendMessage({
          projectId: run.projectId, runId: run.id, role: "agent", agent: lead,
          content: `本轮由 ${LEAD_AGENT_NAMES[lead]} 主导路由与解说, 其余环节由团队按分工协作。`,
        });
        await this.emit(run.projectId, run.id, "message.created", lead, { role: "agent" });
      }
      if (decision.outcome === "route") {
        const questions = clarifyQuestions(run.requirement ?? "");
        if (questions.length > 0 && !autoApprove) {
          // 澄清回合 (N01): 停 answering 等待回答/跳过; 自动模式直接跳过并留痕
          const state = await this.deps.runs.getState(run.id);
          await this.deps.runs.updateState(run.id, { ...state, pendingClarify: questions });
          await this.setStatus(run, "answering");
          await this.deps.runs.appendMessage({
            projectId: run.projectId, runId: run.id, role: "agent", agent: lead,
            content: `澄清一下: ${questions.join(" ")}`,
          });
          await this.emit(run.projectId, run.id, "message.created", lead, { role: "agent" });
          return;
        }
        if (questions.length > 0 && autoApprove) {
          await this.deps.runs.appendMessage({
            projectId: run.projectId, runId: run.id, role: "system", agent: null,
            content: "澄清回合已按自动模式跳过, 使用默认字段继续。",
          });
          await this.emit(run.projectId, run.id, "message.created", null, { role: "system" });
        }
      }
      if (decision.outcome === "abstain") {
        await this.setStatus(run, "answering");
        await this.deps.runs.appendMessage({
          projectId: run.projectId, runId: run.id, role: "agent", agent: lead,
          content: `需要更多信息: ${decision.reason}。请补充描述你想做的应用 (例如: 做一个待办事项应用)。`,
        });
        await this.emit(run.projectId, run.id, "message.created", lead, { role: "agent" });
        await this.setStatus(run, "succeeded");
        await this.emit(run.projectId, run.id, "run.completed", null, { status: "succeeded", phase: "stopped" });
        return;
      }

      this.checkStop(run.id);
      const base = run.kind === "iterate" ? await this.baseContext(run.projectId) : null;
      if (run.kind === "iterate" && !base) {
        await this.failRun(run.id, new AppError("INTERNAL", "迭代基线缺失: 项目有版本但基线 PRD/Spec 工件不可读"));
        return;
      }
      const prd = await this.producePrd(run, base?.prd ?? null);
      if (!prd) return;
      this.checkStop(run.id);
      const gate1 = await this.gate(run, "prd", prd.artifactId, autoApprove);
      if (gate1 === "waiting") return;
      await this.specStage(run, prd.content, autoApprove, base);
    } catch (e) {
      if (e instanceof StopSignal) await this.finalizeCancelled(runId, "USER_STOPPED");
      else await this.failRun(runId, e);
    } finally {
      this.executing.delete(runId);
    }
  }

  /** 迭代基线: 当前版本 (回滚以新行落账, 故最新版本即当前版本) 对应 run 的 PRD/Spec 工件。 */
  private async baseContext(projectId: string): Promise<{ prd: Prd; spec: Spec; versionNo: number } | null> {
    const version = await this.deps.appData.latestVersion(projectId);
    if (!version?.runId) return null;
    const artifacts = await this.deps.runs.listArtifacts(version.runId);
    const prdArt = artifacts.find((a) => a.kind === "prd");
    const specArt = artifacts.find((a) => a.kind === "spec");
    if (!prdArt || !specArt) return null;
    const prd = prdSchema.safeParse(prdArt.content);
    const spec = specSchema.safeParse(specArt.content);
    if (!prd.success || !spec.success) return null;
    return { prd: prd.data, spec: spec.data, versionNo: version.no };
  }

  private async step<T>(
    run: RunDTO,
    stepKey: string,
    agent: NonNullable<EventEnvelope["agent"]>,
    kind: "llm" | "tool" | "gate",
    fn: () => Promise<T>,
  ): Promise<T> {
    // 步数上限 (防死循环技术上限, 非额度): 超限即终局, 不再继续消耗
    const n = (this.stepCounts.get(run.id) ?? 0) + 1;
    this.stepCounts.set(run.id, n);
    if (n > this.settings.pipeline.maxStepsPerRun) {
      throw new AppError("STEP_LIMIT_EXCEEDED", `单 run 步数超过上限 ${this.settings.pipeline.maxStepsPerRun}`);
    }
    await this.deps.runs.recordStep({ runId: run.id, stepKey, agent, kind, status: "started" });
    await this.emit(run.projectId, run.id, "step.started", agent, { stepKey });
    try {
      const out = await fn();
      await this.deps.runs.recordStep({ runId: run.id, stepKey, agent, kind, status: "completed", output: out });
      await this.emit(run.projectId, run.id, "step.completed", agent, { stepKey });
      return out;
    } catch (e) {
      await this.deps.runs.recordStep({
        runId: run.id, stepKey, agent, kind, status: "failed",
        errorClass: e instanceof AppError ? e.code : "INTERNAL",
      });
      await this.emit(run.projectId, run.id, "step.failed", agent, { stepKey });
      throw e;
    }
  }

  /** 用量记账 (只记不拦): 累加到内存, run 终局时落 state; 记账失败不拦截生成。 */
  private noteUsage(runId: string, usage?: { model: string; promptTokens: number | null; completionTokens: number | null }): void {
    if (!usage) return;
    const cur = this.usageByRun.get(runId) ?? { calls: 0, promptTokens: 0, completionTokens: 0, model: usage.model };
    cur.calls += 1;
    cur.promptTokens += usage.promptTokens ?? 0;
    cur.completionTokens += usage.completionTokens ?? 0;
    cur.model = usage.model;
    this.usageByRun.set(runId, cur);
  }

  private async flushUsage(runId: string): Promise<void> {
    const usage = this.usageByRun.get(runId);
    this.usageByRun.delete(runId);
    this.stepCounts.delete(runId);
    if (!usage) return;
    // G-05: 按 Settings 单价表折算记账金额, 与 token 用量同点落账
    // (state.usage.costCny 明细 + runs.cost_cny 汇总列, sumCostToday 消费后者)
    const costCny = costCnyFor(this.settings, usage.model, usage.promptTokens, usage.completionTokens);
    try {
      const state = await this.deps.runs.getState(runId);
      await this.deps.runs.updateState(runId, { ...state, usage: { ...usage, costCny } });
      if (costCny > 0) await this.deps.runs.addCostCny(runId, costCny);
    } catch {
      // 记账失败不拦截生成 (用户 22:31 令): 静默放弃本次落账
    }
  }

  /** Emma: PRD 产出 + 契约校验 (失败重试 1 次, 再败 CONTRACT_INVALID 终局; 降级阶梯 P2)。
   * 迭代形态 (basePrd 非空): 走 draftIterationPrd 在基线上增量; 实体名变更直接判契约失败
   * (数据连续性硬约束, 不许换实体重建)。 */
  private async producePrd(run: RunDTO, basePrd: Prd | null): Promise<{ content: Prd; artifactId: string } | null> {
    await this.setStatus(run, "planning_prd");
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const content = await this.step(run, `emma.prd.${attempt}`, "emma", "llm", async () => {
          const draft = basePrd && this.deps.provider.draftIterationPrd
            ? await this.deps.provider.draftIterationPrd(basePrd, run.requirement ?? "")
            : await this.deps.provider.draftPrd(run.requirement ?? "");
          this.noteUsage(run.id, draft.usage);
          const parsed = prdSchema.parse(draft.value);
          if (basePrd && parsed.entity.name !== basePrd.entity.name) {
            throw new AppError("VALIDATION_FAILED", `迭代 PRD 实体名变更 (${basePrd.entity.name} -> ${parsed.entity.name}), 数据连续性不允许`);
          }
          return parsed;
        });
        const artifact = await this.deps.runs.createArtifact({
          projectId: run.projectId, runId: run.id, kind: "prd", content,
        });
        await this.emit(run.projectId, run.id, "artifact.created", "emma", { kind: "prd", artifactId: artifact.id });
        await this.deps.runs.appendMessage({
          projectId: run.projectId, runId: run.id, role: "agent", agent: "emma",
          content: `PRD 已生成: ${content.title} — ${content.summary}`,
        });
        await this.emit(run.projectId, run.id, "message.created", "emma", { role: "agent" });
        return { content, artifactId: artifact.id };
      } catch (e) {
        lastErr = e;
      }
    }
    await this.failRun(run.id, new AppError("VALIDATION_FAILED", `PRD 契约校验失败: ${String(lastErr)}`));
    return null;
  }

  /** Bob: Spec 产出 + 分段校验 (同 PRD 口径)。迭代时数据表名以基线为准 (连续性归一)。 */
  private async specStage(
    run: RunDTO, prd: Prd, autoApprove: boolean,
    base: { prd: Prd; spec: Spec; versionNo: number } | null,
  ): Promise<void> {
    await this.setStatus(run, "planning_spec");
    let spec: Spec | null = null;
    let artifactId: string | null = null;
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2 && !spec; attempt++) {
      try {
        spec = await this.step(run, `bob.spec.${attempt}`, "bob", "llm", async () => {
          const draft = await this.deps.provider.draftSpec(prd);
          this.noteUsage(run.id, draft.usage);
          const parsed = specSchema.parse(draft.value);
          if (base && parsed.core.entity.table !== base.spec.core.entity.table) {
            return {
              ...parsed,
              core: { ...parsed.core, entity: { ...parsed.core.entity, table: base.spec.core.entity.table } },
            };
          }
          return parsed;
        });
        const artifact = await this.deps.runs.createArtifact({
          projectId: run.projectId, runId: run.id, kind: "spec", content: spec,
        });
        artifactId = artifact.id;
        await this.emit(run.projectId, run.id, "artifact.created", "bob", { kind: "spec", artifactId });
        await this.deps.runs.appendMessage({
          projectId: run.projectId, runId: run.id, role: "agent", agent: "bob",
          content: `Spec 已生成: ${spec.core.appName}, 实体 ${spec.core.entity.label} (${spec.core.entity.fields.length} 字段), 文件计划 ${spec.filePlan.length} 项。`,
        });
        await this.emit(run.projectId, run.id, "message.created", "bob", { role: "agent" });
      } catch (e) {
        lastErr = e;
      }
    }
    if (!spec || !artifactId) {
      await this.failRun(run.id, new AppError("VALIDATION_FAILED", `Spec 契约校验失败: ${String(lastErr)}`));
      return;
    }
    const gate2 = await this.gate(run, "spec", artifactId, autoApprove);
    if (gate2 === "waiting") return;
    this.checkStop(run.id);
    await this.buildStage(run, spec, base);
  }

  /** 审批门: 开单 → 自动批准直通 / 停 awaiting 等待决策。 */
  private async gate(
    run: RunDTO,
    kind: "prd" | "spec",
    artifactId: string,
    autoApprove: boolean,
  ): Promise<"approved" | "waiting"> {
    const deadlineAt = new Date(Date.now() + this.settings.pipeline.approvalTimeoutMs);
    const approval = await this.deps.runs.createApproval({ runId: run.id, kind, artifactId, deadlineAt });
    if (autoApprove) {
      await this.deps.runs.decideApproval(approval.id, "approve", null, true);
      await this.emit(run.projectId, run.id, "approval.decided", null, {
        approvalId: approval.id, decision: "approve", auto: true,
      });
      return "approved";
    }
    await this.setStatus(run, kind === "prd" ? "awaiting_prd" : "awaiting_spec");
    await this.emit(run.projectId, run.id, "approval.required", null, {
      approvalId: approval.id, kind, artifactId, deadlineAt: deadlineAt.toISOString(),
    });
    return "waiting";
  }

  private checkStop(runId: string): void {
    if (this.stopRequested.has(runId)) throw new StopSignal();
  }

  private async finalizeCancelled(runId: string, klass: string): Promise<void> {
    await this.flushUsage(runId);
    const run = await this.deps.runs.get(runId);
    if (!run) return;
    this.stopRequested.delete(runId);
    await this.deps.runs.setStatus(runId, "cancelled", { class: klass });
    await this.emit(run.projectId, runId, "run.status", null, { status: "cancelled", phase: "stopped" });
    await this.emit(run.projectId, runId, "run.completed", null, { status: "cancelled", phase: "stopped" });
  }

  /** 澄清回合回答/跳过 (N01): 仅 answering 且有待答问题时可用。 */
  async answer(runId: string, text: string | null): Promise<RunDTO> {
    const run = await this.deps.runs.get(runId);
    if (!run) throw new AppError("NOT_FOUND", "run 不存在");
    const state = await this.deps.runs.getState(runId);
    const pending = (state["pendingClarify"] as string[] | undefined) ?? [];
    if (run.status !== "answering" || pending.length === 0) {
      throw new AppError("CONFLICT_VERSION", "当前没有待回答的澄清问题");
    }
    await this.deps.runs.appendMessage({
      projectId: run.projectId, runId: run.id, role: "user", agent: null,
      content: text ?? "(跳过澄清, 使用默认字段)",
    });
    await this.emit(run.projectId, run.id, "message.created", null, { role: "user" });
    const autoApprove = state["autoApprove"] === true;
    await this.deps.runs.updateState(runId, { ...state, pendingClarify: [] });
    void (async () => {
      try {
        this.checkStop(run.id);
        const base = run.kind === "iterate" ? await this.baseContext(run.projectId) : null;
        const prd = await this.producePrd(run, base?.prd ?? null);
        if (!prd) return;
        this.checkStop(run.id);
        const gate1 = await this.gate(run, "prd", prd.artifactId, autoApprove);
        if (gate1 === "waiting") return;
        await this.specStage(run, prd.content, autoApprove, base);
      } catch (e) {
        if (e instanceof StopSignal) await this.finalizeCancelled(run.id, "USER_STOPPED");
        else await this.failRun(run.id, e);
      }
    })();
    return run;
  }

  /** 主动停止 (N06): 停泊态立即终结; 执行态在下一阶段边界协作取消。 */
  async stop(runId: string): Promise<RunDTO> {
    const run = await this.deps.runs.get(runId);
    if (!run) throw new AppError("NOT_FOUND", "run 不存在");
    if (["succeeded", "succeeded_with_issues", "failed", "cancelled"].includes(run.status)) {
      throw new AppError("CONFLICT_VERSION", "run 已终结, 不可停止");
    }
    const parked = ["awaiting_prd", "awaiting_spec", "awaiting_destructive", "answering", "queued"].includes(run.status);
    if (parked || !this.executing.has(runId)) {
      await this.finalizeCancelled(runId, "USER_STOPPED");
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "system", agent: null,
        content: "已按用户要求停止本次生成。",
      });
    } else {
      this.stopRequested.add(runId);
    }
    return (await this.deps.runs.get(runId))!;
  }

  // ---------- 审批决策 (路线调用) ----------
  async decide(
    approvalId: string,
    decision: "approve" | "reject",
    feedback: string | null,
    target?: "prd" | "spec",
  ): Promise<ApprovalDTO> {
    const before = await this.deps.runs.getApproval(approvalId);
    if (!before) throw new AppError("NOT_FOUND", "审批单不存在");
    const decided = await this.deps.runs.decideApproval(approvalId, decision, feedback, false);
    if (!decided) throw new AppError("CONFLICT_VERSION", "审批单已决策, 不可重复决策");
    const run = await this.deps.runs.get(decided.runId);
    if (!run) throw new AppError("NOT_FOUND", "run 不存在");
    await this.emit(run.projectId, run.id, "approval.decided", null, {
      approvalId, decision, auto: false,
    });

    if (decided.kind === "destructive_migration") {
      // G-04: 破坏性确认不走通用 reject 收口 — approve 照新 Spec 继续,
      // reject 剔除破坏性增量后继续, 两路 run 都不终结。
      return this.decideDestructive(run, decided, decision);
    }

    if (decision === "reject") {
      // reject 转移 (定案 4.3 落地形态, 见 docs/state-machine.md 注):
      // run 以 cancelled 终态收口并记原因, 项目回可再次提交态。
      await this.deps.runs.setStatus(run.id, "cancelled", {
        class: "APPROVAL_REJECTED", stage: target ?? decided.kind, feedback,
      });
      run.status = "cancelled";
      await this.emit(run.projectId, run.id, "run.status", null, { status: "cancelled", phase: "stopped" });
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "system", agent: null,
        content: `${(target ?? decided.kind) === "prd" ? "PRD" : "Spec"} 已被拒绝${feedback ? `: ${feedback}` : ""}。可修改需求后重新提交。`,
      });
      await this.emit(run.projectId, run.id, "run.completed", null, { status: "cancelled", phase: "stopped" });
      return decided;
    }

    // approve: 若名额曾因超时释放, 先复查并尝试收回 (G1 迟到批准规则)
    if (run.slotReleased) {
      const reacquired = await this.reacquireSlot(run, decided.kind);
      if (!reacquired) return decided;
    }

    void (async () => {
      try {
        const state = await this.deps.runs.getState(run.id);
        const autoApprove = state["autoApprove"] === true;
        const base = run.kind === "iterate" ? await this.baseContext(run.projectId) : null;
        if (decided.kind === "prd") {
          const art = await this.deps.runs.latestArtifact(run.projectId, "prd");
          const prd = prdSchema.parse(art?.content);
          await this.specStage(run, prd, autoApprove, base);
        } else {
          const art = await this.deps.runs.latestArtifact(run.projectId, "spec");
          const spec = specSchema.parse(art?.content);
          await this.buildStage(run, spec, base);
        }
      } catch (e) {
        if (e instanceof StopSignal) await this.finalizeCancelled(run.id, "USER_STOPPED");
        else await this.failRun(run.id, e);
      }
    })();
    return decided;
  }

  /** 迟到批准的名额复查 (G1): 名额已被新 run 占用 → 本 run 以 SLOT_LOST 收口, 返回 false。 */
  private async reacquireSlot(run: RunDTO, stage: string): Promise<boolean> {
    const lost = async (reason: string): Promise<false> => {
      await this.deps.runs.setStatus(run.id, "cancelled", { class: "SLOT_LOST", stage, reason });
      await this.emit(run.projectId, run.id, "run.status", null, { status: "cancelled", phase: "stopped" });
      await this.emit(run.projectId, run.id, "run.completed", null, { status: "cancelled", phase: "stopped" });
      return false;
    };
    const active = await this.deps.runs.getActive(run.projectId);
    if (active && active.id !== run.id) {
      return lost("审批超时后项目名额已被新 run 占用, 本 run 关闭");
    }
    try {
      await this.deps.runs.markSlotAcquired(run.id);
    } catch {
      return lost("收回名额时发现已被其他 run 占用, 本 run 关闭");
    }
    return true;
  }

  /** 破坏性确认决策 (G-04): approve 按新 Spec 继续; reject 派生剔除破坏性
   * 增量的新 Spec 工件后继续。两路都先落 destructiveResolution 防 buildStage
   * 重复开门; run 不终结。 */
  private async decideDestructive(
    run: RunDTO, decided: ApprovalDTO, decision: "approve" | "reject",
  ): Promise<ApprovalDTO> {
    if (run.slotReleased) {
      const reacquired = await this.reacquireSlot(run, decided.kind);
      if (!reacquired) return decided;
    }
    const state = await this.deps.runs.getState(run.id);
    const base = run.kind === "iterate" ? await this.baseContext(run.projectId) : null;
    const art = await this.deps.runs.latestArtifact(run.projectId, "spec");
    const spec = specSchema.parse(art?.content);
    const resume = async (effective: Spec) => {
      try {
        await this.buildStage(run, effective, base);
      } catch (e) {
        if (e instanceof StopSignal) await this.finalizeCancelled(run.id, "USER_STOPPED");
        else await this.failRun(run.id, e);
      }
    };
    if (decision === "approve") {
      await this.deps.runs.updateState(run.id, {
        ...state, pendingDestructive: null, destructiveResolution: "approved",
      });
      void resume(spec);
      return decided;
    }
    const clean = base ? stripDestructiveChanges(base.spec, spec) : spec;
    const newArt = await this.deps.runs.createArtifact({
      projectId: run.projectId, runId: run.id, kind: "spec", content: clean,
    });
    await this.emit(run.projectId, run.id, "artifact.created", "bob", { kind: "spec", artifactId: newArt.id });
    await this.deps.runs.updateState(run.id, {
      ...state, pendingDestructive: null, destructiveResolution: "stripped",
    });
    await this.deps.runs.appendMessage({
      projectId: run.projectId, runId: run.id, role: "system", agent: null,
      content: "已按你的选择保留原来的内容, 其余改动继续进行。",
    });
    await this.emit(run.projectId, run.id, "message.created", null, { role: "system" });
    void resume(clean);
    return decided;
  }

  // ---------- building / verifying / delivering ----------
  /** 破坏性变更的人话描述 (消息面与确认面共用口径)。 */
  private describeDestructive(changes: DestructiveChange[]): string {
    const typeWord: Record<string, string> = {
      text: "文字", integer: "整数", decimal: "小数", boolean: "是否", date: "日期",
    };
    return changes.map((ch) => ch.kind === "field_removed"
      ? `去掉「${ch.label}」这一项 (之前填的内容会看不到)`
      : `把「${ch.label}」从${typeWord[ch.fromType ?? ""] ?? ch.fromType}改成${typeWord[ch.toType ?? ""] ?? ch.toType} (之前填的内容可能对不上)`,
    ).join("; ");
  }

  /**
   * 破坏性变更门 (G-04): 迭代 Spec 相对基线删字段/改类型时, 交付前必须经
   * 用户确认。返回 true = 可继续构建 (已确认或自动确认); false = 已停
   * awaiting_destructive 等待决策 (decide 的 destructive_migration 分支续跑)。
   * 待确认清单落 runs.state.pendingDestructive, 前端确认面经 RunDTO 投影呈现。
   */
  private async destructiveGate(
    run: RunDTO, changes: DestructiveChange[], autoApprove: boolean,
  ): Promise<boolean> {
    const state = await this.deps.runs.getState(run.id);
    await this.deps.runs.updateState(run.id, { ...state, pendingDestructive: changes });
    const deadlineAt = new Date(Date.now() + this.settings.pipeline.approvalTimeoutMs);
    const approval = await this.deps.runs.createApproval({
      runId: run.id, kind: "destructive_migration", artifactId: null, deadlineAt,
    });
    if (autoApprove) {
      await this.deps.runs.decideApproval(approval.id, "approve", null, true);
      await this.emit(run.projectId, run.id, "approval.decided", null, {
        approvalId: approval.id, decision: "approve", auto: true,
      });
      const s2 = await this.deps.runs.getState(run.id);
      await this.deps.runs.updateState(run.id, { ...s2, pendingDestructive: null, destructiveResolution: "approved" });
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "system", agent: null,
        content: `本次改动包含需要留意的变更: ${this.describeDestructive(changes)}。已按自动确认模式继续。`,
      });
      await this.emit(run.projectId, run.id, "message.created", null, { role: "system" });
      return true;
    }
    await this.setStatus(run, "awaiting_destructive");
    await this.emit(run.projectId, run.id, "approval.required", null, {
      approvalId: approval.id, kind: "destructive_migration", artifactId: null,
      deadlineAt: deadlineAt.toISOString(),
    });
    await this.deps.runs.appendMessage({
      projectId: run.projectId, runId: run.id, role: "agent", agent: "bob",
      content: `这次改动会动到你已经填过的内容: ${this.describeDestructive(changes)}。先请你确认, 确认后才继续。`,
    });
    await this.emit(run.projectId, run.id, "message.created", "bob", { role: "agent" });
    return false;
  }

  private async buildStage(
    run: RunDTO, spec: Spec,
    base: { prd: Prd; spec: Spec; versionNo: number } | null,
  ): Promise<void> {
    if (base) {
      // G-04: 破坏性增量未处置时先过确认门 (decide 续跑时 state 已有处置结论, 不重复开门)
      const changes = codegenDestructiveChanges(base.spec, spec);
      if (changes.length > 0) {
        const state = await this.deps.runs.getState(run.id);
        if (state["destructiveResolution"] === undefined) {
          const proceeded = await this.destructiveGate(run, changes, state["autoApprove"] === true);
          if (!proceeded) return;
        }
      }
    }
    await this.setStatus(run, "building");
    const projectId = run.projectId;
    const generated = await this.step(run, "alex.build", "alex", "tool", async () => {
      const cg = runCodegen(projectId, spec);
      const pageDraft = await this.deps.provider.draftAppPage(spec);
      this.noteUsage(run.id, pageDraft.usage);
      const files = [...cg.files, pageDraft.value];
      const appDir = await this.deps.sandbox.writeAppFiles(projectId, files);
      await this.deps.appData.applySchemaSql(cg.schemaSql);
      if (base) {
        // 迭代增量: 只补新字段列, 既有数据行原样保留 (数据面不动口径)
        const mig = codegenAddedColumnsSql(projectId, base.spec, spec);
        if (mig) await this.deps.appData.applySchemaSql(mig);
      }
      const settings = (await this.deps.appData.getProjectSettings(projectId)) ?? {};
      await this.deps.appData.updateProjectSettings(projectId, {
        ...settings,
        app: { appName: spec.core.appName, entity: spec.core.entity },
      });
      await this.deps.appData.setProjectStatus(projectId, "building");
      const started = await this.deps.sandbox.start(projectId, {
        appToken: appTokenFor(this.settings.storage.masterKey, projectId),
        platformInternalUrl: this.platformInternalUrl(),
      });
      await this.emit(projectId, run.id, "sandbox.status", "alex", { status: "ready", port: started.port });
      return { appDir, files: files.map((f) => f.path), port: started.port, previewUrl: started.previewUrl };
    });

    await this.setStatus(run, "verifying");
    let qaReport = await this.verifyStage(run, spec, generated.previewUrl);
    await this.emit(run.projectId, run.id, "preview.ready", "qa", { url: generated.previewUrl });
    if (qaReport.status === "fail") {
      // G-03 修复回路: Alex 按 QA 问题清单重生成页面并复检一次; 复检仍 fail
      // 才以 QA_FAILED 终局 (问题清单已在 repairStage 呈现给用户)。
      const repaired = await this.repairStage(run, spec);
      qaReport = repaired.report;
      generated.previewUrl = repaired.previewUrl;
    }
    if (qaReport.status === "fail") {
      // G2: fail 一票否决 — 判定证据已落 qa_report 工件, run 以 QA_FAILED 终局
      const failed = qaReport.checks.filter((ch) => ch.verdict === "fail").map((ch) => `${ch.name}: ${ch.evidence}`).join("; ");
      throw new AppError("QA_FAILED", `QA 判定 fail — ${failed}`);
    }

    await this.setStatus(run, "delivering");
    const versionNo = await this.step(run, "alex.deliver", "alex", "tool", async () => {
      const workdir = this.deps.sandbox.workdirFor(projectId);
      const sha = await commitWithRetry(() => gitCommitAll(workdir, `feat: generate ${spec.core.appName} (run ${run.id})`));
      const branch = await gitBranch(workdir);
      // 版本卡测试结果 (N03/G2): QA 三态原样落账, abstain 单列 unknownCount, 不压成 pass/fail
      const verdictOf = (name: string) => qaReport.checks.find((ch) => ch.name === name)?.verdict ?? "abstain";
      const testResult = {
        status: qaReport.status,
        unknownCount: qaReport.unknownCount,
        detail: { smoke: verdictOf("smoke"), contract: verdictOf("contract"), ui: verdictOf("ui") },
      };
      const no = await this.deps.appData.createVersion({
        projectId, commitSha: sha, migrationNo: base ? base.versionNo + 1 : 1, runId: run.id,
        summary: `${spec.core.appName} — ${run.requirement ?? ""}`,
        branch, testResult, previewUrl: generated.previewUrl,
      });
      await this.deps.appData.setCurrentVersion(projectId, no);
      await this.deps.appData.setProjectStatus(projectId, "ready");
      return no;
    });
    await this.emit(run.projectId, run.id, "version.created", "alex", { versionNo });
    // abstain 合成 → 带未决项交付 (succeeded_with_issues): 未决计数在版本卡与 QA 工件可查
    const finalStatus = qaReport.status === "abstain" ? "succeeded_with_issues" : "succeeded";
    await this.setStatus(run, finalStatus);
    const doneMsg = await this.deps.runs.appendMessage({
      projectId, runId: run.id, role: "agent", agent: "alex",
      content: qaReport.status === "abstain"
        ? `生成完成 (带未决项): ${spec.core.appName} 已启动预览 (版本 ${versionNo}); QA 有 ${qaReport.unknownCount} 项证据不足 (abstain) 已单列记录, 未作失败处理。`
        : `生成完成: ${spec.core.appName} 已启动预览 (版本 ${versionNo}), 可在右侧预览中交互, 数据已持久化。`,
    });
    await this.deps.appData.setVersionAnchor(projectId, versionNo, doneMsg.id);
    await this.emit(run.projectId, run.id, "message.created", "alex", { role: "agent" });
    await this.flushUsage(run.id);
    await this.emit(run.projectId, run.id, "run.completed", null, { status: finalStatus, phase: "stopped" });
  }

  // ---------- QA 验证段 (P2 三态): 探针取证 → 判定端口合成 → 工件落账 ----------
  private async verifyStage(run: RunDTO, spec: Spec, previewUrl: string): Promise<QaReport> {
    const smoke = await this.step(run, "qa.smoke", "qa", "gate", () => this.probeSmoke(spec, previewUrl));
    const contract = await this.step(run, "qa.contract", "qa", "gate", () =>
      this.probeContract(spec, previewUrl, smoke.rowId));
    const ui = await this.step(run, "qa.ui", "qa", "gate", () => this.probeUi(spec, previewUrl));
    const checks = [smoke.check, contract, ui];
    const report = await this.step(run, "qa.judge", "qa", "gate", async () => this.deps.qa.judge(checks));
    await this.deps.runs.createArtifact({
      projectId: run.projectId, runId: run.id, kind: "qa_report", content: report,
    });
    await this.emit(run.projectId, run.id, "artifact.created", "qa", { kind: "qa_report" });
    await this.emit(run.projectId, run.id, "qa.judged", "qa", {
      status: report.status, unknownCount: report.unknownCount, failCount: report.failCount,
    });
    await this.deps.runs.appendMessage({
      projectId: run.projectId, runId: run.id, role: "agent", agent: "qa",
      content: `QA 判定 ${report.status}: ${checks.map((ch) => `${ch.name}=${ch.verdict}`).join(", ")}${report.unknownCount > 0 ? ` (unknown ${report.unknownCount} 项单列)` : ""}。`,
    });
    await this.emit(run.projectId, run.id, "message.created", "qa", { role: "agent" });
    return report;
  }

  /**
   * 修复回路 (G-03): QA fail 后 Alex 按问题清单重新生成页面 (同一 Spec,
   * 换一次生成机会), 重启沙箱后复检一次。复检结论原样返回: pass/abstain
   * 继续交付, fail 由调用方终局; 复检仍 fail 时先把问题清单以消息呈现给
   * 用户 (人话转换在前端 humanize), 不静默吞掉。只修页面文件, 数据面不动。
   */
  private async repairStage(
    run: RunDTO, spec: Spec,
  ): Promise<{ report: QaReport; previewUrl: string }> {
    await this.setStatus(run, "repairing");
    const problemsOf = (r: QaReport) =>
      r.checks.filter((ch) => ch.verdict === "fail").map((ch) => `${ch.name}: ${ch.evidence}`).join("; ");
    const artifacts = await this.deps.runs.listArtifacts(run.id);
    const qaArt = artifacts.filter((a) => a.kind === "qa_report").at(-1);
    const firstReport = qaArt?.content as QaReport | undefined;
    await this.deps.runs.appendMessage({
      projectId: run.projectId, runId: run.id, role: "agent", agent: "alex",
      content: `检查发现问题${firstReport ? `: ${problemsOf(firstReport)}` : ""}。我来修一次, 修好后再检查一遍。`,
    });
    await this.emit(run.projectId, run.id, "message.created", "alex", { role: "agent" });
    const restarted = await this.step(run, "alex.repair", "alex", "llm", async () => {
      const pageDraft = await this.deps.provider.draftAppPage(spec);
      this.noteUsage(run.id, pageDraft.usage);
      await this.deps.sandbox.writeAppFiles(run.projectId, [pageDraft.value]);
      const started = await this.deps.sandbox.restart(run.projectId, {
        appToken: appTokenFor(this.settings.storage.masterKey, run.projectId),
        platformInternalUrl: this.platformInternalUrl(),
      });
      await this.emit(run.projectId, run.id, "sandbox.status", "alex", { status: "ready", port: started.port });
      return started;
    });
    await this.setStatus(run, "verifying");
    const report = await this.verifyStage(run, spec, restarted.previewUrl);
    await this.emit(run.projectId, run.id, "preview.ready", "qa", { url: restarted.previewUrl });
    if (report.status === "fail") {
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "agent", agent: "qa",
        content: `修过一次后检查仍未通过: ${problemsOf(report)}。这一版先不交付, 具体问题在上面。`,
      });
      await this.emit(run.projectId, run.id, "message.created", "qa", { role: "agent" });
    }
    return { report, previewUrl: restarted.previewUrl };
  }

  /** 冒烟探针: 首页可达且含应用名 + 写入一样本行并读回。证伪证据 → fail; 样本行 id 交契约探针续验。 */
  private async probeSmoke(
    spec: Spec, base: string,
  ): Promise<{ check: QaCheckResult; rowId: number | null }> {
    const fail = (evidence: string): { check: QaCheckResult; rowId: number | null } => ({
      check: { name: "smoke", verdict: "fail", evidence }, rowId: null,
    });
    try {
      const home = await fetch(base);
      if (!home.ok) return fail(`预览首页 HTTP ${home.status}`);
      const html = await home.text();
      if (!html.includes(spec.core.appName)) return fail("预览首页未包含应用名");
      const sample: Record<string, unknown> = {};
      for (const f of spec.core.entity.fields) {
        if (f.name === "id" || f.name === "created_at" || f.name === "updated_at") continue;
        sample[f.name] =
          f.type === "text" ? "冒烟示例" : f.type === "integer" ? 1 : f.type === "decimal" ? 1.5 : f.type === "boolean" ? false : "2026-01-01";
      }
      const created = await fetch(`${base}api/items`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sample),
      });
      if (!created.ok) return fail(`冒烟写入 HTTP ${created.status}`);
      const createdBody = (await created.json()) as { data: { item: { id: number } } };
      const rowId = createdBody.data.item.id;
      const list = await fetch(`${base}api/items`);
      const listBody = (await list.json()) as { data: { items: { id: number }[] } };
      if (!listBody.data.items.some((i) => i.id === rowId)) return fail("冒烟写入后列表未读回样本行");
      return {
        check: { name: "smoke", verdict: "pass", evidence: `首页 200 含应用名; 样本行 #${rowId} 写入并在列表读回` },
        rowId,
      };
    } catch (e) {
      return fail(`冒烟取证异常: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** 契约探针: 样本行经数据 API 读回, 校验信封形状与字段类型 (B4 规范形按 Spec 派生期望)。 */
  private async probeContract(
    spec: Spec, base: string, rowId: number | null,
  ): Promise<QaCheckResult> {
    if (rowId === null) {
      return { name: "contract", verdict: "abstain", evidence: "冒烟未产出样本行, 契约取证前提缺失, 证据不足" };
    }
    try {
      const list = await fetch(`${base}api/items`);
      const body = (await list.json()) as { data?: { items?: Record<string, unknown>[] } };
      const items = body?.data?.items;
      if (!Array.isArray(items)) {
        return { name: "contract", verdict: "fail", evidence: "列表响应信封形状不符 {data:{items:[]}}" };
      }
      const row = items.find((i) => i["id"] === rowId);
      if (!row) return { name: "contract", verdict: "fail", evidence: `样本行 #${rowId} 未在契约读回中出现` };
      for (const f of spec.core.entity.fields) {
        if (f.name === "id" || f.name === "created_at" || f.name === "updated_at") continue;
        if (!(f.name in row)) return { name: "contract", verdict: "fail", evidence: `字段 ${f.name} 未在读回行中出现` };
        const v = row[f.name];
        if (v === null || v === undefined) {
          if (f.required) return { name: "contract", verdict: "fail", evidence: `必填字段 ${f.name} 读回为 null` };
          continue;
        }
        // 线面规范形 (B4/E12): node-pg 对 bigint/numeric 列以十进制字符串回读,
        // 平台数据 API 原样透传 — 期望形按该传输规范形派生, 不按 JS number 臆测。
        const okType =
          f.type === "text" ? typeof v === "string"
          : f.type === "integer" ? (typeof v === "number" && Number.isInteger(v)) || (typeof v === "string" && /^-?\d+$/.test(v))
          : f.type === "decimal" ? typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v))
          : f.type === "boolean" ? typeof v === "boolean"
          : typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);
        if (!okType) {
          return { name: "contract", verdict: "fail", evidence: `字段 ${f.name} 读回类型与 Spec(${f.type}) 不符: ${typeof v}` };
        }
      }
      return {
        name: "contract", verdict: "pass",
        evidence: `信封 {data:{items}} 形状成立; 样本行 ${spec.core.entity.fields.length} 字段类型与 Spec 一致`,
      };
    } catch (e) {
      return { name: "contract", verdict: "abstain", evidence: `契约取证请求失败, 证据不足: ${e instanceof Error ? e.message : String(e)}` };
    } finally {
      // 冒烟样本行清理 (不污染用户数据): 契约探针收尾统一删除, 成败不影响判定
      await fetch(`${base}api/items/${rowId}`, { method: "DELETE" }).catch(() => undefined);
    }
  }

  /** UI 探针: 首页结构与设计 token。应用名缺失为证伪 → fail; 自定义结构/token 漂移只记证据不足 (G3 warning 口径)。 */
  private async probeUi(spec: Spec, base: string): Promise<QaCheckResult> {
    let html: string;
    try {
      const home = await fetch(base);
      if (!home.ok) {
        return { name: "ui", verdict: "abstain", evidence: `首页 HTTP ${home.status}, 可达性由 smoke 定性, UI 不重复定罪` };
      }
      html = await home.text();
    } catch (e) {
      return { name: "ui", verdict: "abstain", evidence: `UI 取证请求失败, 证据不足: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (!html.includes(spec.core.appName)) {
      return { name: "ui", verdict: "fail", evidence: "首页未呈现 Spec 应用名" };
    }
    const missing = spec.core.entity.fields
      .filter((f) => !["id", "created_at", "updated_at"].includes(f.name))
      .filter((f) => !html.includes(`name="${f.name}"`))
      .map((f) => f.name);
    if (missing.length > 0) {
      return { name: "ui", verdict: "abstain", evidence: `页面为自定义结构, 字段输入项不可确认: ${missing.join(", ")}` };
    }
    if (!html.toLowerCase().includes(spec.core.design.primaryColor.toLowerCase())) {
      return { name: "ui", verdict: "abstain", evidence: `主色 token ${spec.core.design.primaryColor} 未在页面检出 (G3 漂移 warning)` };
    }
    return { name: "ui", verdict: "pass", evidence: "应用名、全字段输入项与主色 token 均在首页检出" };
  }

  private async failRun(runId: string, e: unknown): Promise<void> {
    await this.flushUsage(runId);
    const run = await this.deps.runs.get(runId);
    if (!run || run.status === "failed" || run.status === "cancelled") return;
    const error =
      e instanceof AppError
        ? { class: e.code, message: e.message }
        : { class: "INTERNAL", message: e instanceof Error ? e.message : String(e) };
    await this.deps.runs.setStatus(runId, "failed", error);
    await this.emit(run.projectId, runId, "run.status", null, { status: "failed", phase: "failed" });
    await this.emit(run.projectId, runId, "run.completed", null, { status: "failed", phase: "failed" });
    await this.deps.appData.setProjectStatus(run.projectId, "error").catch(() => undefined);
  }

  // ---------- 版本回滚 (P2 / N12) ----------
  /**
   * 回滚到目标版本: 只动代码面 — git 检出目标提交的 app 文件、恢复该版本
   * 应用设置 (实体访问面)、重启沙箱, 并以 source=restore 新版本行落账;
   * 数据面 (项目 schema 与既有数据行) 完全不动。新版本行锚点指向回滚消息,
   * 后续对话迭代以该版本工件为基线 (baseContext 取最新版本) 继续。
   */
  async rollback(projectId: string, targetNo: number): Promise<VersionDTO> {
    const target = await this.deps.appData.getVersion(projectId, targetNo);
    if (!target) throw new AppError("NOT_FOUND", "目标版本不存在");
    const active = await this.deps.runs.getActive(projectId);
    if (active) throw new AppError("RUN_ACTIVE", "项目有进行中的 run, 不能回滚");
    const latest = await this.deps.appData.latestVersion(projectId);
    if (latest && latest.no === targetNo) {
      throw new AppError("CONFLICT_VERSION", "目标版本已是当前版本");
    }
    const workdir = this.deps.sandbox.workdirFor(projectId);
    await gitCheckoutPaths(workdir, target.commitSha, ["app"]);
    if (target.runId) {
      const artifacts = await this.deps.runs.listArtifacts(target.runId);
      const specArt = artifacts.find((a) => a.kind === "spec");
      const parsed = specArt ? specSchema.safeParse(specArt.content) : null;
      if (parsed?.success) {
        const settings = (await this.deps.appData.getProjectSettings(projectId)) ?? {};
        await this.deps.appData.updateProjectSettings(projectId, {
          ...settings,
          app: { appName: parsed.data.core.appName, entity: parsed.data.core.entity },
        });
      }
    }
    const started = await this.deps.sandbox.restart(projectId, {
      appToken: appTokenFor(this.settings.storage.masterKey, projectId),
      platformInternalUrl: this.platformInternalUrl(),
    });
    const msg = await this.deps.runs.appendMessage({
      projectId, runId: null, role: "system", agent: null,
      content: `已回滚到版本 ${targetNo} (仅代码面, 数据保持不变)。可从该版本继续对话迭代。`,
    });
    await this.emit(projectId, null, "message.created", null, { role: "system" });
    const sha = await commitWithRetry(() => gitCommitAll(workdir, `rollback: to version ${targetNo} (run ${target.runId ?? "n/a"})`));
    const branch = await gitBranch(workdir);
    const no = await this.deps.appData.createVersion({
      projectId, commitSha: sha, migrationNo: latest?.no ?? targetNo, runId: target.runId,
      summary: `回滚到版本 ${targetNo}: ${target.summary}`,
      branch, testResult: target.testResult, previewUrl: started.previewUrl,
      source: "restore", anchorMessageId: msg.id,
    });
    await this.deps.appData.setCurrentVersion(projectId, no);
    await this.deps.appData.setProjectStatus(projectId, "ready");
    await this.emit(projectId, null, "version.rolled_back", null, {
      fromVersionNo: latest?.no ?? null, targetVersionNo: targetNo, newVersionNo: no,
      anchorMessageId: msg.id,
    });
    await this.emit(projectId, null, "version.created", "alex", { versionNo: no });
    const created = await this.deps.appData.getVersion(projectId, no);
    return created!;
  }

  // ---------- 审批超时扫描 (G1) ----------
  startSweeper(): void {
    if (this.sweepTimer) return;
    this.sweepTimer = setInterval(() => {
      void this.sweepTimeouts().catch((e) => console.error("[runner] sweep failed", e));
    }, this.settings.pipeline.approvalSweepMs);
    this.sweepTimer.unref?.();
  }

  async sweepTimeouts(): Promise<number> {
    const timedOut = await this.deps.runs.findTimedOutApprovals();
    let released = 0;
    for (const approval of timedOut) {
      const run = await this.deps.runs.get(approval.runId);
      if (!run || run.slotReleased) continue;
      await this.deps.runs.markSlotReleased(run.id);
      released++;
      await this.emit(run.projectId, run.id, "approval.timeout", null, {
        approvalId: approval.id, kind: approval.kind,
      });
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "system", agent: null,
        content: "审批等待超时, 已释放本项目的生成名额 (本 run 仍可继续审批, 或提交新需求)。",
      });
      await this.emit(run.projectId, run.id, "message.created", null, { role: "system" });
    }
    return released;
  }
}

/** git 提交工作目录全部文件; 无变更时复用 HEAD。身份以 -c 注入, 不改全局配置。 */
export async function gitBranch(workdir: string): Promise<string | null> {
  try {
    const out = await execFileP("git", ["-C", workdir, "branch", "--show-current"]);
    return out.stdout.trim() || null;
  } catch {
    return null;
  }
}

/** 把指定路径检出到目标提交的工作区状态 (回滚代码面; 不动 HEAD 与其他路径)。 */
export async function gitCheckoutPaths(workdir: string, sha: string, paths: string[]): Promise<void> {
  await execFileP("git", ["-C", workdir, "checkout", sha, "--", ...paths]);
}

/**
 * git 提交有界重试 (定案 4.3 / G-17): index.lock 竞争等瞬时失败重试,
 * 上限 attempts 次 (默认 3), 超限抛最后一次错误; 不无限循环。
 */
export async function commitWithRetry(
  commit: () => Promise<string>, attempts = 3, delayMs = 250,
): Promise<string> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await commit();
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1 && delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function gitCommitAll(workdir: string, message: string): Promise<string> {
  const git = (args: string[]) =>
    execFileP("git", ["-C", workdir, "-c", "user.name=Muse", "-c", "user.email=muse@local", ...args]);
  try {
    await execFileP("git", ["-C", workdir, "rev-parse", "--git-dir"]);
  } catch {
    await execFileP("git", ["-C", workdir, "init", "-q"]);
  }
  await git(["add", "-A"]);
  const status = await execFileP("git", ["-C", workdir, "status", "--porcelain"]);
  if (status.stdout.trim().length > 0) {
    await git(["commit", "-q", "-m", message]);
  }
  const head = await execFileP("git", ["-C", workdir, "rev-parse", "HEAD"]);
  return head.stdout.trim();
}
