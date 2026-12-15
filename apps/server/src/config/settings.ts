// 配置类型化 (v4 定案 4.2): 分组 Settings 对象, 启动时全量校验,
// 坏键点名退出; 业务代码禁止直读 process.env, 只经组合根注入本对象。

import { existsSync } from "node:fs";
import path from "node:path";
import { AGENT_ROLES, type AgentRole } from "@atoms/shared";

// 角色集合单点真源在 @atoms/shared (entropy EG-04): 本文件只消费,
// 禁止本地再定义角色名单 (arch.fitness R11 守门)。

/** 角色模型解析的唯一实现 (B2 单点真源, CS-S3): 角色专属配置优先,
 * 缺省回落默认模型。Settings 面与 FastCodeProvider 面都委托本函数, 不许
 * 再写第二份同口径实现。 */
export function resolveRoleModel(
  roleModels: Partial<Record<AgentRole, string>>, fallback: string, role: AgentRole,
): string {
  return roleModels[role] ?? fallback;
}

/** 角色模型解析 (Settings 面): 委托 resolveRoleModel。 */
export function modelForRole(settings: Settings, role: AgentRole): string {
  return resolveRoleModel(settings.llm.roleModels, settings.llm.model, role);
}

/** 默认单价表 (记账口径, 元/百万 token): 覆盖线上 FastCode 可用与兼容模型,
 * 其余模型经 LLM_MODEL_PRICES 配置补入; 禁止在业务代码散落价格字面量 (B5)。 */
const DEFAULT_MODEL_PRICES: Record<string, { promptPerMillion: number; completionPerMillion: number }> = {
  "claude-haiku-4-5": { promptPerMillion: 7, completionPerMillion: 35 },
  "claude-haiku-4-5-20251001": { promptPerMillion: 7, completionPerMillion: 35 },
  "claude-haiku-5-5": { promptPerMillion: 7, completionPerMillion: 35 },
  "claude-sonnet-4-6": { promptPerMillion: 21, completionPerMillion: 105 },
  "claude-sonnet-5": { promptPerMillion: 21, completionPerMillion: 105 },
  "claude-sonnet-5-5": { promptPerMillion: 21, completionPerMillion: 105 },
  "claude-opus-5": { promptPerMillion: 35, completionPerMillion: 175 },
  "claude-opus-5-5": { promptPerMillion: 35, completionPerMillion: 175 },
  "claude-opus-5.5": { promptPerMillion: 35, completionPerMillion: 175 },
  "claude-opus-5-5-high": { promptPerMillion: 35, completionPerMillion: 175 },
};

/** usage → 记账金额 (元): 表外模型返回 0 (token 记账不受影响)。 */
export function costCnyFor(
  settings: Settings, model: string, promptTokens: number, completionTokens: number,
): number {
  const p = settings.llm.prices[model];
  if (!p) return 0;
  return (promptTokens / 1_000_000) * p.promptPerMillion
    + (completionTokens / 1_000_000) * p.completionPerMillion;
}

