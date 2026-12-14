/**
 * 日志单点 (Dao 8 横切单点, CS-S4): 服务运行时日志只许经本模块出,
 * 格式统一为 `[tag] message`; 禁止在业务/基础设施代码里散写 console.*。
 * 例外面: db/migrate.ts 是 CLI 入口脚本, 其 stdout 即用户界面, 不经本模块。
 */
export function logInfo(tag: string, message: string): void {
  console.log(`[${tag}] ${message}`);
}

export function logError(tag: string, message: string, err?: unknown): void {
  if (err === undefined) console.error(`[${tag}] ${message}`);
  else console.error(`[${tag}] ${message}`, err);
}
