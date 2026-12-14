# 面 1 审查报告: 状态机与 runner 编排

审查依据为内联的 6 个文件, 未调用工具。`docs/code-audit/GAP-INVENTORY.md` 与 `docs/LESSONS-GUARD.md` 未内联, 已关闭项的去重未执行。仓储层 (`RunsRepo` 等) 的实现未内联, 依赖其行为的结论标 CLAIMED。

## 不变量清单

- I1 终态 (`succeeded` / `succeeded_with_issues` / `failed` / `cancelled`) 吸收: 落终态后状态不再改写, `run.completed` 只发一次。
- I2 同项目单活跃 run: 任一时刻至多一条管线在写该项目的工作目录、schema、沙箱。
- I3 每个非终态都有可达终态路径, 异常路径不悬挂。
- I4 stop 请求与步数上限在全部阶段被检查。
- I5 审批超时释放名额, 迟到批准须复查名额。
- I6 `repairing` 只修一轮且有终局。
- I7 `awaiting_destructive` 的确认、拒绝、无破坏三路都有出口。
- I8 用量在全部退出路径落账, 内存表 (`usageByRun` / `stepCounts` / `stopRequested` / `executing`) 在终局清理。
- I9 审批续跑消费的工件与基线, 与被审批的工件一致。
- I10 错误类别 (`errorClass`) 原样传到终态记录。

主要矛盾: 管线被审批门切成多段, 只有第一段 (`execute`) 登记在 `executing` 并带 `checkStop`。续跑段是未登记的后台 Promise, 而 stop、失败收口、审批决策都假设「状态表所见即真实执行情况」。F1-1 至 F1-4 均源于此。

## 发现

### F1-1 审批/澄清续跑段不登记 executing, stop 立即落 cancelled 而管线继续运行
- 位置: apps/server/src/services/runner.service.ts:400 (判定), 374-388 / 457-475 / 513-526 (续跑段)
- 触发条件: 手动审批模式 (或澄清回合) 下, run 经 `answer` / `decide` / `decideDestructive` 续跑到 `planning_prd` / `planning_spec` / `building` / `verifying` / `repairing` / `delivering` 时调用 `stop`。
- 后果: `executing` 只在 `execute()` 内维护, 续跑段不在集合内, `stop` 走立即终结分支落 `cancelled`。后台管线未被通知 (`stopRequested` 未置位), 后续 `setStatus` 把 `cancelled` 改写为 `verifying` 直至 `succeeded`, 并创建版本、再发一次 `run.completed`。`cancelled` 期间名额已释放, 新 run 可与旧管线并发写同一项目 (违反 I1、I2、I4)。
- 证据等级自评: VERIFIED-STATIC (终态被改写一段依赖 `runs.setStatus` 无终态守卫, 该段 CLAIMED)
- 关键代码:
```ts
const parked = ["awaiting_prd", "awaiting_spec", "awaiting_destructive", "answering", "queued"].includes(run.status);
if (parked || !this.executing.has(runId)) {
  await this.finalizeCancelled(runId, "USER_STOPPED");
```

