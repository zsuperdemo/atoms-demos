// 配置类型化 (v4 定案 4.2): 分组 Settings 对象, 启动时全量校验,
// 坏键点名退出; 业务代码禁止直读 process.env, 只经组合根注入本对象。

export interface Settings {
  server: {
    host: string;
    port: number;
    /** 平台公开 Origin, CSRF 同源校验基准; 为空表示只校验与 Host 一致 */
    publicOrigin: string | null;
    cookieName: string;
    cookieSecure: boolean;
    sessionTtlDays: number;
  };
  db: { url: string };
  auth: { guestTtlDays: number };
  storage: {
    /** 32 字节 base64, 加密项目数据库密码 */
    masterKey: Buffer;
  };
}

function req(env: NodeJS.ProcessEnv, key: string, problems: string[]): string {
  const v = env[key];
  if (v === undefined || v === "") {
    problems.push(`${key}: 必填未设置`);
    return "";
  }
  return v;
}

function intIn(env: NodeJS.ProcessEnv, key: string, def: number, min: number, max: number, problems: string[]): number {
  const raw = env[key];
  if (raw === undefined || raw === "") return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    problems.push(`${key}: 须为 ${min}..${max} 的整数, 收到 "${raw}"`);
    return def;
  }
  return n;
}

export function loadSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const problems: string[] = [];

  const dbUrl = req(env, "DATABASE_URL", problems);
  if (dbUrl && !/^postgres(ql)?:\/\//.test(dbUrl)) {
    problems.push("DATABASE_URL: 须为 postgres:// 连接串");
  }

  const masterKeyRaw = req(env, "MASTER_KEY", problems);
  let masterKey = Buffer.alloc(0);
  if (masterKeyRaw) {
    masterKey = Buffer.from(masterKeyRaw, "base64");
    if (masterKey.length !== 32) {
      problems.push(`MASTER_KEY: 须为 32 字节的 base64, 解码后 ${masterKey.length} 字节`);
    }
  }

  const cookieSecure = env["COOKIE_SECURE"] === "1";
  const cookieName = env["SESSION_COOKIE_NAME"] ?? (cookieSecure ? "__Host-sid" : "sid");

  const settings: Settings = {
    server: {
      host: env["HOST"] ?? "127.0.0.1",
      port: intIn(env, "PORT", 8080, 1, 65535, problems),
      publicOrigin: env["PUBLIC_ORIGIN"] || null,
      cookieName,
      cookieSecure,
      sessionTtlDays: intIn(env, "SESSION_TTL_DAYS", 30, 1, 365, problems),
    },
    db: { url: dbUrl },
    auth: { guestTtlDays: intIn(env, "GUEST_TTL_DAYS", 7, 1, 90, problems) },
    storage: { masterKey },
  };

  if (problems.length > 0) {
    throw new Error(`配置校验失败:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  }
  return settings;
}
