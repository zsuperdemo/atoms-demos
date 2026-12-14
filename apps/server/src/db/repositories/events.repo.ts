import type { Db } from "../pool.js";
import { AppError, type EventEnvelope, type EventType } from "@atoms/shared";

interface EventRow {
  seq: string;
  run_id: string | null;
  type: string;
  agent: EventEnvelope["agent"];
  data: unknown;
  ts: Date;
}

const toEnvelope = (projectId: string) => (r: EventRow): EventEnvelope => ({
  version: 1,
  projectId,
  seq: Number(r.seq),
  runId: r.run_id,
  type: r.type as EventType,
  agent: r.agent,
  data: r.data,
  ts: r.ts.toISOString(),
});

/** events 表落账: seq 由 projects.event_seq 单点递增 (B2 单点真源), 事务内完成。 */
export class EventsRepo {
  constructor(private readonly db: Db) {}

  async append(input: {
    projectId: string;
    runId: string | null;
    type: EventType;
    agent: EventEnvelope["agent"];
    data: unknown;
  }): Promise<EventEnvelope> {
    // B2: seq 递增与事件插入合并为单语句 CTE — 单语句自带原子性,
    // 一次往返完成 (原实现 connect+begin+update+insert+commit 五次往返,
    // 是段间未分段开销的主要来源)。seq 单点真源仍是 projects.event_seq。
    const { rows } = await this.db.query<EventRow>(
      `with upd as (
         update projects set event_seq = event_seq + 1 where id = $1 returning event_seq
       )
       insert into events (project_id, seq, run_id, type, agent, data)
       select $1, upd.event_seq, $2, $3, $4, $5 from upd
       returning *`,
      [input.projectId, input.runId, input.type, input.agent, JSON.stringify(input.data ?? {})],
    );
    // 项目不存在时 CTE 的 upd 为空集, insert 选不到行 — 显式落 NOT_FOUND
    // (审查 F2-10), 不让 rows[0] 空解包以 TypeError 形态冒充 500。
    if (!rows[0]) throw new AppError("NOT_FOUND", "项目不存在");
    return toEnvelope(input.projectId)(rows[0]);
  }

  async listAfter(projectId: string, afterSeq: number, limit = 500): Promise<EventEnvelope[]> {
    const { rows } = await this.db.query<EventRow>(
      "select * from events where project_id = $1 and seq > $2 order by seq asc limit $3",
      [projectId, afterSeq, limit],
    );
    return rows.map(toEnvelope(projectId));
  }
}
