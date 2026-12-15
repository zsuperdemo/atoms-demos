/**
 * FastCodeProvider 契约测试 (供应商定案 22:31): 本地 stub 记录请求并回放夹具,
 * 不调真实上游。断言: 请求体形状 (model 走配置/消息结构/Bearer 头) /
 * 响应解析 (PRD 经 Zod 校验通过, usage 映射) / 错误翻译 (HTTP 500 与超时 → LLM_UPSTREAM) /
 * 注册表 (fastcode 无 key 时拒绝构造)。
 */
import { createServer, type Server } from "node:http";
import { AppError, prdSchema } from "@atoms/shared";
import { FastCodeProvider, normalizeFastCodeModel } from "../src/agents/fastcode.provider.js";
import { createProvider } from "../src/agents/providers.js";
import { loadSettings } from "../src/config/settings.js";

let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const PRD_FIXTURE = {
  version: 1,
  title: "待办事项",
  summary: "记录并管理待办任务",
  entity: {
    name: "task",
    label: "任务",
    fields: [
      { name: "title", label: "标题", type: "text", required: true },
      { name: "done", label: "已完成", type: "boolean", required: false },
    ],
  },
  features: ["新增任务", "标记完成"],
  acceptance: ["可新增并在列表读回"],
};

interface Captured { url: string; body: Record<string, unknown>; authorization: string | null }

