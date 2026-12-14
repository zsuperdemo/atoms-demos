import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createConnection } from "node:net";
import { mkdir, writeFile, copyFile, readFile, appendFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppError } from "@atoms/shared";
import type { Settings } from "../config/settings.js";
import type { SandboxesRepo } from "../db/repositories/sandboxes.repo.js";
import { logError } from "../lib/log.js";

/** 沙箱驱动端口 (定案 4.2 SandboxDriverPort): 本批实现为子进程形态, Docker 实现 P2 同端口替换。 */
export interface SandboxDriverPort {
  workdirFor(projectId: string): string;
  writeAppFiles(projectId: string, files: { path: string; content: string }[]): Promise<string>;
  start(projectId: string, opts: { appToken: string; platformInternalUrl: string }): Promise<{ port: number; previewUrl: string; workdir: string }>;
  stop(projectId: string): Promise<void>;
  restart(projectId: string, opts: { appToken: string; platformInternalUrl: string }): Promise<{ port: number; previewUrl: string; workdir: string }>;
}

const TEMPLATE_SERVER = fileURLToPath(new URL("../../../../template/app/server.mjs", import.meta.url));

function portFree(port: number): Promise<boolean> {
  // 连接探针口径: bind 探针会被 TIME_WAIT 误判占用, 导致重启时端口漂移、
  // 既有预览 URL 失效; 连接被拒 = 无监听者 = 可用 (与 E8 取证面纪律一致:
  // 以"能否连通"这一结论面为准, 不以 bind 形式面为准)。
  return new Promise((resolve) => {
    const sock = createConnection({ port, host: "127.0.0.1" });
    const done = (free: boolean) => {
      sock.destroy();
      resolve(free);
    };
    sock.once("connect", () => done(false));
    sock.once("error", () => done(true));
    setTimeout(() => done(false), 500);
  });
}

/** 只认本驱动登记并仍匹配工作目录的进程 (D3: 非本线亲手启动的进程禁止处置)。 */
async function isOurProcess(pid: number, appDir: string): Promise<boolean> {
  try {
    const cmdline = await readFile(`/proc/${pid}/cmdline`, "utf8");
    return cmdline.includes(appDir);
  } catch {
    return false;
  }
}

/**
 * 常驻池条目 (B3): 池进程以未绑定态预启 (模板运行时的 /__bind 契约),
 * start 时绑定到项目复用, stop 时解绑回池。运行时不缓存应用数据
 * (数据经平台 API 按 token 隔离, 页面逐请求现读), 解绑即无残留。
 */
interface PoolEntry {
  child: ChildProcess;
  port: number;
  secret: string;
  state: "warming" | "warm" | "bound";
  projectId: string | null;
  /** 上次绑定的项目: 同项目 restart 时优先复用本条目, 保住原端口与
   * 预览 URL 稳定性 (与冷启路径的原端口复用规则同口径)。 */
  lastProjectId: string | null;
}

export class SubprocessSandboxDriver implements SandboxDriverPort {
  private readonly children = new Map<string, ChildProcess>();
  private readonly pool = new Map<ChildProcess, PoolEntry>();
  private refilling: Promise<void> | null = null;

  constructor(
    private readonly settings: Settings,
    private readonly sandboxes: SandboxesRepo,
  ) {
    if (this.settings.sandbox.poolSize > 0) this.refillPool();
  }

  workdirFor(projectId: string): string {
    return path.join(this.settings.sandbox.projectsDir, projectId);
  }

  appDirFor(projectId: string): string {
    return path.join(this.workdirFor(projectId), "app");
  }

  private poolDir(): string {
    return path.join(this.settings.sandbox.projectsDir, ".pool");
  }

