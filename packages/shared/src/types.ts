// 生命周期与领域状态词汇 (v4 定案 4.3): 全系统各只有一套。

/** 统一生命周期五相位; 各领域状态必须可投影到此。 */
export type LifecyclePhase = "starting" | "running" | "stopping" | "stopped" | "failed";

/** runs.status 全集 (与平台库 CHECK 约束同源, 改一处须同步迁移)。 */
export const RUN_STATUSES = [
  "queued", "routing", "planning_prd", "awaiting_prd", "planning_spec",
  "awaiting_spec", "building", "awaiting_destructive", "verifying",
  "repairing", "delivering", "answering",
  "succeeded", "succeeded_with_issues", "failed", "cancelled",
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUN_TERMINAL_STATUSES: readonly RunStatus[] = [
  "succeeded", "succeeded_with_issues", "failed", "cancelled",
];

export type UserRole = "user" | "guest" | "admin";

export interface UserDTO {
  id: string;
  email: string | null;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface ProjectSummaryDTO {
  id: string;
  name: string;
  status: "draft" | "building" | "ready" | "error";
  currentVersionNo: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeDTO {
  user: UserDTO;
  csrfToken: string;
  quota: { dailyBudgetCny: number; usedCny: number; activeRuns: number };
}
