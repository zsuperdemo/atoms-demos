#!/usr/bin/env node
/**
 * 全量回归统一入口 (entropy EG-05): 一条命令跑完非付费全量回归 —
 * 静态门 (shared 构建 + 三面 typecheck + check-tokens) 与 15 个非付费
 * 套件 (含 arch.fitness), 逐套件汇总检查数/结果/耗时, 总退出码反映
 * 任一失败。付费套件 e2e.fastcode 不在此入口内, 保持单独入口
 * (pnpm test:fastcode), 本脚本在首尾显式标注未跑, 不许静默略过。
 *
 * PG 集群: 各套件沿既有手工集群路线自举 (harness / integration 的
 * /opt/atoms-pg 原生二进制, LESSONS-GUARD D4); 入口只做前置校验 —
 * 二进制缺失时立即以明确原因失败, 不许把缺集群伪装成套件失败或
 * 静默跳过。套件间串行执行 (共享验证面单写者纪律, 端口/数据目录
 * 按套件隔离的既有设计在串行下无撞车)。
 */
import { spawn } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sharedDir = path.join(repoRoot, "packages/shared");
const serverDir = path.join(repoRoot, "apps/server");
const webDir = path.join(repoRoot, "apps/web");
const PG_BIN = "/opt/atoms-pg/native/bin";
const SUITE_TIMEOUT_MS = 30 * 60 * 1000;

const SUITES = [
  "arch.fitness",
  "settings.unit",
  "qa.synth",
  "scan.unit",
  "page.render",
  "codegen.snapshot",
  "provider.contract",
  "pool.unit",
  "sandbox.pool",
  "integration",
  "runner.gaps",
  "e2e",
  "e2e-p2",
  "e2e-p3",
  "ui-fullchain",
  "review.fable",
];

function run(cmd, args, cwd, timeoutMs = SUITE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(cmd, args, { cwd, env: process.env });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, output: out + `\n[spawn error] ${e.message}`, durationMs: Date.now() - t0 });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, output: out, durationMs: Date.now() - t0 });
    });
  });
}

function countChecks(output) {
  const passLines = output.split("\n").filter((l) => /(^|\s)PASS\s/.test(l)).length;
  if (passLines > 0) return passLines;
  const m = output.match(/pass=(\d+)/); // ui-fullchain 的 DONE 汇总行
  return m ? Number(m[1]) : 0;
}

function tail(output, n = 40) {
  const lines = output.trimEnd().split("\n");
  return lines.slice(-n).join("\n");
}

function preflight() {
  const problems = [];
  const need = [
    [path.join(serverDir, "node_modules/.bin/tsx"), "server tsx (套件运行器)"],
    [path.join(sharedDir, "node_modules/.bin/tsc"), "shared tsc (构建/类型门)"],
    [path.join(serverDir, "node_modules/.bin/tsc"), "server tsc (类型门)"],
    [path.join(webDir, "node_modules/.bin/tsc"), "web tsc (类型门)"],
  ];
  for (const [p, label] of need) {
    if (!existsSync(p)) problems.push(`缺失 ${label}: ${p} (先在仓库根执行 pnpm install)`);
  }
  for (const bin of ["initdb", "pg_ctl"]) {
    const p = path.join(PG_BIN, bin);
    try {
      accessSync(p, constants.X_OK);
    } catch {
      problems.push(
        `PG 集群二进制不可用: ${p} — integration/e2e 系/runner.gaps/ui-fullchain 等套件靠它自举手工集群 ` +
        `(LESSONS-GUARD D4 路线), 缺失时这些套件无从运行; 先恢复 /opt/atoms-pg 原生二进制再跑全量`,
      );
    }
  }
  return problems;
}

const results = [];
let failed = false;

function record(name, ok, checks, durationMs, extra = "") {
  results.push({ name, ok, checks, durationMs });
  const secs = (durationMs / 1000).toFixed(1);
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name} — ${checks} checks, ${secs}s${extra}`);
  if (!ok) failed = true;
}

async function main() {
  console.log("== test:all 全量回归 (非付费面) ==");
  console.log("注: e2e.fastcode (付费, 真实供应商) 不在本入口内, 单独运行: pnpm test:fastcode\n");

  const problems = preflight();
  if (problems.length > 0) {
    for (const p of problems) console.log(`PREFLIGHT FAIL: ${p}`);
    console.log("\nTEST:ALL ABORTED — 前置条件不满足 (见上), 未运行任何套件, 不作跳过处理。");
    process.exit(2);
  }

  // shared 先构建: dist 陈旧曾在合并轮造成假红 (STATUS 合并轮注记),
  // 入口统一先重建, 后续类型门与套件一律消费新产物。
  {
    const r = await run(path.join(sharedDir, "node_modules/.bin/tsc"), ["-p", "tsconfig.json"], sharedDir);
    record("gate: shared build", r.code === 0, 0, r.durationMs);
    if (r.code !== 0) console.log(tail(r.output));
  }

  const gates = [
    ["gate: typecheck shared", path.join(sharedDir, "node_modules/.bin/tsc"), ["-p", "tsconfig.json", "--noEmit"], sharedDir],
    ["gate: typecheck server", path.join(serverDir, "node_modules/.bin/tsc"), ["-p", "tsconfig.json", "--noEmit"], serverDir],
    ["gate: typecheck web", path.join(webDir, "node_modules/.bin/tsc"), ["-p", "tsconfig.json", "--noEmit"], webDir],
    ["gate: check-tokens", "node", [path.join(webDir, "scripts/check-tokens.mjs")], webDir],
  ];
  for (const [name, cmd, args, cwd] of gates) {
    const r = await run(cmd, args, cwd);
    record(name, r.code === 0, 0, r.durationMs);
    if (r.code !== 0) console.log(tail(r.output));
  }

  const tsx = path.join(serverDir, "node_modules/.bin/tsx");
  for (const suite of SUITES) {
    const r = await run(tsx, [`tests/${suite}.ts`], serverDir);
    const checks = countChecks(r.output);
    record(`suite: ${suite}`, r.code === 0, checks, r.durationMs);
    if (r.code !== 0) console.log(tail(r.output, 60));
  }

  const totalChecks = results.reduce((s, r) => s + r.checks, 0);
  console.log("\n== 汇总 ==");
  for (const r of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(28)} ${String(r.checks).padStart(4)} checks  ${(r.durationMs / 1000).toFixed(1)}s`);
  }
  console.log(`合计 ${results.length} 个门/套件, ${totalChecks} 项检查 (运行时 PASS 计数口径)`);
  console.log("未跑: e2e.fastcode (付费) — 单独入口 pnpm test:fastcode");
  console.log(failed ? "\nTEST:ALL FAILED" : "\nTEST:ALL ALL GREEN");
  process.exit(failed ? 1 : 0);
}

void main();
