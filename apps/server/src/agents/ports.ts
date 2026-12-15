import type { Prd, Spec } from "@atoms/shared";

export interface GeneratedFile {
  path: string;
  content: string;
}

/** 用量记账 (用户 22:31 令: 只记账不拦截; 落 run state 与 step output 供复盘)。 */
export interface UsageInfo {
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
  /** 命中上游前缀缓存的输入 token 数 (B5 可观测面): 上游不报时为 null。
   * 只记账不参与折算 (单价表口径不变)。 */
  cachedTokens?: number | null;
}

export interface ProviderDraft<T> {
  value: T;
  usage?: UsageInfo;
}

/**
 * 流式进度回调 (B4): 供应商在生成过程中报告已生成的累计字符数,
 * 供编排层转成阶段进度事件。只报进度不报原文 — 原文不进事件流,
 * 前端呈现为「已生成约 N 字」的增量状态。
 */
export type DraftProgress = (p: { chars: number }) => void;

/**
 * LLM 供应商端口 (定案 4.2 LlmProviderPort / E1 注册表):
 * Agent 只依赖本端口; 产物为未校验的 unknown, 由调用方经 Zod 契约校验后才采用。
 * 真实供应商适配器在 providers.ts 注册表登记一行接入, 不改 Agent 与编排。
 */
export interface LLMProviderPort {
  readonly id: string;
  /** Emma 的输入面: 一句话需求 → PRD 原始产物 */
  draftPrd(requirement: string, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>>;
  /** Emma 的迭代输入面 (P2): 现有 PRD + 变更需求 → 更新后的完整 PRD (实体名不变, 字段增量)。
   * 必填成员 (CS-S8): 两个实现均已实现, 不留须调用方功能探测的可选面。 */
  draftIterationPrd(base: Prd, requirement: string, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>>;
  /** Bob 的输入面: PRD → Spec 原始产物 */
  draftSpec(prd: Prd, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>>;
  /** Alex 的输入面: Spec → 应用页面文件 (简单核单文件页); 修复回合传入 QA 失败证据 */
  draftAppPage(
    spec: Spec,
    onProgress?: DraftProgress,
    repairContext?: { problems: string },
  ): Promise<ProviderDraft<GeneratedFile>>;
}
