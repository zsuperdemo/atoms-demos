/**
 * 本机 PostgreSQL 单点 (零依赖 ESM): 二进制发现 + 集群启停。
 *
 * 三处共用本模块, 不许各自再写一份: 测试环境 (apps/server/tests/pg-env.ts)、
 * 全量回归入口 (scripts/test-all.mjs)、本机一键启动 (scripts/start-local.mjs)。
 *
 * 两条运行路线由身份自动选择, 调用方无感:
 * - Linux root: postgres 拒绝以 root 运行, 经 runuser 以 atomspg 身份启停,
 *   数据目录 chown 给该用户;
 * - 其余 (Windows / macOS / Linux 普通用户): 直接以当前用户启停。
 * 二进制发现顺序: ATOMS_PG_BIN > /opt/atoms-pg/native/bin >
 * embedded-postgres 平台包自带二进制 (pnpm install 即得, 零额外安装)。
 */
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

export const IS_WIN = process.platform === "win32";
const EXE = IS_WIN ? ".exe" : "";

const SERVER_DIR = fileURLToPath(new URL("../../apps/server/", import.meta.url));

/** Linux root 身份: postgres 不许 root 运行, 走 atomspg 用户代跑。 */
export const AS_PG_USER = !IS_WIN && typeof process.getuid === "function" && process.getuid() === 0;
const PG_USER = "atomspg";

/** 候选目录 (按优先级) 与命中项; 都不命中时 found 为 null。 */
export function discoverPgBin() {
  const candidates = [];
  const fromEnv = process.env["ATOMS_PG_BIN"];
  if (fromEnv) candidates.push(fromEnv);
  if (!IS_WIN) candidates.push("/opt/atoms-pg/native/bin");
  try {
    const osName = IS_WIN ? "windows" : process.platform;
    // 两个包的 exports 都只开放主入口 (./package.json 未导出), 故解析主
    // 入口 dist/index.js 再回退到包根取 native/bin。
    const hostEntry = createRequire(path.join(SERVER_DIR, "package.json")).resolve("embedded-postgres");
    const platEntry = createRequire(hostEntry).resolve(`@embedded-postgres/${osName}-${process.arch}`);
    candidates.push(path.join(path.dirname(path.dirname(platEntry)), "native", "bin"));
  } catch { /* 平台包未安装: 不入候选, 由调用方统一报缺失 */ }
  const found = candidates.find((dir) =>
    existsSync(path.join(dir, `pg_ctl${EXE}`)) && existsSync(path.join(dir, `initdb${EXE}`))) ?? null;
  return { found, candidates };
}

let pgBinCache = null;
/** PG 二进制目录 (惰性解析并缓存; 缺失时抛带处置指引的错误)。 */
export function pgBin() {
  if (pgBinCache) return pgBinCache;
  const { found, candidates } = discoverPgBin();
  if (!found) {
    throw new Error(
      `找不到 PostgreSQL 二进制 (initdb/pg_ctl), 已查: ${candidates.join(" , ") || "(无候选)"} — ` +
      "设 ATOMS_PG_BIN 指向其 bin 目录, 或在仓库根执行 pnpm install 取得 embedded-postgres 平台包",
    );
  }
  pgBinCache = found;
  return found;
}

function runQuiet(cmd, args) {
  return new Promise((resolve) => {
    // stdio 一律 ignore: Windows 上 pg_ctl start 拉起的 postmaster 会继承
    // 管道句柄, 捕获输出的写法要等 postmaster 退出才返回 (即永不返回)。
    const child = spawn(cmd, args, { stdio: "ignore", env: { ...process.env, LC_ALL: "C" } });
    child.on("error", () => resolve(-1));
    child.on("close", (code) => resolve(code ?? -1));
  });
}

