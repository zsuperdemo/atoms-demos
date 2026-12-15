import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createConnection } from "node:net";
import { mkdir, writeFile, copyFile, readFile, appendFile } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileP = promisify(execFile);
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
  /** 闲置回收: 仅当项目沙箱在线且已超过 idleMs 无访问时停掉, 返回是否停了。
   * 判定与停止须在同一把项目锁内 — 判定后被并发 start 抢先时不得误杀新进程。 */
  stopIfIdle(projectId: string, idleMs: number): Promise<boolean>;
}

const TEMPLATE_SERVER = fileURLToPath(new URL("../../../../template/app/server.mjs", import.meta.url));

function portFree(port: number): Promise<boolean> {
  // 连接探针口径: bind 探针会被 TIME_WAIT 误判占用, 导致重启时端口漂移、
  // 既有预览 URL 失效; 连接被拒 = 无监听者 = 可用 (与 E8 取证面纪律一致:
  // 以"能否连通"这一结论面为准, 不以 bind 形式面为准)。
  return new Promise((resolve) => {
    const sock = createConnection({ port, host: "127.0.0.1" });
    let settled = false;
    const done = (free: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.destroy();
      resolve(free);
    };
    const timer = setTimeout(() => done(false), 500);
    sock.once("connect", () => done(false));
    sock.once("error", () => done(true));
  });
}

async function readProcessCommand(pid: number): Promise<string | null> {
  if (process.platform === "linux") {
    try {
      return await readFile(`/proc/${pid}/cmdline`, "utf8");
    } catch {
      return null;
    }
  }
  if (process.platform === "darwin") {
    try {
      const { stdout } = await execFileP("ps", ["-p", String(pid), "-o", "command="], { timeout: 2_000 });
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }
  return null;
}

/** 只认本驱动登记并仍匹配工作目录的进程 (D3: 非本线亲手启动的进程禁止处置)。
 * 审查 F3-1: 池进程的命令行是池运行时路径 (.pool/server.mjs), 不含项目
 * appDir — 归属判定须同时认池运行时路径, 否则平台重启后已绑定的池进程
 * 永远判为「非我方进程」, stop 不处置、成孤儿。 */
async function isOurProcess(pid: number, appDir: string, poolRuntimePath?: string): Promise<boolean> {
  const cmdline = await readProcessCommand(pid);
  if (!cmdline) return false;
  if (cmdline.includes(appDir)) return true;
  if (poolRuntimePath && cmdline.includes(poolRuntimePath)) return true;
  return false;
}

function listSystemProcesses(): { pid: number; cmdline: string }[] {
  if (process.platform === "linux") {
    const out: { pid: number; cmdline: string }[] = [];
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      const pid = Number(name);
      try {
        out.push({ pid, cmdline: readFileSync(`/proc/${pid}/cmdline`, "utf8") });
      } catch { /* process exited */ }
    }
    return out;
  }
  if (process.platform === "darwin") {
    const raw = execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8", timeout: 2_000 });
    const out: { pid: number; cmdline: string }[] = [];
    for (const line of raw.split("\n")) {
      const m = line.match(/^\s*(\d+)\s+(.*)$/);
      if (m) out.push({ pid: Number(m[1]), cmdline: m[2]! });
    }
    return out;
  }
  return [];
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
  /** 日志落点 (审查 F3-11): 未绑定写池日志, 绑定期间改写项目 sandbox.log,
   * 不让多项目输出混写同一文件无法归属。 */
  logPath: string;
}

export class SubprocessSandboxDriver implements SandboxDriverPort {
  private readonly children = new Map<string, ChildProcess>();
  private readonly pool = new Map<ChildProcess, PoolEntry>();
  private refilling: Promise<void> | null = null;
  /** 端口进程内预留 (审查 F3-4): port -> 持有者 (项目 id 或 pool:<port>);
   * DB 账本 + 存活探针之外再加进程内占位, 关掉并发分配的 TOCTOU 窗口。 */
  private readonly portOwners = new Map<number, string>();
  /** 项目级串行锁 (审查 F3-3): 同一项目的 start/stop/restart 串行执行,
   * 不让并发调用交错出「账本指向已死进程」类撕裂态。 */
  private readonly projectLocks = new Map<string, Promise<void>>();
  /** 已关停: 池条目退出时不再回填 (关停后回填只会对着已关闭的库连接报错)。 */
  private closed = false;

  constructor(
    private readonly settings: Settings,
    private readonly sandboxes: SandboxesRepo,
  ) {
    this.reapOrphans();
    if (this.settings.sandbox.poolSize > 0) this.refillPool();
  }

