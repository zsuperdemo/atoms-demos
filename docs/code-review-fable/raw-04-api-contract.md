# 面 4 审查结果:API 契约与前后端一致

审查依据仅为提示内联的 9 个文件。`docs/code-audit/GAP-INVENTORY.md`、`docs/LESSONS-GUARD.md` 与 runner / auth / repo 层未内联且本轮禁用工具,均未读取。依赖这些未读代码的结论标为 CLAIMED 或 UNOBSERVED;与已关闭项是否重复未能对账。

## 不变量清单

- I1 资源归属:写操作生效前,目标资源(run / approval / version)已验证属于当前会话的项目。
- I2 发布门:被标记 live 的版本内容与被扫描内容是同一份;扫描无法完成时不放行。
- I3 幂等:同一次用户提交在重试、重复点击下只生效一次。
- I4 边界校验:所有写入口的请求体在路由层完成类型、长度、枚举校验。
- I5 错误契约:客户端错误返回 4xx 与 shared 错误码;前端按 shared `ErrorBody` 消费。
- I6 CSRF:带会话的写请求全部经过 Origin 与令牌校验。
- I7 事件流:SSE 按 seq 连续送达,补发与订阅之间无丢失窗口。
- I8 DTO 形状:服务端返回与 shared 定义、前端声明逐字段一致。

主要矛盾:路由层对一部分入口使用 shared Zod schema 并先验归属,对另一部分入口(answer、publish、审批决策、internal 数据接口)手工断言类型或后验归属。同一仓库存在两种边界口径。

## 发现

### F4-1 审批决策先执行后验归属,可操作他人 run 的审批单
- 位置: apps/server/src/http/routes/runs.routes.ts:90-93
- 触发条件: 用户 A 用自己的项目 ID 与 run ID 通过前置校验,`approvalId` 填入用户 B 某 run 的审批单 ID。
- 后果: `runner.decide` 的入参不含 runId 与 projectId,在归属比对前执行完毕。B 的审批单被批准或驳回,其 run 状态机被推进,之后 A 才收到 404。同一用户跨 run 误投也会生效。
- 证据等级自评: VERIFIED-STATIC(调用顺序与入参可证;`decide` 内部无归属校验为 CLAIMED,其签名没有可用于校验的参数)
- 关键代码:
```
90: const approval = await runner.decide(
91:   c.req.param("approvalId"), input.decision, input.feedback ?? null, input.target,
92: );
93: if (approval.runId !== run.id) throw new AppError("NOT_FOUND", "审批单不存在");
```

### F4-2 发布门扫描对象是当前工作目录,与被发布的版本号无绑定
- 位置: apps/server/src/services/publish.service.ts:67-74
- 触发条件: 请求体带 `versionNo` 指向非最新版本,例如 v1 含密钥、v2 已修复,请求发布 v1。
- 后果: 扫描读取 `workdirFor(projectId)/app` 的当前文件,结果为无发现,v1 被记为 clean 或 resolved 并标记 live,扫描留痕的 `versionNo` 与实际取证内容不符。反向情形下干净的旧版本会因当前目录有发现而被拦截。`resolved` 分支要求同一版本号先 blocked 后无发现,这只有在扫描内容与版本脱钩时才可达。
- 证据等级自评: VERIFIED-STATIC(扫描路径不含版本参数);live 地址实际承载哪份内容为 CLAIMED
- 关键代码:
```
67: const version = opts.versionNo !== undefined
68:   ? await this.deps.appData.getVersion(projectId, opts.versionNo)
72: const appDir = path.join(this.deps.sandbox.workdirFor(projectId), "app");
73: const files = await collectAppFiles(appDir);
74: const findings = scanAppFiles(files);
```