### F1-2 buildStage 全程无 checkStop, 自动模式下 stop 在构建后不生效且 stopRequested 泄漏
- 位置: apps/server/src/services/runner/build.stage.ts:27-105; apps/server/src/services/runner.service.ts:407
- 触发条件: `autoApprove` 模式下 run 进入 `building` 之后调用 `stop`。
- 后果: `stop` 只把 runId 加入 `stopRequested`。最后一个 `checkStop` 在 spec.stage.ts:50, 此后构建、验证、修复、交付四段均不检查, run 以 `succeeded` 终局并产生新版本。`stopRequested` 只在 `finalizeCancelled` 删除, 该条目永久残留 (违反 I4、I8)。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
} else {
  this.stopRequested.add(runId);
}
```

### F1-3 decide 不校验 run 状态, 已终结 run 的遗留待决审批仍可驱动状态转移
- 位置: apps/server/src/services/runner.service.ts:419-427, 348-356
- 触发条件: run 停在 `awaiting_prd` / `awaiting_spec` / `awaiting_destructive` 时被 `stop`。`finalizeCancelled` 不关闭待决审批单, 之后对该审批单调用 approve 或 reject。
- 后果: approve 在已 `cancelled` 的 run 上启动 `specStage` / `buildStage`, 终态被复活。`run.slotReleased` 为假时跳过名额复查, 可与新 run 并发 (违反 I1、I2)。reject 把终态原因改写为 `APPROVAL_REJECTED` 并重复发 `run.completed`。超时扫描还会对该终态 run 执行 `markSlotReleased` 并发「审批等待超时」消息。
- 证据等级自评: VERIFIED-STATIC (`decide` 内无状态检查; `decideApproval` 是否按 run 状态拒绝未见, 该点 CLAIMED)
- 关键代码:
```ts
const decided = await this.deps.runs.decideApproval(approvalId, decision, feedback, false);
if (!decided) throw new AppError("CONFLICT_VERSION", "审批单已决策, 不可重复决策");
const run = await this.deps.runs.get(decided.runId);
if (!run) throw new AppError("NOT_FOUND", "run 不存在");
```

### F1-4 failRun 不防 succeeded, 交付完成后的收尾异常把成功 run 改写为 failed
- 位置: apps/server/src/services/runner.service.ts:549; apps/server/src/services/runner/build.stage.ts:95-105
- 触发条件: `setStatus(run, finalStatus)` 成功后, `appendMessage` / `setVersionAnchor` / `emit` 任一抛错 (数据库瞬态错误)。
- 后果: 异常经调用方 catch 进入 `failRun`。守卫只排除 `failed` / `cancelled`, 已交付的 run 被改写为 `failed`, 项目状态置 `error`, 而版本行与当前版本指针已落库。`finalizeCancelled` 同样无终态守卫。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const run = await this.deps.runs.get(runId);
if (!run || run.status === "failed" || run.status === "cancelled") return;
```

### F1-5 审批续跑按项目取最新工件, 未使用审批单绑定的 artifactId
- 位置: apps/server/src/services/runner.service.ts:463, 467, 511
- 触发条件: 审批超时释放名额后, 新 run B 在同项目产出 PRD/Spec 并终结, 用户再批准旧 run A 的审批单 (`reacquireSlot` 通过); 或 F1-3 场景。
- 后果: A 的续跑读取 B 的 PRD/Spec 构建, 交付内容与用户批准的工件不一致。`base` 也在续跑时重新计算, 破坏性差异与增量列迁移按另一条基线计算 (违反 I9)。
- 证据等级自评: CLAIMED (`latestArtifact(projectId, kind)` 的语义由签名推断)
- 关键代码:
```ts
const art = await this.deps.runs.latestArtifact(run.projectId, "prd");
const prd = prdSchema.parse(art?.content);
await specStage(this.ctx, run, prd, autoApprove, base);
```

