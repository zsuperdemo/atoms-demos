import type { RouteDecision } from "@atoms/shared";

/**
 * Mike 路由 (定案 3.3): 确定性规则 + abstain 出口。
 * 小模型/低置信场景在真实供应商接入后仍走本规则兜底, 不默认 iterate
 * (默认 iterate 是把弃权压成具体类别, LESSONS-GUARD A2)。
 */
export function routeRequirement(requirement: string, hasVersion: boolean): RouteDecision {
  const t = requirement.trim();
  if (t.length < 4) {
    return { outcome: "abstain", kind: null, reason: "需求描述过短, 无法确定要生成的应用类型" };
  }
  return hasVersion
    ? { outcome: "route", kind: "iterate", reason: "项目已有版本, 本次按迭代处理" }
    : { outcome: "route", kind: "create", reason: "项目尚无版本, 本次按新建处理" };
}
