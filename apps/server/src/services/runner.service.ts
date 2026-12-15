import {
  AppError,
  LEAD_AGENT_NAMES,
  prdSchema,
  specSchema,
  type AgentRole,
  type ApprovalDTO,
  type CreateRunInput,
  type DraftAgentRole,
  type EventEnvelope,
  type EventType,
  type LeadAgent,
  type LifecyclePhase,
  type Prd,
  type RunDTO,
  type RunStatus,
  RUN_TERMINAL_STATUSES,
  type Spec,
  type VersionDTO,
  type VersionFilesResponseDTO,
} from "@atoms/shared";
import { costCnyFor, type Settings } from "../config/settings.js";
import type { EventBusPort } from "../events/bus.js";
import type { DraftProgress } from "../agents/ports.js";
import { parseLeadMention, routeRequirement, stripLeadMention } from "../agents/mike.js";
import { stripDestructiveChanges } from "../codegen/codegen.js";
import { previewPathFor } from "../lib/preview-url.js";
import { sandboxStartOpts } from "../sandbox/start-opts.js";
import { logError } from "../lib/log.js";
import { StopSignal, type RunnerDeps, type StageContext } from "./runner/stage-context.js";
import { producePrd } from "./runner/prd.stage.js";
import { specStage } from "./runner/spec.stage.js";
import { approvalGate } from "./runner/gates.js";
import { buildStage } from "./runner/build.stage.js";
import {
  gitArchiveZip, gitBranch, gitCheckoutPaths, commitWithRetry, gitCommitAll, gitListVersionFiles,
} from "./runner/git.js";

export type { RunnerDeps };
export {
  gitBranch, gitCheckoutPaths, commitWithRetry, gitCommitAll, gitListVersionFiles,
  parseLeadMention, stripLeadMention,
};

/** Mike 澄清回合 (N01): 路由后、PRD 前; 确定性规则给出 0-1 个问题 (真实供应商后扩 0-3)。
 * BE-P2-01: 先剥离前导 @mention 再计长度, 避免 "@Emma 记账" 被误判为足够长。 */
