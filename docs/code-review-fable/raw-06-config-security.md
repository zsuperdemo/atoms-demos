# 面 6 审查报告：配置、安全与可观测

审查依据为提示内联的 9 个文件。`docs/code-audit/GAP-INVENTORY.md` 与 `docs/LESSONS-GUARD.md` 未内联且本轮禁用工具，已关闭项的排除只依据任务说明列出的清单；下列发现均不在该清单内。

## 不变量清单

- I1 配置五件套：每个配置值有定义、解析、校验、运行时消费、可观测行为。
- I2 配置解析口径一致：空串、非法值在启动期点名退出，不带病运行。
- I3 安全相关开关的非法取值不落到不安全一侧。
- I4 密钥与令牌不进日志、错误消息、DTO、前端。
- I5 令牌校验使用常量时间比较，载荷与签名绑定，有失效手段。
- I6 安全扫描对密钥的常见书写形态无整类漏检。
- I7 供应商失败（网络、超时、HTTP 非 2xx、形状不符、流中断）在适配器边界统一翻译为 `LLM_UPSTREAM`，原因不被吞没。
- I8 各段超时在对应调用点被消费，失败路径释放连接与定时器。
- I9 同一事实只有一个真源（CSRF 令牌、角色模型、单价表）。

## 发现

