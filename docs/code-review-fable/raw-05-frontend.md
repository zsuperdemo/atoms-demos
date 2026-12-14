# 面 5 审查结果：前端状态与呈现逻辑

审查依据为提示内联的 5 个文件，未调用工具，未读取 `GAP-INVENTORY.md`、`LESSONS-GUARD.md`、CSS 与服务端代码。已关闭项按提示列举的清单排除；依赖服务端行为的条目标为 CLAIMED 或 UNOBSERVED。

## 不变量清单

- I1 普通视图不出现机器码、文件路径、规则码、原始 token 流。
- I2 无活跃 run 时，状态句、阶段刻度、计划卡、待确认项与服务端终态一致。
- I3 迭代、回滚、发布后，呈现与服务端一致，较早发出的响应不覆盖较新的状态。
- I4 事件列表按 seq 单调、不重复、不丢失，断线重连后仍成立。
- I5 人话转换不改变原文中的数值。
- I6 操作失败不丢失用户输入，不留下半成品数据，错误提示在恢复后消失。
- I7 发布确认与用户看到的检查结果指向同一版本。
- I8 会话身份不因瞬时故障被替换。
- I9 卸载或切换项目后，旧请求不写入新视图。

## 发现

### F5-1 兜底术语正则把两位数版本号拆坏
- 位置: apps/web/src/lib/humanize.ts:269-270
- 触发条件: 消息含版本号 ≥10。第 258-263 行的专用替换不 return，结果继续进入兜底。`第 12 版` 中 `\d+` 先匹配 `12`，断言失败后回溯为 `1`，后一字符 `2` 满足断言，匹配成立。
- 后果: 回滚与生成完成消息显示为「已经回到第 1 版2 版了」「（第 1 版2 版）」，版本号被改写。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
s = s.replaceAll("PRD", "产品计划").replaceAll("Spec", "搭建方案").replaceAll("QA", "检查")
  .replaceAll("abstain", "没查清").replaceAll("版本 ", "第 ").replace(/第 (\d+)(?![ 版])/g, "第 $1 版");
