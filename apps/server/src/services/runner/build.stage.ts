/** Alex 构建/验证/修复阶段 (B7 自 RunnerService 拆出, 行为不变)。 */
import { AppError, type Prd, type QaReport, type RunDTO, type Spec } from "@atoms/shared";
import {
  runCodegen, codegenAddedColumnsSql, codegenDestructiveChanges,
} from "../../codegen/codegen.js";
import { appTokenFor } from "../../lib/app-token.js";
import { probeContract, probeSmoke, probeUi } from "../qa-probes.js";
import { destructiveGate } from "./gates.js";
import { commitWithRetry, gitBranch, gitCheckoutPaths, gitCommitAll } from "./git.js";
import { logError } from "../../lib/log.js";
import type { StageContext } from "./stage-context.js";

export async function buildStage(
  ctx: StageContext, run: RunDTO, spec: Spec,
  base: { prd: Prd; spec: Spec; versionNo: number } | null,
): Promise<void> {
  if (base) {
    // G-04: 破坏性增量未处置时先过确认门 (decide 续跑时 state 已有处置结论, 不重复开门)
    const changes = codegenDestructiveChanges(base.spec, spec);
    if (changes.length > 0) {
      const state = await ctx.deps.runs.getState(run.id);
      if (state["destructiveResolution"] === undefined) {
        const proceeded = await destructiveGate(ctx, run, changes, state["autoApprove"] === true);
        if (!proceeded) return;
      }
    }
  }
  // 审查 F1-12: 迭代构建在写代码面之后失败时, 把代码面/设置/预览恢复到
  // 基线版本再上抛 — 不留「指针旧版、代码新版、预览新版」的撕裂态。
  try {
    await buildStageBody(ctx, run, spec, base);
  } catch (e) {
    if (base) {
      await restoreCodeFace(ctx, run, base).catch((e2) =>
        logError("runner", `build failure restore ${run.id} failed`, e2));
    }
    throw e;
  }
}

/** 代码面恢复 (审查 F1-12): checkout 基线提交 + 设置回基线 + 重启预览。 */
async function restoreCodeFace(
  ctx: StageContext, run: RunDTO,
  base: { prd: Prd; spec: Spec; versionNo: number },
): Promise<void> {
  const projectId = run.projectId;
  const latest = await ctx.deps.appData.latestVersion(projectId);
  if (!latest) return;
  const workdir = ctx.deps.sandbox.workdirFor(projectId);
  await gitCheckoutPaths(workdir, latest.commitSha, ["app"]);
  const settings = (await ctx.deps.appData.getProjectSettings(projectId)) ?? {};
  await ctx.deps.appData.updateProjectSettings(projectId, {
    ...settings,
    app: { appName: base.spec.core.appName, entity: base.spec.core.entity },
  });
  await ctx.deps.sandbox.restart(projectId, {
    appToken: appTokenFor(ctx.settings.storage.masterKey, projectId),
    platformInternalUrl: ctx.platformInternalUrl(),
  });
}

