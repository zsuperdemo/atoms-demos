import { AppError, type Prd, type Spec } from "@atoms/shared";
import { resolveRoleModel } from "../config/settings.js";
import type { AgentRole, DraftAgentRole } from "@atoms/shared";
import type { DraftProgress, GeneratedFile, LLMProviderPort, ProviderDraft, UsageInfo } from "./ports.js";

/** LLM 调用段 (B1 超时按段标定的段名): 与生成管线阶段一一对应。 */
export type LlmSegment = "prd" | "spec" | "build" | "iteration";

export interface FastCodeConfig {
  baseUrl: string;
  apiKey: string;
  /** 默认模型 (LLM_MODEL) */
  model: string;
  /** 按角色分模型 (P2): 键为 Agent 角色, 缺省回落 model */
  roleModels?: Partial<Record<AgentRole, string>>;
  /** 按段超时 (B1): 经 Settings.llm.timeouts 注入, chat 按段消费 */
  timeouts: Record<LlmSegment, number>;
}

// B5 前缀缓存纪律: 四段系统提示词为字节级稳定常量 (稳定前缀段),
// 全部可变内容 (需求/PRD/Spec) 只进 user 消息 (可变段)。上游按前缀
// 匹配缓存时命中率由本结构保证; 契约测试钉住「同段两次调用的 system
// 消息逐字一致」。禁止把任何运行时数据拼进系统提示词。
const PRD_SYSTEM = `你是产品经理 Emma。把用户的一句话需求转成结构化 PRD, 只输出一个 JSON 对象, 不要任何解释文字或代码围栏。JSON 形状:
{"version":1,"title":"应用标题(<=80字)","summary":"一句话摘要(<=500字)","entity":{"name":"实体程序名(snake_case)","label":"实体展示名","fields":[{"name":"字段名(snake_case)","label":"展示名","type":"text|integer|decimal|boolean|date","required":true|false}]},"features":["功能点(<=8条)"],"acceptance":["验收标准(<=8条)"]}
字段 1-12 个, 至少包含一个标题类 text 字段。`;

const ITERATE_SYSTEM = `你是产品经理 Emma。用户要迭代一个已存在的应用: 给出现有 PRD 与变更需求, 输出更新后的完整 PRD (只输出一个 JSON 对象, 形状与 PRD 相同, 不要解释文字或代码围栏)。硬性规则: entity.name 必须与现有 PRD 完全一致 (数据连续性); 现有字段默认全部保留, 只按变更需求增改字段; 删除字段或修改字段类型属于破坏性变更, 只有变更需求明确要求时才做 (平台会在交付前单独请用户确认); features 与 acceptance 同步更新以覆盖新增能力。`;

const SPEC_SYSTEM = `你是架构师 Bob。把 PRD 转成结构化 Spec, 只输出一个 JSON 对象, 不要任何解释文字或代码围栏。JSON 形状:
{"version":1,"core":{"appName":"应用名","entity":{"name":"与PRD实体同名","label":"展示名","table":"数据表名(snake_case)","fields":[与PRD相同的字段数组]},"endpoints":[{"method":"GET|POST|PUT|DELETE","path":"/api/items","purpose":"简短说明(<=60字)"}],"pages":[{"path":"/","purpose":"简短说明(<=60字)"}],"design":{"primaryColor":"#RRGGBB","density":"comfortable|compact"}},"filePlan":[{"path":"web/index.html","generator":"codegen|alex|template","dependency":"narrow|wide","purpose":"说明"}],"deps":{"packages":[]}}
endpoints 必须覆盖 GET/POST/PUT/DELETE 的 /api/items[/:id] 集合 (1-8项); filePlan 1-16 项且 generator 仅限 codegen/alex/template、dependency 仅限 narrow/wide; deps.packages 必须为空数组。`;