async function withStub(
  handler: (count: number) => { status: number; body: unknown; delayMs?: number },
  fn: (baseUrl: string, captured: Captured[]) => Promise<void>,
): Promise<void> {
  const captured: Captured[] = [];
  let count = 0;
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      captured.push({ url: req.url ?? "", body, authorization: req.headers.authorization ?? null });
      const out = handler(count++);
      const send = () => {
        res.writeHead(out.status, { "content-type": "application/json" });
        res.end(JSON.stringify(out.body));
      };
      if (out.delayMs) setTimeout(send, out.delayMs);
      else send();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${addr.port}/v1`, captured);
  } finally {
    server.close();
  }
}

async function testBasicAndErrors(): Promise<void> {
  await withStub(
    () => ({
      status: 200,
      body: {
        choices: [{ message: { content: JSON.stringify(PRD_FIXTURE) } }],
        usage: { prompt_tokens: 123, completion_tokens: 45 },
      },
    }),
    async (baseUrl, captured) => {
      const provider = new FastCodeProvider({
        baseUrl, apiKey: "test-key-abc", model: "model-from-config", timeouts: { prd: 5000, spec: 5000, build: 5000, iteration: 5000 },
      });
      const draft = await provider.draftPrd("做一个待办事项应用");
      const parsed = prdSchema.safeParse(draft.value);
      check("PRD 夹具经 Zod 校验通过", parsed.success, parsed.success ? "" : String(parsed.error));
      check("请求路径为 /v1/chat/completions", captured[0]?.url === "/v1/chat/completions", captured[0]?.url);
      check("请求 model 来自配置", captured[0]?.body["model"] === "model-from-config",
        String(captured[0]?.body["model"]));
      const messages = captured[0]?.body["messages"] as { role: string }[] | undefined;
      check("请求 messages 为 system+user 两段",
        Array.isArray(messages) && messages.length === 2 && messages[0]?.role === "system" && messages[1]?.role === "user");
      check("Authorization 为 Bearer key", captured[0]?.authorization === "Bearer test-key-abc");
      check("usage 映射 (prompt/completion/model)",
        draft.usage?.promptTokens === 123 && draft.usage?.completionTokens === 45 && draft.usage?.model === "model-from-config",
        JSON.stringify(draft.usage));
    },
  );

  await withStub(
    () => ({ status: 500, body: { error: { message: "boom" } } }),
    async (baseUrl) => {
      const provider = new FastCodeProvider({ baseUrl, apiKey: "k", model: "m", timeouts: { prd: 5000, spec: 5000, build: 5000, iteration: 5000 } });
      let code = "";
      try {
        await provider.draftPrd("x");
      } catch (e) {
        code = e instanceof AppError ? e.code : "NOT_APPERROR";
      }
      check("上游 500 翻译为 LLM_UPSTREAM", code === "LLM_UPSTREAM", code);
    },
  );

  await withStub(
    () => ({ status: 200, body: { choices: [{ message: { content: "{}" } }] }, delayMs: 300 }),
    async (baseUrl) => {
      const provider = new FastCodeProvider({ baseUrl, apiKey: "k", model: "m", timeouts: { prd: 60, spec: 60, build: 60, iteration: 60 } });
      let code = "";
      try {
        await provider.draftPrd("x");
      } catch (e) {
        code = e instanceof AppError ? e.code : "NOT_APPERROR";
      }
      check("请求超时翻译为 LLM_UPSTREAM", code === "LLM_UPSTREAM", code);
    },
  );
}

async function testRoleModelsAndTimeouts(): Promise<void> {
  // 按角色分模型 (P2): draftPrd→emma / draftSpec→bob / draftAppPage→alex, 各用角色配置
  await withStub(
    () => ({
      status: 200,
      body: {
        choices: [{ message: { content: JSON.stringify(PRD_FIXTURE) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      },
    }),
    async (baseUrl, captured) => {
      const provider = new FastCodeProvider({
        baseUrl, apiKey: "k", model: "model-default", timeouts: { prd: 5000, spec: 5000, build: 5000, iteration: 5000 },
        roleModels: { emma: "model-emma", bob: "model-bob", alex: "model-alex" },
      });
      await provider.draftPrd("做一个待办事项应用");
      check("draftPrd 使用 emma 角色模型", captured[0]?.body["model"] === "model-emma",
        String(captured[0]?.body["model"]));
      check("modelForRole 可观测 (qa 缺省回落默认)",
        provider.modelForRole("qa") === "model-default" && provider.modelForRole("bob") === "model-bob");
    },
  );
  await withStub(
    () => ({
      status: 200,
      body: { choices: [{ message: { content: "```html\n<html><body>ok ```inner```</body></html>\n```" } }], usage: {} },
    }),
    async (baseUrl, captured) => {
      const provider = new FastCodeProvider({
        baseUrl, apiKey: "k", model: "model-default", timeouts: { prd: 5000, spec: 5000, build: 5000, iteration: 5000 },
        roleModels: { alex: "model-alex" },
      });
      const spec = {
        version: 1 as const,
        core: {
          appName: "待办事项", entity: { name: "task", label: "任务", table: "tasks", fields: [] },
          endpoints: [], pages: [],
          design: { primaryColor: "#13524E", density: "comfortable" as const },
        },
        filePlan: [], deps: { packages: [] },
      };
      const page = await provider.draftAppPage(spec as never);
      const repaired = await provider.draftAppPage(spec as never, undefined, { problems: "smoke: 首页未包含应用名" });
      check("draftAppPage 使用 alex 角色模型", captured[0]?.body["model"] === "model-alex",
        String(captured[0]?.body["model"]));
      check("draftAppPage usage.model 记实际模型", page.usage?.model === "model-alex",
        JSON.stringify(page.usage));
      check("BE-P2-05 仅剥外层围栏不误删正文反引号", page.value.content.includes("```inner```"), page.value.content);
      const msgs0 = captured[0]?.body["messages"] as { role: string; content: string }[];
      const msgs1 = captured[1]?.body["messages"] as { role: string; content: string }[];
      check("BE-P1-03 修复上下文只进 user 消息且 PAGE_SYSTEM 字节稳定",
        Boolean(msgs0[0]?.content && msgs0[0]?.content === msgs1[0]?.content
          && msgs1[1]?.content.includes("smoke: 首页未包含应用名") && repaired.value.content.includes("<html>")));
    },
  );

  // B1 按段超时: spec 段单独标定 60ms 时 draftSpec 撞顶失败, 同一 stub 下 prd 段 (5000ms) 正常
  await withStub(
    () => ({
      status: 200,
      body: { choices: [{ message: { content: JSON.stringify(PRD_FIXTURE) } }] },
      delayMs: 300,
    }),
    async (baseUrl) => {
      const provider = new FastCodeProvider({
        baseUrl, apiKey: "k", model: "m",
        timeouts: { prd: 5000, spec: 60, build: 5000, iteration: 5000 },
      });
      const draft = await provider.draftPrd("做一个待办事项应用");
      check("按段超时: prd 段宽限内成功", prdSchema.safeParse(draft.value).success);
      let code = "";
      try {
        await provider.draftSpec(PRD_FIXTURE as never);
      } catch (e) {
        code = e instanceof AppError ? e.code : "NOT_APPERROR";
      }
      check("按段超时: spec 段单独撞顶 → LLM_UPSTREAM", code === "LLM_UPSTREAM", code);
    },
  );
}

async function testStreamingSse(): Promise<void> {
  const prdJson = JSON.stringify({
    version: 1, title: "流式待办", summary: "s",
    entity: { name: "task", label: "任务", fields: [{ name: "title", label: "标题", type: "text", required: true }] },
    features: [], acceptance: [],
  });
  const third = Math.ceil(prdJson.length / 3);
  const parts = [prdJson.slice(0, third), prdJson.slice(third, third * 2), prdJson.slice(third * 2)];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      check("流式请求带 stream=true", body.stream === true, JSON.stringify(body.stream));
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const p of parts) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 111, completion_tokens: 222 } })}\n\n`);
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const addr = server.address() as { port: number };
    const p = new FastCodeProvider({
      baseUrl: `http://127.0.0.1:${addr.port}/v1`, apiKey: "k", model: "m",
      timeouts: { prd: 5_000, spec: 5_000, build: 5_000, iteration: 5_000 },
    });
    const seen: number[] = [];
    const draft = await p.draftPrd("待办", ({ chars }) => seen.push(chars));
    const value = draft.value as { title?: string };
    check("流式分片拼装后 JSON 可解析", value.title === "流式待办", JSON.stringify(value).slice(0, 60));
    check("流式 usage 取末尾分片", draft.usage?.promptTokens === 111 && draft.usage?.completionTokens === 222,
      JSON.stringify(draft.usage));
    check("进度回调单调递增且终点为全文长度",
      seen.length >= 3 && seen.every((v, i) => i === 0 || v > seen[i - 1]!) && seen.at(-1) === prdJson.length,
      JSON.stringify(seen));
  } finally {
    server.close();
  }
}

