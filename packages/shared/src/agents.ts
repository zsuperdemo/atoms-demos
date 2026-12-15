import { z } from "zod";

// Agent 结构化产物契约 (v4 定案 2.1 / 4.1): Agent 之间以结构化契约协作,
// 产物经 Zod 校验后才进入下一阶段; 校验失败是证据不足, 走降级阶梯 (P2),
// 不直接等同需求不可实现。

export const FIELD_TYPES = ["text", "integer", "decimal", "boolean", "date"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const fieldSpec = z.object({
  /** 程序标识 (snake_case), codegen 派生列名/字段名 */
  name: z.string().regex(/^[a-z][a-z0-9_]*$/).max(48),
  /** 展示名 */
  label: z.string().min(1).max(40),
  type: z.enum(FIELD_TYPES),
  required: z.boolean().default(false),
  /** 预设分类/状态候选项 (可选) */
  options: z.array(z.string().min(1).max(32)).min(2).max(12).optional(),
  /** 输入提示占位符 (可选) */
  placeholder: z.string().max(80).optional(),
});
export type FieldSpec = z.infer<typeof fieldSpec>;

/** Emma 产物: PRD (结构化)。acceptance 段消费者为 QA, 独立版本号 (定案 4.1)。 */
export const prdSchema = z.object({
  version: z.literal(1),
  title: z.string().min(1).max(80),
  summary: z.string().min(1).max(500),
  entity: z.object({
    name: z.string().regex(/^[a-z][a-z0-9_]*$/).max(48),
    label: z.string().min(1).max(40),
    fields: z.array(fieldSpec).min(1).max(12),
  }),
  features: z.array(z.string().min(1).max(120)).min(1).max(8),
  acceptance: z.array(z.string().min(1).max(160)).min(1).max(8),
});
export type Prd = z.infer<typeof prdSchema>;

/** Bob 产物: Spec 按读者拆三段 (定案 4.1): SpecCore / FilePlan / DepsDeclaration。 */
export const specCore = z.object({
  appName: z.string().min(1).max(80),
  entity: z.object({
    name: z.string().regex(/^[a-z][a-z0-9_]*$/).max(48),
    label: z.string().min(1).max(40),
    table: z.string().regex(/^[a-z][a-z0-9_]*$/).max(48),
    fields: z.array(fieldSpec).min(1).max(12),
  }),
  endpoints: z.array(
    z.object({
      method: z.enum(["GET", "POST", "PUT", "DELETE"]),
      path: z.string().min(1).max(80),
      purpose: z.string().min(1).max(80),
    }),
  ).min(1).max(8),
  pages: z.array(
    z.object({
      path: z.string().min(1).max(80),
      purpose: z.string().min(1).max(80),
    }),
  ).min(1).max(4),
  design: z.object({
    /** 生成应用主色种子 (定案 5.4 M2: Spec design 字段, codegen 派生项目级 DESIGN) */
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    density: z.enum(["comfortable", "compact"]),
  }),
});
export type SpecCore = z.infer<typeof specCore>;

export const filePlanItem = z.object({
  path: z.string().min(1).max(160),
  /** codegen = 确定性派生; alex = 编码 Agent 生成; template = 模板运行时骨架拷贝 */
  generator: z.enum(["codegen", "alex", "template"]),
  /** FilePlan 依赖分型 (定案 4.4): narrow = 只依赖签名者, 可并行; wide = 汇合文件, 单写者 */
  dependency: z.enum(["narrow", "wide"]),
  purpose: z.string().min(1).max(120),
});
export type FilePlanItem = z.infer<typeof filePlanItem>;

export const specSchema = z.object({
  version: z.literal(1),
  core: specCore,
  filePlan: z.array(filePlanItem).min(1).max(16),
  deps: z.object({
    /** 生成应用依赖声明; 简单核固定模板运行时, 只许空或模板既有依赖 */
    packages: z.array(z.string().max(64)).max(8),
  }),
});
export type Spec = z.infer<typeof specSchema>;

/**
 * 智能体角色全集 (entropy EG-04 单点真源): 角色集合只许在此定义,
 * server (settings 角色模型表) 与 web (humanize 呈现表) 一律派生或
 * 引用, 禁止任何一端本地再写一份角色名单 (arch.fitness R11 守门)。
 */

/**
 * 可被 @ 指定的主导智能体 (对齐附录 N11): 被指定者在该轮担任路由与解说,
 * 其余环节 (PRD/Spec/构建/QA) 协作分工不变; 未指定时沿用 Mike 路由。
 * QA 是判定环节而非主导候选, 不入此枚举 (附录重点判定: QA 保持独立)。
 */
export const AGENT_ROLES = ["mike", "emma", "bob", "alex", "qa"] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

/** 起草型角色: 真正调用 LLM 起草 PRD/Spec/页面的子集 (mike 只路由、
 * qa 只判定, 均不起草); 由全集派生, 不另立名单。 */
export type DraftAgentRole = Exclude<AgentRole, "mike" | "qa">;

export const LEAD_AGENTS = ["mike", "emma", "bob", "alex"] as const;
export type LeadAgent = (typeof LEAD_AGENTS)[number];

export const LEAD_AGENT_NAMES: Record<LeadAgent, string> = {
  mike: "Mike",
  emma: "Emma",
  bob: "Bob",
  alex: "Alex",
};

/** Mike 路由结论: 三态含 abstain 出口 (定案 3.3, LESSONS-GUARD A2/A3)。 */
export type RouteDecision =
  | { outcome: "route"; kind: "create" | "iterate"; reason: string }
  | { outcome: "abstain"; kind: null; reason: string };

/**
 * QA 判定报告 (P2 三态合成, 定案 3.3 / LESSONS-GUARD A2/A3/G2):
 * 每项检查独立三态; abstain 表示证据不足 (没看清), 与 fail (有证伪证据) 严格区分,
 * 逐级原样传播, 禁止在合成/记账层压成 fail。合成规则 (G2):
 * 任一 fail → 整体 fail (一票否决, 不被平均冲过); 无 fail 而有 abstain → 整体 abstain
 * (unknown 单列计数, 不计入 pass 分母); 全 pass → pass。
 */
export const QA_VERDICTS = ["pass", "fail", "abstain"] as const;
export type QaVerdict = (typeof QA_VERDICTS)[number];

export const QA_CHECK_NAMES = ["smoke", "contract", "ui"] as const;
export type QaCheckName = (typeof QA_CHECK_NAMES)[number];

export const qaCheckResultSchema = z.object({
  name: z.enum(QA_CHECK_NAMES),
  verdict: z.enum(QA_VERDICTS),
  /** 判定证据原文摘要 (取证面与结论, C6) */
  evidence: z.string().min(1).max(500),
});
export type QaCheckResult = z.infer<typeof qaCheckResultSchema>;

export const qaReportSchema = z.object({
  version: z.literal(1),
  status: z.enum(QA_VERDICTS),
  checks: z.array(qaCheckResultSchema).min(1).max(8),
  /** abstain 项数: 单列计数, 不进 pass/fail 分母 (G2) */
  unknownCount: z.number().int().min(0),
  passCount: z.number().int().min(0),
  failCount: z.number().int().min(0),
});
export type QaReport = z.infer<typeof qaReportSchema>;
