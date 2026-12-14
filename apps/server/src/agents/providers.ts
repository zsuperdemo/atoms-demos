import { AppError } from "@atoms/shared";
import type { Settings } from "../config/settings.js";
import type { LLMProviderPort } from "./ports.js";
import { DeterministicFakeProvider } from "./fake.provider.js";
import { FastCodeProvider } from "./fastcode.provider.js";

/**
 * 供应商注册表 (E1): 新增供应商 = 在此登记一行 + 一个 Adapter 文件,
 * 不改 Agent 与编排。默认 fake (测试替身, 可复现); fastcode 为用户定案的
 * 自建中转 (22:31 令), 经 LLM_PROVIDER=fastcode 切换, key 只从 env 注入。
 */
export const PROVIDER_REGISTRY: Record<string, (settings: Settings) => LLMProviderPort> = {
  fake: () => new DeterministicFakeProvider(),
  fastcode: (settings) => {
    if (!settings.llm.fastcodeApiKey) {
      throw new AppError(
        "VALIDATION_FAILED",
        "LLM_PROVIDER=fastcode 但 FASTCODE_API_KEY 未注入 (只从服务端 env 读)",
      );
    }
    return new FastCodeProvider({
      baseUrl: settings.llm.fastcodeBaseUrl,
      apiKey: settings.llm.fastcodeApiKey,
      model: settings.llm.model,
      roleModels: settings.llm.roleModels,
      timeoutMs: settings.llm.requestTimeoutMs,
    });
  },
};

export function createProvider(settings: Settings): LLMProviderPort {
  const factory = PROVIDER_REGISTRY[settings.llm.provider];
  if (!factory) {
    throw new Error(`LLM_PROVIDER 未注册: "${settings.llm.provider}" (可选: ${Object.keys(PROVIDER_REGISTRY).join(", ")})`);
  }
  return factory(settings);
}
