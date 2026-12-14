# 面 1 审查结果：事件通道与 QA 合成

审查依据仅为内联的 5 个文件，未调用工具，也未读取 `GAP-INVENTORY.md` 与 `LESSONS-GUARD.md`，因此"是否与已关闭项重复"未核对。SSE 路由、事件落库、runner 编排、`qaReportSchema` 均未内联，相关结论标为 CLAIMED 或 UNOBSERVED。

## 不变量清单

主要矛盾：探针把"取证失败"与"证伪"分开的程度，决定合成层三态口径是否有效。合成层本身正确，冒烟探针在输入侧把取证失败编码成了 fail。

- I1 合成：fail 一票否决；abstain 不压成 fail；计数守恒。
- I2 探针：超时、连接失败、响应不可解析落 abstain；只有可见的证伪证据落 fail。
- I3 探针副作用：冒烟样本行在任何退出路径下都被清理。
- I4 探针有界：单次取证有时限，清理动作不阻塞判定返回。
- I5 总线：订阅者故障不影响生产者与其他订阅者；退订只影响自身。
- I6 事件顺序与续传：发出顺序等于落库顺序，续传不丢不重。
- I7 git：提交重试有界；提交与回滚后工作区等于目标版本状态；只作用于项目自身仓库。
- I8 事件契约：`type` 与 `data` 形状一一对应，消费者可按 `type` 收窄。

## 发现

### F1-1 退订函数非幂等，重复调用会删除同项目其他订阅者的集合
- 位置: apps/server/src/events/bus.ts:32-35
- 触发条件: 订阅者 A 退订后集合 S1 从 Map 删除；同项目订阅者 B 接入，新建 S2；A 的退订函数再次被调用（例如 SSE 的 `close` 与 `error` 处理器各调一次）。此时 `set` 仍指向空的 S1，`size === 0` 成立，执行 `this.subs.delete(projectId)`，删除的是 S2。
- 后果: B 的连接保持打开但不再收到任何事件，没有错误信号。浏览器重连场景（旧连接清理晚于新连接订阅）符合该时序。
- 证据等级自评: VERIFIED-STATIC（总线侧）；调用方是否重复退订为 CLAIMED。
- 关键代码:
```
32:     return () => {
33:       set.delete(fn);
34:       if (set.size === 0) this.subs.delete(projectId);
35:     };
```
修正方向：删除前校验 `this.subs.get(projectId) === set`。

### F1-2 冒烟探针把连接失败、超时、响应解析失败全部判为 fail
- 位置: apps/server/src/services/qa-probes.ts:39-41
- 触发条件: `fetch` 抛出（ECONNREFUSED、超时、连接重置），或 `created.json()`、`list.json()` 解析失败，或响应信封缺字段导致 TypeError。
- 后果: 违反 I2。预览未就绪或网络瞬断被记为证伪，合成结果为 fail。若 runner 据此进入自动修复，修复对象是没有缺陷的生成代码。同文件的契约探针（85 行）与 UI 探针（102 行）对同类异常落 abstain，三个探针口径不一致。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
39:   } catch (e) {
40:     return fail(`冒烟取证异常: ${e instanceof Error ? e.message : String(e)}`);
41:   }
```

### F1-3 冒烟写入成功后的失败路径丢失 rowId，样本行不被清理
- 位置: apps/server/src/services/qa-probes.ts:12-14、32-34、88
- 触发条件: 26 行 POST 成功后，列表请求抛错、列表解析失败或列表未读回样本行。`fail()` 固定返回 `rowId: null`，契约探针在 48 行提前返回，不进入 88 行的清理。
- 后果: 违反 I3。"冒烟示例"行留在用户应用数据表中，每轮 QA 重试再增加一行。另外 88 行的 DELETE 不检查响应状态并吞掉异常，删除失败同样无记录。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
12:   const fail = (evidence: string): { check: QaCheckResult; rowId: number | null } => ({
13:     check: { name: "smoke", verdict: "fail", evidence }, rowId: null,
14:   });
34:     if (!listBody.data.items.some((i) => i.id === rowId)) return fail("冒烟写入后列表未读回样本行");
```

### F1-4 应用名以原串在 HTML 中做子串匹配，含转义字符时合法页面被判 fail
- 位置: apps/server/src/services/qa-probes.ts:19、104
- 触发条件: `spec.core.appName` 含 `&`、`<`、`>`、`"`、`'`，而页面按 HTML 规范转义输出（例如 `&amp;`）。
- 后果: 冒烟与 UI 两个探针同时 fail，一票否决。生成代码转义正确时，自动修复无法消除该 fail。
- 证据等级自评: CLAIMED（比对侧静态可证；生成模板是否转义未见）。
- 关键代码:
```
19:     if (!html.includes(spec.core.appName)) return fail("预览首页未包含应用名");
104:   if (!html.includes(spec.core.appName)) {
```

