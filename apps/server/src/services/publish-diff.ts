import {
  specSchema,
  type PublishDiffChangedFieldDTO,
  type PublishDiffDTO,
  type PublishDiffFieldDTO,
  type Spec,
  type VersionDTO,
} from "@atoms/shared";
import type { RunsRepo } from "../db/repositories/runs.repo.js";

const SYSTEM_FIELDS = new Set(["id", "created_at", "updated_at"]);

async function latestSpecForRun(runs: Pick<RunsRepo, "listArtifacts">, runId: string | null): Promise<Spec | null> {
  if (!runId) return null;
  const artifacts = await runs.listArtifacts(runId);
  const specArt = artifacts.filter((a) => a.kind === "spec").at(-1);
  if (!specArt) return null;
  const parsed = specSchema.safeParse(specArt.content);
  return parsed.success ? parsed.data : null;
}

/**
 * 发布前与当前 live 版本的差异对比 (B24 / E-14 / UI-08):
 * 仅当项目已有线上版本且最新版号领先于线上版号时产出结构化差异,
 * 供发布面呈现字段增删改、应用名/主色变化及两版摘要与检查结论。
 */
export async function computePublishDiff(
  runs: Pick<RunsRepo, "listArtifacts">,
  liveVersionNo: number | null,
  versions: VersionDTO[],
  latestVersion: VersionDTO | null,
): Promise<PublishDiffDTO | null> {
  if (liveVersionNo === null || !latestVersion || latestVersion.no <= liveVersionNo) return null;
  const fromVer = versions.find((v) => v.no === liveVersionNo);
  if (!fromVer) return null;

  const [fromSpec, toSpec] = await Promise.all([
    latestSpecForRun(runs, fromVer.runId),
    latestSpecForRun(runs, latestVersion.runId),
  ]);

  const addedFields: PublishDiffFieldDTO[] = [];
  const removedFields: PublishDiffFieldDTO[] = [];
  const changedFields: PublishDiffChangedFieldDTO[] = [];

  if (fromSpec && toSpec) {
    const fromMap = new Map(
      fromSpec.core.entity.fields.filter((f) => !SYSTEM_FIELDS.has(f.name)).map((f) => [f.name, f]),
    );
    const toMap = new Map(
      toSpec.core.entity.fields.filter((f) => !SYSTEM_FIELDS.has(f.name)).map((f) => [f.name, f]),
    );
    for (const [name, f] of toMap) {
      const prev = fromMap.get(name);
      if (!prev) addedFields.push({ name: f.name, label: f.label, type: f.type });
      else if (prev.type !== f.type) {
        changedFields.push({ name: f.name, label: f.label, fromType: prev.type, toType: f.type });
      }
    }
    for (const [name, f] of fromMap) {
      if (!toMap.has(name)) removedFields.push({ name: f.name, label: f.label, type: f.type });
    }
  }

  return {
    fromVersionNo: fromVer.no,
    toVersionNo: latestVersion.no,
    versionsAhead: latestVersion.no - fromVer.no,
    fromSummary: fromVer.summary,
    toSummary: latestVersion.summary,
    fromCheck: fromVer.testResult,
    toCheck: latestVersion.testResult,
    addedFields,
    removedFields,
    changedFields,
    appNameChanged: Boolean(fromSpec && toSpec && fromSpec.core.appName !== toSpec.core.appName),
    primaryColorChanged: Boolean(
      fromSpec && toSpec &&
      fromSpec.core.design.primaryColor.toLowerCase() !== toSpec.core.design.primaryColor.toLowerCase(),
    ),
    pageChanged: fromVer.commitSha !== latestVersion.commitSha,
  };
}
