/**
 * 测试环境单点 (跨平台): PG 二进制发现 / 集群启停 / 盘面目录 / 进程清理 /
 * 仓库路径 / 浏览器发现。全部套件的环境自举只许经本模块, 不再各自内联
 * 一份「/opt/atoms-pg + runuser + pkill」(原形态只能在 Linux root 下跑,
 * 换一台机器或换一个系统整套回归无从运行)。
 *
 * PG 的二进制发现与集群启停在 scripts/lib/pg-local.mjs (与全量回归入口、
 * 本机一键启动共用同一份实现); 本模块只加测试口径: 每次清空重建、
 * 盘面目录、进程清理、浏览器发现。
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  AS_PG_USER, IS_WIN, pgBin, startPgCluster, type PgCluster,
} from "../../../scripts/lib/pg-local.mjs";

export { IS_WIN, pgBin, type PgCluster };

const execFileP = promisify(execFile);

/** apps/server 目录与仓库根 (fileURLToPath: URL.pathname 在 Windows 上是
 * "/C:/..." 形态, 不能直接当文件路径用)。 */
export const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));
export const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** PG 二进制是否可用 (前置校验用, 不抛错)。 */
export function pgAvailable(): { ok: true; bin: string } | { ok: false; reason: string } {
  try {
    return { ok: true, bin: pgBin() };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

const SCRATCH_ROOT = process.env["ATOMS_TEST_SCRATCH"]
  ?? (AS_PG_USER ? "/opt/atoms-test-scratch" : path.join(os.tmpdir(), "atoms-test-scratch"));

/** 测试盘面目录: 各套件的 PG 数据目录 / 项目目录 / 浏览器 profile 统一落
 * 在一个可整体清理的根下 (ATOMS_TEST_SCRATCH 可改; Linux root 默认
 * /opt/atoms-test-scratch — 须 atomspg 可穿行且不占 tmpfs)。 */
export function scratchPath(name: string): string {
  return path.join(SCRATCH_ROOT, name);
}

/** 测试日志落点 (KB 量级, 留系统临时目录)。 */
export function tmpLog(name: string): string {
  return path.join(os.tmpdir(), name);
}

/** 起一套独立 PG 集群: 每次清空重建数据目录 (测试从零开始); 调用方负责 stop。 */
export function startPg(opts: { port: number; dataDir: string; logFile: string }): Promise<PgCluster> {
  return startPgCluster({ ...opts, reset: true });
}

/**
 * 按命令行片段清理进程 (只用于清本套件自有的沙箱子进程: 片段取本套件
 * 独占的项目目录, 不会命中他人进程)。POSIX 走 pkill -f; Windows 无等价
 * 命令, 经 CIM 查命令行后逐个结束。清不到视为已无残留, 不抛错。
 */
export async function killByCommandLine(needle: string): Promise<void> {
  if (!IS_WIN) {
    await execFileP("pkill", ["-f", needle]).catch(() => undefined);
    return;
  }
  const script =
    "$n = $env:ATOMS_KILL_NEEDLE; " +
    "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($n) } | " +
    "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
  await execFileP("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...process.env, ATOMS_KILL_NEEDLE: needle },
  }).catch(() => undefined);
}

/** 进程命令行 (sandbox.pool 等归属断言用): Linux 读 /proc, 其余平台查系统表。 */
export async function listCommandLines(): Promise<{ pid: number; cmd: string }[]> {
  if (process.platform === "linux") {
    const { readdir } = await import("node:fs/promises");
    const out: { pid: number; cmd: string }[] = [];
    for (const name of await readdir("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      const cmd = await readFile(`/proc/${name}/cmdline`, "utf8").catch(() => "");
      if (cmd) out.push({ pid: Number(name), cmd: cmd.split("\0").join(" ") });
    }
    return out;
  }
  if (IS_WIN) {
    const { stdout } = await execFileP("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command",
      "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine } | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }",
    ], { maxBuffer: 16 * 1024 * 1024 });
    return stdout.split(/\r?\n/).filter(Boolean).map((l) => {
      const tab = l.indexOf("\t");
      return { pid: Number(l.slice(0, tab)), cmd: l.slice(tab + 1) };
    });
  }
  const { stdout } = await execFileP("ps", ["-axo", "pid=,command="], { maxBuffer: 16 * 1024 * 1024 });
  return stdout.split("\n").filter(Boolean).map((l) => {
    const m = /^\s*(\d+)\s+(.*)$/.exec(l);
    return { pid: Number(m?.[1] ?? 0), cmd: m?.[2] ?? "" };
  });
}

/** 无头浏览器二进制 (UI 全链路套件): CHROME_BIN > 各平台常见安装位。 */
export function chromeBin(): string {
  const candidates = [
    process.env["CHROME_BIN"],
    "/home/hatch/.cache/ms-playwright/chromium_headless_shell-8127/chrome-headless-shell-linux64/chrome-headless-shell",
    "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter((p): p is string => !!p);
  const found = candidates.find((p) => existsSync(p));
  if (!found) {
    throw new Error("找不到 Chromium 系浏览器: 设 CHROME_BIN 指向 chrome / chromium / msedge 可执行文件");
  }
  return found;
}

/**
 * 无头启动的补充参数 (UI 全链路套件拼在自己的参数前)。chrome-headless-shell
 * 本身即无头且不做站点隔离, 不补任何参数 (原 Linux 口径逐字不变); 完整版
 * chrome / chromium / msedge 须显式 --headless=new, 否则会弹出真实窗口。
 */
export function chromeHeadlessArgs(bin: string): string[] {
  return /headless[-_]shell/i.test(path.basename(bin)) ? [] : ["--headless=new"];
}
