/**
 * QA 三态合成单元检查 (LESSONS-GUARD A2/G2/C4): 纯合成面, 无 PG/HTTP。
 * 钉住: fail 一票否决不被 pass 多数冲过; abstain 不压成 fail 且单列计数;
 * 全 pass 才 pass; 输入为空集时不许伪造 pass (合成前置: checks 为空抛错由 schema min(1) 保证)。
 */
import { synthesizeQa } from "../src/agents/qa.js";
import type { QaCheckResult } from "@atoms/shared";

let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const c = (name: QaCheckResult["name"], verdict: QaCheckResult["verdict"]): QaCheckResult => ({
  name, verdict, evidence: `${name} -> ${verdict}`,
});

const allPass = synthesizeQa([c("smoke", "pass"), c("contract", "pass"), c("ui", "pass")]);
check("全 pass 合成 pass", allPass.status === "pass" && allPass.passCount === 3 && allPass.unknownCount === 0);

const oneFail = synthesizeQa([c("smoke", "pass"), c("contract", "fail"), c("ui", "pass")]);
check("一项 fail 一票否决 (不被多数 pass 冲过)", oneFail.status === "fail" && oneFail.failCount === 1);

const abstainOnly = synthesizeQa([c("smoke", "pass"), c("contract", "abstain"), c("ui", "abstain")]);
check("abstain 合成 abstain 不压成 fail", abstainOnly.status === "abstain");
check("unknown 单列计数且不进 pass 分母", abstainOnly.unknownCount === 2 && abstainOnly.passCount === 1 && abstainOnly.failCount === 0);

const failAndAbstain = synthesizeQa([c("smoke", "fail"), c("contract", "abstain"), c("ui", "pass")]);
check("fail 与 abstain 并存时 fail 优先且 unknown 仍单列",
  failAndAbstain.status === "fail" && failAndAbstain.unknownCount === 1);

let threw = false;
try {
  synthesizeQa([]);
} catch {
  threw = true;
}
check("空检查集不许合成 (schema min(1) 拦截, 不伪造 pass)", threw);

console.log(failures === 0 ? "\nQA SYNTH ALL GREEN" : `\nQA SYNTH FAILURES: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