function priceTable(env: NodeJS.ProcessEnv, problems: string[]): Settings["llm"]["prices"] {
  const raw = env["LLM_MODEL_PRICES"];
  if (raw === undefined || raw === "") return { ...DEFAULT_MODEL_PRICES };
  try {
    const parsed = JSON.parse(raw) as Record<string, { promptPerMillion?: unknown; completionPerMillion?: unknown }>;
    // 审查 F6-10: 非纯对象 JSON (数字/数组/null) 此前静默得到空表 —
    // 显式点名; 单价须为有限数 (JSON 的 1e999 会被解析为 Infinity,
    // 此前能通过非负校验, 记账金额随之变 Infinity)。
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      problems.push("LLM_MODEL_PRICES: 须为 JSON 对象");
      return { ...DEFAULT_MODEL_PRICES };
    }
    const out: Settings["llm"]["prices"] = {};
    for (const [model, v] of Object.entries(parsed)) {
      if (typeof v?.promptPerMillion !== "number" || typeof v?.completionPerMillion !== "number"
        || !Number.isFinite(v.promptPerMillion) || !Number.isFinite(v.completionPerMillion)
        || v.promptPerMillion < 0 || v.completionPerMillion < 0) {
        problems.push(`LLM_MODEL_PRICES: 模型 ${model} 的单价须为非负有限数 (promptPerMillion/completionPerMillion)`);
        continue;
      }
      out[model] = { promptPerMillion: v.promptPerMillion, completionPerMillion: v.completionPerMillion };
    }
    return out;
  } catch {
    problems.push("LLM_MODEL_PRICES: 须为 JSON 对象");
    return { ...DEFAULT_MODEL_PRICES };
  }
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
    /** 前端构建产物目录 (WEB_DIST_DIR): 设置后平台在同一端口托管界面
     * (单端口形态, 界面与 API 同源); 为空表示界面由外部提供 (开发期 vite)。 */
    webDistDir: string | null;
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
     * 与 llm.timeouts 按段超时两个技术上限。 */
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
    /** 子进程 PATH 透传值: 在此单点捕获进程 env (B5), 沙箱驱动只读本字段,
     * 不再直读 process.env (CS-S6)。 */
    pathEnv: string;
    /** 沙箱常驻池大小 (B3): 预启的空白运行时进程数, start 时绑定复用
     * 免冷启; 0 = 关闭池 (逐次冷启, 原形态)。env SANDBOX_POOL_SIZE。 */
    poolSize: number;
    /** 闲置回收阈值 (SANDBOX_IDLE_STOP_MS): 在线沙箱超过此时长无人访问即
     * 停掉让出进程与端口, 下次访问由预览反代就地唤醒; 0 = 不回收。 */
    idleStopMs: number;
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
    /** LLM 请求超时按段标定 (B1, 防失控技术上限, 非额度): 单一全局值与
     * 各段实测时长不匹配 — 默认 60s 时 build 段 (整页生成, 输出最长) 稳定
     * 撞顶失败 (极致化轮实测), 故按段给默认值 (依据 PERF-BASELINE 实测:
     * prd 11.9–18.1s / spec 15.8–47.7s / build 成功例在整轮 42–45s 内、
     * 失败例 94.8s 未完)。env: LLM_TIMEOUT_PRD_MS / LLM_TIMEOUT_SPEC_MS /
     * LLM_TIMEOUT_BUILD_MS / LLM_TIMEOUT_ITERATION_MS, 运行时由供应商
     * 适配器按调用段消费 (FastCodeProvider.chat 的 segment 参数)。 */
    timeouts: { prd: number; spec: number; build: number; iteration: number };
    /** 模型单价表 (G-05 记账口径): 元 / 百万 token, 分 prompt/completion 两档;
     * 只用于把 usage 折算为 runs.cost_cny 记账, 不拦截生成 (用户 22:31 令)。
     * env LLM_MODEL_PRICES (JSON 对象) 整体覆盖默认表; 表外模型记账金额为 0,
     * token 用量仍原样记入 run state。 */
    prices: Record<string, { promptPerMillion: number; completionPerMillion: number }>;
    /** 在用模型缺价的启动期告警 (审查 F6-10): config 层不引日志层
     * (arch.fitness R6), 告警以数据随 Settings 交组合根统一落日志。 */
    priceWarnings: string[];
  };
  storage: {
    /** 32 字节 base64, 加密项目数据库密码 */
    masterKey: Buffer;
  };
  scan: {
    /** 高熵串检测阈值 (发布门增强包 E-06): 字符串字面量的香农熵
     * (bit/字符) 达到此值且字符类别混合时记 high 发现。env
     * SCAN_ENTROPY_THRESHOLD, 默认 4.5 (十六进制哈希串熵上限 4.0 不误报,
     * 随机令牌串通常 5.0+); 运行时由发布扫描消费, 命中片段标注实测熵值。 */
    entropyThreshold: number;
  };
}

/** 角色模型表解析: 空值视为未设置; 超长值点名报错 (CS-S2) — 不静默丢弃
 * 已设置的值, 与本文件 fail-fast 口径一致。 */
function roleModelTable(env: NodeJS.ProcessEnv, problems: string[]): Partial<Record<AgentRole, string>> {
  const out: Partial<Record<AgentRole, string>> = {};
  for (const role of AGENT_ROLES) {
    const key = `LLM_MODEL_${role.toUpperCase()}`;
    const v = env[key];
    if (v === undefined || v === "") continue;
    if (v.length > 120) {
      problems.push(`${key}: 模型名长度须 <= 120, 收到 ${v.length} 字符`);
      continue;
    }
    out[role] = v;
  }
  return out;
}

