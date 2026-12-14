import type { Prd, Spec } from "@atoms/shared";

export interface GeneratedFile {
  path: string;
  content: string;
}

/**
 * LLM 供应商端口 (定案 4.2 LlmProviderPort / E1 注册表):
 * Agent 只依赖本端口; 产物为未校验的 unknown, 由调用方经 Zod 契约校验后才采用。
 * 真实供应商适配器在 providers.ts 注册表登记一行接入, 不改 Agent 与编排。
 */
export interface LLMProviderPort {
  readonly id: string;
  /** Emma 的输入面: 一句话需求 → PRD 原始产物 */
  draftPrd(requirement: string): Promise<unknown>;
  /** Bob 的输入面: PRD → Spec 原始产物 */
  draftSpec(prd: Prd): Promise<unknown>;
  /** Alex 的输入面: Spec → 应用页面文件 (简单核单文件页) */
  draftAppPage(spec: Spec): Promise<GeneratedFile>;
}