  /**
   * 启动对账 (审查 F3-1): 上一平台进程遗留的沙箱子进程 (池运行时与项目
   * 运行时两种命令行形态) 在新进程里无人登记、永不回收。本进程构造时
   * 尚未 spawn 任何子进程, /proc 中命中本平台运行时路径的进程只可能
   * 是上一代遗留, 同步扫描并清掉。
   */
  private reapOrphans(): void {
    try {
      const base = this.settings.sandbox.projectsDir;
      const needles = [path.join(base, ".pool", "server.mjs"), `${base}${path.sep}`];
      for (const { pid, cmdline } of listSystemProcesses()) {
        if (pid === process.pid) continue;
        if (!cmdline.includes("server.mjs")) continue;
        if (!needles.some((n) => cmdline.includes(n))) continue;
        try {
          process.kill(pid, "SIGKILL");
          logError("sandbox", `reaped orphan sandbox process pid=${pid}`, new Error("orphan"));
        } catch { /* already gone */ }
      }
    } catch { /* 进程列表不可用时跳过对账, 不阻塞启动 */ }
  }

  private poolRuntimePath(): string {
    return path.join(this.poolDir(), "server.mjs");
  }

  private async withProjectLock<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.projectLocks.get(projectId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const chain = prev.then(() => gate);
    this.projectLocks.set(projectId, chain);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      // 锁表条目回收 (全链路梳理 A-05): 本链仍是表中尾链时删除条目;
      // 已有后来者接链时表中是后来者的链, 不误删 (与 bus 退订同形)。
      if (this.projectLocks.get(projectId) === chain) this.projectLocks.delete(projectId);
    }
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
      // 路径封闭 (审查 F3-10): 生成文件路径必须落在 appDir 内 —
      // ../ 穿越可写到 workdir 的 .git/hooks 等任意位置, 写前逐个校验。
      const rel = path.relative(appDir, dest);
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        throw new AppError("VALIDATION_FAILED", `生成文件路径越界: ${f.path}`);
      }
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
      // 进程内预留优先于账本与探针 (审查 F3-4): 他人已预留的端口直接跳过,
      // 本项目自己的预留 (重启复用) 允许继续走探针确认。
      const owner = this.portOwners.get(p);
      if (owner !== undefined && owner !== projectId) continue;
      if (p !== existing?.port && used.has(p)) continue;
      if (p === existing?.port) {
        // 重启复用原端口是预览 URL 稳定性的前提: 进程刚退出时端口处于
        // 瞬态 (探针事件延迟/残余连接), 单次探针误判即造成端口漂移,
        // 故对原端口做有界重试 (6 次 x 300ms), 仍占用才让位。
        for (let i = 0; i < 6; i++) {
          if (await portFree(p)) {
            this.portOwners.set(p, projectId);
            return p;
          }
          await new Promise((r) => setTimeout(r, 300));
        }
        continue;
      }
      if (await portFree(p)) {
        this.portOwners.set(p, projectId);
        return p;
      }
    }
    throw new AppError("INTERNAL", "沙箱端口账本已满, 无可用端口");
  }

  // ---------- 常驻池 (B3) ----------
  private refillPool(): void {
    if (this.closed || this.settings.sandbox.poolSize <= 0 || this.refilling) return;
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
      // 审查 F3-4: 已被进程内预留 (冷启项目/其他池条目) 的端口跳过。
      if (this.portOwners.has(p)) continue;
      if (await portFree(p)) {
        this.portOwners.set(p, `pool:${p}`);
        return p;
      }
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
    const poolLogPath = path.join(dir, "pool.log");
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
    const entry: PoolEntry = {
      child, port, secret, state: "warming", projectId: null, lastProjectId: null,
      logPath: poolLogPath,
    };
    // 日志落点随绑定态切换 (审查 F3-11): 读 entry.logPath 当前值。
    child.stdout?.on("data", (d: Buffer) => void appendFile(entry.logPath, d).catch(() => undefined));
    child.stderr?.on("data", (d: Buffer) => void appendFile(entry.logPath, d).catch(() => undefined));
    // spawn 失败监听 (审查 F3-5): 无 error 监听时 spawn 失败是未捕获
    // 异常, 可直接打死平台进程; 记日志并走 exit 同口径清理。
    child.on("error", (e) => {
      logError("sandbox", `pool process spawn error port=${port}`, e);
    });
    this.pool.set(child, entry);
    child.on("exit", () => {
      if (!this.pool.delete(child)) return;
      if (entry.projectId) this.children.delete(entry.projectId);
      if (this.portOwners.get(entry.port) === `pool:${entry.port}`) this.portOwners.delete(entry.port);
      else if (entry.projectId && this.portOwners.get(entry.port) === entry.projectId) this.portOwners.delete(entry.port);
      this.refillPool();
    });
    try {
      await this.waitHealthy(port, child, "");
    } catch (e) {
      this.pool.delete(child);
      if (this.portOwners.get(port) === `pool:${port}`) this.portOwners.delete(port);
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
      const owner = this.portOwners.get(entry.port);
      if (owner === `pool:${entry.port}` || owner === projectId) this.portOwners.delete(entry.port);
      entry.child.kill("SIGKILL");
      this.refillPool();
      return null;
    }
    entry.lastProjectId = projectId;
    entry.logPath = path.join(this.workdirFor(projectId), "sandbox.log");
    this.portOwners.set(entry.port, projectId);
    this.children.set(projectId, entry.child);
    const workdir = this.workdirFor(projectId);
    const previewUrl = `http://127.0.0.1:${entry.port}/`;
    try {
      await this.sandboxes.upsert({
        projectId, status: "ready", pid: entry.child.pid ?? null, port: entry.port, workdir, previewUrl,
      });
    } catch (e) {
      // 账本登记失败: 解绑回池, 不留已绑定但无账本的条目, 冷启兜底。
      // 审查 F3-12: 解绑结果必须检查 — 解绑失败说明进程仍绑在原项目
      // (仍以其 token 服务数据), 标回 warm 会把带他人数据的进程发给
      // 下一个项目; 失败即杀条目不回池。
      const unbound = await this.poolControl(entry, "/__unbind");
      this.children.delete(projectId);
      if (unbound) {
        entry.state = "warm";
        entry.projectId = null;
        entry.logPath = path.join(this.poolDir(), "pool.log");
        this.portOwners.set(entry.port, `pool:${entry.port}`);
      } else {
        this.pool.delete(entry.child);
        this.portOwners.delete(entry.port);
        entry.child.kill("SIGKILL");
      }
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
      if (this.portOwners.get(entry.port) === projectId) this.portOwners.delete(entry.port);
      return false;
    }
    entry.state = "warm";
    entry.projectId = null;
    entry.logPath = path.join(this.poolDir(), "pool.log");
    this.portOwners.set(entry.port, `pool:${entry.port}`);
    this.children.delete(projectId);
    return true;
  }

  async start(projectId: string, opts: { appToken: string; platformInternalUrl: string }) {
    // 审查 F3-3: 同项目 start/stop/restart 串行化 (锁内走 *Locked 实现)。
    return this.withProjectLock(projectId, () => this.startLocked(projectId, opts));
  }

  private async startLocked(projectId: string, opts: { appToken: string; platformInternalUrl: string }) {
    const appDir = this.appDirFor(projectId);
    const workdir = this.workdirFor(projectId);
    await this.stopLocked(projectId); // 幂等: 先停旧进程 (仅限本驱动登记的归属进程)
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
    // spawn 失败监听 (审查 F3-5): 记日志, 不让未捕获异常打死平台进程。
    child.on("error", (e) => {
      logError("sandbox", `sandbox spawn error project=${projectId}`, e);
    });
    // 崩溃回写 (审查 F3-7): 就绪后进程退出须把账本从 ready 改为 error,
    // 否则预览面长期指向已死进程且无人知晓。池条目子进程不在此登记
    // (其 exit 由池处理器管理, 身份以 children 登记为准)。
    child.on("exit", () => {
      if (this.children.get(projectId) !== child) return;
      this.children.delete(projectId);
      if (this.portOwners.get(port) === projectId) this.portOwners.delete(port);
      void this.sandboxes.setStatus(projectId, "error").catch(() => undefined);
    });
    this.children.set(projectId, child);
    try {
      await this.waitHealthy(port, child, projectId);
    } catch (e) {
      child.kill("SIGKILL");
      this.children.delete(projectId);
      if (this.portOwners.get(port) === projectId) this.portOwners.delete(port);
      await this.sandboxes.upsert({ projectId, status: "error", pid: null, port, workdir, previewUrl }).catch(() => undefined);
      throw e;
    }
    try {
      await this.sandboxes.upsert({
        projectId, status: "ready", pid: child.pid ?? null, port, workdir, previewUrl,
      });
    } catch (e) {
      // 账本登记失败 (审查 F3-2): 不留「进程在跑但账本无登记」的失账
      // 进程 — 杀掉并释放预留, 异常上抛由调用方处置。
      child.kill("SIGKILL");
      this.children.delete(projectId);
      if (this.portOwners.get(port) === projectId) this.portOwners.delete(port);
      throw e;
    }
    return { port, previewUrl, workdir };
  }

  private async waitHealthy(port: number, child: ChildProcess, expectedProjectId?: string): Promise<void> {
    for (let i = 0; i < 50; i++) {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new AppError("INTERNAL", `沙箱进程提前退出 (code=${child.exitCode}, signal=${child.signalCode})`);
      }
      try {
        // 单次取证有界超时 (审查 F3-9): 无超时的 fetch 在对端半开时可
        // 挂起数分钟, 把 10 秒就绪预算拖成无界等待。
        const r = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(1_000) });
        if (r.ok) {
          // 应答身份校验 (审查 F3-4): 端口被无关进程占用时其 /healthz 也
          // 可能 200 — 回带 projectId 与期望不一致即不是本沙箱在应答。
          if (expectedProjectId !== undefined) {
            const body = (await r.json().catch(() => null)) as { projectId?: string } | null;
            if (body && typeof body.projectId === "string" && body.projectId !== expectedProjectId) {
              throw new AppError("INTERNAL", `沙箱端口 ${port} 应答身份不符 (got projectId=${body.projectId})`);
            }
          }
          return;
        }
      } catch (e) {
        if (e instanceof AppError) throw e;
        /* retry */
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new AppError("INTERNAL", "沙箱进程 10 秒内未就绪");
  }

  async stop(projectId: string): Promise<void> {
    return this.withProjectLock(projectId, () => this.stopLocked(projectId));
  }

  private async isChildAlive(
    pid: number, ownedInMemory: boolean, child: ChildProcess | undefined, appDir: string,
  ): Promise<boolean> {
    if (!ownedInMemory) return isOurProcess(pid, appDir, this.poolRuntimePath());
    if (child!.exitCode !== null || child!.signalCode !== null) return false;
    if (process.platform !== "linux") return true;
    try {
      const stat = await readFile(`/proc/${pid}/stat`, "utf8");
      const state = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[0];
      return state !== "Z" && state !== "X";
    } catch {
      return false;
    }
  }

  private async terminatePid(
    pid: number, ownedInMemory: boolean, child: ChildProcess | undefined, appDir: string,
  ): Promise<void> {
    if (!ownedInMemory && !(await isOurProcess(pid, appDir, this.poolRuntimePath()))) return;
    try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ }
    for (let i = 0; i < 20; i++) {
      if (!(await this.isChildAlive(pid, ownedInMemory, child, appDir))) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (await this.isChildAlive(pid, ownedInMemory, child, appDir)) {
      try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
    }
  }

  private async stopLocked(projectId: string): Promise<void> {
    const row = await this.sandboxes.get(projectId);
    const child = this.children.get(projectId);
    if (child && await this.releaseToPool(projectId, child)) {
      if (row) await this.sandboxes.releaseClaim(projectId);
      return;
    }
    // 先于 SIGTERM 从 children 摘除 (BE-P1-09): 避免主动停止触发 child.on("exit")
    // 异步回写 status = "error", 与下方的 stopped 或紧接的 restart ready 竞态。
    if (child) this.children.delete(projectId);
    const childAlive = child !== undefined && child.exitCode === null && child.signalCode === null;
    const pid = childAlive ? child!.pid ?? null : (child ? null : row?.pid ?? null);
    if (pid) {
      const ownedInMemory = child !== undefined && child.pid === pid;
      await this.terminatePid(pid, ownedInMemory, child, this.appDirFor(projectId));
    }
    if (row?.port && this.portOwners.get(row.port) === projectId) this.portOwners.delete(row.port);
    if (row) await this.sandboxes.setStatus(projectId, "stopped");
    this.refillPool();
  }

  async stopIfIdle(projectId: string, idleMs: number): Promise<boolean> {
    return this.withProjectLock(projectId, async () => {
      // 锁内复核: start 在登记时刷新访问时间, 故刚被 (重新) 启动的沙箱
      // 在这里必然不再闲置。
      if (!(await this.sandboxes.isIdle(projectId, idleMs))) return false;
      await this.stopLocked(projectId);
      return true;
    });
  }

  async restart(projectId: string, opts: { appToken: string; platformInternalUrl: string }) {
    // 审查 F3-3: restart 在同一把项目锁内完成停+启, 不与并发 start/stop 交错。
    return this.withProjectLock(projectId, async () => {
      await this.stopLocked(projectId);
      return this.startLocked(projectId, opts);
    });
  }

  /**
   * 进程退出处置 (审查 F3-1): 平台进程被终止时同步杀掉全部登记子进程
   * (冷启与池条目), 不留孤儿继续占端口与服务旧数据。由组合根的信号
   * 处理调用; 账本状态由下次启动的回收面处理, 此处只管进程本身。
   */
  async shutdown(): Promise<void> {
    this.closed = true;
    const targets = new Set<ChildProcess>([
      ...this.children.values(),
      ...this.pool.keys(),
    ]);
    for (const child of targets) {
      try { child.kill("SIGTERM"); } catch { /* already gone */ }
    }
    await new Promise((r) => setTimeout(r, 300));
    for (const child of targets) {
      if (child.exitCode === null && child.signalCode === null) {
        try { child.kill("SIGKILL"); } catch { /* already gone */ }
      }
    }
    this.children.clear();
    this.pool.clear();
    this.portOwners.clear();
  }
}
