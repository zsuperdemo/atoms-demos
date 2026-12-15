/**
 * 阶段上下文 (B7): RunnerService 的阶段处理器拆为独立模块后, 共享面
 * 收敛为本接口 — 阶段函数只经 ctx 访问依赖与编排原语 (step/emit/
 * setStatus/noteUsage/progressSink); 类内状态 (步数/用量/停止标记)
 * 仍由 RunnerService 单点持有, 行为与契约不变。
 */
import type {
  AgentRole, DraftAgentRole, EventEnvelope, EventType, RunDTO, RunStatus,
} from "@atoms/shared";
import type { Settings } from "../../config/settings.js";
import type { RunsRepo } from "../../db/repositories/runs.repo.js";
import type { EventsRepo } from "../../db/repositories/events.repo.js";
import type { AppDataRepo } from "../../db/repositories/appdata.repo.js";
import type { EventBusPort } from "../../events/bus.js";
import type { DraftProgress, LLMProviderPort } from "../../agents/ports.js";
import type { QaJudgePort } from "../../agents/qa.js";
import type { SandboxDriverPort } from "../../sandbox/sandbox.service.js";

/** 管线依赖面 (组合根注入): 定义随阶段上下文单点落于此, runner.service 转出。 */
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

/** 用户主动停止 (N06): 阶段边界协作式取消, 不强杀进行中的原子步。 */
export class StopSignal extends Error {
  constructor() {
    super("STOP_REQUESTED");
  }
}

export interface StageContext {
  deps: RunnerDeps;
  settings: Settings;
  emit(
    projectId: string,
    runId: string | null,
    type: EventType,
    agent: AgentRole | null,
    data: unknown,
  ): Promise<void>;
  setStatus(run: RunDTO, status: RunStatus): Promise<void>;
  step<T>(
    run: RunDTO,
    stepKey: string,
    agent: NonNullable<EventEnvelope["agent"]>,
    kind: "llm" | "tool" | "gate",
    fn: () => Promise<T>,
  ): Promise<T>;
  noteUsage(runId: string, usage?: {
    model: string; promptTokens: number | null; completionTokens: number | null; cachedTokens?: number | null;
  }): void;
  progressSink(run: RunDTO, stepKey: string, agent: DraftAgentRole): DraftProgress;
  checkStop(runId: string): void;
  failRun(runId: string, e: unknown): Promise<void>;
  /** 用量落账冲刷 (run 终局前调用, 与 failRun/收尾同口径)。 */
  flushUsage(runId: string): Promise<void>;
  /** 停泊点用量快照落账 (BE-P2-02): 审批/澄清等待前落盘, 防止进程重启丢用量。 */
  flushUsageCheckpoint?(runId: string): Promise<void>;
}