const PAGE_SYSTEM = `你是工程师 Alex。按 Spec 生成单文件 HTML 应用页, 只输出 HTML 全文, 不要解释文字。要求:
- 页面含标题、实时 KPI 统计条 (记录总数、decimal/integer 字段合计与均值、boolean 完成率进度条)、新增表单 (按 entity.fields 在静态 HTML <form> 中直接写出每个非系统字段对应的输入控件并显式带 name="字段名" 属性, 含 options 时用 input+datalist 保留自由输入, 禁止只靠 JS 运行时动态拼接 name 属性)、工具栏 (关键词搜索、状态/分类筛选胶囊、排序与 UTF-8 BOM CSV 一键导出) 与列表区 (空列表提供一键填入示例数据按钮);
- 用 fetch 调用相对路径 /api/items 完成 GET 列表 / POST 新增 / PUT 更新 (按 id) / DELETE 删除 (按 id); 列表每行必须提供「编辑」与「删除」两个操作并支持点击布尔徽记一键 PUT 切换: 点编辑把该行数据回填表单, 提交后以 PUT 保存回同一行, 并提供取消编辑回到新增态; 读取表单字段值必须用 form.elements.namedItem(字段名), 禁止 form.elements[字段名] (字段名与集合 API 同名时取不到控件);
- 响应信封形状为 {data:{items:[...],total,truncated}} 与 {data:{item:{...}}}; 当 truncated 为 true 或列表达 200 条时在表格下方显示截断提示条;
- 字段展示用 label, 提交用 name; 主色用 Spec 的 design.primaryColor (若主色明度过高导致与白字对比度不足 4.5:1, 自动用深字 #1C2422 保证 AA 对比度); 禁止使用 alert()/confirm(), 错误与成功反馈一律在页面内联提示并禁用提交中按钮防重复点击;
- 样式成体系 (与平台模板同规): 顶部主色标题带 (主色底、高对比标题与顶光倒角); 页面暖纸底 (#f7f4ee), 内容居中限宽 920px; KPI 指标卡、表单与表格各放白色圆角卡片 (圆角 14px、细边、顶光高光与多层浅阴影); 表单字段标签在输入框上方, 布尔复选框横排居中对齐, 输入框高 40px、圆角 8px; 提交与取消按钮放在整行操作栏内、高 42px、圆角 8px; 表格首屏显「正在加载…」, 表头 12px 灰字、数值列 tabular-nums、行间细分隔线、偶数行浅底斑马纹、悬停高亮、操作按钮留间距且触控高度 >= 36px; 布尔值用圆角徽记呈现; 日期字段在表格中以「YYYY年M月D日」呈现 (如 2026年1月5日), 不许显示 ISO 原始串, 编辑回填日期输入框时须转回 YYYY-MM-DD; 单元格与标题一律 overflow-wrap: anywhere, 长内容换行不撑破布局。`;

/** 仅剥离外层 Markdown 代码围栏 (BE-P2-05), 不破坏正文内部出现的反引号。 */
function stripOuterFences(text: string): string {
  return text.trim().replace(/^```(?:html|json)?\s*\r?\n?/i, "").replace(/\r?\n?```\s*$/, "").trim();
}

/** 从模型文本中提取 JSON: 容忍代码围栏与前后杂字, 取第一个完整对象。 */
function extractJson(text: string): unknown {
  const fenced = stripOuterFences(text);
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end <= start) throw new AppError("LLM_UPSTREAM", "上游返回不含 JSON 对象");
  try {
    return JSON.parse(fenced.slice(start, end + 1)) as unknown;
  } catch {
    throw new AppError("LLM_UPSTREAM", "上游返回的 JSON 无法解析");
  }
}

interface UpstreamUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}

interface ChatCompletion {
  choices?: { message?: { content?: string }; finish_reason?: string | null }[];
  usage?: UpstreamUsage;
}

interface ChatStreamChunk {
  choices?: { delta?: { content?: string }; finish_reason?: string | null }[];
  usage?: UpstreamUsage | null;
  error?: { code?: string | null; type?: string | null } | null;
}

function toUsageInfo(model: string, usage: UpstreamUsage | null | undefined): UsageInfo {
  return {
    model,
    promptTokens: usage?.prompt_tokens ?? null,
    completionTokens: usage?.completion_tokens ?? null,
    cachedTokens: usage?.prompt_tokens_details?.cached_tokens ?? null,
  };
}

async function parseNonStreamResponse(
  res: Response, model: string, onProgress?: DraftProgress,
): Promise<{ content: string; usage: UsageInfo }> {
  let json: ChatCompletion | null;
  try {
    json = (await res.json()) as ChatCompletion | null;
  } catch (e) {
    throw new AppError("LLM_UPSTREAM", `FastCode 响应体读取失败: ${e instanceof Error ? e.name : String(e)}`);
  }
  if (json?.choices?.[0]?.finish_reason === "length") {
    throw new AppError("LLM_UPSTREAM", "FastCode 输出触达长度上限被截断 (finish_reason=length)");
  }
  const content = json?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.length === 0) {
    throw new AppError("LLM_UPSTREAM", "FastCode 响应缺少 choices[0].message.content");
  }
  onProgress?.({ chars: content.length });
  return { content, usage: toUsageInfo(model, json?.usage) };
}

