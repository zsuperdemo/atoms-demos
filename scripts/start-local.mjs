#!/usr/bin/env node
/**
 * 本机一键启动: 一条命令得到一个可用的完整平台, 不需要另装数据库、
 * 不需要手写 .env、不需要开两个终端。
 *
 *   node scripts/start-local.mjs          (或 pnpm start)
 *
 * 做的事 (每一步都幂等, 重复执行即「接着上次的数据继续用」):
 *   1. 起内置 PostgreSQL (embedded-postgres 平台包自带的二进制), 数据落
 *      .atoms-local/pg, 跨次保留;
 *   2. 首次运行生成并保存主密钥 .atoms-local/master.key (此后沿用 —
 *      换密钥会让已存项目的数据库口令解不开、预览访问键全部变更);
 *   3. 构建共享契约与前端界面;
 *   4. 平台库迁移;
 *   5. 以单端口形态启动平台 (界面 + API + 生成应用预览同一个源)。
 *
 * 可用环境变量 (也读仓库根 .env, 已在环境里的值优先): PORT (默认 8080)、
 * ATOMS_LOCAL_PG_PORT (默认 55432)、LLM_PROVIDER / FASTCODE_API_KEY 等
 * 平台配置原样透传。参数: --skip-build 跳过第 3 步。
 * Ctrl+C 退出: 先停平台 (它会清掉全部沙箱子进程), 再停数据库。
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPgCluster } from "./lib/pg-local.mjs";

const repoRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const serverDir = path.join(repoRoot, "apps", "server");
const webDir = path.join(repoRoot, "apps", "web");
const sharedDir = path.join(repoRoot, "packages", "shared");
const stateDir = path.join(repoRoot, ".atoms-local");

const say = (msg) => console.log(`[start-local] ${msg}`);
function die(msg) {
  console.error(`[start-local] ${msg}`);
  process.exit(1);
}

/** 以 node 直跑一个 JS 入口并等它结束 (不经 shell 与 .bin 垫片, 各平台同形)。 */
function runNode(args, cwd, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd, env, stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`退出码 ${code}: node ${args.join(" ")}`))));
  });
}

async function masterKey() {
  const file = path.join(stateDir, "master.key");
  if (existsSync(file)) {
    const key = (await readFile(file, "utf8")).trim();
    if (Buffer.from(key, "base64").length === 32) return key;
    die(`${file} 内容不是 32 字节的 base64 — 文件已损坏; 确认不再需要旧数据后删除 .atoms-local 重来`);
  }
  const key = randomBytes(32).toString("base64");
  await writeFile(file, `${key}\n`, { mode: 0o600 });
  return key;
}

/** macOS 下探测目标目录所在挂载卷的文件系统类型 (如 apfs / exfat / msdos)。 */
function detectDarwinFsType(targetPath) {
  if (process.platform !== "darwin") return null;
  try {
    const resolved = realpathSync(targetPath);
    const out = execFileSync("mount", [], { encoding: "utf8" });
    let bestLen = -1;
    let bestFs = null;
    for (const line of out.split("\n")) {
      const m = /^.+?\s+on\s+(.+?)\s+\(([^,)]+)/.exec(line);
      if (!m) continue;
      const mountPoint = m[1];
      const fsType = m[2].toLowerCase();
      const matched = resolved === mountPoint
        || (mountPoint === "/" ? resolved.startsWith("/") : resolved.startsWith(`${mountPoint}/`));
      if (matched && mountPoint.length > bestLen) {
        bestLen = mountPoint.length;
        bestFs = fsType;
      }
    }
    return bestFs;
  } catch {
    return null;
  }
}

function resolvePgDataDir() {
  const fromEnv = process.env["ATOMS_LOCAL_PG_DIR"]?.trim();
  if (fromEnv) return { dataDir: path.resolve(fromEnv), relocatedFs: null };
  const fsType = detectDarwinFsType(stateDir);
  if (fsType && /^(exfat|msdos|fat\d*)$/.test(fsType)) {
    const hash = createHash("sha256").update(repoRoot).digest("hex").slice(0, 8);
    const dataDir = path.join(os.homedir(), "Library", "Application Support", "atoms-demo", `pg-${hash}`);
    return { dataDir, relocatedFs: fsType };
  }
  return { dataDir: path.join(stateDir, "pg"), relocatedFs: null };
}