export function clarifyQuestions(requirement: string): string[] {
  const t = stripLeadMention(requirement);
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

interface ModelUsageBucket {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  costCny: number;
}

interface RunUsageAcc {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  model: string;
  costCny: number;
  byModel: Record<string, ModelUsageBucket>;
}

/**
 * 生成管线编排 (简单核): queued → routing → planning_prd → awaiting_prd →
 * planning_spec → awaiting_spec → building → verifying → delivering → succeeded。
 * B7 拆分: 阶段处理器在 services/runner/ 子模块 (prd/spec/build/gates),
 * 本类保留编排主链、公开 API 与类内状态, 经 StageContext 与阶段函数协作。
 */
export class RunnerService {
  private sweepTimer: NodeJS.Timeout | null = null;
  private sweeping = false;
  /** 项目级写锁 (审查 F1-11): 回滚全程持有, createRun 遇锁拒绝; 与单活跃
   * run 的 DB 约束互补 — 约束管 run 之间, 本锁管回滚与 run 之间。 */
  private readonly projectBusy = new Set<string>();
  private readonly executing = new Set<string>();
  private readonly stopRequested = new Set<string>();
  private readonly stepCounts = new Map<string, number>();
  private readonly usageByRun = new Map<string, RunUsageAcc>();

  /** 阶段上下文 (B7): 阶段函数经 ctx 回调用编排原语, 状态仍归本类持有。 */
  private readonly ctx: StageContext;

  constructor(private readonly deps: RunnerDeps) {
    this.ctx = {
      deps,
      settings: deps.settings,
      emit: (projectId, runId, type, agent, data) => this.emit(projectId, runId, type, agent, data),
      setStatus: (run, status) => this.setStatus(run, status),
      step: (run, stepKey, agent, kind, fn) => this.step(run, stepKey, agent, kind, fn),
      noteUsage: (runId, usage) => this.noteUsage(runId, usage),
      progressSink: (run, stepKey, agent) => this.progressSink(run, stepKey, agent),
      checkStop: (runId) => this.checkStop(runId),
      failRun: (runId, e) => this.failRun(runId, e),
      flushUsage: (runId) => this.flushUsage(runId),
      flushUsageCheckpoint: (runId) => this.flushUsageCheckpoint(runId),
    };
  }

  private get settings(): Settings {
    return this.deps.settings;
  }

  private async emit(
    projectId: string,
    runId: string | null,
    type: EventType,
    agent: AgentRole | null,
    data: unknown,
  ): Promise<void> {
    const env = await this.deps.events.append({ projectId, runId, type, agent, data });
    this.deps.bus.publish(env);
  }

  /**
   * B4 流式进度汇: 供应商增量回调 → step.progress 事件。
   * 单槽背压 (inFlight) + 600ms 时间窗节流: 防止高速 SSE 分片并发抢占 pg.Pool 与
   * projects.event_seq 行锁引发连接池耗尽/语句超时; 首片立即上送保证低延迟可见。
   */
  private progressSink(run: RunDTO, stepKey: string, agent: DraftAgentRole): DraftProgress {
    let lastChars = 0;
    let lastAt = 0;
    let inFlight = false;
    return ({ chars }) => {
      if (inFlight) return;
      const now = Date.now();
      if (lastAt !== 0 && now - lastAt < 600) return;
      if (lastAt !== 0 && chars - lastChars < 400 && now - lastAt < 1000) return;
      lastChars = chars;
      lastAt = now;
      inFlight = true;
      void this.emit(run.projectId, run.id, "step.progress", agent, { stepKey, chars })
        .catch(() => undefined)
        .finally(() => { inFlight = false; });
    };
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
    referenceFiles: { name: string; ext: string; sizeBytes: number; preview?: string }[] = [],
  ): Promise<RunDTO> {
    // 审查 F1-11: 项目回滚进行中拒绝新建 (回滚与建 run 共用项目锁, 防写面交错)。
    if (this.projectBusy.has(projectId)) {
      throw new AppError("RUN_ACTIVE", "项目正在回滚, 请稍后再提交");
    }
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
    // 审查 F1-9a: create 落库后的任一步抛错都必须把 run 收口为 failed 再上抛,
    // 不留「停在 queued 且 execute 永不启动、同 clientId 重试也不再启动」的悬挂。
    try {
      await this.deps.runs.updateState(run.id, { autoApprove, referenceFiles, leadAgent: lead, leadSpecified });
      await this.deps.runs.appendMessage({
        projectId, runId: run.id, role: "user", agent: null, content: input.requirement,
      });
      await this.emit(projectId, run.id, "run.created", lead, { requirement: input.requirement, leadAgent: lead });
      await this.emit(projectId, run.id, "message.created", null, { role: "user" });
    } catch (e) {
      await this.failRun(run.id, e).catch(() => undefined);
      throw e;
    }
    void this.execute(run.id, autoApprove).catch((e) => {
      logError("runner", `execute ${run.id} crashed`, e);
    });
    // 回读一次: DTO 的 leadAgent 投影自 state, 须在 updateState 后取
    return (await this.deps.runs.get(run.id)) ?? run;
  }

  private async routeAndClarify(
    run: RunDTO,
    lead: LeadAgent,
    leadSpecified: boolean,
    autoApprove: boolean,
  ): Promise<"continue" | "parked"> {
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
    if (decision.outcome === "abstain") {
      await this.setStatus(run, "answering");
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "agent", agent: lead,
        content: `需要更多信息: ${decision.reason}。请补充描述你想做的应用 (例如: 做一个待办事项应用)。`,
      });
      await this.emit(run.projectId, run.id, "message.created", lead, { role: "agent" });
      await this.setStatus(run, "succeeded");
      await this.emit(run.projectId, run.id, "run.completed", null, { status: "succeeded", phase: "stopped" });
      await this.flushUsage(run.id);
      return "parked";
    }
    const questions = clarifyQuestions(run.requirement ?? "");
    if (questions.length > 0 && !autoApprove) {
      const state = await this.deps.runs.getState(run.id);
      await this.deps.runs.updateState(run.id, { ...state, pendingClarify: questions });
      await this.flushUsageCheckpoint(run.id);
      await this.setStatus(run, "answering");
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "agent", agent: lead,
        content: `澄清一下: ${questions.join(" ")}`,
      });
      await this.emit(run.projectId, run.id, "message.created", lead, { role: "agent" });
      return "parked";
    }
    if (questions.length > 0 && autoApprove) {
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "system", agent: null,
        content: "澄清回合已按自动模式跳过, 使用默认字段继续。",
      });
      await this.emit(run.projectId, run.id, "message.created", null, { role: "system" });
    }
    return "continue";
  }

  // ---------- 主链 ----------
  private async execute(runId: string, autoApprove: boolean): Promise<void> {
    if (this.executing.has(runId)) return;
    this.executing.add(runId);
    try {
      const run = await this.deps.runs.get(runId);
      if (!run || run.status !== "queued") return;
      const lead: LeadAgent = run.leadAgent;
      const leadState = await this.deps.runs.getState(run.id);
      const leadSpecified = leadState["leadSpecified"] === true;
      const routed = await this.routeAndClarify(run, lead, leadSpecified, autoApprove);
      if (routed === "parked") return;

      this.checkStop(run.id);
      const base = run.kind === "iterate" ? await this.baseContext(run.projectId) : null;
      if (run.kind === "iterate" && !base) {
        await this.failRun(run.id, new AppError("INTERNAL", "迭代基线缺失: 项目有版本但基线 PRD/Spec 工件不可读"));
        return;
      }
      const prd = await producePrd(this.ctx, run, base?.prd ?? null);
      if (!prd) return;
      this.checkStop(run.id);
      const gate1 = await approvalGate(this.ctx, run, "prd", prd.artifactId, autoApprove);
      if (gate1 === "waiting") return;
      await specStage(this.ctx, run, prd.content, autoApprove, base);
    } catch (e) {
      if (e instanceof StopSignal) await this.finalizeCancelled(runId, "USER_STOPPED");
      else await this.failRun(runId, e);
    } finally {
      this.executing.delete(runId);
    }
  }

  /** 迭代基线: 当前版本 (回滚以新行落账, 故最新版本即当前版本) 对应 run 的最新 PRD/Spec 工件。
   * BE-P1-04: listArtifacts 按 created_at asc 排序, 破坏性驳回后会追加剔除版 Spec,
   * 必须取 .at(-1) 而非 .find(), 否则会复活已驳回的破坏性 Spec。 */
  private async baseContext(projectId: string): Promise<{ prd: Prd; spec: Spec; versionNo: number } | null> {
    const version = await this.deps.appData.latestVersion(projectId);
    if (!version?.runId) return null;
    const artifacts = await this.deps.runs.listArtifacts(version.runId);
    const prdArt = artifacts.filter((a) => a.kind === "prd").at(-1);
    const specArt = artifacts.filter((a) => a.kind === "spec").at(-1);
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
    // B2: 记步与发事件是两条独立写路径, 并发执行省一次串行往返;
    // 事件 seq 由落库单点分配, 并发不改变事件间相对顺序语义。
    await Promise.all([
      this.deps.runs.recordStep({ runId: run.id, stepKey, agent, kind, status: "started" }),
      this.emit(run.projectId, run.id, "step.started", agent, { stepKey }),
    ]);
    try {
      const out = await fn();
      await Promise.all([
        this.deps.runs.recordStep({ runId: run.id, stepKey, agent, kind, status: "completed", output: out }),
        this.emit(run.projectId, run.id, "step.completed", agent, { stepKey }),
      ]);
      return out;
    } catch (e) {
      // B1: 失败步必须落可读错误摘要 — 只记 stepKey 时失败根因无从追溯
      // (极致化轮实测: 真实 build 段失败根因 UNOBSERVED)。摘要同落
      // run_steps.output 与 step.failed 事件, 前端「详细记录」可达。
      const errorSummary = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      await this.deps.runs.recordStep({
        runId: run.id, stepKey, agent, kind, status: "failed",
        errorClass: e instanceof AppError ? e.code : "INTERNAL",
        output: { errorSummary },
      });
      await this.emit(run.projectId, run.id, "step.failed", agent, { stepKey, errorSummary });
      throw e;
    }
  }

  /** 用量记账 (只记不拦): 按每次调用实际模型即时折算增量 costCny (BE-P2-02),
   * 修复多角色不同模型共用末次模型单价造成的 3x 计费偏差。 */
  private noteUsage(runId: string, usage?: { model: string; promptTokens: number | null; completionTokens: number | null; cachedTokens?: number | null }): void {
    if (!usage) return;
    const prompt = usage.promptTokens ?? 0;
    const completion = usage.completionTokens ?? 0;
    const cached = usage.cachedTokens ?? 0;
    const callCost = costCnyFor(this.settings, usage.model, prompt, completion);
    const cur = this.usageByRun.get(runId) ?? {
      calls: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0,
      model: usage.model, costCny: 0, byModel: {},
    };
    cur.calls += 1;
    cur.promptTokens += prompt;
    cur.completionTokens += completion;
    cur.cachedTokens += cached;
    cur.model = usage.model;
    cur.costCny = Number((cur.costCny + callCost).toFixed(6));
    const bucket = cur.byModel[usage.model] ?? { calls: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costCny: 0 };
    bucket.calls += 1;
    bucket.promptTokens += prompt;
    bucket.completionTokens += completion;
    bucket.cachedTokens += cached;
    bucket.costCny = Number((bucket.costCny + callCost).toFixed(6));
    cur.byModel[usage.model] = bucket;
    this.usageByRun.set(runId, cur);
  }

  /** 增量冲刷已发生用量到 runs.state.usage 与 runs.cost_cny (BE-P2-02):
   * 停泊点 (awaiting_* / answering) 与终局复用本原语, 不丢失重启前已发生的用量。 */
  private async flushUsageCheckpoint(runId: string): Promise<void> {
    const delta = this.usageByRun.get(runId);
    this.usageByRun.delete(runId);
    if (!delta) return;
    try {
      const state = await this.deps.runs.getState(runId);
      const prev = (state["usage"] as Partial<RunUsageAcc> | undefined) ?? {};
      const mergedByModel: Record<string, ModelUsageBucket> = { ...(prev.byModel ?? {}) };
      for (const [m, b] of Object.entries(delta.byModel)) {
        const old = mergedByModel[m] ?? { calls: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costCny: 0 };
        mergedByModel[m] = {
          calls: old.calls + b.calls,
          promptTokens: old.promptTokens + b.promptTokens,
          completionTokens: old.completionTokens + b.completionTokens,
          cachedTokens: old.cachedTokens + b.cachedTokens,
          costCny: Number((old.costCny + b.costCny).toFixed(6)),
        };
      }
      const merged: RunUsageAcc = {
        calls: (prev.calls ?? 0) + delta.calls,
        promptTokens: (prev.promptTokens ?? 0) + delta.promptTokens,
        completionTokens: (prev.completionTokens ?? 0) + delta.completionTokens,
        cachedTokens: (prev.cachedTokens ?? 0) + delta.cachedTokens,
        model: delta.model,
        costCny: Number(((prev.costCny ?? 0) + delta.costCny).toFixed(6)),
        byModel: mergedByModel,
      };
      await this.deps.runs.updateState(runId, { ...state, usage: merged });
      if (delta.costCny > 0) await this.deps.runs.addCostCny(runId, delta.costCny);
    } catch {
      // 记账失败不拦截生成 (用户 22:31 令): 静默放弃本次落账
    }
  }

  private async flushUsage(runId: string): Promise<void> {
    this.stepCounts.delete(runId);
    // 终局清理 (审查 F1-2): stop 标记随任一终局路径 (成功/失败/取消) 一并
    // 清理, 不留在内存表中 (旧实现只在 finalizeCancelled 删, 成功路径泄漏)。
    this.stopRequested.delete(runId);
    await this.flushUsageCheckpoint(runId);
  }

  private checkStop(runId: string): void {
    if (this.stopRequested.has(runId)) throw new StopSignal();
  }

  private async finalizeCancelled(runId: string, klass: string): Promise<void> {
    await this.flushUsage(runId);
    const run = await this.deps.runs.get(runId);
    if (!run) return;
    // 终态吸收 (审查 F1-1): 已终结的 run 不重复落 cancelled、不重复发
    // run.completed (迟到的 StopSignal 与并发收口在此失效)。
    if (RUN_TERMINAL_STATUSES.includes(run.status)) return;
    await this.deps.runs.setStatus(runId, "cancelled", { class: klass });
    await this.emit(run.projectId, runId, "run.status", null, { status: "cancelled", phase: "stopped" });
    await this.emit(run.projectId, runId, "run.completed", null, { status: "cancelled", phase: "stopped" });
  }

  /**
   * 续跑段登记 (审查 F1-1/F1-6): 审批/澄清续跑与 execute 同口径进 executing —
   * stop() 因此能识别「有管线在跑」走协作取消, 并发续跑入口以占位互斥。
   * 同步占位成功返回 true; 已有管线在跑返回 false (调用方拒绝重复启动)。
   */
  private claimContinuation(runId: string): boolean {
    if (this.executing.has(runId)) return false;
    this.executing.add(runId);
    return true;
  }

  /** 续跑段执行体: 异常收口与 execute 同口径; 收口本身再抛错只记日志,
   * 不产生未处理拒绝 (审查 F1-13b)。调用前必须已 claimContinuation。 */
  private async runContinuation(run: RunDTO, body: () => Promise<void>): Promise<void> {
    try {
      await body();
    } catch (e) {
      try {
        if (e instanceof StopSignal) await this.finalizeCancelled(run.id, "USER_STOPPED");
        else await this.failRun(run.id, e);
      } catch (e2) {
        logError("runner", `continuation finalize ${run.id} crashed`, e2);
      }
    } finally {
      this.executing.delete(run.id);
    }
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
    // 审查 F1-6: 检查通过后先同步占位再进入任何 await — 并发 answer 中
    // 后到者在此被拒, 不出现两条管线同跑一个 run。
    if (!this.claimContinuation(runId)) {
      throw new AppError("CONFLICT_VERSION", "本 run 正在处理中, 请勿重复提交");
    }
    try {
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "user", agent: null,
        content: text ?? "(跳过澄清, 使用默认字段)",
      });
      await this.emit(run.projectId, run.id, "message.created", null, { role: "user" });
      // BE-P1-01: 持久化澄清回答到 runs.state, 供 producePrd 传入 Emma
      await this.deps.runs.updateState(runId, { ...state, pendingClarify: [], clarifyAnswer: text ?? null });
    } catch (e) {
      this.executing.delete(runId);
      throw e;
    }
    const autoApprove = state["autoApprove"] === true;
    void this.runContinuation(run, async () => {
      this.checkStop(run.id);
      const base = run.kind === "iterate" ? await this.baseContext(run.projectId) : null;
      // 审查 F1-7: 迭代基线缺失与 execute 同口径终局, 不静默降级全新生成。
      if (run.kind === "iterate" && !base) {
        await this.failRun(run.id, new AppError("INTERNAL", "迭代基线缺失: 项目有版本但基线 PRD/Spec 工件不可读"));
        return;
      }
      const prd = await producePrd(this.ctx, run, base?.prd ?? null);
      if (!prd) return;
      this.checkStop(run.id);
      const gate1 = await approvalGate(this.ctx, run, "prd", prd.artifactId, autoApprove);
      if (gate1 === "waiting") return;
      await specStage(this.ctx, run, prd.content, autoApprove, base);
    });
    return run;
  }

  /** 主动停止 (N06): 停泊态立即终结; 执行态在下一阶段边界协作取消。 */
  async stop(runId: string): Promise<RunDTO> {
    const run = await this.deps.runs.get(runId);
    if (!run) throw new AppError("NOT_FOUND", "run 不存在");
    if (RUN_TERMINAL_STATUSES.includes(run.status)) {
      throw new AppError("CONFLICT_VERSION", "run 已终结, 不可停止");
    }
    // 审查 F1-1: 有管线在跑 (含审批/澄清续跑段) 一律协作取消 — 先查
    // executing 再看停泊态, 不许在管线仍运行时抢先落 cancelled 终态。
    if (this.executing.has(runId)) {
      this.stopRequested.add(runId);
    } else {
      // BE-P2-08: 先写消息并发 message.created, 再终结发 run.completed, SSE 前端可即时呈现
      await this.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "system", agent: null,
        content: "已按用户要求停止本次生成。",
      });
      await this.emit(run.projectId, run.id, "message.created", null, { role: "system" });
      await this.finalizeCancelled(runId, "USER_STOPPED");
    }
    return (await this.deps.runs.get(runId))!;
  }

  private async finalizeApprovalReject(
    run: RunDTO, decided: ApprovalDTO, feedback: string | null, target?: "prd" | "spec",
  ): Promise<ApprovalDTO> {
    await this.flushUsage(run.id);
    await this.deps.runs.setStatus(run.id, "cancelled", {
      class: "APPROVAL_REJECTED", stage: target ?? decided.kind, feedback,
    });
    run.status = "cancelled";
    await this.emit(run.projectId, run.id, "run.status", null, { status: "cancelled", phase: "stopped" });
    await this.deps.runs.appendMessage({
      projectId: run.projectId, runId: run.id, role: "system", agent: null,
      content: `${(target ?? decided.kind) === "prd" ? "PRD" : "Spec"} 已被拒绝${feedback ? `: ${feedback}` : ""}。可修改需求后重新提交。`,
    });
    await this.emit(run.projectId, run.id, "message.created", null, { role: "system" });
    await this.emit(run.projectId, run.id, "run.completed", null, { status: "cancelled", phase: "stopped" });
    return decided;
  }

  private async resumeApprovedStage(run: RunDTO, decided: ApprovalDTO): Promise<void> {
    const state = await this.deps.runs.getState(run.id);
    const autoApprove = state["autoApprove"] === true;
    const base = run.kind === "iterate" ? await this.baseContext(run.projectId) : null;
    if (run.kind === "iterate" && !base) {
      await this.failRun(run.id, new AppError("INTERNAL", "迭代基线缺失: 项目有版本但基线 PRD/Spec 工件不可读"));
      return;
    }
    if (decided.kind === "prd") {
      const art = decided.artifactId
        ? (await this.deps.runs.getArtifact(decided.artifactId)) ?? (await this.deps.runs.latestArtifact(run.projectId, "prd"))
        : await this.deps.runs.latestArtifact(run.projectId, "prd");
      await specStage(this.ctx, run, prdSchema.parse(art?.content), autoApprove, base);
      return;
    }
    const art = decided.artifactId
      ? (await this.deps.runs.getArtifact(decided.artifactId)) ?? (await this.deps.runs.latestArtifact(run.projectId, "spec"))
      : await this.deps.runs.latestArtifact(run.projectId, "spec");
    await buildStage(this.ctx, run, specSchema.parse(art?.content), base, art?.id ?? decided.artifactId ?? null);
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
    const runBefore = await this.deps.runs.get(before.runId);
    if (!runBefore) throw new AppError("NOT_FOUND", "run 不存在");
    if (RUN_TERMINAL_STATUSES.includes(runBefore.status)) {
      throw new AppError("CONFLICT_VERSION", "run 已终结, 审批单不可再决策");
    }
    if (decision === "approve" && this.projectBusy.has(runBefore.projectId)) {
      throw new AppError("RUN_ACTIVE", "项目正在回滚, 请稍后再审批");
    }
    const decided = await this.deps.runs.decideApproval(approvalId, decision, feedback, false);
    if (!decided) throw new AppError("CONFLICT_VERSION", "审批单已决策, 不可重复决策");
    // BE-P1-13: decideApproval 落库后重读 run, 获取最新 slotReleased 状态, 防 sweepTimeouts 竞态
    const run = (await this.deps.runs.get(before.runId)) ?? runBefore;
    try {
      await this.emit(run.projectId, run.id, "approval.decided", null, {
        approvalId, decision, auto: false,
      });
      if (decided.kind === "destructive_migration") {
        return await this.decideDestructive(run, decided, decision);
      }
      if (decision === "reject") {
        return await this.finalizeApprovalReject(run, decided, feedback, target);
      }
      if (run.slotReleased) {
        const reacquired = await this.reacquireSlot(run, decided.kind);
        if (!reacquired) return decided;
      }
    } catch (e) {
      if (!this.executing.has(run.id)) {
        await this.failRun(run.id, e).catch(() => undefined);
      }
      throw e;
    }

    if (!this.claimContinuation(run.id)) {
      throw new AppError("CONFLICT_VERSION", "本 run 正在执行中, 请勿重复决策");
    }
    void this.runContinuation(run, () => this.resumeApprovedStage(run, decided));
    return decided;
  }

  /** 迟到批准的名额复查 (G1): 名额已被新 run 占用 → 本 run 以 SLOT_LOST 收口, 返回 false。 */
  private async reacquireSlot(run: RunDTO, stage: string): Promise<boolean> {
    const lost = async (reason: string): Promise<false> => {
      await this.flushUsage(run.id);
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
    } catch (e) {
      // BE-P1-13: 仅 PG 唯一约束冲突 (23505) 视作名额被抢占; 其余瞬态 DB 错误上抛
      if ((e as { code?: string })?.code === "23505") {
        return lost("收回名额时发现已被其他 run 占用, 本 run 关闭");
      }
      throw e;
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
    const claimed = this.claimContinuation(run.id);
    if (!claimed) {
      throw new AppError("CONFLICT_VERSION", "本 run 正在执行中, 请勿重复决策");
    }
    try {
      const state = await this.deps.runs.getState(run.id);
      const base = run.kind === "iterate" ? await this.baseContext(run.projectId) : null;
      if (run.kind === "iterate" && !base) {
        await this.failRun(run.id, new AppError("INTERNAL", "迭代基线缺失: 项目有版本但基线 PRD/Spec 工件不可读"));
        this.executing.delete(run.id);
        return decided;
      }
      // BE-P1-05: 优先按审批单 artifactId 消费 -> 本 run 最新 spec -> 项目最新 spec
      const runSpecs = await this.deps.runs.listArtifacts(run.id);
      const runLatestSpec = runSpecs.filter((a) => a.kind === "spec").at(-1);
      const art = (decided.artifactId ? await this.deps.runs.getArtifact(decided.artifactId) : null)
        ?? runLatestSpec
        ?? (await this.deps.runs.latestArtifact(run.projectId, "spec"));
      const spec = specSchema.parse(art?.content);
      if (decision === "approve") {
        await this.deps.runs.updateState(run.id, {
          ...state, pendingDestructive: null, destructiveResolution: "approved",
        });
        void this.runContinuation(run, async () => { await buildStage(this.ctx, run, spec, base, art?.id ?? null); });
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
      void this.runContinuation(run, async () => { await buildStage(this.ctx, run, clean, base, newArt.id); });
      return decided;
    } catch (e) {
      if (claimed) {
        this.executing.delete(run.id);
        await this.failRun(run.id, e).catch(() => undefined);
      }
      throw e;
    }
  }

  // ---------- 终局收口 ----------
  private async failRun(runId: string, e: unknown): Promise<void> {
    await this.flushUsage(runId);
    const run = await this.deps.runs.get(runId);
    // 终态吸收 (审查 F1-4): succeeded 同为吸收态 — 交付完成后的收尾异常
    // (消息/锚点/事件落账) 不许把已交付 run 改写为 failed。
    if (!run || RUN_TERMINAL_STATUSES.includes(run.status)) return;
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
  /**
   * 导出某一版的应用代码 (zip)。任何一版都能导 — 旧版不必先回滚;
   * 取的是该版提交里的 app 目录, 与当时交付的内容逐字节一致。
   */
  async exportVersion(projectId: string, no: number): Promise<{ filename: string; archive: Buffer }> {
    const version = await this.deps.appData.getVersion(projectId, no);
    if (!version) throw new AppError("NOT_FOUND", "这一版不存在");
    const name = `app-${projectId}-v${no}`;
    const readme = [
      `# 应用代码 (第 ${no} 版)`,
      "",
      "这是「应用工坊」为你生成的应用代码, 内容与这一版交付时完全一致。",
      "",
      "- web/index.html  应用页面: 界面与交互都在这一个文件里",
      "- db/schema.sql   数据表结构",
      "- app.json        应用说明: 名称与记录的信息项",
      "- server.mjs      运行脚本: 托管页面, 并把 /api/items 的读写转给平台的数据服务",
      "",
      "数据由平台托管, 不在这个包里。把代码拿到别处单独运行时, 需要自己提供",
      "/api/items 这组增删改查接口 (表结构见 db/schema.sql)。",
      "",
    ].join("\n");
    const archive = await gitArchiveZip(this.deps.sandbox.workdirFor(projectId), version.commitSha, "app", name, readme);
    return { filename: `${name}.zip`, archive };
  }

  /** 只读列举指定版本的生成应用源码与 Schema 清单。 */
  async listVersionFiles(projectId: string, versionNo: number): Promise<VersionFilesResponseDTO> {
    const version = await this.deps.appData.getVersion(projectId, versionNo);
    if (!version) throw new AppError("NOT_FOUND", "这一版不存在");
    const workdir = this.deps.sandbox.workdirFor(projectId);
    const files = await gitListVersionFiles(workdir, version.commitSha);
    return { versionNo: version.no, commitSha: version.commitSha, files };
  }

  private async validateRollbackTarget(
    projectId: string,
    targetNo: number,
  ): Promise<{ target: VersionDTO; latest: VersionDTO | null }> {
    if (this.projectBusy.has(projectId)) {
      throw new AppError("RUN_ACTIVE", "项目正在回滚, 请稍后再试");
    }
    const target = await this.deps.appData.getVersion(projectId, targetNo);
    if (!target) throw new AppError("NOT_FOUND", "目标版本不存在");
    const active = await this.deps.runs.getActive(projectId);
    if (active) throw new AppError("RUN_ACTIVE", "项目有进行中的 run, 不能回滚");
    const latest = await this.deps.appData.latestVersion(projectId);
    if (latest && latest.no === targetNo) {
      throw new AppError("CONFLICT_VERSION", "目标版本已是当前版本");
    }
    return { target, latest };
  }

  private async restoreVersionAppSettings(
    projectId: string,
    runId: string | null,
  ): Promise<Record<string, unknown> | null> {
    if (!runId) return null;
    const artifacts = await this.deps.runs.listArtifacts(runId);
    // BE-P1-04: 取该 run 最末一份 spec (含破坏性驳回后的剔除版)
    const specArt = artifacts.filter((a) => a.kind === "spec").at(-1);
    const parsed = specArt ? specSchema.safeParse(specArt.content) : null;
    if (!parsed?.success) return null;
    const settings = (await this.deps.appData.getProjectSettings(projectId)) ?? {};
    await this.deps.appData.updateProjectSettings(projectId, {
      ...settings,
      app: { appName: parsed.data.core.appName, entity: parsed.data.core.entity },
    });
    return settings;
  }

  private async compensateRollbackFailure(
    projectId: string,
    latest: VersionDTO,
    prevSettings: Record<string, unknown> | null,
  ): Promise<void> {
    try {
      const workdir = this.deps.sandbox.workdirFor(projectId);
      await gitCheckoutPaths(workdir, latest.commitSha, ["app"]);
      if (prevSettings !== null) {
        await this.deps.appData.updateProjectSettings(projectId, prevSettings);
      }
      await this.deps.sandbox.restart(projectId, sandboxStartOpts(this.settings, projectId));
    } catch (e2) {
      logError("runner", `rollback compensation ${projectId} failed`, e2);
    }
  }

  async rollback(projectId: string, targetNo: number): Promise<VersionDTO> {
    // 审查 F1-11: 回滚全程持项目锁 — 与并发回滚互斥, 与 createRun 互斥
    const { target, latest } = await this.validateRollbackTarget(projectId, targetNo);
    this.projectBusy.add(projectId);
    let checkedOut = false;
    let prevSettings: Record<string, unknown> | null = null;
    try {
      const workdir = this.deps.sandbox.workdirFor(projectId);
      await gitCheckoutPaths(workdir, target.commitSha, ["app"]);
      checkedOut = true;
      prevSettings = await this.restoreVersionAppSettings(projectId, target.runId);
      await this.deps.sandbox.restart(projectId, sandboxStartOpts(this.settings, projectId));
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
        branch, testResult: target.testResult,
        previewUrl: previewPathFor(this.settings.storage.masterKey, projectId),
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
    } catch (e) {
      if (checkedOut && latest) {
        await this.compensateRollbackFailure(projectId, latest, prevSettings);
      }
      throw e;
    } finally {
      this.projectBusy.delete(projectId);
    }
  }

  /**
   * 启动回收 (审查 F1-13): 进程重启后内存表 (executing/stopRequested) 已空,
   * DB 里停在执行态的 run 无人推进 — queued 重新拉起 execute, 其余执行态
   * 置 failed 并记 PROCESS_RESTARTED; 停泊态 (awaiting 与 answering) 不动,
   * 用户仍可继续决策/作答。返回被置 failed 的条数。
   */
  async recoverInterrupted(): Promise<number> {
    const EXECUTING_STATES: readonly string[] = [
      "routing", "planning_prd", "planning_spec", "building", "verifying", "repairing", "delivering",
    ];
    const nonTerminal = await this.deps.runs.listNonTerminal();
    let failed = 0;
    for (const r of nonTerminal) {
      if (r.status === "queued") {
        const state = await this.deps.runs.getState(r.id).catch(() => ({} as Record<string, unknown>));
        void this.execute(r.id, state["autoApprove"] === true).catch((e) => {
          logError("runner", `recover relaunch ${r.id} crashed`, e);
        });
      } else if (EXECUTING_STATES.includes(r.status)) {
        await this.failRun(r.id, new AppError("PROCESS_RESTARTED", "平台进程重启, 执行中的生成无法恢复, 已置失败; 可重新提交需求"));
        failed += 1;
      }
    }
    return failed;
  }

  // ---------- 审批超时扫描 (G1) ----------
  startSweeper(): void {
    if (this.sweepTimer) return;
    this.sweepTimer = setInterval(() => {
      void this.sweepTimeouts().catch((e) => logError("runner", "sweep failed", e));
    }, this.settings.pipeline.approvalSweepMs);
    this.sweepTimer.unref?.();
  }

  stopSweeper(): void {
    if (!this.sweepTimer) return;
    clearInterval(this.sweepTimer);
    this.sweepTimer = null;
  }

  async sweepTimeouts(): Promise<number> {
    if (this.sweeping) return 0;
    this.sweeping = true;
    try {
      const timedOut = await this.deps.runs.findTimedOutApprovals();
      let released = 0;
      for (const approval of timedOut) {
        const run = await this.deps.runs.get(approval.runId);
        if (!run || run.slotReleased) continue;
        // BE-P1-13: 仅原子抢占释放成功时才发超时事件与消息 (兼容旧 stub 返回 undefined)
        const didRelease = await this.deps.runs.markSlotReleased(run.id);
        if (didRelease === false) continue;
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
    } finally {
      this.sweeping = false;
    }
  }
}