### F4-3 扫描取证失败或截断时按无发现放行
- 位置: apps/server/src/services/publish.service.ts:25-31, 38-39
- 触发条件: 以下任一情形:`app` 目录不存在或不可读;文件数超过 200;单文件超过 512KB;`readFile` 失败。
- 后果: 这四种情形分别得到空列表、提前返回、跳过、空串,最终 `findings` 为空,决策记为 `clean` 并直接发布。目录中若含 `node_modules` 或 `.git`,200 个名额可能先被占满,源码文件不进入扫描(遍历顺序未实测,CLAIMED)。200 上限只在进入目录时检查,单个目录内不受限。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
25: if (out.length >= MAX_FILES) return;
29: } catch {
30:   return;
38: if (!st || st.size > MAX_FILE_BYTES) continue;
39: const content = await readFile(full, "utf8").catch(() => "");
```

### F4-4 赋值类规则只看每个文件的第一个匹配,首个为占位值时其后的真实密钥漏检
- 位置: apps/server/src/security/scan.ts:35-37
- 触发条件: 同一文件中先出现 `apiKey: "your-api-key-here"`,后出现 `password = "真实口令"`。
- 后果: 正则无 `g` 标志,`exec` 恒返回首个匹配;首个匹配命中占位豁免后直接 `continue`,该文件的 `secret-assignment` 规则结束,真实密钥不产生发现,发布门判为干净。占位判定作用于整段匹配文本,真实值中含 `sample`、`fake`、`xxx` 等子串时同样被豁免。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
35: const m = rule.pattern.exec(f.content);
36: if (!m) continue;
37: if (rule.placeholderExempt && PLACEHOLDER.test(m[0])) continue;
```

### F4-5 幂等键在前端每次调用时重新生成,重试与重复提交不去重
- 位置: apps/web/src/lib/api.ts:52, 59
- 触发条件: 请求超时后调用方重试,或用户连续点击两次提交。
- 后果: 每次调用得到新的 UUID,服务端按 `clientId` 的去重永不命中。`createProject` 产生重复项目;`createRun` 产生第二个 run 或收到 `RUN_ACTIVE`,此时首个请求实际已成功,用户看到的是错误。rollback、publish、文件上传没有幂等键,重复提交各生效一次。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
51: call<{ project: ProjectSummaryDTO }>("POST", "/api/projects", {
52:   clientId: crypto.randomUUID(),
58: call<{ run: RunDTO }>("POST", `/api/projects/${id}/runs`, {
59:   clientId: crypto.randomUUID(),
```

### F4-6 answer、publish、rollback、internal 数据接口未在边界校验请求形状
- 位置: apps/server/src/http/routes/runs.routes.ts:103-104, 112, 122-125, 271-272, 280
- 触发条件与后果:
  - 请求体为 JSON 字面量 `null`:`c.req.json()` 成功返回 `null`,`body.skip` 与 `body.versionNo` 抛 TypeError,返回 500 INTERNAL(answer 与 publish 两处)。
  - answer 的 `text` 无类型与长度约束:数组、对象或任意长度字符串直接进入 `runner.answer`;`createRunInput.requirement` 的 2000 字上限可经此入口绕过。
  - publish 的 `versionNo` 只判 `typeof number`:`1.5`、负数直达 `getVersion`;若该列为整型,数据库报错后返回 500(CLAIMED)。
  - rollback 用 `parseInt`:`/versions/2abc/rollback` 被当作版本 2 执行。
  - internal 的 `rowId` 用 `Number()`:非数字得到 `NaN` 后传入 repo;请求体原样传入 `insertRow` / `updateRow`。
- 证据等级自评: VERIFIED-STATIC(null 体与缺失校验);内层后果为 CLAIMED
- 关键代码:
```
103: const body = (await c.req.json().catch(() => ({}))) as { text?: string; skip?: boolean };
104: const updated = await runner.answer(run.id, body.skip ? null : (body.text ?? null));
112: const no = Number.parseInt(c.req.param("no"), 10);
124: versionNo: typeof body.versionNo === "number" ? body.versionNo : undefined,
```

### F4-7 框架抛出的 HTTPException 被统一翻译为 500 INTERNAL
- 位置: apps/server/src/http/app.ts:96-106
- 触发条件: 使用 `zValidator("json", …)` 的三个入口(创建项目、创建 run、审批决策)收到 `content-type: application/json` 但内容非法的请求体。Hono 的 validator 在此情形抛 `HTTPException(400)`。
- 后果: `onError` 只识别 `AppError`,该异常被记为 unhandled 并返回 500 与 `INTERNAL`。shared 中 `INTERNAL` 标为 `retryable: true`,客户端的格式错误被表达为可重试的服务端错误,同时产生误报的错误日志。
- 证据等级自评: CLAIMED(`onError` 分支静态可证;Hono validator 的抛出行为依据其公开实现,本仓所装版本未核对)
- 关键代码:
```
98:  if (e instanceof AppError) {
104: logError(requestId, "unhandled", e);
105: const body: ErrorBody = { error: { code: "INTERNAL", message: "内部错误", requestId } };
106: return c.json(body, 500);
```

### F4-8 SSE 补发查询与总线订阅之间存在丢事件窗口
- 位置: apps/server/src/http/routes/runs.routes.ts:213-224
- 触发条件: 客户端连接或重连期间项目有事件产生,时间落在 `listAfter` 返回之后、`bus.subscribe` 注册之前。补发循环逐条 `await writeSSE`,积压越多窗口越长。
- 后果: 该窗口内的事件不在补发结果中,也不会由总线投递。前端缺少这些 seq,界面状态停在旧值,直到下一次重连才补齐。另外,总线若乱序投递,`e.seq <= last` 会丢弃较小的 seq。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
213: const backlog = await events.listAfter(project.id, last);
214: for (const e of backlog) {
216:   await stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e) });
220: const unsub = bus.subscribe(project.id, (e) => {
221:   if (closed || e.seq <= last) return;
```

### F4-9 上传大小上限在整个请求体进入内存后才校验
- 位置: apps/server/src/http/routes/runs.routes.ts:151-158
- 触发条件: 已建立会话的客户端(访客即可)上传远超 `maxFileBytes` 的 multipart 请求体。
- 后果: `parseBody()` 先把请求体完整解析进内存,随后才比较 `file.size`。`app.ts` 中没有请求体大小限制中间件,并发的大请求可耗尽服务进程内存。另外,无扩展名且文件名恰为 `png`、`csv` 的文件能通过白名单。
- 证据等级自评: VERIFIED-STATIC(`app.ts` 无 body limit);反向代理层是否限流为 UNOBSERVED
- 关键代码:
```
151: const body = await c.req.parseBody();
152: const file = body["file"];
158: if (file.size > deps.settings.upload.maxFileBytes) {
```

### F4-10 访客入口在无会话时不做 Origin 校验,且可无限签发新身份
- 位置: apps/server/src/http/app.ts:70;apps/server/src/http/routes/auth.routes.ts:26-28
- 触发条件: (a) 第三方页面向 `/api/auth/guest` 发起跨站 POST;(b) 客户端不带 Cookie 反复调用该入口。
- 后果: (a) 第 65-66 行注释声明访客入口走同源校验,实际第 70 行在无会话时先行返回,Origin 检查不执行,跨站请求可为受害浏览器签发访客会话。(b) 每次调用生成一个新用户;若日预算与并发 run 配额按用户计(`MeDTO.quota` 形状如此),清除 Cookie 即可重置配额。`RATE_LIMITED` 在本面代码中无产生点。
- 证据等级自评: (a) VERIFIED-STATIC;(b) CLAIMED(配额口径与限流实现未内联)
- 关键代码:
```
69: const session = c.get("session");
70: if (!session) return next(); // 未登录写请求由路由 requireSession 统一 401
71: const origin = c.req.header("origin");
```

### F4-11 前端错误体为本地定义,丢弃 requestId 与 details,非 JSON 响应抛出未分类异常
- 位置: apps/web/src/lib/api.ts:13-15, 38-40
- 触发条件: 任意错误响应;或网关返回 HTML、纯文本的 502 / 504。
- 后果: `ApiErrorBody` 未复用 shared `ErrorBody`,`code` 类型为 `string`,错误码增删时前端没有编译期约束。`requestId` 与 `details`(422 的字段级 issues)不进入 `ApiClientError`,界面无法展示字段错误与排障编号。`res.json()` 没有保护,非 JSON 响应抛 `SyntaxError`,调用方按 `ApiClientError.code` 的分支全部落空。`api.decide` 没有 `feedback` 参数,服务端支持的驳回意见从该客户端不可达。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
13: interface ApiErrorBody {
14:   error?: { code: string; message: string };
38: const json = (await res.json()) as { data?: T } & ApiErrorBody;
40: throw new ApiClientError(json.error?.code ?? "INTERNAL", json.error?.message ?? res.statusText, res.status);
```

## 已核无违反

- I6 带会话写请求的令牌校验:除 `/api/auth/` 前缀外全部经 `verifyCsrf`;logout 走 Origin 校验;`c.req.path` 未规范化的变体路径匹配不到业务路由,未发现绕过。无会话分支见 F4-10。
- I6 Origin 比对:未配置 `publicOrigin` 且部署在终止 TLS 的反向代理之后时,协议不一致会使全部写请求返回 403。该行为是拒绝方向,未列为缺陷,部署时须配置 `publicOrigin`。
- I2 坚持发布的强制点:`confirmAnyway` 以 `=== true` 判定,有发现且未确认时服务端必返回 blocked 并留痕,前端无法跳过拦截判定。客户端可在首次请求直接携带 `confirmAnyway: true`,此时留痕为 `publish_anyway`,属项目所有者的显式选择,未立项。
- I1 其余路由:detail、messages、run 查询、answer、stop、rollback、publish、files、sandbox、events 均先经 `getOwned`,run 级入口比对了 `run.projectId`。
- I1 internal 路由:令牌校验中间件覆盖 `/apps/:projectId/*` 下全部四个数据入口,`projectId` 取自路径并参与校验。
- I5 错误码死码:本面只产生 UNAUTHENTICATED、FORBIDDEN、NOT_FOUND、VALIDATION_FAILED、INTERNAL。其余 8 个码的产生点在未内联的服务层,结论为 UNOBSERVED。
- I8 DTO 形状:`ProjectDetailDTO`、`PublishResultDTO`、`PublishDTO` 的服务端构造与 shared 定义字段一致,可空性一致;blocked 的 409 响应体与前端 publish 解析路径一致。
- I8 `restartSandbox`:前端声明 `url: string; port: number` 与服务端字面构造一致,`started` 的字段类型未内联,结论为 UNOBSERVED。
- I4 已使用 Zod 的三个入口(创建项目、创建 run、审批决策):长度、枚举、UUID 约束齐全,校验失败统一 422。
- 上传路径安全:存储文件名为哈希前缀加清洗后的名称,目录由服务端拼接,未发现路径穿越。

<!-- 同会话后续轮次原文 (可能为本机钩子注入的验收门往返, 与本面审查无关) -->

验收门报出的三处 `GROUNDING_UNGROUNDED_REF` 我没有处理,因为它们不在本轮产物内,且处理它们需要违反本轮的两条约束。

- **归属**:三处均位于 `docs/code-review-fable/raw-01a-runner-core.md`、`raw-01b-events-qa.md`、`raw-02-data.md`,属于面 1 与面 2 的审查产物。本轮(面 4)没有调用任何工具,没有写入或修改任何文件,面 4 的审查结果只在上一条回复中输出,其中没有引用 `tests/ui-sim-server.ts`。
- **约束**:本轮任务规定「禁止调用任何工具」和「不要修改任何文件, 只审查」。核对 `tests/ui-sim-server.ts` 的真实路径需要读仓库,修正引用需要改这三份文件。
- **现状**:这三份文件在会话开始时已作为未跟踪目录 `docs/code-review-fable/` 存在。它们对 `tests/ui-sim-server.ts` 的引用是否写错路径、或该文件是否已被移走,我没有核实。

面 4 的审查结果已完整交付,内容不变。三处引用应由面 1 与面 2 的写入方修正,或在解除工具与写入限制后由我核对实际路径并改正。