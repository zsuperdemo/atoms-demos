import type { Settings } from "../config/settings.js";
import type { AppDataRepo } from "../db/repositories/appdata.repo.js";
import type { RunsRepo } from "../db/repositories/runs.repo.js";
import type { SandboxesRepo } from "../db/repositories/sandboxes.repo.js";
import { logError, logInfo } from "../lib/log.js";
import type { SandboxDriverPort } from "../sandbox/sandbox.service.js";
import { sandboxStartOpts } from "../sandbox/start-opts.js";

export interface PreviewDeps {
  settings: Settings;
  sandboxesRepo: Pick<SandboxesRepo, "get" | "touch" | "listIdle" | "markAllStopped">;
  sandbox: Pick<SandboxDriverPort, "restart" | "stopIfIdle">;
  appData: Pick<AppDataRepo, "latestVersion">;
  runs: Pick<RunsRepo, "getActive">;
}

/** 构建链正在亲手启停沙箱的 run 状态: 此期间反代不插手唤醒, 回收也不碰 —
 * 否则两头同时处置同一项目的沙箱, 构建段拿到的探测地址会被顶掉。 */
const SANDBOX_BUSY_STATUSES: readonly string[] = ["building", "verifying", "repairing", "delivering"];

/** 访问记账节流: 同一项目一分钟内最多写一次库 (闲置阈值以分钟计, 足够)。 */
const TOUCH_THROTTLE_MS = 60_000;
const IDLE_SWEEP_MS = 60_000;

export type UpstreamState =
  | { kind: "ready"; port: number }
  /** 项目没有可运行的版本 (从未生成过, 或 id 不存在) */
  | { kind: "absent" }
  /** 有版本但此刻起不来 (构建进行中 / 唤醒失败) */
  | { kind: "unavailable"; reason: "building" | "wake-failed" };

/**
 * 预览上游的生命周期: 解析、按需唤醒、闲置回收、启动对账。
 *
 * 沙箱是平台的子进程, 既不跨平台重启存活, 也不该为每个做过的项目永久
 * 占着一个进程和端口; 而预览与发布链接是长期地址, 不能要求访客先进
 * 工作区点一次「重新打开预览」。两头由本服务接上: 地址恒定, 进程按需 —
 * 上游不在线时就地唤醒 (同一项目的并发请求合并为一次), 久无人访问的
 * 停掉, 下次访问再唤醒。
 */
export class PreviewService {
  private readonly waking = new Map<string, Promise<UpstreamState>>();
  private readonly touchedAt = new Map<string, number>();
  private sweeper: NodeJS.Timeout | null = null;

  constructor(private readonly deps: PreviewDeps) {}

  /** 账本上的当前上游; 不在线时按需唤醒。 */
  async resolve(projectId: string): Promise<UpstreamState> {
    const row = await this.deps.sandboxesRepo.get(projectId);
    if (row?.status === "ready" && row.port) {
      this.noteAccess(projectId);
      return { kind: "ready", port: row.port };
    }
    return this.wake(projectId);
  }

  /** 唤醒 (单飞): 调用方在账本显示在线但连接被拒时也走这里 (账本陈旧)。 */
  wake(projectId: string): Promise<UpstreamState> {
    const inflight = this.waking.get(projectId);
    if (inflight) return inflight;
    const p = this.wakeOnce(projectId).finally(() => {
      if (this.waking.get(projectId) === p) this.waking.delete(projectId);
    });
    this.waking.set(projectId, p);
    return p;
  }

  private async wakeOnce(projectId: string): Promise<UpstreamState> {
    const version = await this.deps.appData.latestVersion(projectId);
    if (!version) return { kind: "absent" };
    const active = await this.deps.runs.getActive(projectId);
    if (active && SANDBOX_BUSY_STATUSES.includes(active.status)) {
      return { kind: "unavailable", reason: "building" };
    }
    try {
      const started = await this.deps.sandbox.restart(projectId, sandboxStartOpts(this.deps.settings, projectId));
      // 启动登记已刷新访问时间, 同步本地节流表
      this.touchedAt.set(projectId, Date.now());
      return { kind: "ready", port: started.port };
    } catch (e) {
      logError("preview", `wake ${projectId} failed`, e);
      return { kind: "unavailable", reason: "wake-failed" };
    }
  }

  private noteAccess(projectId: string): void {
    const now = Date.now();
    if (now - (this.touchedAt.get(projectId) ?? 0) < TOUCH_THROTTLE_MS) return;
    this.touchedAt.set(projectId, now);
    void this.deps.sandboxesRepo.touch(projectId).catch((e) => logError("preview", `touch ${projectId} failed`, e));
  }

  /** 启动对账: 上一代平台进程登记的在线沙箱全部陈旧, 改记停止。 */
  async reconcileOnBoot(): Promise<number> {
    return this.deps.sandboxesRepo.markAllStopped();
  }

  /** 一轮闲置回收, 返回停掉的沙箱数。 */
  async sweepIdle(): Promise<number> {
    const idleMs = this.deps.settings.sandbox.idleStopMs;
    if (idleMs <= 0) return 0;
    let stopped = 0;
    for (const projectId of await this.deps.sandboxesRepo.listIdle(idleMs)) {
      const active = await this.deps.runs.getActive(projectId);
      if (active && SANDBOX_BUSY_STATUSES.includes(active.status)) continue;
      if (await this.deps.sandbox.stopIfIdle(projectId, idleMs)) {
        this.touchedAt.delete(projectId);
        stopped++;
      }
    }
    return stopped;
  }

  startIdleSweeper(): void {
    if (this.sweeper || this.deps.settings.sandbox.idleStopMs <= 0) return;
    this.sweeper = setInterval(() => {
      void this.sweepIdle()
        .then((n) => {
          if (n > 0) logInfo("preview", `stopped ${n} idle sandbox(es)`);
        })
        .catch((e) => logError("preview", "idle sweep failed", e));
    }, IDLE_SWEEP_MS);
    this.sweeper.unref();
  }

  stopIdleSweeper(): void {
    if (!this.sweeper) return;
    clearInterval(this.sweeper);
    this.sweeper = null;
  }
}
