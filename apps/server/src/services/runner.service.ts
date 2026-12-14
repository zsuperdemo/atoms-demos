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
  type Spec,
  type VersionDTO,
} from "@atoms/shared";
import { costCnyFor, type Settings } from "../config/settings.js";
import type { EventBusPort } from "../events/bus.js";
import type { DraftProgress } from "../agents/ports.js";
import { routeRequirement } from "../agents/mike.js";
import { stripDestructiveChanges } from "../codegen/codegen.js";
import { appTokenFor } from "../lib/app-token.js";
import { logError } from "../lib/log.js";
import { StopSignal, type RunnerDeps, type StageContext } from "./runner/stage-context.js";
import { producePrd } from "./runner/prd.stage.js";
import { specStage } from "./runner/spec.stage.js";
import { approvalGate } from "./runner/gates.js";
import { buildStage } from "./runner/build.stage.js";
import { gitBranch, gitCheckoutPaths, commitWithRetry, gitCommitAll } from "./runner/git.js";

export type { RunnerDeps };
export { gitBranch, gitCheckoutPaths, commitWithRetry, gitCommitAll };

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

/**
 * 生成管线编排 (简单核): queued → routing → planning_prd → awaiting_prd →
 * planning_spec → awaiting_spec → building → verifying → delivering → succeeded。
 * B7 拆分: 阶段处理器在 services/runner/ 子模块 (prd/spec/build/gates),
 * 本类保留编排主链、公开 API 与类内状态, 经 StageContext 与阶段函数协作。
 */
export class RunnerService {
  private sweepTimer: NodeJS.Timeout | null = null;
  private readonly executing = new Set<string>();
  private readonly stopRequested = new Set<string>();
  private readonly stepCounts = new Map<string, number>();
  private readonly usageByRun = new Map<string, { calls: number; promptTokens: number; completionTokens: number; cachedTokens: number; model: string }>();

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
      platformInternalUrl: () => this.platformInternalUrl(),
      checkStop: (runId) => this.checkStop(runId),
      failRun: (runId, e) => this.failRun(runId, e),
      flushUsage: (runId) => this.flushUsage(runId),
    };
  }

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
    agent: AgentRole | null,
    data: unknown,
  ): Promise<void> {
    const env = await this.deps.events.append({ projectId, runId, type, agent, data });
    this.deps.bus.publish(env);
  }

  /**
   * B4 流式进度汇: 供应商增量回调 → step.progress 事件。节流口径:
   * 累计字数每多 400 字或距上次满 800ms 才发一条 (一条 run 的三个
   * LLM 步合计至多数十条, 不淹事件流); 只报字数不报原文。
   */
  private progressSink(run: RunDTO, stepKey: string, agent: DraftAgentRole): DraftProgress {
    let lastChars = 0;
    let lastAt = 0;
    return ({ chars }) => {
      const now = Date.now();
      if (chars - lastChars < 400 && now - lastAt < 800) return;
      lastChars = chars;
      lastAt = now;
      void this.emit(run.projectId, run.id, "step.progress", agent, { stepKey, chars })
        .catch(() => undefined);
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
      logError("runner", `execute ${run.id} crashed`, e);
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

  /** 用量记账 (只记不拦): 累加到内存, run 终局时落 state; 记账失败不拦截生成。
   * cachedTokens (B5) 同点累加落 state.usage, 供前缀缓存效果对账。 */
  private noteUsage(runId: string, usage?: { model: string; promptTokens: number | null; completionTokens: number | null; cachedTokens?: number | null }): void {
    if (!usage) return;
    const cur = this.usageByRun.get(runId) ?? { calls: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, model: usage.model };
    cur.calls += 1;
    cur.promptTokens += usage.promptTokens ?? 0;
    cur.completionTokens += usage.completionTokens ?? 0;
    cur.cachedTokens += usage.cachedTokens ?? 0;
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
        const prd = await producePrd(this.ctx, run, base?.prd ?? null);
        if (!prd) return;
        this.checkStop(run.id);
        const gate1 = await approvalGate(this.ctx, run, "prd", prd.artifactId, autoApprove);
        if (gate1 === "waiting") return;
        await specStage(this.ctx, run, prd.content, autoApprove, base);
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
          await specStage(this.ctx, run, prd, autoApprove, base);
        } else {
          const art = await this.deps.runs.latestArtifact(run.projectId, "spec");
          const spec = specSchema.parse(art?.content);
          await buildStage(this.ctx, run, spec, base);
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
        await buildStage(this.ctx, run, effective, base);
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

  // ---------- 终局收口 ----------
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
      void this.sweepTimeouts().catch((e) => logError("runner", "sweep failed", e));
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
