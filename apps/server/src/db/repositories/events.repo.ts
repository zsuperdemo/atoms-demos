import type { Db } from "../pool.js";
import type { EventEnvelope, EventType } from "@atoms/shared";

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
    const client = await this.db.connect();
    try {
      await client.query("begin");
      const upd = await client.query<{ event_seq: string }>(
        "update projects set event_seq = event_seq + 1 where id = $1 returning event_seq",
        [input.projectId],
      );
      const seq = Number(upd.rows[0]!.event_seq);
      const ins = await client.query<EventRow>(
        `insert into events (project_id, seq, run_id, type, agent, data)
         values ($1, $2, $3, $4, $5, $6) returning *`,
        [input.projectId, seq, input.runId, input.type, input.agent, JSON.stringify(input.data ?? {})],
      );
      await client.query("commit");
      return toEnvelope(input.projectId)(ins.rows[0]!);
    } catch (e) {
      await client.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  async listAfter(projectId: string, afterSeq: number, limit = 500): Promise<EventEnvelope[]> {
    const { rows } = await this.db.query<EventRow>(
      "select * from events where project_id = $1 and seq > $2 order by seq asc limit $3",
      [projectId, afterSeq, limit],
    );
    return rows.map(toEnvelope(projectId));
  }
}