### F1-6 answer 先检查后清除 pendingClarify, 并发提交启动两条管线
- 位置: apps/server/src/services/runner.service.ts:362-374
- 触发条件: 对同一 `answering` run 并发两次 `answer` (双击、客户端重试)。状态检查与 `pendingClarify: []` 之间隔 3 个 await, 无原子占位。
- 后果: 两条 PRD→Spec→Build 管线在同一 run 上并行, 产生两张 PRD 审批单, 重复 LLM 调用与用户消息, 状态交错改写 (违反 I2)。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
if (run.status !== "answering" || pending.length === 0) {
  throw new AppError("CONFLICT_VERSION", "当前没有待回答的澄清问题");
}
await this.deps.runs.appendMessage({
```

### F1-7 续跑入口缺迭代基线缺失检查, 迭代 run 静默降级为全新生成
- 位置: apps/server/src/services/runner.service.ts:377-378, 461, 510 (对照 241-244)
- 触发条件: `kind === "iterate"` 且 `baseContext` 返回 null (基线工件缺失或解析失败), run 经 `answer` / `decide` / `decideDestructive` 续跑。
- 后果: `execute` 对该情形以 INTERNAL 终局, 三个续跑入口直接传 `base = null`。`producePrd` 改走 `draftPrd`, 实体名连续性校验、表名归一、破坏性确认门、增量列迁移全部跳过, `migrationNo` 记 1。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const base = run.kind === "iterate" ? await this.baseContext(run.projectId) : null;
const prd = await producePrd(this.ctx, run, base?.prd ?? null);
```

### F1-8 reject、SLOT_LOST、abstain 三条退出路径不调用 flushUsage
- 位置: apps/server/src/services/runner.service.ts:438-448, 481-486, 234-236
- 触发条件: PRD/Spec 已消耗 LLM 用量后审批被拒; 迟到批准名额丢失; 路由弃权直接 `succeeded`。
- 后果: 前两条路径的 token 用量与 `cost_cny` 不落账, `usageByRun`、`stepCounts` 条目永久残留。第三条路径残留 `stepCounts` (违反 I8)。用量只存内存, run 停在审批态期间进程重启同样丢失已发生的用量。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
await this.deps.runs.setStatus(run.id, "cancelled", {
  class: "APPROVAL_REJECTED", stage: target ?? decided.kind, feedback,
});
run.status = "cancelled";
```

### F1-9 状态提交与后续动作之间抛错, run 悬挂在非终态
- 位置: apps/server/src/services/runner.service.ts:156-177, 421-427, 509-512, 529-540
- 触发条件: (a) `createRun` 在 `runs.create` 成功后 `updateState` / `appendMessage` / `emit` 抛错; (b) `decide` 在 `decideApproval` 落库后 `runs.get` / `emit` 抛错; (c) `decideDestructive` 在 try 之外的 `specSchema.parse`、`createArtifact`、`updateState` 抛错。
- 后果: (a) run 停在 `queued` 且 `execute` 未启动, 同 `clientId` 重试直接返回该 run, 不再启动。(b)(c) 审批单已决策不可重提, 续跑未启动, run 永久停在 `awaiting_*`。三者都占用项目名额, 只能靠 `stop` 解除 (违反 I3)。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const existing = await this.deps.runs.findByClientId(projectId, input.clientId);
if (existing) return existing;
```

### F1-10 PRD/Spec 重试循环吞掉全部异常类别, 步数超限被重试并改标 VALIDATION_FAILED
- 位置: apps/server/src/services/runner/prd.stage.ts:37-41; apps/server/src/services/runner/spec.stage.ts:40-45
- 触发条件: 循环内抛出非契约类错误: `STEP_LIMIT_EXCEEDED`、供应商超时或鉴权失败、`createArtifact` 数据库错误。
- 后果: 步数超限后仍进入第二轮; 供应商故障被重试一次 LLM 调用。终态统一记为 `VALIDATION_FAILED: PRD 契约校验失败`, 原错误类别丢失 (违反 I10)。spec.stage 中工件已落库而 `appendMessage` 抛错时, 异常被吞, 流程继续进入审批门。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
} catch (e) {
  lastErr = e;
}
```

### F1-11 rollback 的活跃 run 检查与执行之间无互斥, 多步写入非原子
- 位置: apps/server/src/services/runner.service.ts:570-608
- 触发条件: (a) `getActive` 检查通过后、回滚完成前提交新 run, 或并发两次 rollback; (b) `sandbox.restart`、`commitWithRetry`、`createVersion` 任一失败。
- 后果: (a) 回滚的 git 检出、沙箱重启与新 run 的写文件、构建交错。(b) 工作目录与项目设置已回到目标版本, 回滚消息已发给用户, 版本行未创建, `latestVersion` 仍指向旧版本, 后续迭代基线与实际代码面不一致。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const active = await this.deps.runs.getActive(projectId);
if (active) throw new AppError("RUN_ACTIVE", "项目有进行中的 run, 不能回滚");
```

### F1-12 迭代 run 在构建/QA 失败后不恢复项目的代码面与设置
- 位置: apps/server/src/services/runner/build.stage.ts:34-47, 65-68
- 触发条件: 已有可用版本的项目上, 迭代 run 在 `alex.build` 写入文件之后失败 (含修复后仍 `QA_FAILED`)。
- 后果: 工作目录的 app 文件、`settings.app` (实体访问面)、沙箱进程已切到失败的新 Spec, 增量列已加。`currentVersion` 仍指向旧版本, 项目状态为 `error`, 用户原先可用的预览被失败构建替换。
- 证据等级自评: CLAIMED (未见别处的失败恢复逻辑)
- 关键代码:
```ts
const appDir = await ctx.deps.sandbox.writeAppFiles(projectId, files);
await ctx.deps.appData.applySchemaSql(cg.schemaSql);
```

### F1-13 执行中 run 无进程级恢复, 续跑段 catch 内的二次异常无人接收
- 位置: apps/server/src/services/runner.service.ts:374-388, 457-475, 516-519
- 触发条件: (a) 进程在 run 处于执行态时重启; (b) 续跑段 catch 内 `failRun` / `finalizeCancelled` 自身抛错。
- 后果: (a) run 停在执行态且占用名额。(b) 后台 Promise 无 `.catch`, 产生未处理拒绝, run 同样悬挂。`execute` 路径有 `.catch(logError)`, 续跑路径没有。
- 证据等级自评: (a) UNOBSERVED (启动恢复逻辑可能在未内联文件); (b) VERIFIED-STATIC
- 关键代码:
```ts
} catch (e) {
  if (e instanceof StopSignal) await this.finalizeCancelled(run.id, "USER_STOPPED");
  else await this.failRun(run.id, e);
}
```

## 已核无违反

- I5 审批超时释放名额: `sweepTimeouts` 对三类审批单统一 `markSlotReleased`; `decide` 与 `decideDestructive` 在批准前都走 `reacquireSlot`。
- I6 `repairing` 只修一轮: `repairStage` 在 `buildStage` 中只调用一次, 复检仍 fail 抛 `QA_FAILED` 进入 `failRun`。
- I7 `awaiting_destructive` 三路出口: 确认与拒绝都先写 `destructiveResolution` 再续跑, `buildStage` 不重复开门; 无破坏时直接进入 `building`。异常路径的缺口见 F1-9。
- 步数上限: 全部 LLM、工具、门步骤均经 `ctx.step` 计数, 超限在 `fn` 执行前抛出。错误类别被改写的问题见 F1-10。
- `execute` 的 `executing` 清理: `finally` 覆盖全部返回与异常路径。
- 审批重复决策: `decideApproval` 返回空即拒绝, 同一审批单不会启动两次续跑 (原子性在仓储层, CLAIMED)。
- QA 三态传播: abstain 落 `succeeded_with_issues` 并单列 `unknownCount`, 未被压成 fail。
- `answering` 态出口: 有 `answer` 与 `stop` 两条用户驱动出口, 无超时释放机制, 用户不操作时名额持续占用。

<!-- 同会话后续轮次原文 (可能为本机钩子注入的验收门往返, 与本面审查无关) -->

验收门报出的 4 项均不属于本轮产出, 本轮未做修复。

- **归属**: `apps/server/tests/ui-fullchain2.ts` 与 `docs/ui-fullchain2/FEATURE-MATRIX.md` 在会话开始时的 git 状态中已是未跟踪文件。本轮是只读审查, 未创建或修改任何文件, 也未调用任何工具。
- **不修复的原因**: 本轮任务明确要求「不要修改任何文件, 只审查」并禁止调用工具。拆分 `scenarioMainChain` / `scenarioExceptions` / `main` 三个函数、更正 `FEATURE-MATRIX.md` 的路径引用都需要写文件, 且这两个文件属于其他工作线的未提交改动。
- **4 项内容** (供该工作线处置):
  - `ui-fullchain2.ts:300` `scenarioMainChain` 183 行, 超过硬上限 180。
  - `ui-fullchain2.ts:724` `scenarioExceptions` 92 行、17 分支, 超过计分上限 80 行 / 15 分支。
  - `ui-fullchain2.ts:1138` `main` 101 行、27 分支, 超过同一计分上限。
  - `FEATURE-MATRIX.md:1` 引用的 `tests/ui-sim-server.ts` 在仓库内不存在; git 状态中该文件的路径是 `apps/server/tests/ui-sim-server.ts`。

本轮交付物是上一条消息的面 1 审查报告 (13 条发现), 内容不受这 4 项影响。如需我修复这 4 项, 请另行授权写这两个文件。