async function testStreamingFallbackAndPrefixCache(): Promise<void> {
  await withStub(
    () => ({
      status: 200,
      body: {
        choices: [{ message: { content: JSON.stringify({
          version: 1, title: "降级待办", summary: "s",
          entity: { name: "task", label: "任务", fields: [{ name: "title", label: "标题", type: "text", required: true }] },
          features: [], acceptance: [],
        }) } }],
        usage: { prompt_tokens: 10, completion_tokens: 20 },
      },
    }),
    async (baseUrl) => {
      const p = new FastCodeProvider({
        baseUrl, apiKey: "k", model: "m",
        timeouts: { prd: 5_000, spec: 5_000, build: 5_000, iteration: 5_000 },
      });
      const seen: number[] = [];
      const draft = await p.draftPrd("待办", ({ chars }) => seen.push(chars));
      const value = draft.value as { title?: string };
      check("流式降级 JSON 兜底解析", value.title === "降级待办", JSON.stringify(value).slice(0, 60));
      check("流式降级进度回调恰一次 (全文长度)", seen.length === 1 && seen[0]! > 0, JSON.stringify(seen));
    },
  );

  await withStub(
    () => ({
      status: 200,
      body: {
        choices: [{ message: { content: JSON.stringify({
          version: 1, title: "缓存待办", summary: "s",
          entity: { name: "task", label: "任务", fields: [{ name: "title", label: "标题", type: "text", required: true }] },
          features: [], acceptance: [],
        }) } }],
        usage: { prompt_tokens: 100, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 64 } },
      },
    }),
    async (baseUrl, captured) => {
      const p = new FastCodeProvider({
        baseUrl, apiKey: "k", model: "m",
        timeouts: { prd: 5_000, spec: 5_000, build: 5_000, iteration: 5_000 },
      });
      const d1 = await p.draftPrd("需求甲");
      await p.draftPrd("完全不同的需求乙, 内容更长一些");
      check("B5 cachedTokens 落 UsageInfo", d1.usage?.cachedTokens === 64, JSON.stringify(d1.usage));
      const systems = captured.map((c) => {
        const msgs = (c.body as { messages?: { role: string; content: string }[] }).messages ?? [];
        return msgs.find((m) => m.role === "system")?.content ?? "";
      });
      check("B5 同段 system 前缀逐字稳定", systems.length === 2 && systems[0] !== "" && systems[0] === systems[1]);
      const users = captured.map((c) => {
        const msgs = (c.body as { messages?: { role: string; content: string }[] }).messages ?? [];
        return msgs.find((m) => m.role === "user")?.content ?? "";
      });
      check("B5 可变段只在 user 消息", users.length === 2 && users[0] !== users[1]);
    },
  );
}

async function testStreamingAndCache(): Promise<void> {
  await testStreamingSse();
  await testStreamingFallbackAndPrefixCache();
}

