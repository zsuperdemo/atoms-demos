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