### F1-5 探针的全部 fetch 没有超时，清理请求阻塞判定返回
- 位置: apps/server/src/services/qa-probes.ts:16、26、32、52、88、95
- 触发条件: 预览进程接受连接但不响应。
- 后果: 违反 I4。六处 `fetch` 均未传 `AbortSignal`，单次等待取决于运行时默认值（Node 内置 fetch 的响应头超时约 300 秒）。88 行的 DELETE 在 `finally` 中被 `await`，已得出的契约结论要等它结束才返回。与 F1-2 叠加后，冒烟超时最终落 fail。runner 是否有段级超时未见（B1 为已关闭项，此处只指探针自身无界）。
- 证据等级自评: VERIFIED-STATIC（无超时参数）；实际阻塞时长为 CLAIMED。
- 关键代码:
```
16:     const home = await fetch(base);
88:     await fetch(`${base}api/items/${rowId}`, { method: "DELETE" }).catch(() => undefined);
```

### F1-6 回滚检出不删除目标提交之后新增的文件
- 位置: apps/server/src/services/runner/git.ts:21-23
- 触发条件: 回滚到版本 V1，而 V1 之后的版本在 `paths` 范围内新增过文件。
- 后果: 违反 I7。`git checkout <sha> -- <paths>` 默认只覆盖目标树中存在的路径，后增文件保留在工作区。回滚后的代码与 V1 不一致，残留文件可能仍被构建或路由加载，并被后续 `gitCommitAll` 的 `add -A` 提交进回滚版本。
- 证据等级自评: VERIFIED-STATIC（git 语义）；调用方是否另行清理为 CLAIMED。
- 关键代码:
```
21: export async function gitCheckoutPaths(workdir: string, sha: string, paths: string[]): Promise<void> {
22:   await execFileP("git", ["-C", workdir, "checkout", sha, "--", ...paths]);
23: }
```
修正方向：加 `--no-overlay`（git 2.22 起支持），或改用 `git restore --source=<sha> --staged --worktree`。

### F1-7 仓库存在性判定会命中父级仓库
- 位置: apps/server/src/services/runner/git.ts:47-52
- 触发条件: 项目工作目录自身没有 `.git`，但位于某个 git 仓库的子目录内（例如工作区根目录配置在平台仓库内，被 `.gitignore` 忽略也一样）。
- 后果: `rev-parse --git-dir` 在父仓库内成功，跳过 `init`。随后的 `add -A` 不带路径参数，作用于父仓库整棵工作树，把父仓库中未提交的改动以 Muse 身份提交。
- 证据等级自评: CLAIMED（工作目录的实际位置未见）。
- 关键代码:
```
48:     await execFileP("git", ["-C", workdir, "rev-parse", "--git-dir"]);
49:   } catch {
50:     await execFileP("git", ["-C", workdir, "init", "-q"]);
52:   await git(["add", "-A"]);
```
修正方向：比对 `rev-parse --show-toplevel` 与 `workdir`，不相等即 `init`。

### F1-8 确定性失败被当作瞬时失败重试三次
- 位置: apps/server/src/services/runner/git.ts:53-57、36-38
- 触发条件: (a) 工作目录刚 `init` 且没有可提交文件：`status` 为空，跳过提交，`rev-parse HEAD` 以退出码 128 失败。(b) `add -A` 后 `status --porcelain` 输出超过 `execFile` 默认的 1 MB 缓冲（未被忽略的 `node_modules` 首次提交即可达到）。
- 后果: 两种情况每次都失败。`commitWithRetry` 不区分错误类型，重试三次后抛出，版本落账失败，暂存区保留已 `add` 的内容。
- 证据等级自评: (a) VERIFIED-STATIC；(b) CLAIMED（取决于生成项目的 `.gitignore`）。
- 关键代码:
```
53:   const status = await execFileP("git", ["-C", workdir, "status", "--porcelain"]);
54:   if (status.stdout.trim().length > 0) {
57:   const head = await execFileP("git", ["-C", workdir, "rev-parse", "HEAD"]);
```
修正方向：用 `git diff --cached --quiet` 的退出码判断有无变更。

### F1-9 空检查集合成为 pass
- 位置: apps/server/src/agents/qa.ts:15-19
- 触发条件: `checks` 为空数组（探针全部被跳过或编排提前返回）。
- 后果: 三个计数均为 0，`status` 落入 `"pass"`，零证据得到放行。
- 证据等级自评: CLAIMED（`qaReportSchema` 是否有 `checks.min(1)` 未见）。
- 关键代码:
```
18:   const status = failCount > 0 ? "fail" : unknownCount > 0 ? "abstain" : "pass";
19:   return qaReportSchema.parse({ version: 1, status, checks, unknownCount, passCount, failCount });
```

