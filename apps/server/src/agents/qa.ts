import { qaReportSchema, type QaCheckResult, type QaReport } from "@atoms/shared";

/**
 * QA 判定端口 (P2): 判定与取证分离 — 探针 (runner) 负责在真实预览面上取证并
 * 逐项给出三态结论, 本端口只做合成。合成规则与契约同源 (shared qaReportSchema
 * 注释 / LESSONS-GUARD G2): fail 一票否决; abstain 单列不压成 fail 也不计入
 * pass 分母; Fake 与 FastCode 两种生成模式共用同一判定结构与合成口径。
 */
export interface QaJudgePort {
  readonly id: string;
  judge(checks: QaCheckResult[]): QaReport;
}

export function synthesizeQa(checks: QaCheckResult[]): QaReport {
  const failCount = checks.filter((c) => c.verdict === "fail").length;
  const passCount = checks.filter((c) => c.verdict === "pass").length;
  const unknownCount = checks.filter((c) => c.verdict === "abstain").length;
  const status = failCount > 0 ? "fail" : unknownCount > 0 ? "abstain" : "pass";
  return qaReportSchema.parse({ version: 1, status, checks, unknownCount, passCount, failCount });
}

export class DeterministicQaJudge implements QaJudgePort {
  readonly id = "qa-deterministic-judge";
  judge(checks: QaCheckResult[]): QaReport {
    return synthesizeQa(checks);
  }
}