### F6-1 读响应体阶段的超时与断连未翻译为 LLM_UPSTREAM，非流式路径吞掉原错误
- 位置: apps/server/src/agents/fastcode.provider.ts:138、:170
- 触发条件: 响应头已返回、响应体未读完时段超时触发 `ctrl.abort()`，或连接中途被重置。build 段输出最长，最容易命中。
- 后果: 流式路径中 `reader.read()` 抛出的 `AbortError` / `TypeError` 无 catch，直接越过适配器边界，类注释承诺的「一切失败统一翻译」不成立，上层按错误码分类的逻辑收到非 `AppError`。非流式路径中 `res.json().catch(() => null)` 把超时变成 null，落账消息为「响应缺少 choices[0].message.content」，真实原因（超时）丢失。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const json = (await res.json().catch(() => null)) as ChatCompletion | null;   // :138
for (;;) {
  const { done, value } = await reader.read();                                // :170 无 try/catch
```

### F6-2 流式路径不校验完成信号，截断输出按成功返回；流内错误分片被丢弃
- 位置: apps/server/src/agents/fastcode.provider.ts:152-168、:181、:216-217
- 触发条件: (a) 上游或中转在输出中途正常关闭连接，或以 `finish_reason: "length"` 截断；(b) 上游在流内发送 `data: {"error":{...}}`。
- 后果: (a) `done` 即视为完成，未检查 `[DONE]` 与 `finish_reason`。build 段的截断 HTML 只需含 `<` 即通过 :217，半截页面作为成功产物进入后续步骤。(b) 错误分片无 `choices`，被 `handleLine` 忽略；若此前无内容，落账为「流式响应无内容分片」，上游错误原文丢失；若已有部分内容，按成功返回。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
if (payload === "" || payload === "[DONE]") return;              // :155
const delta = chunk.choices?.[0]?.delta?.content;                // :162
if (content.length === 0) { throw new AppError("LLM_UPSTREAM", "FastCode 流式响应无内容分片"); }
if (!html.includes("<")) throw new AppError("LLM_UPSTREAM", "上游返回的页面不是 HTML");  // :217
```

### F6-3 流式异常路径不取消读流，上游连接未释放
- 位置: apps/server/src/agents/fastcode.provider.ts:160、:165、:188-190
- 触发条件: 读流期间 `handleLine` 抛出（分片非法 JSON），或 `onProgress` 回调抛出。
- 后果: `finally` 只执行 `clearTimeout`，没有 `reader.cancel()` 或 `ctrl.abort()`。定时器被清除后该请求失去超时保护，上游继续推流，套接字占用到上游自行结束或对象被回收。
- 证据等级自评: VERIFIED-STATIC（泄漏持续时长取决于 undici 行为，未实测）
- 关键代码:
```ts
throw new AppError("LLM_UPSTREAM", "FastCode 流式分片不是合法 JSON");   // :160
} finally {
  clearTimeout(timer);                                                  // :189
}
```

### F6-4 上游响应体与底层异常消息原样拼入 AppError 消息
- 位置: apps/server/src/agents/fastcode.provider.ts:130、:134
- 触发条件: 上游返回非 2xx（如 401，常见网关会在响应体回显部分密钥、账号或内部地址），或 fetch 抛出带主机名/IP 的底层错误。
- 后果: 响应体前 200 字符与 `e.message` 进入 `AppError.message`。该消息随失败落账进入事件与运行记录；若事件流或 HTTP 错误响应把 message 透传到前端，则上游技术细节外泄。message 到前端的路径在本面内联代码之外。
- 证据等级自评: 拼接 VERIFIED-STATIC；到达前端 CLAIMED
- 关键代码:
```ts
throw new AppError("LLM_UPSTREAM", `FastCode 请求失败: ${e instanceof Error ? e.message : String(e)}`);
throw new AppError("LLM_UPSTREAM", `FastCode 上游 HTTP ${res.status}: ${text.slice(0, 200)}`);
```

### F6-5 赋值类规则每文件只看首个命中，首个命中为占位值时整文件豁免
- 位置: apps/server/src/security/scan.ts:17、:35-37
- 触发条件: 同一文件中先出现占位赋值（如 `apiKey: "your-api-key-here"`），后出现真实密钥赋值；或真实值及其匹配片段内含 `fake`、`sample`、`xxx`、`example` 等子串。
- 后果: `exec` 无 `g` 标志，只取首个匹配；占位判定命中后 `continue` 跳过整条规则，同文件后续真实密钥不再检查，发布门放行。占位正则对整个匹配片段做无边界子串判定，真实密钥含上述子串即豁免。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const m = rule.pattern.exec(f.content);
if (!m) continue;
if (rule.placeholderExempt && PLACEHOLDER.test(m[0])) continue;
```

### F6-6 secret-assignment 规则对带引号键名、模板字符串、类型标注三种常见形态不命中
- 位置: apps/server/src/security/scan.ts:26
- 触发条件: 生成文件含 `"password": "hunter2hunter2"`（JSON 或带引号对象键）、``secret = `...` ``（反引号字面量）、`const password: string = "..."`（TS 类型标注）。
- 后果: 正则要求关键词后紧跟 `\s*[:=]\s*["']`。带引号键名在关键词与冒号间多一个引号；反引号不在 `["']` 内；类型标注在冒号后是类型名。三类均整类漏检。`app.json` 这类 JSON 文件的全部键值对都属于第一类。另外未覆盖 `token`、`private_key`、`Authorization: "Bearer ..."`、连接串内嵌口令、`ASIA` 临时凭据、`DSA/ENCRYPTED PRIVATE KEY` 头，拆分拼接与 base64 编码形态也无对应规则。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
pattern: /(?:api[_-]?key|secret|password|passwd|access[_-]?token)\s*[:=]\s*["'][^"'\n]{8,}["']/i,
```

### F6-7 扫描结果 snippet 携带被检出的密钥原文
- 位置: apps/server/src/security/scan.ts:38
- 触发条件: `sk-`、`AKIA`、`gh*_`、赋值类规则任一命中。
- 后果: `snippet` 为匹配片段前 80 字符，对上述规则即完整密钥。`ScanFindingDTO` 是 shared 层 DTO，随发布结果进入事件、数据库与前端，密钥被复制到多个持久面。DTO 的下游落点在本面内联代码之外。
- 证据等级自评: DTO 含原文 VERIFIED-STATIC；落库与到达前端 CLAIMED
- 关键代码:
```ts
findings.push({ file: f.path, rule: rule.id, snippet: m[0].slice(0, 80) });
```

### F6-8 字符串类配置用 `??` 取默认值，空串通过校验带病运行
- 位置: apps/server/src/config/settings.ts:189、:193、:213、:220、:221、:223
- 触发条件: 环境变量以空串形式存在（compose 中 `KEY=${KEY}` 而宿主未设是常见来源）。
- 后果: `req` 与 `intIn` 把空串视为未设置，这六处不处理空串且无任何校验。`PROJECTS_DIR=""` 使工作目录根变为空路径，后续路径拼接落到进程当前目录；`FASTCODE_BASE_URL=""` 使 fetch 目标为 `/chat/completions`，每次调用运行期失败；`LLM_MODEL=""` 发送空模型名；`SESSION_COOKIE_NAME=""` 产生空 cookie 名。`FASTCODE_BASE_URL` 也不校验协议，`http://` 地址会明文发送 Bearer 密钥。`PUBLIC_ORIGIN` 无格式校验（:195）。
- 证据等级自评: 解析行为 VERIFIED-STATIC；各下游后果 CLAIMED（消费点未内联）
- 关键代码:
```ts
const cookieName = env["SESSION_COOKIE_NAME"] ?? (cookieSecure ? "__Host-sid" : "sid");
projectsDir: env["PROJECTS_DIR"] ?? "/tmp/atoms-projects",
fastcodeBaseUrl: env["FASTCODE_BASE_URL"] ?? "https://fastcode.world/v1",
model: env["LLM_MODEL"] ?? "claude-haiku-4-5",
```

### F6-9 COOKIE_SECURE 只认字面量 "1"，其余取值静默落到不安全一侧
- 位置: apps/server/src/config/settings.ts:188-189
- 触发条件: `COOKIE_SECURE=true` / `yes` / `on`。
- 后果: `cookieSecure` 为 false，会话 cookie 不带 Secure 属性且名称退为 `sid`，启动无任何提示，与本文件「坏键点名退出」口径不一致。显式设置 `SESSION_COOKIE_NAME=__Host-...` 而 `cookieSecure` 为 false 时也无交叉校验，浏览器会拒收该 cookie，表现为无法建立会话。`AUTO_APPROVE`（:203）同为只认 "1"，其非法取值落在安全一侧。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const cookieSecure = env["COOKIE_SECURE"] === "1";
const cookieName = env["SESSION_COOKIE_NAME"] ?? (cookieSecure ? "__Host-sid" : "sid");
```

### F6-10 LLM_MODEL_PRICES 为非对象 JSON 时得到空单价表，在用模型缺价无启动期校验
- 位置: apps/server/src/config/settings.ts:44-54、:34-35
- 触发条件: (a) 取值为 `[]`、`123`、`true`、`{}`；(b) 取值合法但未包含在用模型，或 `LLM_MODEL` / `LLM_MODEL_<ROLE>` 指向表外模型。
- 后果: (a) `Object.entries` 对这些值返回空数组，不进 catch，不报「须为 JSON 对象」，单价表为空。(b) `costCnyFor` 对表外模型返回 0。两种情形下 `runs.cost_cny` 与 `sumCostToday` 全部记 0，启动期与运行期均无信号。成本记账已接通属已关闭项；本条指向其配置校验与可观测两件缺失。`1e999` 解析为 Infinity 也能通过非负校验。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const parsed = JSON.parse(raw) as Record<string, {...}>;
for (const [model, v] of Object.entries(parsed)) { ... }
return out;                       // [] / 123 / true → {}
if (!p) return 0;                 // :35
```

### F6-11 CSRF 令牌有两个真源，主密钥变更后存量会话的全部写请求失败
- 位置: apps/server/src/services/auth.service.ts:34-38、:77、:91
- 触发条件: `MASTER_KEY` 更换后，存量会话继续使用。
- 后果: 签发时把 `sha256(csrfToken)` 存库，校验比对库内哈希（旧密钥派生）；`me()` 每次用当前密钥重新派生令牌下发（新密钥派生）。两者不一致，前端按 `/me` 取到的令牌提交写请求全部被 `verifyCsrf` 拒绝，会话本身仍有效，用户只能看到持续 403，重新登录前无法恢复。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
csrfHash: sha256(csrfToken),                              // :38 签发时落库
return hashEquals(sha256(presented), ctx.csrfHash);       // :77 校验读库
csrfToken: this.csrfTokenFor(ctx.sessionIdHash),          // :91 下发重算
```

### F6-12 app-token 无过期、无版本、无单项目吊销手段
- 位置: apps/server/src/lib/app-token.ts:6-8
- 触发条件: 某项目的应用令牌泄露（令牌下发给生成应用的子进程，生成代码由 LLM 产出）。
- 后果: 令牌为 `HMAC(masterKey, "app:" + projectId)` 的确定值，载荷不含签发时间与版本号，校验侧无过期判断。使其失效的唯一办法是更换 `MASTER_KEY`，而同一把主密钥还用于项目库密码的 AES-GCM 加密和 CSRF 派生（crypto.ts:17、auth.service.ts:72），更换会同时使已加密的库密码无法解密并触发 F6-11。
- 证据等级自评: VERIFIED-STATIC（令牌的下发面与泄露路径未内联）
- 关键代码:
```ts
export function appTokenFor(masterKey: Buffer, projectId: string): string {
  return hmacSha256(masterKey, Buffer.from(`app:${projectId}`, "utf8")).toString("hex");
}
```

## 已核无违反

- app-token 比较：`hashEquals` 先比长度再 `timingSafeEqual`，常量时间成立；空令牌直接拒绝。
- app-token 载荷绑定：令牌由 projectId 经 HMAC 派生，无算法字段，无算法混淆面；`app:` 前缀与 CSRF 的 32 字节哈希输入不重叠。
- CSRF 比较：`verifyCsrf` 对哈希做常量时间比较，空值拒绝。
- AES-GCM：每次加密使用 12 字节随机 IV，认证标签随密文保存。
- 按段超时消费：`chat` 在 :108 按 `segment` 取值，四个调用点（:194、:203、:210、:215）分别传 prd / iteration / spec / build，与 `Settings.llm.timeouts` 四键一一对应。
- 定时器释放：`finally` 中 `clearTimeout` 覆盖全部出口。
- 配置报错不回显密钥：`MASTER_KEY` 只报解码长度，`DATABASE_URL` 不回显取值，`intIn` 回显的只是数值类键。
- API Key 落点：适配器内只出现在 `authorization` 请求头，自身错误消息不拼接密钥。
- 端口段交叉校验：起止倒置在启动期点名（:238）。
- 角色模型单点：Settings 面与 Provider 面均委托 `resolveRoleModel`；超长模型名点名报错。
- 系统提示词：四段为常量，运行时数据只进 user 消息。
- 非 2xx 与非流式形状不符：均翻译为 `LLM_UPSTREAM`（:134、:141）。
- `log.ts`：模块自身不输出配置或令牌。

## 未观测项（消费点未内联，未定性）

- `createProvider`：`LLM_PROVIDER=fastcode` 且 `FASTCODE_API_KEY` 为空时是否启动期拒绝；`loadSettings` 自身无此交叉校验，未知 provider 取值同理。
- `sessions.findByIdHash`：是否过滤 `expires_at`；`resolveSession` 自身不验会话过期。
- 扫描调用方：文件收集失败或文件集为空时是否 fail-closed；`scanAppFiles` 对空输入返回空发现。
- `index.ts`：无 SIGTERM/SIGINT 处理，沙箱子进程池、数据库连接池、sweeper 在进程退出时的释放取决于各组件内部实现。
- `publicOrigin`、`upload.maxFileBytes`、`pipeline.*`、`sandbox.*` 的运行时消费点。

<!-- 同会话后续轮次原文 (可能为本机钩子注入的验收门往返, 与本面审查无关) -->

本轮验收门报出的三处 `GROUNDING_UNGROUNDED_REF` 我没有处理，原因是它们不在本面的产出与写域内，且本轮任务禁止调用工具和修改文件。

- **问题位置**：`docs/code-review-fable/raw-01a-runner-core.md`、`raw-01b-events-qa.md`、`raw-02-data.md` 三个文件的第 1 行引用了仓库内不存在的路径 `tests/ui-sim-server.ts`。
- **归属**：这三个文件是面 1（runner 核心、事件与 QA）和面 2（数据）的审查原始稿。本面（面 6）没有写入任何文件，审查报告只在上一条回复中输出，其中也没有引用 `tests/ui-sim-server.ts`。
- **面 6 报告状态**：上一条回复的 12 条发现、已核无违反节与未观测项保持不变，引用的路径均来自提示内联的 9 个文件。

修正需要由持有这三个文件写域的一方执行：核对 `tests/ui-sim-server.ts` 的真实路径（可能已改名或位于其他目录），再改正或删除三处第 1 行的引用。真实路径我未核对。如果要由我来改，请解除本轮的禁用工具与只读限制。