interface SseAcc {
  content: string;
  usage: UpstreamUsage | null;
  sawDone: boolean;
  finishReason: string | null;
}

function parseSseDataLine(line: string, acc: SseAcc, onProgress: DraftProgress): void {
  if (!line.startsWith("data:")) return;
  const payload = line.slice(5).trim();
  if (payload === "") return;
  if (payload === "[DONE]") {
    acc.sawDone = true;
    return;
  }
  let chunk: ChatStreamChunk;
  try {
    chunk = JSON.parse(payload) as ChatStreamChunk;
  } catch {
    throw new AppError("LLM_UPSTREAM", "FastCode 流式分片不是合法 JSON");
  }
  if (chunk.error) {
    throw new AppError("LLM_UPSTREAM", `FastCode 流式 error 分片 (code=${chunk.error.code ?? "?"}, type=${chunk.error.type ?? "?"})`);
  }
  const delta = chunk.choices?.[0]?.delta?.content;
  if (typeof delta === "string" && delta.length > 0) {
    acc.content += delta;
    onProgress({ chars: acc.content.length });
  }
  const fr = chunk.choices?.[0]?.finish_reason;
  if (typeof fr === "string" && fr.length > 0) acc.finishReason = fr;
  if (chunk.usage) acc.usage = chunk.usage;
}

async function readSseStream(
  res: Response, model: string, onProgress: DraftProgress,
): Promise<{ content: string; usage: UsageInfo }> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const acc: SseAcc = { content: "", usage: null, sawDone: false, finishReason: null };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx = buf.indexOf("\n");
      while (idx >= 0) {
        parseSseDataLine(buf.slice(0, idx).trim(), acc, onProgress);
        buf = buf.slice(idx + 1);
        idx = buf.indexOf("\n");
      }
    }
    // BE-P2-05: 冲刷末尾多字节 UTF-8 残留字节
    buf += decoder.decode();
    if (buf.trim()) parseSseDataLine(buf.trim(), acc, onProgress);
  } catch (e) {
    await reader.cancel().catch(() => undefined);
    if (e instanceof AppError) throw e;
    throw new AppError("LLM_UPSTREAM", `FastCode 流式读取失败: ${e instanceof Error ? e.name : String(e)}`);
  } finally {
    reader.releaseLock();
  }
  if (!acc.sawDone || acc.finishReason === null) {
    throw new AppError("LLM_UPSTREAM", `FastCode 流式响应疑似截断 (done=${acc.sawDone}, finishReason=${acc.finishReason ?? "null"})`);
  }
  if (acc.finishReason === "length") {
    throw new AppError("LLM_UPSTREAM", "FastCode 流式输出触达长度上限被截断 (finish_reason=length)");
  }
  if (acc.content.length === 0) {
    throw new AppError("LLM_UPSTREAM", "FastCode 流式响应无内容分片");
  }
  return { content: acc.content, usage: toUsageInfo(model, acc.usage) };
}

const FASTCODE_MODEL_ALIASES: Record<string, string> = {
  "claude-opus-5.5": "claude-opus-5-5",
  "claude-sonnet-5.5": "claude-sonnet-5-5",
  "claude-haiku-5.5": "claude-haiku-5-5",
  "claude-sonnet-4.6": "claude-sonnet-4-6",
};

/** 透明规范化常见点号别名 (如 claude-opus-5.5 → claude-opus-5-5), 其余模型名原样透传。 */
export function normalizeFastCodeModel(model: string): string {
  return FASTCODE_MODEL_ALIASES[model] ?? model;
}

function isTransientTransportError(e: unknown): boolean {
  return e instanceof AppError && e.code === "LLM_UPSTREAM"
    && (e.message.includes("fetch failed") || e.message.includes("流式读取失败: TypeError"));
}