async function buildStageBody(
  ctx: StageContext, run: RunDTO, spec: Spec,
  base: { prd: Prd; spec: Spec; versionNo: number } | null,
): Promise<void> {
  await ctx.setStatus(run, "building");
  const projectId = run.projectId;
  const generated = await ctx.step(run, "alex.build", "alex", "tool", async () => {
    const cg = runCodegen(projectId, spec);
    const pageDraft = await ctx.deps.provider.draftAppPage(spec, ctx.progressSink(run, "alex.build", "alex"));
    ctx.noteUsage(run.id, pageDraft.usage);
    const files = [...cg.files, pageDraft.value];
    const appDir = await ctx.deps.sandbox.writeAppFiles(projectId, files);
    await ctx.deps.appData.applySchemaSql(cg.schemaSql);
    if (base) {
      // 迭代增量: 只补新字段列, 既有数据行原样保留 (数据面不动口径)
      const mig = codegenAddedColumnsSql(projectId, base.spec, spec);
      if (mig) await ctx.deps.appData.applySchemaSql(mig);
    }
    const settings = (await ctx.deps.appData.getProjectSettings(projectId)) ?? {};
    await ctx.deps.appData.updateProjectSettings(projectId, {
      ...settings,
      app: { appName: spec.core.appName, entity: spec.core.entity },
    });
    await ctx.deps.appData.setProjectStatus(projectId, "building");
    const started = await ctx.deps.sandbox.start(projectId, {
      appToken: appTokenFor(ctx.settings.storage.masterKey, projectId),
      platformInternalUrl: ctx.platformInternalUrl(),
    });
    await ctx.emit(projectId, run.id, "sandbox.status", "alex", { status: "ready", port: started.port });
    return { appDir, files: files.map((f) => f.path), port: started.port, previewUrl: started.previewUrl };
  });

  // 审查 F1-2: 构建段协作取消检查点 (生成期可达数十秒, 此前整段无检查)。
  ctx.checkStop(run.id);
  await ctx.setStatus(run, "verifying");
  let qaReport = await verifyStage(ctx, run, spec, generated.previewUrl);
  await ctx.emit(run.projectId, run.id, "preview.ready", "qa", { url: generated.previewUrl });
  if (qaReport.status === "fail") {
    // G-03 修复回路: Alex 按 QA 问题清单重生成页面并复检一次; 复检仍 fail
    // 才以 QA_FAILED 终局 (问题清单已在 repairStage 呈现给用户)。
    const repaired = await repairStage(ctx, run, spec);
    qaReport = repaired.report;
    generated.previewUrl = repaired.previewUrl;
  }
  if (qaReport.status === "fail") {
    // G2: fail 一票否决 — 判定证据已落 qa_report 工件, run 以 QA_FAILED 终局
    const failed = qaReport.checks.filter((ch) => ch.verdict === "fail").map((ch) => `${ch.name}: ${ch.evidence}`).join("; ");
    throw new AppError("QA_FAILED", `QA 判定 fail — ${failed}`);
  }

  // 审查 F1-2: 交付前最后协作取消检查点 — stop 后不产出新版本。
  ctx.checkStop(run.id);
  await ctx.setStatus(run, "delivering");
  const versionNo = await ctx.step(run, "alex.deliver", "alex", "tool", async () => {
    const workdir = ctx.deps.sandbox.workdirFor(projectId);
    const sha = await commitWithRetry(() => gitCommitAll(workdir, `feat: generate ${spec.core.appName} (run ${run.id})`));
    const branch = await gitBranch(workdir);
    // 版本卡测试结果 (N03/G2): QA 三态原样落账, abstain 单列 unknownCount, 不压成 pass/fail
    const verdictOf = (name: string) => qaReport.checks.find((ch) => ch.name === name)?.verdict ?? "abstain";
    const testResult = {
      status: qaReport.status,
      unknownCount: qaReport.unknownCount,
      detail: { smoke: verdictOf("smoke"), contract: verdictOf("contract"), ui: verdictOf("ui") },
    };
    const no = await ctx.deps.appData.createVersion({
      projectId, commitSha: sha, migrationNo: base ? base.versionNo + 1 : 1, runId: run.id,
      summary: `${spec.core.appName} — ${run.requirement ?? ""}`,
      branch, testResult, previewUrl: generated.previewUrl,
    });
    await ctx.deps.appData.setCurrentVersion(projectId, no);
    await ctx.deps.appData.setProjectStatus(projectId, "ready");
    return no;
  });
  await ctx.emit(run.projectId, run.id, "version.created", "alex", { versionNo });
  // abstain 合成 → 带未决项交付 (succeeded_with_issues): 未决计数在版本卡与 QA 工件可查
  const finalStatus = qaReport.status === "abstain" ? "succeeded_with_issues" : "succeeded";
  await ctx.setStatus(run, finalStatus);
  const doneMsg = await ctx.deps.runs.appendMessage({
    projectId, runId: run.id, role: "agent", agent: "alex",
    content: qaReport.status === "abstain"
      ? `生成完成 (带未决项): ${spec.core.appName} 已启动预览 (版本 ${versionNo}); QA 有 ${qaReport.unknownCount} 项证据不足 (abstain) 已单列记录, 未作失败处理。`
      : `生成完成: ${spec.core.appName} 已启动预览 (版本 ${versionNo}), 可在右侧预览中交互, 数据已持久化。`,
  });
  await ctx.deps.appData.setVersionAnchor(projectId, versionNo, doneMsg.id);
  await ctx.emit(run.projectId, run.id, "message.created", "alex", { role: "agent" });
  await ctx.flushUsage(run.id);
  await ctx.emit(run.projectId, run.id, "run.completed", null, { status: finalStatus, phase: "stopped" });
}