async function main() {
  if (!existsSync(path.join(serverDir, "node_modules", "tsx"))) {
    die("依赖未安装: 先在仓库根执行 pnpm install (没有 pnpm 时: npx --yes pnpm@10.28.0 install)");
  }
  // 仓库根 .env 可选: 用来放模型供应商密钥等; 已在环境里的值不被覆盖。
  const envFile = path.join(repoRoot, ".env");
  if (existsSync(envFile) && typeof process.loadEnvFile === "function") process.loadEnvFile(envFile);

  await mkdir(stateDir, { recursive: true });
  const pgPort = Number(process.env["ATOMS_LOCAL_PG_PORT"] ?? "55432");
  const port = process.env["PORT"] ?? "8080";
  const { dataDir: pgDataDir, relocatedFs } = resolvePgDataDir();
  if (relocatedFs) {
    say(`检测到 .atoms-local 位于 ${relocatedFs} 卷 (macOS 侧车文件与 PG initdb 冲突), 数据库目录自动迁至本机 APFS: ${pgDataDir} (密钥与项目文件仍在 .atoms-local)`);
  }

  say(`启动内置数据库 (127.0.0.1:${pgPort}, 数据在 ${pgDataDir})`);
  const cluster = await startPgCluster({
    port: pgPort,
    dataDir: pgDataDir,
    logFile: path.join(stateDir, "pg.log"),
    reset: false,
  });

  let server = null;
  let stopping = false;
  const shutdown = async (code) => {
    if (stopping) return;
    stopping = true;
    if (server && server.exitCode === null) {
      // 平台收到终止信号会先清掉全部沙箱子进程再退出; 给它一点时间。
      // (Windows 上 kill 是强制结束, 沙箱子进程靠运行时的孤儿自清退出。)
      server.kill("SIGTERM");
      await new Promise((r) => {
        const t = setTimeout(r, 3000);
        server.once("close", () => {
          clearTimeout(t);
          r();
        });
      });
    }
    await cluster.stop().catch(() => undefined);
    process.exit(code);
  };
  // SIGHUP: 终端被关掉 (Windows 上直接点掉控制台窗口也是它, 之后系统约 10 秒
  // 强制结束进程 — 够收尾); SIGBREAK: Windows 的 Ctrl+Break。不接的话数据库
  // 会作为孤儿进程一直留在后台, 直到下次启动才被接管。
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) {
    process.on(sig, () => void shutdown(0));
  }

  try {
    const env = {
      ...process.env,
      // 本启动器的形态是确定的: 自带数据库、单端口、数据落 .atoms-local。
      // 这几项不取 .env 里为「自备数据库的开发模式」写的值。
      DATABASE_URL: cluster.urlFor("postgres"),
      MASTER_KEY: await masterKey(),
      HOST: process.env["HOST"] ?? "127.0.0.1",
      PORT: port,
      WEB_DIST_DIR: path.join(webDir, "dist"),
      PROJECTS_DIR: path.join(stateDir, "projects"),
      // 界面与 API 同源, 同源校验按请求 Host 即可; 为 vite 代理设的值在此不适用。
      PUBLIC_ORIGIN: "",
    };

    if (!process.argv.includes("--skip-build")) {
      say("构建共享契约与前端界面");
      await runNode([path.join(sharedDir, "node_modules", "typescript", "bin", "tsc"), "-p", "tsconfig.json"], sharedDir, env);
      await runNode([path.join(webDir, "node_modules", "vite", "bin", "vite.js"), "build"], webDir, env);
    } else if (!existsSync(path.join(webDir, "dist", "index.html"))) {
      die("--skip-build 需要已有构建产物 apps/web/dist; 去掉该参数重跑一次");
    }

    say("平台库迁移");
    await runNode(["--import", "tsx", "src/db/migrate.ts"], serverDir, env);

    const provider = env["LLM_PROVIDER"] || "fake";
    say(`启动平台 (模型供应商: ${provider}${provider === "fake" ? " — 演示模式, 不调用真实模型; 在 .env 设 LLM_PROVIDER 与密钥可切换" : ""})`);
    server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: serverDir, env, stdio: "inherit" });
    server.on("close", (code) => {
      if (!stopping) {
        console.error(`[start-local] 平台进程已退出 (exit ${code})`);
        // 被强制结束时的退出码可能越界 (Windows 上是 0xFFFFFFFF), 统一记失败
        void shutdown(typeof code === "number" && code > 0 && code < 256 ? code : 1);
      }
    });

    // 等就绪再报地址: 打印出来的链接点开即可用。
    const base = `http://localhost:${port}`;
    for (let i = 0; i < 150; i++) {
      if (server.exitCode !== null) return;
      const ok = await fetch(`http://127.0.0.1:${port}/readyz`).then((r) => r.ok).catch(() => false);
      if (ok) {
        say(`已就绪 — 打开 ${base}   (Ctrl+C 退出, 数据保留在 .atoms-local)`);
        return;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("平台 30 秒内未就绪, 见上方日志");
  } catch (e) {
    console.error(`[start-local] ${e instanceof Error ? e.message : String(e)}`);
    await shutdown(1);
  }
}

await main();
