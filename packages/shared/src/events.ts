// 事件信封 (v4 定案 4.1): data 为判别联合, 按 type 收窄。
// 本批 (P0) 只落信封与已知 type 的骨架, 生产者在 P1 接入。

export type EventType =
  | "run.created"
  | "run.status"
  | "step.started"
  | "step.completed"
  | "step.failed"
  | "approval.required"
  | "message.created"
  | "sandbox.status"
  | "run.completed";

export interface EventEnvelope<T extends EventType = EventType, D = unknown> {
  version: 1;
  projectId: string;
  seq: number;
  runId: string | null;
  type: T;
  agent: "mike" | "emma" | "bob" | "alex" | "qa" | null;
  data: D;
  ts: string;
}

export interface RunStatusData {
  status: string;
  phase: string | null;
}

export type KnownEvent =
  | EventEnvelope<"run.status", RunStatusData>
  | EventEnvelope<"run.completed", RunStatusData>
  | EventEnvelope<EventType, Record<string, unknown>>;
