#!/usr/bin/env node
/**
 * 全量回归统一入口 (entropy EG-05): 一条命令跑完非付费全量回归 —
 * 静态门 (shared 构建 + 三面 typecheck + check-tokens) 与下方 SUITES 列出的
 * 全部非付费套件 (含 arch.fitness), 逐套件汇总检查数/结果/耗时, 总退出码反映
 * 任一失败。付费套件 e2e.fastcode 不在此入口内, 保持单独入口
 * (pnpm test:fastcode), 本脚本在首尾显式标注未跑, 不许静默略过。
 *
 * PG 集群: 各套件经 apps/server/tests/pg-env.ts 自举, 二进制发现与启停
 * 实现在 scripts/lib/pg-local.mjs (本入口与套件共用同一份); 入口只做
 * 前置校验 — 二进制缺失时立即以明确原因失败, 不许把缺集群伪装成套件
 * 失败或静默跳过。套件间串行执行 (共享验证面单写者纪律, 端口/数据目录
 * 按套件隔离的既有设计在串行下无撞车)。
 *
 * 跨平台: 子进程一律以 process.execPath 直跑包内真实 JS 入口 —
 * node_modules/.bin 下是 POSIX shell 垫片, Windows 上无法直接 spawn。
 */
import { spawn } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverPgBin } from "./lib/pg-local.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sharedDir = path.join(repoRoot, "packages/shared");
const serverDir = path.join(repoRoot, "apps/server");
const webDir = path.join(repoRoot, "apps/web");
const IS_WIN = process.platform === "win32";
const EXE = IS_WIN ? ".exe" : "";
const SUITE_TIMEOUT_MS = 30 * 60 * 1000;

/** 包内 tsc 的真实 JS 入口 (以 node 直跑)。 */
const tscEntry = (pkgDir) => path.join(pkgDir, "node_modules", "typescript", "bin", "tsc");

// 条目 = 套件文件名; 需要分相的套件写成 { name, file, env } (同一文件按 env 跑多相)。
const SUITES = [
  "arch.fitness",
  "settings.unit",
  "qa.synth",
  "scan.unit",
  "page.render",
  "codegen.snapshot",
  "provider.contract",
  "pool.unit",
  "preview.unit",
  "sandbox.pool",
  "integration",
  "runner.gaps",
  "e2e",
  "e2e-p2",
  "e2e-p3",
  "preview.browser",
  // 界面全链路 (真实浏览器): 主面 + 两路修复仿真, 三相各起一套独立的服务栈
  { name: "ui-fullchain2 (main)", file: "ui-fullchain2", env: { UI2_PHASE: "main" } },
  { name: "ui-fullchain2 (sim-flaky)", file: "ui-fullchain2", env: { UI2_PHASE: "sim-flaky" } },
  { name: "ui-fullchain2 (sim-broken)", file: "ui-fullchain2", env: { UI2_PHASE: "sim-broken" } },
  "review.fable",
  "wave2.regressions",
  "extreme.chaos",
];

function run(cmd, args, cwd, env = {}, timeoutMs = SUITE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env } });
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
  return output.split("\n").filter((l) => /(^|\s)PASS\s/.test(l)).length;
}

function tail(output, n = 40) {
  const lines = output.trimEnd().split("\n");
  return lines.slice(-n).join("\n");
}

function preflight() {
  const problems = [];
  const need = [
    [path.join(serverDir, "node_modules", "tsx", "package.json"), "server tsx (套件运行器)"],
    [tscEntry(sharedDir), "shared tsc (构建/类型门)"],
    [tscEntry(serverDir), "server tsc (类型门)"],
    [tscEntry(webDir), "web tsc (类型门)"],
  ];
  for (const [p, label] of need) {
    if (!existsSync(p)) problems.push(`缺失 ${label}: ${p} (先在仓库根执行 pnpm install)`);
  }
  const pg = discoverPgBin();
  if (!pg.found) {
    problems.push(
      `PG 集群二进制不可用: 以下候选目录均无 pg_ctl${EXE} — ${pg.candidates.join(" , ") || "(无候选)"} — ` +
      `integration/e2e 系/runner.gaps/界面全链路等套件靠它自举集群, 缺失时这些套件无从运行; ` +
      `设 ATOMS_PG_BIN 指向 PG 的 bin 目录, 或在仓库根执行 pnpm install 取得 embedded-postgres 平台包`,
    );
  } else {
    for (const bin of ["initdb", "pg_ctl"]) {
      const p = path.join(pg.found, `${bin}${EXE}`);
      try {
        accessSync(p, constants.X_OK);
      } catch {
        problems.push(
          `PG 集群二进制不可用: ${p} — integration/e2e 系/runner.gaps/界面全链路等套件靠它自举集群, ` +
          `缺失时这些套件无从运行; 先恢复该目录下的原生二进制 (或改设 ATOMS_PG_BIN) 再跑全量`,
        );
      }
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
    const r = await run(process.execPath, [tscEntry(sharedDir), "-p", "tsconfig.json"], sharedDir);
    record("gate: shared build", r.code === 0, 0, r.durationMs);
    if (r.code !== 0) console.log(tail(r.output));
  }

  const gates = [
    ["gate: typecheck shared", process.execPath, [tscEntry(sharedDir), "-p", "tsconfig.json", "--noEmit"], sharedDir],
    ["gate: typecheck server", process.execPath, [tscEntry(serverDir), "-p", "tsconfig.json", "--noEmit"], serverDir],
    ["gate: typecheck web", process.execPath, [tscEntry(webDir), "-p", "tsconfig.json", "--noEmit"], webDir],
    ["gate: check-tokens", process.execPath, [path.join(webDir, "scripts/check-tokens.mjs")], webDir],
  ];
  for (const [name, cmd, args, cwd] of gates) {
    const r = await run(cmd, args, cwd);
    record(name, r.code === 0, 0, r.durationMs);
    if (r.code !== 0) console.log(tail(r.output));
  }

  for (const entry of SUITES) {
    const suite = typeof entry === "string" ? { name: entry, file: entry, env: {} } : entry;
    const r = await run(process.execPath, ["--import", "tsx", `tests/${suite.file}.ts`], serverDir, suite.env);
    const checks = countChecks(r.output);
    record(`suite: ${suite.name}`, r.code === 0, checks, r.durationMs);
    if (r.code !== 0) console.log(tail(r.output, 60));
  }

  const totalChecks = results.reduce((s, r) => s + r.checks, 0);
  console.log("\n== 汇总 ==");
  for (const r of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(34)} ${String(r.checks).padStart(4)} checks  ${(r.durationMs / 1000).toFixed(1)}s`);
  }
  console.log(`合计 ${results.length} 个门/套件, ${totalChecks} 项检查 (运行时 PASS 计数口径)`);
  console.log("未跑: e2e.fastcode (付费) — 单独入口 pnpm test:fastcode");
  console.log(failed ? "\nTEST:ALL FAILED" : "\nTEST:ALL ALL GREEN");
  process.exit(failed ? 1 : 0);
}

void main();
