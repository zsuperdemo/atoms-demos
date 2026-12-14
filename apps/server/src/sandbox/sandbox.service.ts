import { spawn, type ChildProcess } from "node:child_process";
import { createConnection } from "node:net";
import { mkdir, writeFile, copyFile, readFile, appendFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppError } from "@atoms/shared";
import type { Settings } from "../config/settings.js";
import type { SandboxesRepo } from "../db/repositories/sandboxes.repo.js";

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

export class SubprocessSandboxDriver implements SandboxDriverPort {
  private readonly children = new Map<string, ChildProcess>();

  constructor(
    private readonly settings: Settings,
    private readonly sandboxes: SandboxesRepo,
  ) {}

  workdirFor(projectId: string): string {
    return path.join(this.settings.sandbox.projectsDir, projectId);
  }

  appDirFor(projectId: string): string {
    return path.join(this.workdirFor(projectId), "app");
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

  async start(projectId: string, opts: { appToken: string; platformInternalUrl: string }) {
    const appDir = this.appDirFor(projectId);
    const workdir = this.workdirFor(projectId);
    await this.stop(projectId); // 幂等: 先停旧进程 (仅限本驱动登记的归属进程)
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
    const pid = row?.pid ?? child?.pid ?? null;
    if (pid) {
      const appDir = this.appDirFor(projectId);
      if (await isOurProcess(pid, appDir)) {
        try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ }
        for (let i = 0; i < 20; i++) {
          if (!(await isOurProcess(pid, appDir))) break;
          await new Promise((r) => setTimeout(r, 100));
        }
        if (await isOurProcess(pid, appDir)) {
          try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
        }
      }
    }
    this.children.delete(projectId);
    if (row) await this.sandboxes.setStatus(projectId, "stopped");
  }

  async restart(projectId: string, opts: { appToken: string; platformInternalUrl: string }) {
    await this.stop(projectId);
    return this.start(projectId, opts);
  }
}
