import type { AgentRole } from "./agents.js";

// 事件信封 (v4 定案 4.1): data 为判别联合, 按 type 收窄。
// 生产者与消费者同批交付 (LESSONS-GUARD B3): 平台前端时间线消费全部 type。

/** 事件类型单点真源 (D5): 类型与运行时清单同源派生, 消费者 (前端 SSE 订阅等) 禁止再手抄一份清单。 */
export const EVENT_TYPES = [
  "run.created",
  "run.status",
  "step.started",
  "step.progress",
  "step.completed",
  "step.failed",
  "message.created",
  "artifact.created",
  "approval.required",
  "approval.decided",
  "approval.timeout",
  "sandbox.status",
  "preview.ready",
  "qa.judged",
  "version.created",
  "version.rolled_back",
  "publish.scanned",
  "publish.live",
  "file.uploaded",
  "run.completed",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export interface EventEnvelope<T extends EventType = EventType, D = unknown> {
  version: 1;
  projectId: string;
  seq: number;
  runId: string | null;
  type: T;
  agent: AgentRole | null;
  data: D;
  ts: string;
}

export interface RunStatusData {
  status: string;
  phase: string | null;
}

export interface ApprovalRequiredData {
  approvalId: string;
  kind: "prd" | "spec" | "destructive_migration";
  artifactId: string | null;
  deadlineAt: string | null;
}

export interface ApprovalDecidedData {
  approvalId: string;
  decision: "approve" | "reject";
  auto: boolean;
}

export type KnownEvent =
  | EventEnvelope<"run.status", RunStatusData>
  | EventEnvelope<"run.completed", RunStatusData>
  | EventEnvelope<"approval.required", ApprovalRequiredData>
  | EventEnvelope<"approval.decided", ApprovalDecidedData>
  | EventEnvelope<
      Exclude<
        EventType,
        "run.status" | "run.completed" | "approval.required" | "approval.decided"
      >,
      Record<string, unknown>
    >;
