/**
 * 版本落账 git 助手 (B7 自 runner.service 拆出): 供构建交付与回滚共用。
 * 身份以 -c 注入, 不改全局配置。
 */
import { execFile } from "node:child_process";
import { readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { VersionFileDTO } from "@atoms/shared";

const isOsMetadataFile = (name: string): boolean => name.startsWith("._") || name === ".DS_Store";
const VERSION_FILE_MAX_BYTES = 256 * 1024;
const VERSION_FILE_MAX_COUNT = 32;
const PRIORITY_FILES = ["app.json", "db/schema.sql", "web/api.d.ts", "web/index.html", "server.mjs"];
const BINARY_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp", ".avif", ".bmp",
  ".pdf", ".zip", ".gz", ".tar", ".tgz", ".7z", ".rar",
  ".woff", ".woff2", ".ttf", ".eot", ".otf",
  ".mp3", ".mp4", ".mov", ".wav", ".bin", ".exe", ".dmg", ".so", ".dylib",
]);

const execFileP = promisify(execFile);

/** 导出包上限: 生成应用是几个文本文件, 远小于此; 超限说明仓库里混进了不该有的东西。 */
const ARCHIVE_MAX_BYTES = 32 * 1024 * 1024;

/** git 子进程统一有界 (审查 F3-15): 无 timeout 时单个挂死的 git 调用
 * (如等 index.lock 的交互提示) 可无限阻塞交付段; maxBuffer 防大输出撑爆。 */
const GIT_OPTS = { timeout: 30_000, maxBuffer: 16 * 1024 * 1024 } as const;
const gitRaw = (args: string[]) => execFileP("git", args, GIT_OPTS);

/** git 提交工作目录全部文件; 无变更时复用 HEAD。身份以 -c 注入, 不改全局配置。 */
export async function gitBranch(workdir: string): Promise<string | null> {
  try {
    const out = await gitRaw(["-C", workdir, "branch", "--show-current"]);
    return out.stdout.trim() || null;
  } catch {
    return null;
  }
}

/**
 * 把某次提交里的一个子目录打成 zip (只读: 直接取提交对象, 不碰工作区与
 * 暂存区, 所以不需要项目锁, 构建/回滚进行中也能导)。包内文件平铺在
 * `<prefix>/` 下; readme 作为虚拟文件随包带上, 不进版本库 (虚拟文件的路径
 * 不受 --prefix 影响, 须自带前缀)。
 */
export async function gitArchiveZip(
  workdir: string, sha: string, subdir: string, prefix: string, readme: string,
): Promise<Buffer> {
  const out = await execFileP("git", [
    "-C", workdir, "archive", "--format=zip", `--prefix=${prefix}/`,
    `--add-virtual-file=${prefix}/README.md:${readme}`, `${sha}:${subdir}`,
  ], { timeout: GIT_OPTS.timeout, maxBuffer: ARCHIVE_MAX_BYTES, encoding: "buffer" });
  return out.stdout;
}

/**
 * 把指定路径检出到目标提交的工作区状态 (回滚代码面; 不动 HEAD 与其他路径)。
 * 审查 F3-14: `git checkout <sha> -- <paths>` 只覆盖目标树中存在的文件,
 * 后续版本新增、目标版本没有的文件会残留并被下一次提交当作 restore 的
 * 一部分 — 检出后按目标树文件集删除多余文件, 使代码面与目标版本严格一致。
 */
export async function gitCheckoutPaths(workdir: string, sha: string, paths: string[]): Promise<void> {
  await gitRaw(["-C", workdir, "checkout", sha, "--", ...paths]);
  for (const p of paths) {
    const tree = await gitRaw(["-C", workdir, "ls-tree", "-r", "--name-only", sha, "--", p]);
    const keep = new Set(tree.stdout.split("\n").map((s) => s.trim()).filter(Boolean));
    const root = path.join(workdir, p);
    const present: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (isOsMetadataFile(e.name)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) await walk(full);
        else present.push(path.relative(workdir, full).split(path.sep).join("/"));
      }
    };
    await walk(root);
    for (const rel of present) {
      if (!keep.has(rel)) await rm(path.join(workdir, rel), { force: true });
    }
  }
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

/** 陈旧 index.lock 清理 (审查 F3-15): 进程被杀遗留的锁会让后续全部 git
 * 写操作失败; 锁龄超过 60 秒判定为陈旧 (正常 git 写操作远短于此) 才清。 */
async function clearStaleIndexLock(workdir: string): Promise<void> {
  const lock = path.join(workdir, ".git", "index.lock");
  try {
    const st = await stat(lock);
    if (Date.now() - st.mtimeMs > 60_000) await rm(lock, { force: true });
  } catch { /* 无锁或刚消失: 正常路径 */ }
}

/** 沙箱运行日志与 OS 元数据不入版本 (审查 F3-16 / BE-P0-01):
 * sandbox.log、._* (macOS ExFAT AppleDouble) 与 .DS_Store 不入提交与导出包。 */
