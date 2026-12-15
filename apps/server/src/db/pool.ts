import pg from "pg";
import { logError } from "../lib/log.js";

export type Db = pg.Pool;

/**
 * date 列 (OID 1082) 按原文 "YYYY-MM-DD" 读出, 不转成 JS Date。
 * 日历日期没有时区; 驱动默认把它解析成「本机时区当天零点」这个时刻,
 * 再经 JSON 序列化成 UTC 时间戳 — 平台跑在零时区以东 (如东八区) 时,
 * 用户填的 12 月 15 日读出来就成了 12 月 14 日。写入面本来就是原文字符串
 * (appdata.repo coerce), 读出面与之对称。只作用于本池, 不改驱动全局。
 */
const PG_DATE_OID = 1082;
const calendarDateTypes: pg.CustomTypesConfig = {
  getTypeParser: ((oid: number, format?: "text" | "binary") =>
    oid === PG_DATE_OID && format !== "binary" ? (v: string) => v : pg.types.getTypeParser(oid, format as "text")) as typeof pg.types.getTypeParser,
};

export function createPool(databaseUrl: string): Db {
  // 有界等待 (审查 F2-11): 无超时时连接耗尽/慢查询会把请求无限挂起 —
  // 连接获取 10 秒、单语句 30 秒封顶, 超时以错误形态回到调用方处置。
  const pool = new pg.Pool({
    connectionString: databaseUrl, max: 10,
    connectionTimeoutMillis: 10_000, statement_timeout: 30_000, query_timeout: 30_000,
    types: calendarDateTypes,
  });
  // 健壮性 (UI 全链路轮登记): 空闲连接被服务端断开/网络中断时, pg 在 pool 上
  // 发出 error 事件; 无监听时 Node 按未处理 error 事件抛错, 整个服务进程退出。
  // 此处记日志并吞掉: 坏连接由池自行剔除并按需补建, 查询面经 checkDb/重试感知。
  pool.on("error", (e) => {
    logError("db", `pool idle client error (swallowed, pool self-heals): ${e.message}`);
  });
  return pool;
}

export async function checkDb(db: Db): Promise<boolean> {
  try {
    await db.query("select 1");
    return true;
  } catch {
    return false;
  }
}