  async writeAppFiles(projectId: string, files: { path: string; content: string }[]): Promise<string> {
    const appDir = this.appDirFor(projectId);
    for (const f of files) {
      const dest = path.join(appDir, f.path);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, f.content, "utf8");
    }
    // 模板运行时骨架 (FilePlan generator=template)
    await copyFile(TEMPLATE_SERVER, path.join(appDir, "server.mjs"));
    return appDir;
  }

  private async allocatePort(projectId: string): Promise<number> {
    const used = await this.sandboxes.usedPorts();
    const existing = await this.sandboxes.get(projectId);
    const candidates: number[] = [];
    if (existing?.port) candidates.push(existing.port);
    for (let p = this.settings.sandbox.portStart; p <= this.settings.sandbox.portEnd; p++) candidates.push(p);
    for (const p of candidates) {
      if (p !== existing?.port && used.has(p)) continue;
      if (p === existing?.port) {
        // 重启复用原端口是预览 URL 稳定性的前提: 进程刚退出时端口处于
        // 瞬态 (探针事件延迟/残余连接), 单次探针误判即造成端口漂移,
        // 故对原端口做有界重试 (6 次 x 300ms), 仍占用才让位。
        for (let i = 0; i < 6; i++) {
          if (await portFree(p)) return p;
          await new Promise((r) => setTimeout(r, 300));
        }
        continue;
      }
      if (await portFree(p)) return p;
    }
    throw new AppError("INTERNAL", "沙箱端口账本已满, 无可用端口");
  }

  // ---------- 常驻池 (B3) ----------
  private refillPool(): void {
    if (this.settings.sandbox.poolSize <= 0 || this.refilling) return;
    this.refilling = (async () => {
      try {
        for (;;) {
          const live = [...this.pool.values()]
            .filter((e) => e.state === "warm" || e.state === "warming").length;
          if (live >= this.settings.sandbox.poolSize) break;
          await this.spawnWarm();
        }
      } catch (e) {
        // 池回填失败不拖垮主链: start 走冷启兜底, 失败只记日志
        logError("sandbox", "pool refill failed", e);
      } finally {
        this.refilling = null;
      }
    })();
  }

  private async findPoolPort(): Promise<number> {
    const used = await this.sandboxes.usedPorts();
    const poolPorts = new Set([...this.pool.values()].map((e) => e.port));
    for (let p = this.settings.sandbox.portStart; p <= this.settings.sandbox.portEnd; p++) {
      if (used.has(p) || poolPorts.has(p)) continue;
      if (await portFree(p)) return p;
    }
    throw new AppError("INTERNAL", "沙箱池无可用端口");
  }

  private async spawnWarm(): Promise<void> {
    const dir = this.poolDir();
    const blankDir = path.join(dir, "blank");
    await mkdir(blankDir, { recursive: true });
    const runtimePath = path.join(dir, "server.mjs");
    await copyFile(TEMPLATE_SERVER, runtimePath);
    const port = await this.findPoolPort();
    const secret = randomUUID();
    const logPath = path.join(dir, "pool.log");
    const child = spawn(process.execPath, [runtimePath], {
      cwd: blankDir,
      env: {
        PATH: this.settings.sandbox.pathEnv,
        APP_PORT: String(port),
        APP_DIR: blankDir,
        PROJECT_ID: "",
        APP_TOKEN: "",
        PLATFORM_INTERNAL_URL: "",
        SANDBOX_POOL_SECRET: secret,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (d: Buffer) => void appendFile(logPath, d).catch(() => undefined));
    child.stderr?.on("data", (d: Buffer) => void appendFile(logPath, d).catch(() => undefined));
    const entry: PoolEntry = {
      child, port, secret, state: "warming", projectId: null, lastProjectId: null,
    };
    this.pool.set(child, entry);
    child.on("exit", () => {
      if (!this.pool.delete(child)) return;
      if (entry.projectId) this.children.delete(entry.projectId);
      this.refillPool();
    });
    try {
      await this.waitHealthy(port, child);
    } catch (e) {
      this.pool.delete(child);
      child.kill("SIGKILL");
      throw e;
    }
    entry.state = "warm";
  }

  /** 池控制面调用 (绑定/解绑): 带进程级 secret, 有界超时, 失败返回 false。 */
  private async poolControl(entry: PoolEntry, pathName: string, body?: unknown): Promise<boolean> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2_000);
    try {
      const r = await fetch(`http://127.0.0.1:${entry.port}${pathName}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-pool-secret": entry.secret },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
      return r.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 从池中取一个空白进程绑定到项目; 无可用条目或绑定失败返回 null (冷启兜底)。 */
  private async checkoutFromPool(
    projectId: string, opts: { appToken: string; platformInternalUrl: string },
  ): Promise<{ port: number; previewUrl: string; workdir: string } | null> {
    this.refillPool();
    if (this.refilling) await this.refilling;
    const warm = [...this.pool.values()].filter((e) => e.state === "warm");
    const entry = warm.find((e) => e.lastProjectId === projectId) ?? warm[0];
    if (!entry) return null;
    entry.state = "bound"; // 同步占位, 防并发 start 取同一条目
    entry.projectId = projectId;
    const ok = await this.poolControl(entry, "/__bind", {
      projectId,
      appToken: opts.appToken,
      platformInternalUrl: opts.platformInternalUrl,
      appDir: this.appDirFor(projectId),
    });
    if (!ok) {
      this.pool.delete(entry.child);
      entry.child.kill("SIGKILL");
      this.refillPool();
      return null;
    }
    entry.lastProjectId = projectId;
    this.children.set(projectId, entry.child);
    const workdir = this.workdirFor(projectId);
    const previewUrl = `http://127.0.0.1:${entry.port}/`;
    try {
      await this.sandboxes.upsert({
        projectId, status: "ready", pid: entry.child.pid ?? null, port: entry.port, workdir, previewUrl,
      });
    } catch (e) {
      // 账本登记失败: 解绑回池, 不留已绑定但无账本的条目, 冷启兜底
      await this.poolControl(entry, "/__unbind");
      entry.state = "warm";
      entry.projectId = null;
      this.children.delete(projectId);
      this.refillPool();
      throw e;
    }
    this.refillPool();
    return { port: entry.port, previewUrl, workdir };
  }

  /** 把项目占用的池进程解绑回池; 非池进程或解绑失败返回 false (走杀进程路径)。 */
  private async releaseToPool(projectId: string, child: ChildProcess): Promise<boolean> {
    const entry = this.pool.get(child);
    if (!entry || entry.projectId !== projectId) return false;
    const ok = await this.poolControl(entry, "/__unbind");
    if (!ok || entry.child.exitCode !== null) {
      this.pool.delete(child);
      return false;
    }
    entry.state = "warm";
    entry.projectId = null;
    this.children.delete(projectId);
    return true;
  }

  async start(projectId: string, opts: { appToken: string; platformInternalUrl: string }) {
    const appDir = this.appDirFor(projectId);
    const workdir = this.workdirFor(projectId);
    await this.stop(projectId); // 幂等: 先停旧进程 (仅限本驱动登记的归属进程)
    if (this.settings.sandbox.poolSize > 0) {
      const pooled = await this.checkoutFromPool(projectId, opts).catch(() => null);
      if (pooled) return pooled;
    }
    const port = await this.allocatePort(projectId);
    const previewUrl = `http://127.0.0.1:${port}/`;
    const logPath = path.join(workdir, "sandbox.log");
    const child = spawn(process.execPath, [path.join(appDir, "server.mjs")], {
      cwd: appDir,
      env: {
        PATH: this.settings.sandbox.pathEnv,
        APP_PORT: String(port),
        APP_DIR: appDir,
        PROJECT_ID: projectId,
        APP_TOKEN: opts.appToken,
        PLATFORM_INTERNAL_URL: opts.platformInternalUrl,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (d: Buffer) => void appendFile(logPath, d).catch(() => undefined));
    child.stderr?.on("data", (d: Buffer) => void appendFile(logPath, d).catch(() => undefined));
    this.children.set(projectId, child);
    try {
      await this.waitHealthy(port, child);
    } catch (e) {
      child.kill("SIGKILL");
      this.children.delete(projectId);
      await this.sandboxes.upsert({ projectId, status: "error", pid: null, port, workdir, previewUrl }).catch(() => undefined);
      throw e;
    }
    await this.sandboxes.upsert({
      projectId, status: "ready", pid: child.pid ?? null, port, workdir, previewUrl,
    });
    return { port, previewUrl, workdir };
  }

  private async waitHealthy(port: number, child: ChildProcess): Promise<void> {
    for (let i = 0; i < 50; i++) {
      if (child.exitCode !== null) throw new AppError("INTERNAL", `沙箱进程提前退出 (code=${child.exitCode})`);
      try {
        const r = await fetch(`http://127.0.0.1:${port}/healthz`);
        if (r.ok) return;
      } catch { /* retry */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new AppError("INTERNAL", "沙箱进程 10 秒内未就绪");
  }

  async stop(projectId: string): Promise<void> {
    const row = await this.sandboxes.get(projectId);
    const child = this.children.get(projectId);
    if (child && await this.releaseToPool(projectId, child)) {
      if (row) await this.sandboxes.releaseClaim(projectId);
      return;
    }
    const pid = row?.pid ?? child?.pid ?? null;
    if (pid) {
      const appDir = this.appDirFor(projectId);
      // 内存中登记的 child 身份即归属证据 (池进程命令行是池运行时路径,
      // 不含项目 appDir); 账本 pid (平台重启后内存丢失) 才走 cmdline 核验。
      const ownedInMemory = child !== undefined && child.pid === pid;
      // 存活判定以 /proc 状态为结论面: 子进程退出后 exitCode 依赖父进程
      // 事件循环回收, 繁忙时可迟滞秒级 (实测僵尸态下 exitCode 仍为 null,
      // 纯内存判定白等满 2 秒); /proc 中进程不存在或为 Z (僵尸) 即已退出
      // (僵尸的监听套接字已由内核关闭, 端口即刻可用)。
      const alive = async (): Promise<boolean> => {
        if (!ownedInMemory) return isOurProcess(pid, appDir);
        if (child!.exitCode !== null) return false;
        try {
          const stat = await readFile(`/proc/${pid}/stat`, "utf8");
          const state = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[0];
          return state !== "Z" && state !== "X";
        } catch {
          return false;
        }
      };
      if (ownedInMemory || await isOurProcess(pid, appDir)) {
        try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ }
        for (let i = 0; i < 20; i++) {
          if (!(await alive())) break;
          await new Promise((r) => setTimeout(r, 100));
        }
        if (await alive()) {
          try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
        }
      }
    }
    this.children.delete(projectId);
    if (row) await this.sandboxes.setStatus(projectId, "stopped");
    this.refillPool();
  }

  async restart(projectId: string, opts: { appToken: string; platformInternalUrl: string }) {
    await this.stop(projectId);
    return this.start(projectId, opts);
  }
}
