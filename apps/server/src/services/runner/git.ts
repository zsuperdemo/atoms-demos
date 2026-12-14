/**
 * 版本落账 git 助手 (B7 自 runner.service 拆出): 供构建交付与回滚共用。
 * 身份以 -c 注入, 不改全局配置。
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

/** git 提交工作目录全部文件; 无变更时复用 HEAD。身份以 -c 注入, 不改全局配置。 */
export async function gitBranch(workdir: string): Promise<string | null> {
  try {
    const out = await execFileP("git", ["-C", workdir, "branch", "--show-current"]);
    return out.stdout.trim() || null;
  } catch {
    return null;
  }
}

/** 把指定路径检出到目标提交的工作区状态 (回滚代码面; 不动 HEAD 与其他路径)。 */
export async function gitCheckoutPaths(workdir: string, sha: string, paths: string[]): Promise<void> {
  await execFileP("git", ["-C", workdir, "checkout", sha, "--", ...paths]);
}

/**
 * git 提交有界重试 (定案 4.3 / G-17): index.lock 竞争等瞬时失败重试,
 * 上限 attempts 次 (默认 3), 超限抛最后一次错误; 不无限循环。
 */
export async function commitWithRetry(
  commit: () => Promise<string>, attempts = 3, delayMs = 250,
): Promise<string> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await commit();
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1 && delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function gitCommitAll(workdir: string, message: string): Promise<string> {
  const git = (args: string[]) =>
    execFileP("git", ["-C", workdir, "-c", "user.name=Muse", "-c", "user.email=muse@local", ...args]);
  try {
    await execFileP("git", ["-C", workdir, "rev-parse", "--git-dir"]);
  } catch {
    await execFileP("git", ["-C", workdir, "init", "-q"]);
  }
  await git(["add", "-A"]);
  const status = await execFileP("git", ["-C", workdir, "status", "--porcelain"]);
  if (status.stdout.trim().length > 0) {
    await git(["commit", "-q", "-m", message]);
  }
  const head = await execFileP("git", ["-C", workdir, "rev-parse", "HEAD"]);
  return head.stdout.trim();
}
