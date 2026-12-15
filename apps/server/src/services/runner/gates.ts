/** 审批门与破坏性变更门 (B7 自 RunnerService 拆出, 行为不变)。 */
import type { RunDTO } from "@atoms/shared";
import type { DestructiveChange } from "../../codegen/codegen.js";
import type { StageContext } from "./stage-context.js";

/** 审批门: 开单 → 自动批准直通 / 停 awaiting 等待决策。 */
export async function approvalGate(
  ctx: StageContext,
  run: RunDTO,
  kind: "prd" | "spec",
  artifactId: string,
  autoApprove: boolean,
): Promise<"approved" | "waiting"> {
  const deadlineAt = new Date(Date.now() + ctx.settings.pipeline.approvalTimeoutMs);
  const approval = await ctx.deps.runs.createApproval({ runId: run.id, kind, artifactId, deadlineAt });
  if (autoApprove) {
    await ctx.deps.runs.decideApproval(approval.id, "approve", null, true);
    await ctx.emit(run.projectId, run.id, "approval.decided", null, {
      approvalId: approval.id, decision: "approve", auto: true,
    });
    return "approved";
  }
  await ctx.flushUsageCheckpoint?.(run.id);
  await ctx.setStatus(run, kind === "prd" ? "awaiting_prd" : "awaiting_spec");
  await ctx.emit(run.projectId, run.id, "approval.required", null, {
    approvalId: approval.id, kind, artifactId, deadlineAt: deadlineAt.toISOString(),
  });
  return "waiting";
}

/** 破坏性变更的人话描述 (消息面与确认面共用口径)。 */
export function describeDestructive(changes: DestructiveChange[]): string {
  const typeWord: Record<string, string> = {
    text: "文字", integer: "整数", decimal: "小数", boolean: "是否", date: "日期",
  };
  return changes.map((ch) => ch.kind === "field_removed"
    ? `去掉「${ch.label}」这一项 (之前填的内容会看不到)`
    : `把「${ch.label}」从${typeWord[ch.fromType ?? ""] ?? ch.fromType}改成${typeWord[ch.toType ?? ""] ?? ch.toType} (之前填的内容可能对不上)`,
  ).join("; ");
}

/**
 * 破坏性变更门 (G-04): 迭代 Spec 相对基线删字段/改类型时, 交付前必须经
 * 用户确认。返回 true = 可继续构建 (已确认或自动确认); false = 已停
 * awaiting_destructive 等待决策 (decide 的 destructive_migration 分支续跑)。
 * 待确认清单落 runs.state.pendingDestructive, 前端确认面经 RunDTO 投影呈现。
 */
export async function destructiveGate(
  ctx: StageContext,
  run: RunDTO,
  changes: DestructiveChange[],
  autoApprove: boolean,
  specArtifactId: string | null = null,
): Promise<boolean> {
  const state = await ctx.deps.runs.getState(run.id);
  await ctx.deps.runs.updateState(run.id, { ...state, pendingDestructive: changes });
  const deadlineAt = new Date(Date.now() + ctx.settings.pipeline.approvalTimeoutMs);
  const approval = await ctx.deps.runs.createApproval({
    runId: run.id, kind: "destructive_migration", artifactId: specArtifactId, deadlineAt,
  });
  if (autoApprove) {
    await ctx.deps.runs.decideApproval(approval.id, "approve", null, true);
    await ctx.emit(run.projectId, run.id, "approval.decided", null, {
      approvalId: approval.id, decision: "approve", auto: true,
    });
    const s2 = await ctx.deps.runs.getState(run.id);
    await ctx.deps.runs.updateState(run.id, { ...s2, pendingDestructive: null, destructiveResolution: "approved" });
    await ctx.deps.runs.appendMessage({
      projectId: run.projectId, runId: run.id, role: "system", agent: null,
      content: `本次改动包含需要留意的变更: ${describeDestructive(changes)}。已按自动确认模式继续。`,
    });
    await ctx.emit(run.projectId, run.id, "message.created", null, { role: "system" });
    return true;
  }
  await ctx.flushUsageCheckpoint?.(run.id);
  await ctx.setStatus(run, "awaiting_destructive");
  await ctx.emit(run.projectId, run.id, "approval.required", null, {
    approvalId: approval.id, kind: "destructive_migration", artifactId: specArtifactId,
    deadlineAt: deadlineAt.toISOString(),
  });
  await ctx.deps.runs.appendMessage({
    projectId: run.projectId, runId: run.id, role: "agent", agent: "bob",
    content: `这次改动会动到你已经填过的内容: ${describeDestructive(changes)}。先请你确认, 确认后才继续。`,
  });
  await ctx.emit(run.projectId, run.id, "message.created", "bob", { role: "agent" });
  return false;
}