async function testRegistryAndSettings(): Promise<void> {
  const baseEnv = {
    DATABASE_URL: "postgres://u:p@127.0.0.1:1/db",
    MASTER_KEY: Buffer.alloc(32, 1).toString("base64"),
  };
  let threw = false;
  try {
    createProvider(loadSettings({ ...baseEnv, LLM_PROVIDER: "fastcode" }));
  } catch {
    threw = true;
  }
  check("fastcode 无 key 时注册表拒绝构造", threw);
  const fake = createProvider(loadSettings({ ...baseEnv }));
  check("默认供应商为 fake", fake.id === "fake-deterministic", fake.id);
  const fc = createProvider(loadSettings({ ...baseEnv, LLM_PROVIDER: "fastcode", FASTCODE_API_KEY: "k" }));
  check("fastcode 有 key 时构造成功", fc.id === "fastcode", fc.id);

  // Settings: LLM_MODEL_<ROLE> 解析与回落 (B5 配置五件套之解析/校验面)
  const { modelForRole } = await import("../src/config/settings.js");
  const roleSettings = loadSettings({
    ...baseEnv, LLM_MODEL: "model-base", LLM_MODEL_EMMA: "model-emma-x",
  });
  check("Settings 解析 LLM_MODEL_EMMA", roleSettings.llm.roleModels.emma === "model-emma-x",
    JSON.stringify(roleSettings.llm.roleModels));
  check("modelForRole 回落默认模型", modelForRole(roleSettings, "alex") === "model-base"
    && modelForRole(roleSettings, "emma") === "model-emma-x");
}

async function testMaxTokensAndLengthGuard(): Promise<void> {
  const specFixture = {
    version: 1 as const,
    core: {
      appName: "待办事项", entity: { name: "task", label: "任务", table: "tasks", fields: [] },
      endpoints: [], pages: [],
      design: { primaryColor: "#13524E", density: "comfortable" as const },
    },
    filePlan: [], deps: { packages: [] },
  };
  await withStub(
    (count) => ({
      status: 200,
      body: {
        choices: [{ message: { content: count === 3 ? "<html><body>ok</body></html>" : JSON.stringify(PRD_FIXTURE) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      },
    }),
    async (baseUrl, captured) => {
      const p = new FastCodeProvider({
        baseUrl, apiKey: "k", model: "claude-opus-5.5",
        timeouts: { prd: 5_000, spec: 5_000, build: 5_000, iteration: 5_000 },
      });
      await p.draftPrd("待办");
      await p.draftSpec(PRD_FIXTURE as never);
      await p.draftIterationPrd(PRD_FIXTURE as never, "加标签");
      await p.draftAppPage(specFixture as never);
      const mts = captured.map((c) => c.body["max_tokens"]);
      check("max_tokens 按段传递 (prd/spec/iteration=4096, build=16384)",
        mts[0] === 4096 && mts[1] === 4096 && mts[2] === 4096 && mts[3] === 16384, JSON.stringify(mts));
      check("点号别名规范化 claude-opus-5.5 → claude-opus-5-5",
        captured[0]?.body["model"] === "claude-opus-5-5"
        && normalizeFastCodeModel("claude-opus-5.5") === "claude-opus-5-5"
        && normalizeFastCodeModel("model-from-config") === "model-from-config",
        String(captured[0]?.body["model"]));
    },
  );
  await withStub(
    () => ({
      status: 200,
      body: { choices: [{ message: { content: JSON.stringify(PRD_FIXTURE) }, finish_reason: "length" }] },
    }),
    async (baseUrl) => {
      const p = new FastCodeProvider({
        baseUrl, apiKey: "k", model: "m",
        timeouts: { prd: 5_000, spec: 5_000, build: 5_000, iteration: 5_000 },
      });
      let code = "";
      try { await p.draftPrd("待办"); } catch (e) { code = e instanceof AppError ? e.code : "NOT_APPERROR"; }
      check("非流式 finish_reason=length 抛出 LLM_UPSTREAM", code === "LLM_UPSTREAM", code);
    },
  );
  const sseSrv: Server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "{\"version\":1" } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "length" }] })}\n\n`);
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => sseSrv.listen(0, "127.0.0.1", r));
  try {
    const addr = sseSrv.address() as { port: number };
    const p = new FastCodeProvider({
      baseUrl: `http://127.0.0.1:${addr.port}/v1`, apiKey: "k", model: "m",
      timeouts: { prd: 5_000, spec: 5_000, build: 5_000, iteration: 5_000 },
    });
    let code = "";
    try { await p.draftPrd("待办", () => undefined); } catch (e) { code = e instanceof AppError ? e.code : "NOT_APPERROR"; }
    check("流式 finish_reason=length 抛出 LLM_UPSTREAM", code === "LLM_UPSTREAM", code);
  } finally {
    sseSrv.close();
  }
}

async function main(): Promise<void> {
  console.log("[contract] FastCodeProvider vs local stub");
  await testBasicAndErrors();
  await testRoleModelsAndTimeouts();
  await testStreamingAndCache();
  await testMaxTokensAndLengthGuard();
  await testRegistryAndSettings();
  console.log(failures === 0 ? "\nCONTRACT ALL GREEN" : `\nCONTRACT FAILURES: ${failures}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