```

### F5-2 发布过一次后，界面不再有发布入口
- 位置: apps/web/src/pages/WorkspacePage.tsx:582-604
- 触发条件: `detail.publish` 非空后继续迭代出新版本。前提：服务端不在产生新版本时清空 `publish` 字段。
- 后果: 「发布应用」按钮只在 `detail.publish` 为空的分支渲染，新版本无法从界面发布，线上停留在旧版。
- 证据等级自评: VERIFIED-STATIC（分支结构）；前提为 CLAIMED
- 关键代码:
```
{detail?.publish ? (
  <div className="publish-live">
  ...
) : (
    <button type="button" ... onClick={() => void publish(false)}>发布应用</button>
```

### F5-3 「了解风险, 仍然发布」不绑定被拦截的版本
- 位置: apps/web/src/pages/WorkspacePage.tsx:242-247, 617
- 触发条件: 第 N 版被拦截后面板常驻（`publishBlocked` 只在下一次发布非 blocked 时清除），用户继续迭代出第 N+1 版，再点「仍然发布」。
- 后果: 请求只带 `confirmAnyway: true`，不带 `versionNo`，发布对象为当前最新版。用户确认的是第 N 版的发现项，被放行的是未展示检查结果的第 N+1 版。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
const result = await api.publish(project.id, { confirmAnyway });
if (result.status === "blocked") {
  setPublishBlocked({ versionNo: result.versionNo, findings: result.findings });
```

### F5-4 每个事件触发一次无序号的 refresh
- 位置: apps/web/src/pages/WorkspacePage.tsx:95-114, 129
- 触发条件: (a) 进入有历史事件的项目，连接以 `after=0` 重放，每条事件调用一次 `refresh()`，每次 3 至 4 个请求。(b) 多个 refresh 并发，响应乱序返回。
- 后果: (a) 历史 N 条事件产生约 3N 至 4N 个并发请求。(b) `setDetail`、`setRunDetail` 无请求序号校验，较早发出的响应后到会覆盖较新状态。终态下没有 2.5 秒轮询纠正，发布或回滚后可停留在旧的发布状态与版本列表。
- 证据等级自评: (a) VERIFIED-STATIC；(b) CLAIMED
- 关键代码:
```
lastSeq.current = Math.max(lastSeq.current, env.seq);
setEvents((prev) => (prev.some((p) => p.seq === env.seq) ? prev : [...prev, env].slice(-120)));
void refresh();
```

### F5-5 SSE 重连后事件乱序，连接失败无处理
- 位置: apps/web/src/pages/WorkspacePage.tsx:122-134
- 触发条件: (a) URL 中的 `after` 在建连时固定为 0，浏览器自动重连复用同一 URL；服务端若不按 `Last-Event-ID` 续传，会从头重放。去重只检查 120 条窗口，已被截出窗口的旧事件被追加到末尾。(b) 未注册 `onerror`，连接进入 CLOSED（如非 200 响应）后不重建。(c) `slice(-120)` 在进度折叠之前执行，单步进度事件超过 120 条时，更早的条目被挤出。
- 后果: (a) 时间线乱序；`replayedStatus` 取数组末尾的状态事件，可能取到旧状态，终态项目被显示为进行中。(b) 时间线与详细记录停止更新，界面无提示。(c) 长步骤期间时间线只剩一条进度。
- 证据等级自评: (a) CLAIMED；(b)(c) 代码缺失为 VERIFIED-STATIC，触发频率 UNOBSERVED
- 关键代码:
```
const es = new EventSource(`/api/projects/${project.id}/events?after=${lastSeq.current}`);
...
for (const t of EVENT_TYPES) es.addEventListener(t, onEvent);
return () => es.close();
```

### F5-6 X03 修复只覆盖状态句，重进已完成项目时计划卡仍为空态
- 位置: apps/web/src/pages/WorkspacePage.tsx:77, 105-110, 514-519
- 触发条件: 重新进入无活跃 run 的项目。`runIdRef` 为空且 `detail.activeRun` 为空，`getRun` 不被调用，`runDetail` 保持 null。
- 后果: 状态句为「做好了」，中栏同时显示「在左边说一句话, 这里会一步步告诉你做到哪了」，产品计划、搭建方案、带头人一行均缺失。属 X03 修复的遗留面。审批超时后服务端若把该 run 移出 `activeRun`（消息文案称「本 run 仍可继续审批」），重进页面时 `pendingApproval` 为空，无法继续确认（此项 CLAIMED）。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
const rid = d.activeRun?.id ?? runIdRef.current;
if (rid) {
  const rd = await api.getRun(project.id, rid);
```

### F5-7 发布检查的规则码、文件路径、代码片段直达版本页签
- 位置: apps/web/src/pages/WorkspacePage.tsx:608-611
- 触发条件: 发布被拦截。
- 后果: 普通视图直接显示 `file`、`rule`、`snippet` 原值，无人话映射。`snippet` 为命中的源码片段，可能含被检出的密钥明文。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
{publishBlocked.findings.map((f, i) => (
  <li key={i}>{f.file} · {f.rule} · {f.snippet}</li>
))}
```

### F5-8 发起生成失败后仍清空已输入的要求
- 位置: apps/web/src/pages/WorkspacePage.tsx:176-183
- 触发条件: `createRun` 报错（配额、并发、网络）。`startRun` 内部捕获异常，不向外抛。
- 后果: `submitRequirement` 无条件执行 `setRequirement("")` 与 `setChosenLead(null)`，用户输入的文本与带头人选择丢失。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
await startRun(requirement.trim(), chosenLead ?? undefined);
setRequirement("");
setChosenLead(null);
```

### F5-9 错误提示不清除；重开预览失败无反馈
- 位置: apps/web/src/pages/WorkspacePage.tsx:111-113, 185-223, 571
- 触发条件: (a) 轮询或事件触发的 `refresh` 失败一次。(b) `restartSandbox` 被拒绝。
- 后果: (a) `refresh` 成功路径不调用 `setError(null)`，`decide`、`answer`、`stop` 也不清除，「加载失败, 请刷新页面重试」在恢复后持续显示。(b) 调用链无 `catch`，产生未处理的 Promise 拒绝，界面无提示。重启成功但 `latestVersionNo` 与 URL 不变时，iframe 的 key 不变，预览不重新加载（此项 CLAIMED）。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
} catch (err) {
  setError(err instanceof ApiClientError ? err.message : "加载失败, 请刷新页面重试");
}
```

### F5-10 一句话入口半成功后留下空项目，重试产生重复
- 位置: apps/web/src/pages/ProjectListPage.tsx:49-55
- 触发条件: `createProject` 成功，`createRun` 失败。
- 后果: 空项目已创建，列表未重新加载，用户看不到它。重试时 `clientId` 重新生成，再建一个同名项目。另外第 58-71 行的 `create` 成功后不清除旧错误。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
const { project } = await api.createProject(projectName);
await api.createRun(project.id, requirement, false);
onOpen(project);
```

### F5-11 启动时 `me` 的任何失败都会新建匿名会话
- 位置: apps/web/src/main.tsx:25-31
- 触发条件: 已有会话的用户打开页面时 `/api/me` 发生瞬时 5xx、网络错误或返回非 JSON。`catch` 不区分 401 与其他错误。
- 后果: 直接调用 `guest()`。服务端若签发新的匿名身份，原会话 Cookie 被覆盖，用户原有项目全部不可见。
- 证据等级自评: 无条件 catch 为 VERIFIED-STATIC；身份被替换为 CLAIMED
- 关键代码:
```
try {
  me = await api.me();
} catch {
  const g = await api.guest();
```

### F5-12 空回答被提交为「跳过」
- 位置: apps/web/src/pages/WorkspacePage.tsx:202；apps/web/src/lib/api.ts:73-77
- 触发条件: 澄清框为空或只有空白时点「回答, 继续」。
- 后果: `answerText.trim() || null` 得 null，请求带 `skip: true`，流程按默认字段继续，无法撤回。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
await api.answer(project.id, activeRun.id, skip ? null : answerText.trim() || null);
```

### F5-13 失败或停止后阶段刻度全部显示未开始
- 位置: apps/web/src/lib/humanize.ts:43-46；apps/web/src/pages/WorkspacePage.tsx:306-307
- 触发条件: 状态为 `failed` 或 `cancelled`。两者不属于任何阶段，`stageIndex` 返回 -1。
- 后果: 已完成的阶段全部显示为未开始，与时间线中的完成条目矛盾。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```
const state = status === "succeeded" || status === "succeeded_with_issues" || i < curStage
  ? "done" : i === curStage ? "active" : "todo";
```

### F5-14 回滚后「最新」标记与「回到这一版」按钮可能指向错误版本
- 位置: apps/web/src/pages/WorkspacePage.tsx:627, 638
- 触发条件: 服务端回滚只移动当前版本指针、`latestVersionNo` 仍为最大版本号时。
- 后果: 当前生效的旧版仍显示「回到这一版」，最大版本号带「最新」标记且无按钮，无法回到该版。
- 证据等级自评: UNOBSERVED（取决于 `latestVersionNo` 的服务端语义）
- 关键代码:
```
const isLatest = detail.latestVersionNo === v.no;
...
{!isLatest && (<button ... onClick={() => void rollback(v.no)}>回到这一版</button>)}
```

## 已核无违反

- 流式进度：`step.progress` 只呈现 `chars` 字数，token 原文不进入普通视图。
- 原始事件码：`run.status`、`message.created` 与未登记的事件或步骤返回 null；`e.type` 只在详细记录页签输出。
- 状态码映射：`statusSentence` 覆盖 `STAGES` 全部状态及 `failed`、`cancelled`，未知值显示「正在进行」；预览与项目状态词均有默认分支。
- 角色映射：`Record<AgentRole>` 在类型层固定键集，`LEAD_SET` 派生自 shared。
- 终态状态句（X03）：`replayedStatus` 在事件有序且在窗口内时生效；例外见 F5-5、F5-6。
- 项目切换：工作区经列表页往返后卸载重建，`events`、`lastSeq`、`runIdRef` 不跨项目。
- 卸载清理：EventSource 与定时器均在清理函数中释放；遗留 Promise 的 setState 在 React 18 下无副作用。
- 页签切换：日志请求只依赖 `project.id` 与 `status`，旧响应内容与新响应同源。
- 时间线折叠（B4）：同一步只保留最新进度，历史「正在」条目转为完成，逻辑与注释一致。
- 长文本溢出：取决于未内联的 CSS，UNOBSERVED。

<!-- 同会话后续轮次原文 (可能为本机钩子注入的验收门往返, 与本面审查无关) -->

验收门报出的 3 处 `GROUNDING_UNGROUNDED_REF` 均不在本面产物内，本轮未修复。

- **报错位置**：`docs/code-review-fable/raw-01a-runner-core.md`、`raw-01b-events-qa.md`、`raw-02-data.md` 的第 1 行，三者都引用了仓库内不存在的路径 `tests/ui-sim-server.ts`。
- **归属**：这三个文件是面 1a、1b、2 的审查产物，会话开始时已在未跟踪目录 `docs/code-review-fable/` 下。本面（面 5）没有写入任何文件，审查结果只在上一条回复中输出，其中也没有引用 `tests/ui-sim-server.ts`。
- **未修复的原因**：本任务明确要求「不要修改任何文件」「禁止调用任何工具」；这三个文件属于其他面的写域，按共享工作树单写者纪律应由各自的写入方或归约方修改。
- **建议处置**：由归约方核对 `tests/ui-sim-server.ts` 的真实路径（可能已改名或位于其他目录），在这三个文件的第 1 行改为实际存在的路径或删除该引用，再重跑验收门。

面 5 的审查结论不变，见上一条回复的 F5-1 至 F5-14。