### F1-10 总线吞掉订阅者异常，投递缺口无信号
- 位置: apps/server/src/events/bus.ts:17-21
- 触发条件: 某订阅回调在处理事件 N 时抛出（序列化失败、向已半关闭的响应写入）。
- 后果: 事件 N 对该订阅者丢失，没有日志和计数，订阅保留并继续接收 N+1。若 SSE 侧没有在自身回调内断开连接，客户端收到的序列有缺口且不会触发 `Last-Event-Id` 续传。
- 证据等级自评: CLAIMED（SSE 订阅回调未见）。
- 关键代码:
```
17:       try {
18:         fn(event);
19:       } catch {
20:         // 订阅者故障不反噬生产者; SSE 侧断开由其自身清理订阅
21:       }
```

### F1-11 KnownEvent 的兜底成员使按 type 收窄失效
- 位置: packages/shared/src/events.ts:61-66
- 触发条件: 消费者写 `if (e.type === "run.status")` 后访问 `e.data.status`。
- 后果: 兜底成员的 `type` 为整个 `EventType`，收窄后 `data` 类型为 `RunStatusData | Record<string, unknown>`，字段访问结果为 `unknown`。3 行注释声明的"按 type 收窄"在类型层不成立，生产者发出形状错误的 `data` 时编译期不报错。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
61: export type KnownEvent =
62:   | EventEnvelope<"run.status", RunStatusData>
66:   | EventEnvelope<EventType, Record<string, unknown>>;
```

## 已核无违反

- I1 fail 一票否决：qa.ts:18 中 `failCount > 0` 优先判定，成立。
- I1 abstain 不压成 fail：abstain 单独计入 `unknownCount`，无 fail 时状态为 `abstain`，成立。
- I1 score 分母排除 abstain：内联代码中没有 score 计算，UNOBSERVED。
- I2 契约探针：前提缺失（49 行）与请求异常（85 行）均落 abstain，成立。
- I2 UI 探针：非 2xx、请求异常、结构不可确认、主色未检出均落 abstain，仅应用名缺失落 fail，成立（应用名比对见 F1-4）。
- I5 生产者隔离：publish 对订阅集合做快照后迭代，回调内退订不破坏迭代，异常不外抛，成立。
- I5 慢消费者：publish 为同步调用，总线层没有队列与背压；SSE 写入侧的缓冲上限未见，UNOBSERVED。
- I6 落库顺序与续传：`seq` 分配、落库、`Last-Event-Id` 重放、订阅与重放之间的衔接均不在内联范围，UNOBSERVED。
- I6 重入顺序：订阅回调内同步再 publish 会让后续订阅者先收到后发事件；是否存在此类回调未见，UNOBSERVED。
- I7 重试有界：commitWithRetry 循环上限为 `attempts`，末次失败不再等待，抛出最后一次错误，成立。
- I7 并发提交：同一工作目录并发调用 gitCommitAll 时，后者可能返回前者的提交；runner 是否按项目串行未见，UNOBSERVED。
- I7 身份注入：提交身份以 `-c` 传入，不写全局配置，成立。

<!-- 同会话后续轮次原文 (可能为本机钩子注入的验收门往返, 与本面审查无关) -->

验收门报出的 5 项均不属于本轮产出，本轮未做处理：本轮任务限定"不要修改任何文件、禁止调用任何工具"，我没有改动或新建任何文件。

门禁命中的是会话开始前工作区已有的未跟踪文件：

| 门禁项 | 文件 | 来源 |
|---|---|---|
| COMPLEXITY_FLOOR（HARD 1 项、SCORED 2 项） | `apps/server/tests/ui-fullchain2.ts` 的 `scenarioMainChain`、`scenarioExceptions`、`main` | 会话开始时 git status 已列为未跟踪 |
| GROUNDING_UNGROUNDED_REF（2 项） | `docs/code-review-fable/raw-01a-runner-core.md`、`docs/ui-fullchain2/FEATURE-MATRIX.md` | 所在目录在会话开始时已列为未跟踪 |

修复这些项需要读写文件，与本轮的只读、禁用工具约束冲突，因此审查结果按上一条消息原样交付，内容不变。

两类问题的修正方向（未实测）：

- **路径引用**：两份文档写的是 `tests/ui-sim-server.ts`，仓库内的实际路径是 `apps/server/tests/ui-sim-server.ts`，补全前缀即可。
- **函数复杂度**：`scenarioMainChain` 超 HARD 线 3 行（183 > 180），需按场景阶段拆出子函数；`scenarioExceptions` 与 `main` 超 SCORED 线，同样按阶段或分支拆分。

如需我处理，请解除本轮的只读与禁用工具限制，或另开一轮任务。