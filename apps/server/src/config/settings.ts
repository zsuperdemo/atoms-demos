// 配置类型化 (v4 定案 4.2): 分组 Settings 对象, 启动时全量校验,
// 坏键点名退出; 业务代码禁止直读 process.env, 只经组合根注入本对象。

export type AgentRole = "mike" | "emma" | "bob" | "alex" | "qa";

export const AGENT_ROLES: readonly AgentRole[] = ["mike", "emma", "bob", "alex", "qa"];

/** 角色模型解析单点真源 (B2): 角色专属配置优先, 缺省回落默认模型。 */
export function modelForRole(settings: Settings, role: AgentRole): string {
  return settings.llm.roleModels[role] ?? settings.llm.model;
}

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
  pipeline: {
    /** 审批点默认自动通过 (定案 2.2); 单个 run 可经请求覆盖 */
    autoApprove: boolean;
    /** 审批等待上限, 超时释放项目活跃名额 (定案 4.3 / G1) */
    approvalTimeoutMs: number;
    approvalSweepMs: number;
    /** 单 run 预算记账值 (元): 用户 22:31 令 Demo 不设额度硬上限,
     * 本值只作记账口径落 runs.budget_cny, 不拦截生成; 防失控靠 maxStepsPerRun
     * 与 llm.requestTimeoutMs 两个技术上限。 */
    runBudgetCny: number;
    /** 单 run 步数上限 (防死循环技术上限, 非额度) */
    maxStepsPerRun: number;
  };
  upload: {
    /** 参考文件单文件上限 (N07/N10, 边界一处校验) */
    maxFileBytes: number;
  };
  sandbox: {
    /** 生成项目工作目录根 (子进程沙箱形态, 本批) */
    projectsDir: string;
    portStart: number;
    portEnd: number;
    /** 资源限额登记值 (N10): 子进程形态不强制, Docker 形态 (P2) 按此执行 */
    cpuCores: number;
    memoryMb: number;
  };
  llm: {
    /** 供应商注册表键 (E1: 走注册表不硬编码): fake | fastcode */
    provider: string;
    /** FastCode OpenAI 兼容面 base URL (FASTCODE_BASE_URL) */
    fastcodeBaseUrl: string;
    /** FastCode API Key: 只从服务端 env 读 (FASTCODE_API_KEY), 禁进仓库/前端/日志 */
    fastcodeApiKey: string | null;
    /** 默认模型名 (LLM_MODEL): 业务代码禁止硬编码模型名 (E1) */
    model: string;
    /** 按 Agent 角色分模型 (P2, 分组决策 22:37): LLM_MODEL_MIKE/EMMA/BOB/ALEX/QA,
     * 缺省回落 model; key 已切 default 分组, 多模型同 key 可用。 */
    roleModels: Partial<Record<AgentRole, string>>;
    /** 单次 LLM 请求超时 (防失控技术上限, 非额度) */
    requestTimeoutMs: number;
  };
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
    pipeline: {
      autoApprove: env["AUTO_APPROVE"] === "1",
      approvalTimeoutMs: intIn(env, "APPROVAL_TIMEOUT_MS", 600_000, 1_000, 86_400_000, problems),
      approvalSweepMs: intIn(env, "APPROVAL_SWEEP_MS", 1_000, 100, 60_000, problems),
      runBudgetCny: intIn(env, "RUN_BUDGET_CNY", 10, 1, 10_000, problems),
      maxStepsPerRun: intIn(env, "PIPELINE_MAX_STEPS_PER_RUN", 64, 4, 10_000, problems),
    },
    upload: {
      maxFileBytes: intIn(env, "UPLOAD_MAX_FILE_BYTES", 5_242_880, 1_024, 104_857_600, problems),
    },
    sandbox: {
      projectsDir: env["PROJECTS_DIR"] ?? "/tmp/atoms-projects",
      portStart: intIn(env, "SANDBOX_PORT_START", 19_100, 1_024, 65_535, problems),
      portEnd: intIn(env, "SANDBOX_PORT_END", 19_199, 1_024, 65_535, problems),
      cpuCores: intIn(env, "SANDBOX_CPU_CORES", 1, 1, 16, problems),
      memoryMb: intIn(env, "SANDBOX_MEMORY_MB", 512, 64, 32_768, problems),
    },
    llm: {
      provider: env["LLM_PROVIDER"] ?? "fake",
      fastcodeBaseUrl: env["FASTCODE_BASE_URL"] ?? "https://fastcode.world/v1",
      fastcodeApiKey: env["FASTCODE_API_KEY"] || null,
      model: env["LLM_MODEL"] ?? "claude-haiku-4-5",
      roleModels: Object.fromEntries(
        AGENT_ROLES
          .map((role) => [role, env[`LLM_MODEL_${role.toUpperCase()}`]] as const)
          .filter(([, v]) => typeof v === "string" && v.length > 0 && v.length <= 120),
      ) as Partial<Record<AgentRole, string>>,
      requestTimeoutMs: intIn(env, "LLM_REQUEST_TIMEOUT_MS", 60_000, 1_000, 600_000, problems),
    },
    storage: { masterKey },
  };

  if (problems.length > 0) {
    throw new Error(`配置校验失败:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  }
  return settings;
}
