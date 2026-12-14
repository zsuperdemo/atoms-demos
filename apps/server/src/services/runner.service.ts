import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  AppError,
  prdSchema,
  specSchema,
  type ApprovalDTO,
  type CreateRunInput,
  type EventType,
  type LifecyclePhase,
  type Prd,
  type RunDTO,
  type RunStatus,
  type Spec,
} from "@atoms/shared";
import type { Settings } from "../config/settings.js";
import type { RunsRepo } from "../db/repositories/runs.repo.js";
import type { EventsRepo } from "../db/repositories/events.repo.js";
import type { AppDataRepo } from "../db/repositories/appdata.repo.js";
import type { EventBusPort } from "../events/bus.js";
import type { LLMProviderPort } from "../agents/ports.js";
import { routeRequirement } from "../agents/mike.js";
import { runCodegen } from "../codegen/codegen.js";
import { appTokenFor } from "../lib/app-token.js";
import type { SandboxDriverPort } from "../sandbox/sandbox.service.js";

const execFileP = promisify(execFile);

/** 用户主动停止 (N06): 阶段边界协作式取消, 不强杀进行中的原子步。 */
class StopSignal extends Error {
  constructor() {
    super("STOP_REQUESTED");
  }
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
    const run = await this.deps.runs.create({
      projectId,
      kind: "create",
      requirement: input.requirement,
      clientId: input.clientId,
      budgetCny: this.settings.pipeline.runBudgetCny,
    });
    const autoApprove = input.autoApprove ?? this.settings.pipeline.autoApprove;
    // run 上下文: 审批模式与参考文件摘要+引用 (N07: 不整文件塞入, 只记摘要)
    await this.deps.runs.updateState(run.id, { autoApprove, referenceFiles });
    await this.deps.runs.appendMessage({
      projectId, runId: run.id, role: "user", agent: null, content: input.requirement,
    });
    await this.emit(projectId, run.id, "run.created", null, { requirement: input.requirement });
    await this.emit(projectId, run.id, "message.created", null, { role: "user" });
    void this.execute(run.id, autoApprove).catch((e) => {
      console.error(`[runner] execute ${run.id} crashed`, e);
    });
    return run;
  }

  // ---------- 主链 ----------
  private async execute(runId: string, autoApprove: boolean): Promise<void> {
    if (this.executing.has(runId)) return;
    this.executing.add(runId);
    try {
      const run = await this.deps.runs.get(runId);
      if (!run || run.status !== "queued") return;
      await this.setStatus(run, "routing");
      const decision = await this.step(run, "mike.route", "mike", "llm", async () =>
        routeRequirement(run.requirement ?? "", false),
      );
      this.checkStop(run.id);
      if (decision.outcome === "route") {
        const questions = clarifyQuestions(run.requirement ?? "");
        if (questions.length > 0 && !autoApprove) {
          // 澄清回合 (N01): 停 answering 等待回答/跳过; 自动模式直接跳过并留痕
          const state = await this.deps.runs.getState(run.id);
          await this.deps.runs.updateState(run.id, { ...state, pendingClarify: questions });
          await this.setStatus(run, "answering");
          await this.deps.runs.appendMessage({
            projectId: run.projectId, runId: run.id, role: "agent", agent: "mike",
            content: `澄清一下: ${questions.join(" ")}`,
          });
          await this.emit(run.projectId, run.id, "message.created", "mike", { role: "agent" });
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
          projectId: run.projectId, runId: run.id, role: "agent", agent: "mike",
          content: `需要更多信息: ${decision.reason}。请补充描述你想做的应用 (例如: 做一个待办事项应用)。`,
        });
        await this.emit(run.projectId, run.id, "message.created", "mike", { role: "agent" });
        await this.setStatus(run, "succeeded");
        await this.emit(run.projectId, run.id, "run.completed", null, { status: "succeeded", phase: "stopped" });
        return;
      }

      this.checkStop(run.id);
      const prd = await this.producePrd(run);
      if (!prd) return;
      this.checkStop(run.id);
      const gate1 = await this.gate(run, "prd", prd.artifactId, autoApprove);
      if (gate1 === "waiting") return;
      await this.specStage(run, prd.content, autoApprove);
    } catch (e) {
      if (e instanceof StopSignal) await this.finalizeCancelled(runId, "USER_STOPPED");
      else await this.failRun(runId, e);
    } finally {
      this.executing.delete(runId);
    }
  }

  private async step<T>(
    run: RunDTO,
    stepKey: string,
    agent: string,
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
    await this.emit(run.projectId, run.id, "step.started", agent as never, { stepKey });
    try {
      const out = await fn();
      await this.deps.runs.recordStep({ runId: run.id, stepKey, agent, kind, status: "completed", output: out });
      await this.emit(run.projectId, run.id, "step.completed", agent as never, { stepKey });
      return out;
    } catch (e) {
      await this.deps.runs.recordStep({
        runId: run.id, stepKey, agent, kind, status: "failed",
        errorClass: e instanceof AppError ? e.code : "INTERNAL",
      });
      await this.emit(run.projectId, run.id, "step.failed", agent as never, { stepKey });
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
    try {
      const state = await this.deps.runs.getState(runId);
      await this.deps.runs.updateState(runId, { ...state, usage });
    } catch {
      // 记账失败不拦截生成 (用户 22:31 令): 静默放弃本次落账
    }
  }

  /** Emma: PRD 产出 + 契约校验 (失败重试 1 次, 再败 CONTRACT_INVALID 终局; 降级阶梯 P2)。 */
  private async producePrd(run: RunDTO): Promise<{ content: Prd; artifactId: string } | null> {
    await this.setStatus(run, "planning_prd");
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const content = await this.step(run, `emma.prd.${attempt}`, "emma", "llm", async () => {
          const draft = await this.deps.provider.draftPrd(run.requirement ?? "");
          this.noteUsage(run.id, draft.usage);
          return prdSchema.parse(draft.value);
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

  /** Bob: Spec 产出 + 分段校验 (同 PRD 口径)。 */
  private async specStage(run: RunDTO, prd: Prd, autoApprove: boolean): Promise<void> {
    await this.setStatus(run, "planning_spec");
    let spec: Spec | null = null;
    let artifactId: string | null = null;
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2 && !spec; attempt++) {
      try {
        spec = await this.step(run, `bob.spec.${attempt}`, "bob", "llm", async () => {
          const draft = await this.deps.provider.draftSpec(prd);
          this.noteUsage(run.id, draft.usage);
          return specSchema.parse(draft.value);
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
    await this.buildStage(run, spec);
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
        const prd = await this.producePrd(run);
        if (!prd) return;
        this.checkStop(run.id);
        const gate1 = await this.gate(run, "prd", prd.artifactId, autoApprove);
        if (gate1 === "waiting") return;
        await this.specStage(run, prd.content, autoApprove);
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
      const active = await this.deps.runs.getActive(run.projectId);
      if (active && active.id !== run.id) {
        await this.deps.runs.setStatus(run.id, "cancelled", {
          class: "SLOT_LOST", stage: decided.kind,
          reason: "审批超时后项目名额已被新 run 占用, 本 run 关闭",
        });
        await this.emit(run.projectId, run.id, "run.status", null, { status: "cancelled", phase: "stopped" });
        await this.emit(run.projectId, run.id, "run.completed", null, { status: "cancelled", phase: "stopped" });
        return decided;
      }
      try {
        await this.deps.runs.markSlotAcquired(run.id);
      } catch {
        await this.deps.runs.setStatus(run.id, "cancelled", {
          class: "SLOT_LOST", stage: decided.kind,
          reason: "收回名额时发现已被其他 run 占用, 本 run 关闭",
        });
        await this.emit(run.projectId, run.id, "run.status", null, { status: "cancelled", phase: "stopped" });
        await this.emit(run.projectId, run.id, "run.completed", null, { status: "cancelled", phase: "stopped" });
        return decided;
      }
    }

    void (async () => {
      try {
        const state = await this.deps.runs.getState(run.id);
        const autoApprove = state["autoApprove"] === true;
        if (decided.kind === "prd") {
          const art = await this.deps.runs.latestArtifact(run.projectId, "prd");
          const prd = prdSchema.parse(art?.content);
          await this.specStage(run, prd, autoApprove);
        } else {
          const art = await this.deps.runs.latestArtifact(run.projectId, "spec");
          const spec = specSchema.parse(art?.content);
          await this.buildStage(run, spec);
        }
      } catch (e) {
        if (e instanceof StopSignal) await this.finalizeCancelled(run.id, "USER_STOPPED");
        else await this.failRun(run.id, e);
      }
    })();
    return decided;
  }

  // ---------- building / verifying / delivering ----------
  private async buildStage(run: RunDTO, spec: Spec): Promise<void> {
    await this.setStatus(run, "building");
    const projectId = run.projectId;
    const generated = await this.step(run, "alex.build", "alex", "tool", async () => {
      const cg = runCodegen(projectId, spec);
      const pageDraft = await this.deps.provider.draftAppPage(spec);
      this.noteUsage(run.id, pageDraft.usage);
      const files = [...cg.files, pageDraft.value];
      const appDir = await this.deps.sandbox.writeAppFiles(projectId, files);
      await this.deps.appData.applySchemaSql(cg.schemaSql);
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
    await this.step(run, "qa.smoke", "qa", "gate", async () => {
      const base = generated.previewUrl;
      const home = await fetch(base);
      if (!home.ok) throw new AppError("INTERNAL", `预览首页 HTTP ${home.status}`);
      const html = await home.text();
      if (!html.includes(spec.core.appName)) throw new AppError("INTERNAL", "预览首页未包含应用名");
      // 冒烟写入一行 → 列表读回 → 删除清理 (不污染用户数据)
      const sample: Record<string, unknown> = {};
      for (const f of spec.core.entity.fields) {
        if (f.name === "id" || f.name === "created_at" || f.name === "updated_at") continue;
        sample[f.name] =
          f.type === "text" ? "冒烟示例" : f.type === "integer" ? 1 : f.type === "decimal" ? 1.5 : f.type === "boolean" ? false : "2026-01-01";
      }
      const created = await fetch(`${base}api/items`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sample),
      });
      if (!created.ok) throw new AppError("INTERNAL", `冒烟写入 HTTP ${created.status}`);
      const createdBody = (await created.json()) as { data: { item: { id: number } } };
      const list = await fetch(`${base}api/items`);
      const listBody = (await list.json()) as { data: { items: { id: number }[] } };
      if (!listBody.data.items.some((i) => i.id === createdBody.data.item.id)) {
        throw new AppError("INTERNAL", "冒烟写入后列表未读回");
      }
      await fetch(`${base}api/items/${createdBody.data.item.id}`, { method: "DELETE" });
      return { smoke: "passed" };
    });
    await this.emit(run.projectId, run.id, "preview.ready", "qa", { url: generated.previewUrl });

    await this.setStatus(run, "delivering");
    const versionNo = await this.step(run, "alex.deliver", "alex", "tool", async () => {
      const workdir = this.deps.sandbox.workdirFor(projectId);
      const sha = await gitCommitAll(workdir, `feat: generate ${spec.core.appName} (run ${run.id})`);
      const branch = await gitBranch(workdir);
      // 版本卡测试结果 (N03): QA 三态结论口径 — 本批冒烟为 gate 结果,
      // contract/ui 未跑记 not_run (不以 boolean 冒充, G2), unknown 单列计数
      const testResult = {
        status: "pass",
        unknownCount: 0,
        detail: { smoke: "pass", contract: "not_run", ui: "not_run" },
      };
      const no = await this.deps.appData.createVersion({
        projectId, commitSha: sha, migrationNo: 1, runId: run.id,
        summary: `${spec.core.appName} — ${run.requirement ?? ""}`,
        branch, testResult, previewUrl: generated.previewUrl,
      });
      await this.deps.appData.setCurrentVersion(projectId, no);
      await this.deps.appData.setProjectStatus(projectId, "ready");
      return no;
    });
    await this.emit(run.projectId, run.id, "version.created", "alex", { versionNo });
    await this.setStatus(run, "succeeded");
    await this.deps.runs.appendMessage({
      projectId, runId: run.id, role: "agent", agent: "alex",
      content: `生成完成: ${spec.core.appName} 已启动预览 (版本 ${versionNo}), 可在右侧预览中交互, 数据已持久化。`,
    });
    await this.emit(run.projectId, run.id, "message.created", "alex", { role: "agent" });
    await this.flushUsage(run.id);
    await this.emit(run.projectId, run.id, "run.completed", null, { status: "succeeded", phase: "stopped" });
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
