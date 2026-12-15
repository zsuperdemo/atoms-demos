import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./pool.js";

/** 顺序执行 migrations/*.sql, schema_migrations 记账保证幂等。
 * 审查 F2-8: 全程持 advisory lock — 多实例并发启动时迁移串行化, 不让
 * 两个进程同时跑同一份 DDL; 单文件失败的 rollback 本身再失败时不许
 * 掩盖原始错误。 */
export async function runMigrations(db: Db, migrationsDir?: string): Promise<string[]> {
  const dir =
    migrationsDir ??
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../migrations");
  const lockClient = await db.connect();
  try {
    await lockClient.query("select pg_advisory_lock(hashtext('atoms_schema_migrations'))");
    await db.query(`
      create table if not exists schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )`);
    const files = (await readdir(dir))
      .filter((f) => !f.startsWith(".") && f.endsWith(".sql"))
      .sort();
    const applied: string[] = [];
    for (const file of files) {
      const { rowCount } = await db.query("select 1 from schema_migrations where name = $1", [file]);
      if (rowCount && rowCount > 0) continue;
      const sql = await readFile(path.join(dir, file), "utf8");
      const client = await db.connect();
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query("insert into schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
        applied.push(file);
      } catch (e) {
        await client.query("rollback").catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    }
    return applied;
  } finally {
    await lockClient.query("select pg_advisory_unlock(hashtext('atoms_schema_migrations'))").catch(() => undefined);
    lockClient.release();
  }
}

// CLI: pnpm db:migrate
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { loadSettings } = await import("../config/settings.js");
  const { createPool } = await import("./pool.js");
  const settings = loadSettings();
  const db = createPool(settings.db.url);
  try {
    const applied = await runMigrations(db);
    console.log(applied.length ? `applied: ${applied.join(", ")}` : "no pending migrations");
  } finally {
    await db.end();
  }
}
