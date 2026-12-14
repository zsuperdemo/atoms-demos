import type { Db } from "../pool.js";
import type { PreviewDTO } from "@atoms/shared";

interface SandboxRow {
  status: string;
  preview_url: string | null;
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
    await this.db.query(
      `insert into sandboxes (project_id, status, pid, port, workdir, preview_url, last_active_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, now(), now())
       on conflict (project_id) do update
         set status = excluded.status, pid = excluded.pid, port = excluded.port,
             workdir = excluded.workdir, preview_url = excluded.preview_url,
             last_active_at = now(), updated_at = now()`,
      [input.projectId, input.status, input.pid, input.port, input.workdir, input.previewUrl],
    );
  }

  async get(projectId: string): Promise<(PreviewDTO & { pid: number | null; workdir: string | null }) | null> {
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

  async usedPorts(): Promise<Set<number>> {
    // 审查 F3-8: 只计 ready 态占用 — stopped/error 态的历史端口不是占用,
    // 全量计占会让 100 个端口的段在项目累积后被历史行终身顶格。
    const { rows } = await this.db.query<{ port: number }>(
      "select port from sandboxes where port is not null and status = 'ready'",
    );
    return new Set(rows.map((r) => r.port));
  }
}
