/** Bob Spec 阶段 (B7 自 RunnerService 拆出, 行为不变)。 */
import { AppError, specSchema, type Prd, type RunDTO, type Spec } from "@atoms/shared";
import { ZodError } from "zod";
import { approvalGate } from "./gates.js";
import { buildStage } from "./build.stage.js";
import type { StageContext } from "./stage-context.js";

/** Bob: Spec 产出 + 分段校验 (同 PRD 口径)。迭代时数据表名以基线为准 (连续性归一)。 */
export async function specStage(
  ctx: StageContext, run: RunDTO, prd: Prd, autoApprove: boolean,
  base: { prd: Prd; spec: Spec; versionNo: number } | null,
): Promise<void> {
  // 审查 F1-2: 续跑段进入本阶段先查 stop (审批等待期间的停止在续跑首步生效)。
  ctx.checkStop(run.id);
  await ctx.setStatus(run, "planning_spec");
  let spec: Spec | null = null;
  let artifactId: string | null = null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2 && !spec; attempt++) {
    try {
      spec = await ctx.step(run, `bob.spec.${attempt}`, "bob", "llm", async () => {
        const draft = await ctx.deps.provider.draftSpec(prd, ctx.progressSink(run, `bob.spec.${attempt}`, "bob"));
        ctx.noteUsage(run.id, draft.usage);
        const parsed = specSchema.parse(draft.value);
        if (base && parsed.core.entity.table !== base.spec.core.entity.table) {
          return {
            ...parsed,
            core: { ...parsed.core, entity: { ...parsed.core.entity, table: base.spec.core.entity.table } },
          };
        }
        return parsed;
      });
      const artifact = await ctx.deps.runs.createArtifact({
        projectId: run.projectId, runId: run.id, kind: "spec", content: spec,
      });
      artifactId = artifact.id;
      await ctx.emit(run.projectId, run.id, "artifact.created", "bob", { kind: "spec", artifactId });
      await ctx.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "agent", agent: "bob",
        content: `Spec 已生成: ${spec.core.appName}, 实体 ${spec.core.entity.label} (${spec.core.entity.fields.length} 字段), 文件计划 ${spec.filePlan.length} 项。`,
      });
      await ctx.emit(run.projectId, run.id, "message.created", "bob", { role: "agent" });
    } catch (e) {
      // 审查 F1-10: 重试只覆盖契约校验失败; 其余异常不重试, 以原错误
      // 类别直接终局, 不被改标为 VALIDATION_FAILED。
      if (e instanceof ZodError || (e instanceof AppError && e.code === "VALIDATION_FAILED")) {
        lastErr = e;
        continue;
      }
      await ctx.failRun(run.id, e);
      return;
    }
  }
  if (!spec || !artifactId) {
    await ctx.failRun(run.id, new AppError("VALIDATION_FAILED", `Spec 契约校验失败: ${String(lastErr)}`));
    return;
  }
  const gate2 = await approvalGate(ctx, run, "spec", artifactId, autoApprove);
  if (gate2 === "waiting") return;
  ctx.checkStop(run.id);
  await buildStage(ctx, run, spec, base, artifactId);
}