function req(env: NodeJS.ProcessEnv, key: string, problems: string[]): string {
  const v = env[key];
  if (v === undefined || v === "") {
    problems.push(`${key}: 必填未设置`);
    return "";
  }
  return v;
}

/** 字符串配置统一入口 (审查 F6-8): 未设置与空串/纯空白同口径回落默认 —
 * 旧实现用 ?? 只挡 undefined, 空串会带着空值进运行时 (空 base URL、
 * 空模型名、空目录) 带病运行, 故障形态与配置点名相距甚远。 */
function strIn(env: NodeJS.ProcessEnv, key: string, def: string): string {
  const raw = env[key];
  if (raw === undefined || raw.trim() === "") return def;
  return raw.trim();
}

/** 布尔配置统一解析 (审查 F6-9): 认 1/0/true/false, 其余值点名报错 —
 * 旧实现只认 "1", COOKIE_SECURE=true 这类常见写法被静默当 false,
 * 安全相关配置在操作者以为已开启时实际关闭。 */
function boolIn(env: NodeJS.ProcessEnv, key: string, problems: string[]): boolean {
  const raw = env[key];
  if (raw === undefined || raw === "") return false;
  const v = raw.trim().toLowerCase();
  if (v === "1" || v === "true") return true;
  if (v === "0" || v === "false") return false;
  problems.push(`${key}: 须为 1/0 或 true/false, 收到 "${raw}"`);
  return false;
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

/** 浮点配置统一解析 (发布门增强包 E-06): 非数/越界点名报错, 不静默回落 —
 * 阈值类配置若被误填成 0 或空串, 扫描面会整面失效或整面误报, 与
 * intIn 同口径在启动期暴露。 */
function floatIn(env: NodeJS.ProcessEnv, key: string, def: number, min: number, max: number, problems: string[]): number {
  const raw = env[key];
  if (raw === undefined || raw === "") return def;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    problems.push(`${key}: 须为 ${min}..${max} 的数值, 收到 "${raw}"`);
    return def;
  }
  return n;
}

function parseDbAndMasterKey(
  env: NodeJS.ProcessEnv,
  problems: string[],
): { dbUrl: string; masterKey: Buffer } {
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
  return { dbUrl, masterKey };
}

function parseServerSettings(env: NodeJS.ProcessEnv, problems: string[]): Settings["server"] {
  const cookieSecure = boolIn(env, "COOKIE_SECURE", problems);
  const cookieName = strIn(env, "SESSION_COOKIE_NAME", "") || (cookieSecure ? "__Host-sid" : "sid");
  // __Host- 前缀要求 Secure 属性 (审查 F6-9): 名称与 secure 不一致时启动期点名。
  if (cookieName.startsWith("__Host-") && !cookieSecure) {
    problems.push("SESSION_COOKIE_NAME: __Host- 前缀要求 COOKIE_SECURE 开启");
  }
  const webDistRaw = strIn(env, "WEB_DIST_DIR", "");
  const webDistDir = webDistRaw ? path.resolve(webDistRaw) : null;
  if (webDistDir && !existsSync(path.join(webDistDir, "index.html"))) {
    problems.push(`WEB_DIST_DIR: ${webDistDir} 下没有 index.html (先构建前端: pnpm --filter @atoms/web build)`);
  }
  return {
    host: strIn(env, "HOST", "127.0.0.1"),
    port: intIn(env, "PORT", 8080, 1, 65535, problems),
    publicOrigin: env["PUBLIC_ORIGIN"] || null,
    cookieName,
    cookieSecure,
    sessionTtlDays: intIn(env, "SESSION_TTL_DAYS", 30, 1, 365, problems),
    webDistDir,
  };
}

