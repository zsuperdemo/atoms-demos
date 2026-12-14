import { z } from "zod";

// API 输入 schema (v3 第十二章约定: 前后端共用同一份 Zod)。

export const registerInput = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(64),
});
export type RegisterInput = z.infer<typeof registerInput>;

export const loginInput = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginInput>;

export const createProjectInput = z.object({
  clientId: z.string().uuid(),
  name: z.string().min(1).max(80).optional(),
  templateId: z.string().max(64).optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectInput>;

export interface ApiOk<T> {
  data: T;
}

export const createRunInput = z.object({
  /** 提交幂等键 (E3): 同项目同 clientId 重复提交返回同一 run */
  clientId: z.string().uuid(),
  requirement: z.string().min(1).max(2000),
  /** 简单核审批自动通过开关 (定案 2.2: 审批点可自动跳过); 缺省走 Settings 默认 */
  autoApprove: z.boolean().optional(),
  /** @ 指定本轮主导智能体 (对齐附录 N11); 缺省或需求文本无 @ 前缀时由 Mike 路由 */
  leadAgent: z.enum(["mike", "emma", "bob", "alex"]).optional(),
});
export type CreateRunInput = z.infer<typeof createRunInput>;

export const approvalDecisionInput = z.object({
  decision: z.enum(["approve", "reject"]),
  feedback: z.string().max(1000).optional(),
  /** 分项驳回 (对齐附录 N02): reject 时指明驳回对象, 缺省为审批单自身 kind */
  target: z.enum(["prd", "spec"]).optional(),
});
export type ApprovalDecisionInput = z.infer<typeof approvalDecisionInput>;
