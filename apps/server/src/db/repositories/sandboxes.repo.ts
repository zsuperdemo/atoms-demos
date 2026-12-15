import type { Db } from "../pool.js";

interface SandboxRow {
  status: string;
  preview_url: string | null;
  port: number | null;
  pid: number | null;
  workdir: string | null;
}

/** 账本行 (平台内部事实: 回环地址与端口不出 HTTP 边界)。 */
export interface SandboxLedgerRow {
  status: string;
  url: string | null;
  port: number | null;
  pid: number | null;
  workdir: string | null;
}

/** 沙箱账本 (D3): 端口/进程/工作目录单点登记, 清理与重启只认本表归属。 */
export class SandboxesRepo {
  constructor(private readonly db: Db) {}

  async upsert(input: {
    projectId: string;
    status: string;
    pid: number | null;
    port: number;
    workdir: string;
    previewUrl: string;
  }): Promise<void> {
    // 端口唯一键对「port 非空」的全部行生效, 而端口分配只把 ready 行计作
    // 占用 (已停止/出错的行留着端口只为重启时优先复用)。别的项目分到
    // 这样一个端口时, 先让旧行让出登记, 否则本次登记撞唯一键、启动失败。
    const client = await this.db.connect();
    try {
      await client.query("begin");
      await client.query(
        `update sandboxes set pid = null, port = null, preview_url = null, updated_at = now()
          where port = $2 and project_id <> $1 and status <> 'ready'`,
        [input.projectId, input.port],
      );
      await client.query(
        `insert into sandboxes (project_id, status, pid, port, workdir, preview_url, last_active_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, now(), now())
         on conflict (project_id) do update
           set status = excluded.status, pid = excluded.pid, port = excluded.port,
               workdir = excluded.workdir, preview_url = excluded.preview_url,
               last_active_at = now(), updated_at = now()`,
        [input.projectId, input.status, input.pid, input.port, input.workdir, input.previewUrl],
      );
      await client.query("commit");
    } catch (e) {
      await client.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  async get(projectId: string): Promise<SandboxLedgerRow | null> {
    const { rows } = await this.db.query<SandboxRow>(
      "select status, preview_url, port, pid, workdir from sandboxes where project_id = $1",
      [projectId],
    );
    const r = rows[0];
    if (!r) return null;
    return { status: r.status, url: r.preview_url, port: r.port, pid: r.pid, workdir: r.workdir };
  }

  /** 释放端口占用 (B3 回池): 进程回池后端口归池不归项目, 账本须同步
   * 让出 port (唯一约束) 与 pid/url, 否则下一项目绑定同端口 upsert 撞键。 */
  async releaseClaim(projectId: string): Promise<void> {
    await this.db.query(
      `update sandboxes
         set status = 'stopped', pid = null, port = null, preview_url = null, updated_at = now()
       where project_id = $1`,
      [projectId],
    );
  }

  async setStatus(projectId: string, status: string): Promise<void> {
    await this.db.query(
      "update sandboxes set status = $2, updated_at = now() where project_id = $1",
      [projectId, status],
    );
  }

  /** 启动对账: 沙箱是平台进程的子进程, 不跨平台重启存活 — 上一代留下的
   * ready 行全部陈旧, 统一改记 stopped (端口留作复用线索, 不计占用)。
   * 返回改记行数。 */
  async markAllStopped(): Promise<number> {
    const r = await this.db.query(
      "update sandboxes set status = 'stopped', pid = null, updated_at = now() where status in ('ready', 'starting', 'creating')",
    );
    return r.rowCount ?? 0;
  }

  /** 访问记账 (闲置回收的依据): 调用方自行节流, 不逐请求写库。 */
  async touch(projectId: string): Promise<void> {
    await this.db.query("update sandboxes set last_active_at = now() where project_id = $1", [projectId]);
  }

  /** 在线且超过 idleMs 没有访问的项目。 */
  async listIdle(idleMs: number): Promise<string[]> {
    const { rows } = await this.db.query<{ project_id: string }>(
      `select project_id from sandboxes
        where status = 'ready' and last_active_at < now() - make_interval(secs => $1::double precision / 1000)`,
      [idleMs],
    );
    return rows.map((r) => r.project_id);
  }

  async isIdle(projectId: string, idleMs: number): Promise<boolean> {
    const { rows } = await this.db.query(
      `select 1 from sandboxes
        where project_id = $1 and status = 'ready'
          and last_active_at < now() - make_interval(secs => $2::double precision / 1000)`,
      [projectId, idleMs],
    );
    return rows.length > 0;
  }

  async usedPorts(): Promise<Set<number>> {
    // 审查 F3-8: 只计 ready 态占用 — stopped/error 态的历史端口不是占用,
    // 全量计占会让 100 个端口的段在项目累积后被历史行终身顶格。
    const { rows } = await this.db.query<{ port: number }>(
      "select port from sandboxes where port is not null and status = 'ready'",
    );
    return new Set(rows.map((r) => r.port));
  }
}
