import type { Settings } from "../config/settings.js";
import type { LLMProviderPort } from "./ports.js";
import { DeterministicFakeProvider } from "./fake.provider.js";

/**
 * 供应商注册表 (E1): 新增供应商 = 在此登记一行 + 一个 Adapter 文件,
 * 不改 Agent 与编排。真实供应商待用户定选型与额度后接入 (定案 3.4/七节)。
 */
export const PROVIDER_REGISTRY: Record<string, () => LLMProviderPort> = {
  fake: () => new DeterministicFakeProvider(),
};

export function createProvider(settings: Settings): LLMProviderPort {
  const factory = PROVIDER_REGISTRY[settings.llm.provider];
  if (!factory) {
    throw new Error(`LLM_PROVIDER 未注册: "${settings.llm.provider}" (可选: ${Object.keys(PROVIDER_REGISTRY).join(", ")})`);
  }
  return factory();
}