function runCapture(cmd, args) {
  return new Promise((resolve) => {
    // 仅用于同步退出命令 (如 initdb): 不拉起守护进程, 管道不会悬挂, 失败可带出 stderr 尾部。
    const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, LC_ALL: "C" } });
    let stderr = "";
    child.stderr?.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
    child.on("error", (e) => resolve({ code: -1, stderr: e.message }));
    child.on("close", (code) => resolve({ code: code ?? -1, stderr }));
  });
}

function pg(tool, args) {
  const bin = path.join(pgBin(), `${tool}${EXE}`);
  return AS_PG_USER ? runQuiet("runuser", ["-u", PG_USER, "--", bin, ...args]) : runQuiet(bin, args);
}

function pgCapture(tool, args) {
  const bin = path.join(pgBin(), `${tool}${EXE}`);
  return AS_PG_USER ? runCapture("runuser", ["-u", PG_USER, "--", bin, ...args]) : runCapture(bin, args);
}

/**
 * 起一套 PG 集群 (trust 认证, 只监听本机)。
 * reset=true: 清空并重建数据目录 (测试: 每次从零); reset=false: 数据目录
 * 已初始化则原样沿用, 已在运行则直接复用 (本机启动: 数据跨次保留)。
 * 失败时抛带日志尾部的错误; 调用方负责 stop。
 */
export async function startPgCluster({ port, dataDir, logFile, reset }) {
  const running = () => pg("pg_ctl", ["-D", dataDir, "status"]).then((code) => code === 0);
  if (reset) {
    // 同目录残留的上一代 postmaster 先停 (上次运行异常退出时的自愈, 失败无妨)
    if (existsSync(path.join(dataDir, "postmaster.pid"))) {
      await pg("pg_ctl", ["-D", dataDir, "stop", "-m", "immediate"]);
    }
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  if (!existsSync(path.join(dataDir, "PG_VERSION"))) {
    await mkdir(dataDir, { recursive: true });
    if (AS_PG_USER) await execFileP("chown", ["-R", `${PG_USER}:${PG_USER}`, dataDir]);
    const initArgs = ["-D", dataDir, "-U", "postgres", "--auth=trust", "--no-instructions", "-E", "UTF8"];
    // Windows 默认按系统区域取编码 (中文系统为 GBK, 非合法服务端编码), 显式钉 C 区域。
    if (IS_WIN) initArgs.push("--locale=C");
    const { code: initCode, stderr: initErr } = await pgCapture("initdb", initArgs);
    if (initCode !== 0) {
      const tail = initErr.trim().split("\n").slice(-15).join("\n");
      throw new Error(`initdb 失败 (exit ${initCode}): ${dataDir}${tail ? `\n${tail}` : ""}`);
    }
  }
  if (reset || !(await running())) {
    await rm(logFile, { force: true }).catch(() => undefined);
    // 临时测试集群 (reset=true) 关闭 fsync/synchronous_commit, 消除 macOS APFS F_FULLFSYNC
    // 导致的 45s+ checkpoint 阻塞; 持久化本地开发模式 (reset=false) 保持默认完整落盘。
    const ephemeralOpts = reset ? " -c fsync=off -c full_page_writes=off -c synchronous_commit=off" : "";
    const serverOpts = `${IS_WIN ? `-p ${port}` : `-p ${port} -k /tmp`}${ephemeralOpts}`;
    const startCode = await pg("pg_ctl", ["-D", dataDir, "-o", serverOpts, "-l", logFile, "-w", "start"]);
    if (startCode !== 0) {
      const tail = await readFile(logFile, "utf8").then((t) => t.split("\n").slice(-15).join("\n")).catch(() => "(无日志)");
      throw new Error(`pg_ctl start 失败 (exit ${startCode}, port ${port}):\n${tail}`);
    }
  }
  const urlFor = (dbName) => `postgres://postgres@127.0.0.1:${port}/${dbName}`;
  return {
    port,
    dataDir,
    adminUrl: urlFor("postgres"),
    urlFor,
    async stop() {
      await pg("pg_ctl", ["-D", dataDir, "stop", "-m", "fast"]);
    },
  };
}
