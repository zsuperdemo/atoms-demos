import type { LeadAgent, RouteDecision } from "@atoms/shared";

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

/** 剥离需求开头的 @mention 前缀及紧随分隔符 (BE-P2-01): 长度判定只看真实需求正文。 */
export function stripLeadMention(requirement: string): string {
  return requirement.trim().replace(LEAD_MENTION_RE, "").replace(/^[\s,，。、:：;；]+/, "").trim();
}

/**
 * Mike 路由 (定案 3.3): 确定性规则 + abstain 出口。
 * 小模型/低置信场景在真实供应商接入后仍走本规则兜底, 不默认 iterate
 * (默认 iterate 是把弃权压成具体类别, LESSONS-GUARD A2)。
 */
export function routeRequirement(requirement: string, hasVersion: boolean): RouteDecision {
  const t = stripLeadMention(requirement);
  if (t.length < 4) {
    return { outcome: "abstain", kind: null, reason: "需求描述过短, 无法确定要生成的应用类型" };
  }
  return hasVersion
    ? { outcome: "route", kind: "iterate", reason: "项目已有版本, 本次按迭代处理" }
    : { outcome: "route", kind: "create", reason: "项目尚无版本, 本次按新建处理" };
}