/**
 * FastCode 适配器 (用户 22:31 定案): 自建中转, OpenAI 兼容 /v1 chat completions。
 * base URL / API Key / 模型名全部经 Settings 注入 (E1: 业务代码不硬编码);
 * 上游一切失败 (网络/超时/HTTP 非 2xx/响应形状不符) 统一翻译为 LLM_UPSTREAM。
 */
export class FastCodeProvider implements LLMProviderPort {
  readonly id = "fastcode";

  constructor(private readonly cfg: FastCodeConfig) {}

  /** 角色模型解析 (B5 可观测): 委托 Settings 侧 resolveRoleModel 单点
   * 实现 (CS-S3), 本类不另写一份同口径逻辑。 */
  modelForRole(role: AgentRole): string {
    return normalizeFastCodeModel(resolveRoleModel(this.cfg.roleModels ?? {}, this.cfg.model, role));
  }

  private async chat(
    system: string, user: string, role: DraftAgentRole, segment: LlmSegment,
    onProgress?: DraftProgress,
  ): Promise<{ content: string; usage: UsageInfo }> {
    const deadline = Date.now() + this.cfg.timeouts[segment];
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 800));
      const remaining = Math.max(1, deadline - Date.now());
      try {
        return await this.chatOnce(system, user, role, segment, remaining, onProgress);
      } catch (e) {
        if (attempt < 2 && isTransientTransportError(e) && deadline - Date.now() > 10_000) continue;
        throw e;
      }
    }
    throw new AppError("LLM_UPSTREAM", "FastCode 传输重试耗尽");
  }

  private async chatOnce(
    system: string, user: string, role: DraftAgentRole, segment: LlmSegment,
    timeoutMs: number, onProgress?: DraftProgress,
  ): Promise<{ content: string; usage: UsageInfo }> {
    const model = this.modelForRole(role);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      let res: Response;
      try {
        res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${this.cfg.apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
            temperature: 0.2,
            max_tokens: segment === "build" ? 16_384 : 4_096,
            ...(onProgress ? { stream: true, stream_options: { include_usage: true } } : {}),
          }),
          signal: ctrl.signal,
        });
      } catch (e) {
        throw new AppError("LLM_UPSTREAM", `FastCode 请求失败: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (!res.ok) {
        await res.text().catch(() => "");
        throw new AppError("LLM_UPSTREAM", `FastCode 上游 HTTP ${res.status}`);
      }
      const ctype = res.headers.get("content-type") ?? "";
      if (!onProgress || !ctype.includes("text/event-stream") || !res.body) {
        return await parseNonStreamResponse(res, model, onProgress);
      }
      return await readSseStream(res, model, onProgress);
    } finally {
      clearTimeout(timer);
    }
  }

  async draftPrd(requirement: string, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>> {
    const { content, usage } = await this.chat(PRD_SYSTEM, `需求: ${requirement}`, "emma", "prd", onProgress);
    return { value: extractJson(content), usage };
  }

  async draftIterationPrd(base: Prd, requirement: string, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>> {
    const { content, usage } = await this.chat(
      ITERATE_SYSTEM,
      `现有 PRD: ${JSON.stringify(base)}\n变更需求: ${requirement}`,
      "emma",
      "iteration",
      onProgress,
    );
    return { value: extractJson(content), usage };
  }

  async draftSpec(prd: Prd, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>> {
    const { content, usage } = await this.chat(SPEC_SYSTEM, `PRD: ${JSON.stringify(prd)}`, "bob", "spec", onProgress);
    return { value: extractJson(content), usage };
  }

  async draftAppPage(
    spec: Spec,
    onProgress?: DraftProgress,
    repairContext?: { problems: string },
  ): Promise<ProviderDraft<GeneratedFile>> {
    // BE-P1-03: 保持 PAGE_SYSTEM 字节稳定 (B5 前缀缓存), 仅在 user 消息尾部附加修复问题清单
    const repairSuffix = repairContext?.problems?.trim()
      ? `\n上次生成未通过 QA 检查, 请针对性修复以下问题:\n${repairContext.problems.trim()}`
      : "";
    const { content, usage } = await this.chat(
      PAGE_SYSTEM,
      `Spec: ${JSON.stringify(spec)}${repairSuffix}`,
      "alex",
      "build",
      onProgress,
    );
    const html = stripOuterFences(content);
    if (!html.includes("<")) throw new AppError("LLM_UPSTREAM", "上游返回的页面不是 HTML");
    return { value: { path: "web/index.html", content: html }, usage };
  }
}
