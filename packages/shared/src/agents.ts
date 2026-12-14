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

/** Mike 路由结论: 三态含 abstain 出口 (定案 3.3, LESSONS-GUARD A2/A3)。 */
export type RouteDecision =
  | { outcome: "route"; kind: "create" | "iterate"; reason: string }
  | { outcome: "abstain"; kind: null; reason: string };