function parseLlmSettings(env: NodeJS.ProcessEnv, problems: string[]): Settings["llm"] {
  const fastcodeBaseUrl = strIn(env, "FASTCODE_BASE_URL", "https://fastcode.world/v1");
  try {
    const u = new URL(fastcodeBaseUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("protocol");
  } catch {
    problems.push(`FASTCODE_BASE_URL: 须为 http(s) URL, 收到 "${fastcodeBaseUrl}"`);
  }
  return {
    provider: strIn(env, "LLM_PROVIDER", "fake"),
    fastcodeBaseUrl,
    fastcodeApiKey: env["FASTCODE_API_KEY"] || null,
    model: strIn(env, "LLM_MODEL", "claude-opus-5-5"),
    roleModels: roleModelTable(env, problems),
    timeouts: {
      prd: intIn(env, "LLM_TIMEOUT_PRD_MS", 120_000, 1_000, 900_000, problems),
      spec: intIn(env, "LLM_TIMEOUT_SPEC_MS", 180_000, 1_000, 900_000, problems),
      build: intIn(env, "LLM_TIMEOUT_BUILD_MS", 300_000, 1_000, 900_000, problems),
      iteration: intIn(env, "LLM_TIMEOUT_ITERATION_MS", 120_000, 1_000, 900_000, problems),
    },
    prices: priceTable(env, problems),
    priceWarnings: [],
  };
}

function collectPriceWarnings(llm: Settings["llm"]): void {
  // 在用模型缺价信号 (审查 F6-10): 不退出但告警留痕, 交组合根落日志。
  if (!llm.prices[llm.model]) {
    llm.priceWarnings.push(`默认模型 ${llm.model} 无单价条目, 其用量将按 0 记账`);
  }
  for (const [role, m] of Object.entries(llm.roleModels)) {
    if (m && !llm.prices[m]) {
      llm.priceWarnings.push(`角色 ${role} 模型 ${m} 无单价条目, 其用量将按 0 记账`);
    }
  }
}

export function loadSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const problems: string[] = [];
  const { dbUrl, masterKey } = parseDbAndMasterKey(env, problems);
  const settings: Settings = {
    server: parseServerSettings(env, problems),
    db: { url: dbUrl },
    auth: { guestTtlDays: intIn(env, "GUEST_TTL_DAYS", 7, 1, 90, problems) },
    pipeline: {
      autoApprove: boolIn(env, "AUTO_APPROVE", problems),
      approvalTimeoutMs: intIn(env, "APPROVAL_TIMEOUT_MS", 600_000, 1_000, 86_400_000, problems),
      approvalSweepMs: intIn(env, "APPROVAL_SWEEP_MS", 1_000, 100, 60_000, problems),
      runBudgetCny: intIn(env, "RUN_BUDGET_CNY", 10, 1, 10_000, problems),
      maxStepsPerRun: intIn(env, "PIPELINE_MAX_STEPS_PER_RUN", 64, 4, 10_000, problems),
    },
    upload: {
      maxFileBytes: intIn(env, "UPLOAD_MAX_FILE_BYTES", 5_242_880, 1_024, 104_857_600, problems),
    },
    sandbox: {
      projectsDir: strIn(env, "PROJECTS_DIR", "/tmp/atoms-projects"),
      portStart: intIn(env, "SANDBOX_PORT_START", 19_100, 1_024, 65_535, problems),
      portEnd: intIn(env, "SANDBOX_PORT_END", 19_199, 1_024, 65_535, problems),
      pathEnv: env["PATH"] ?? "",
      poolSize: intIn(env, "SANDBOX_POOL_SIZE", 2, 0, 16, problems),
      idleStopMs: intIn(env, "SANDBOX_IDLE_STOP_MS", 900_000, 0, 86_400_000, problems),
    },
    llm: parseLlmSettings(env, problems),
    storage: { masterKey },
    scan: {
      entropyThreshold: floatIn(env, "SCAN_ENTROPY_THRESHOLD", 4.5, 3.5, 6.0, problems),
    },
  };

  // 交叉校验 (CS-S2): 端口段起止倒置在启动期点名。
  if (settings.sandbox.portStart > settings.sandbox.portEnd) {
    problems.push(
      `SANDBOX_PORT_START: 须 <= SANDBOX_PORT_END (收到 ${settings.sandbox.portStart} > ${settings.sandbox.portEnd})`,
    );
  }
  if (problems.length > 0) {
    throw new Error(`配置校验失败:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  }
  collectPriceWarnings(settings.llm);
  return settings;
}
