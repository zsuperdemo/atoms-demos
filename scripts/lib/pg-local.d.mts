export declare const IS_WIN: boolean;
export declare const AS_PG_USER: boolean;

export declare function discoverPgBin(): { found: string | null; candidates: string[] };
export declare function pgBin(): string;

export interface PgCluster {
  port: number;
  dataDir: string;
  /** 管理库连接串 (postgres 库, trust 认证) */
  adminUrl: string;
  /** 指定库的连接串 */
  urlFor(dbName: string): string;
  stop(): Promise<void>;
}

export declare function startPgCluster(opts: {
  port: number;
  dataDir: string;
  logFile: string;
  /** true = 清空重建数据目录; false = 沿用已有数据, 已在运行则复用 */
  reset: boolean;
}): Promise<PgCluster>;