// ---------- QA 验证段 (P2 三态): 探针取证 → 判定端口合成 → 工件落账 ----------
export async function verifyStage(
  ctx: StageContext, run: RunDTO, spec: Spec, previewUrl: string,
): Promise<QaReport> {
  const smoke = await ctx.step(run, "qa.smoke", "qa", "gate", () => probeSmoke(spec, previewUrl));
  // B2: contract 依赖 smoke 的样本行 id, ui 与二者无依赖 — contract 与
  // ui 并行取证; 合成仍在三者齐备后由 judge 单点完成, 三态与弃权传播
  // 语义不变 (contract 在 rowId 缺失时仍 abstain)。
  const [contract, ui] = await Promise.all([
    ctx.step(run, "qa.contract", "qa", "gate", () => probeContract(spec, previewUrl, smoke.rowId)),
    ctx.step(run, "qa.ui", "qa", "gate", () => probeUi(spec, previewUrl)),
  ]);
  const checks = [smoke.check, contract, ui];
  const report = await ctx.step(run, "qa.judge", "qa", "gate", async () => ctx.deps.qa.judge(checks));
  await ctx.deps.runs.createArtifact({
    projectId: run.projectId, runId: run.id, kind: "qa_report", content: report,
  });
  await ctx.emit(run.projectId, run.id, "artifact.created", "qa", { kind: "qa_report" });
  await ctx.emit(run.projectId, run.id, "qa.judged", "qa", {
    status: report.status, unknownCount: report.unknownCount, failCount: report.failCount,
  });
  await ctx.deps.runs.appendMessage({
    projectId: run.projectId, runId: run.id, role: "agent", agent: "qa",
    content: `QA 判定 ${report.status}: ${checks.map((ch) => `${ch.name}=${ch.verdict}`).join(", ")}${report.unknownCount > 0 ? ` (unknown ${report.unknownCount} 项单列)` : ""}。`,
  });
  await ctx.emit(run.projectId, run.id, "message.created", "qa", { role: "agent" });
  return report;
}

/**
 * 修复回路 (G-03): QA fail 后 Alex 按问题清单重新生成页面 (同一 Spec,
 * 换一次生成机会), 重启沙箱后复检一次。复检结论原样返回: pass/abstain
 * 继续交付, fail 由调用方终局; 复检仍 fail 时先把问题清单以消息呈现给
 * 用户 (人话转换在前端 humanize), 不静默吞掉。只修页面文件, 数据面不动。
 */
export async function repairStage(
  ctx: StageContext, run: RunDTO, spec: Spec,
): Promise<{ report: QaReport; previewUrl: string }> {
  await ctx.setStatus(run, "repairing");
  const problemsOf = (r: QaReport) =>
    r.checks.filter((ch) => ch.verdict === "fail").map((ch) => `${ch.name}: ${ch.evidence}`).join("; ");
  const artifacts = await ctx.deps.runs.listArtifacts(run.id);
  const qaArt = artifacts.filter((a) => a.kind === "qa_report").at(-1);
  const firstReport = qaArt?.content as QaReport | undefined;
  await ctx.deps.runs.appendMessage({
    projectId: run.projectId, runId: run.id, role: "agent", agent: "alex",
    content: `检查发现问题${firstReport ? `: ${problemsOf(firstReport)}` : ""}。我来修一次, 修好后再检查一遍。`,
  });
  await ctx.emit(run.projectId, run.id, "message.created", "alex", { role: "agent" });
  const restarted = await ctx.step(run, "alex.repair", "alex", "llm", async () => {
    const pageDraft = await ctx.deps.provider.draftAppPage(spec, ctx.progressSink(run, "alex.repair", "alex"));
    ctx.noteUsage(run.id, pageDraft.usage);
    await ctx.deps.sandbox.writeAppFiles(run.projectId, [pageDraft.value]);
    const started = await ctx.deps.sandbox.restart(run.projectId, {
      appToken: appTokenFor(ctx.settings.storage.masterKey, run.projectId),
      platformInternalUrl: ctx.platformInternalUrl(),
    });
    await ctx.emit(run.projectId, run.id, "sandbox.status", "alex", { status: "ready", port: started.port });
    return started;
  });
  await ctx.setStatus(run, "verifying");
  const report = await verifyStage(ctx, run, spec, restarted.previewUrl);
  await ctx.emit(run.projectId, run.id, "preview.ready", "qa", { url: restarted.previewUrl });
  if (report.status === "fail") {
    await ctx.deps.runs.appendMessage({
      projectId: run.projectId, runId: run.id, role: "agent", agent: "qa",
      content: `修过一次后检查仍未通过: ${problemsOf(report)}。这一版先不交付, 具体问题在上面。`,
    });
    await ctx.emit(run.projectId, run.id, "message.created", "qa", { role: "agent" });
  }
  return { report, previewUrl: restarted.previewUrl };
}