async function ensureGitignore(workdir: string): Promise<void> {
  const file = path.join(workdir, ".gitignore");
  let current = "";
  try {
    current = await readFile(file, "utf8");
  } catch { /* 尚无 .gitignore */ }
  const lines = new Set(current.split("\n").map((s) => s.trim()));
  const missing = ["sandbox.log", "._*", ".DS_Store"].filter((entry) => !lines.has(entry));
  if (missing.length > 0) {
    const prefix = current && !current.endsWith("\n") ? `${current}\n` : current;
    await writeFile(file, `${prefix}${missing.join("\n")}\n`, "utf8");
  }
}

export async function gitCommitAll(workdir: string, message: string): Promise<string> {
  const git = (args: string[]) =>
    gitRaw(["-C", workdir, "-c", "user.name=Muse", "-c", "user.email=muse@local", ...args]);
  let isRepo = false;
  try {
    await gitRaw(["-C", workdir, "rev-parse", "--git-dir"]);
    isRepo = true;
  } catch {
    isRepo = false;
  }
  if (isRepo) {
    // 归属守卫 (审查 F3-13): workdir 位于上级仓库内时 rev-parse 会命中
    // 上级仓库 — toplevel 与 workdir 不一致即在本目录 init 出独立仓库,
    // 不把项目文件提交进无关的上级仓库。
    const top = await gitRaw(["-C", workdir, "rev-parse", "--show-toplevel"]).catch(() => null);
    const topPath = top?.stdout.trim();
    const resolvedTop = topPath ? await realpath(topPath).catch(() => path.resolve(topPath)) : null;
    const resolvedWorkdir = await realpath(workdir).catch(() => path.resolve(workdir));
    if (!resolvedTop || resolvedTop !== resolvedWorkdir) {
      await gitRaw(["-C", workdir, "init", "-q"]);
    }
  } else {
    await gitRaw(["-C", workdir, "init", "-q"]);
  }
  await clearStaleIndexLock(workdir);
  await ensureGitignore(workdir);
  await git(["add", "-A"]);
  // 变更判据以暂存区为准 (审查 F3-16): add 之后用 diff --cached 判定,
  // 与 add 之前的工作区 status 之间不存在竞态窗口。
  let hasChanges = true;
  try {
    await gitRaw(["-C", workdir, "diff", "--cached", "--quiet"]);
    hasChanges = false;
  } catch {
    hasChanges = true;
  }
  if (hasChanges) {
    await git(["commit", "-q", "-m", message]);
  }
  const head = await gitRaw(["-C", workdir, "rev-parse", "HEAD"]);
  return head.stdout.trim();
}

function isSkippableVersionPath(relPath: string): boolean {
  const segments = relPath.split("/");
  if (segments.some((s) => isOsMetadataFile(s))) return true;
  const ext = path.extname(relPath).toLowerCase();
  return BINARY_EXTS.has(ext);
}

function versionFileSortKey(displayPath: string): [number, string] {
  const idx = PRIORITY_FILES.indexOf(displayPath);
  return [idx >= 0 ? idx : PRIORITY_FILES.length, displayPath];
}

function compareDisplayPaths(a: string, b: string): number {
  const [pa, sa] = versionFileSortKey(a);
  const [pb, sb] = versionFileSortKey(b);
  return pa !== pb ? pa - pb : sa.localeCompare(sb);
}

async function listVersionTreeEntries(
  workdir: string,
  commitSha: string,
): Promise<{ gitPath: string; displayPath: string }[]> {
  const appTree = await gitRaw(["-C", workdir, "ls-tree", "-r", "--name-only", commitSha, "--", "app"]);
  const appPaths = appTree.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
  if (appPaths.length > 0) {
    return appPaths
      .filter((p) => !isSkippableVersionPath(p))
      .map((p) => ({ gitPath: p, displayPath: p.startsWith("app/") ? p.slice(4) : p }))
      .sort((a, b) => compareDisplayPaths(a.displayPath, b.displayPath));
  }
  const allTree = await gitRaw(["-C", workdir, "ls-tree", "-r", "--name-only", commitSha]);
  return allTree.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter((p) => p !== "" && !isSkippableVersionPath(p))
    .map((p) => ({ gitPath: p, displayPath: p }))
    .sort((a, b) => compareDisplayPaths(a.displayPath, b.displayPath));
}

/** 只读列举指定版本提交中的源码文本文件 (最多 32 个, 单文件 <= 256KB, 核心文件优先排序)。 */
export async function gitListVersionFiles(workdir: string, commitSha: string): Promise<VersionFileDTO[]> {
  if (!/^[0-9a-f]{4,64}$/i.test(commitSha)) return [];
  const entries = await listVersionTreeEntries(workdir, commitSha);
  const out: VersionFileDTO[] = [];
  for (const entry of entries) {
    if (out.length >= VERSION_FILE_MAX_COUNT) break;
    try {
      const shown = await execFileP(
        "git",
        ["-C", workdir, "show", `${commitSha}:${entry.gitPath}`],
        { timeout: GIT_OPTS.timeout, maxBuffer: VERSION_FILE_MAX_BYTES * 2, encoding: "buffer" },
      );
      if (shown.stdout.byteLength > VERSION_FILE_MAX_BYTES) continue;
      if (shown.stdout.includes(0)) continue;
      out.push({
        path: entry.displayPath,
        content: shown.stdout.toString("utf8"),
        sizeBytes: shown.stdout.byteLength,
      });
    } catch {
      // 超限或非文本单文件跳过, 不影响同提交内其余源码预览
    }
  }
  return out;
}
