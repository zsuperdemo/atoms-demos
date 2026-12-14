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
}

export interface ProviderDraft<T> {
  value: T;
  usage?: UsageInfo;
}

/**
 * LLM 供应商端口 (定案 4.2 LlmProviderPort / E1 注册表):
 * Agent 只依赖本端口; 产物为未校验的 unknown, 由调用方经 Zod 契约校验后才采用。
 * 真实供应商适配器在 providers.ts 注册表登记一行接入, 不改 Agent 与编排。
 */
export interface LLMProviderPort {
  readonly id: string;
  /** Emma 的输入面: 一句话需求 → PRD 原始产物 */
  draftPrd(requirement: string): Promise<ProviderDraft<unknown>>;
  /** Emma 的迭代输入面 (P2): 现有 PRD + 变更需求 → 更新后的完整 PRD (实体名不变, 字段增量)。
   * 必填成员 (CS-S8): 两个实现均已实现, 不留须调用方功能探测的可选面。 */
  draftIterationPrd(base: Prd, requirement: string): Promise<ProviderDraft<unknown>>;
  /** Bob 的输入面: PRD → Spec 原始产物 */
  draftSpec(prd: Prd): Promise<ProviderDraft<unknown>>;
  /** Alex 的输入面: Spec → 应用页面文件 (简单核单文件页) */
  draftAppPage(spec: Spec): Promise<ProviderDraft<GeneratedFile>>;
}
