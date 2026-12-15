/** Emma PRD 阶段 (B7 自 RunnerService 拆出, 行为不变)。 */
import { AppError, prdSchema, type Prd, type RunDTO } from "@atoms/shared";
import { ZodError } from "zod";
import type { StageContext } from "./stage-context.js";

interface ReferenceFileInput {
  name: string;
  ext: string;
  sizeBytes: number;
  preview?: string;
}

/** 拼装送给 Emma 的有效需求 (BE-P1-01/BE-P1-02): 纳入澄清回答与受限参考文件摘要/文本预览。 */
function buildEffectiveRequirement(
  baseRequirement: string,
  state: Record<string, unknown>,
): string {
  const parts: string[] = [baseRequirement];
  const clarify = typeof state["clarifyAnswer"] === "string" ? state["clarifyAnswer"].trim() : "";
  if (clarify) parts.push(`补充说明: ${clarify}`);
  const refs = Array.isArray(state["referenceFiles"])
    ? (state["referenceFiles"] as ReferenceFileInput[]).slice(0, 10)
    : [];
  if (refs.length > 0) {
    const lines = refs.map((f) => {
      const head = `- ${f.name} (.${f.ext}, ${f.sizeBytes}B)`;
      const preview = typeof f.preview === "string" && f.preview.trim()
        ? `\n  内容节选: ${f.preview.trim().slice(0, 2048)}`
        : "";
      return `${head}${preview}`;
    });
    parts.push(`用户上传参考文件:\n${lines.join("\n")}`);
  }
  return parts.join("\n");
}

/** Emma: PRD 产出 + 契约校验 (失败重试 1 次, 再败 CONTRACT_INVALID 终局; 降级阶梯 P2)。
 * 迭代形态 (basePrd 非空): 走 draftIterationPrd 在基线上增量; 实体名变更直接判契约失败
 * (数据连续性硬约束, 不许换实体重建)。 */
export async function producePrd(
  ctx: StageContext, run: RunDTO, basePrd: Prd | null,
): Promise<{ content: Prd; artifactId: string } | null> {
  await ctx.setStatus(run, "planning_prd");
  const state = (await ctx.deps.runs.getState?.(run.id).catch(() => ({}))) ?? {};
  const effectiveReq = buildEffectiveRequirement(run.requirement ?? "", state);
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const content = await ctx.step(run, `emma.prd.${attempt}`, "emma", "llm", async () => {
        const sink = ctx.progressSink(run, `emma.prd.${attempt}`, "emma");
        const draft = basePrd
          ? await ctx.deps.provider.draftIterationPrd(basePrd, effectiveReq, sink)
          : await ctx.deps.provider.draftPrd(effectiveReq, sink);
        ctx.noteUsage(run.id, draft.usage);
        const parsed = prdSchema.parse(draft.value);
        if (basePrd && parsed.entity.name !== basePrd.entity.name) {
          throw new AppError("VALIDATION_FAILED", `迭代 PRD 实体名变更 (${basePrd.entity.name} -> ${parsed.entity.name}), 数据连续性不允许`);
        }
        return parsed;
      });
      const artifact = await ctx.deps.runs.createArtifact({
        projectId: run.projectId, runId: run.id, kind: "prd", content,
      });
      await ctx.emit(run.projectId, run.id, "artifact.created", "emma", { kind: "prd", artifactId: artifact.id });
      await ctx.deps.runs.appendMessage({
        projectId: run.projectId, runId: run.id, role: "agent", agent: "emma",
        content: `PRD 已生成: ${content.title} — ${content.summary}`,
      });
      await ctx.emit(run.projectId, run.id, "message.created", "emma", { role: "agent" });
      return { content, artifactId: artifact.id };
    } catch (e) {
      // 审查 F1-10: 重试只覆盖契约类失败 (结构校验/实体名硬约束);
      // 上游错误、步骤上限、落库异常不重试 — 以原错误类别直接终局,
      // 不被改标为 VALIDATION_FAILED。
      if (e instanceof ZodError || (e instanceof AppError && e.code === "VALIDATION_FAILED")) {
        lastErr = e;
        continue;
      }
      await ctx.failRun(run.id, e);
      return null;
    }
  }
  await ctx.failRun(run.id, new AppError("VALIDATION_FAILED", `PRD 契约校验失败: ${String(lastErr)}`));
  return null;
}
