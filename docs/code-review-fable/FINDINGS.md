# Atoms-Demo 代码审查汇总 (fable-5.2 外部审查 + 本线逐条复核定性)

审查执行: 本 VM Claude CLI 2.1.316, 模型 claude-fable-5-2 (经 FastCode 中转;
CLI 默认网关 gw.codeapi.to 故障返回 SPA 页, 以 --settings 覆盖接入, 每面
meta.json 的 modelUsage 均为 claude-fable-5-2 留证)。审查分 7 批 (面 1 拆
1a/1b), 原文在同目录 raw-*.md, 未改写。

复核方法: 每条发现由本线回读被引代码原文逐项核对 (含仓储层、模板运行时、
shared schema 等审查未内联的消费面), 定性三类: 坐实 (静态证明或可复现) /
驳回 (给反证) / 存疑 (证据不足或需产品裁决)。只有坐实项进修复队列。

## 总数

| 口径 | 数量 |
|---|---|
| 原始发现 (7 份 raw 合计) | 89 |
| 跨面重复合并 | 4 (F1b-6≡F3-14, F1b-7≡F3-13, F4-4≡F6-5, F2-6 的 setStatus 项≡F1-1 同根) |
| 唯一项 | 85 |
| 坐实 | 76 |
| 驳回 | 3 (F1b-8, F1b-9, F5-14; 另 F5-5(a) 与 F3-11 的 cwd 子项为部分驳回, 已在条目内注明) |
| 存疑 | 6 (F1b-11, F2-3 的 listRows 子项, F2-6 的 updateState 子项, F2-12, F4-10(b), F6-12) |
| 已修复 | 见各条「修复」列 (收尾回填) |

与已关闭项的关系: 本轮发现均不在 GAP-INVENTORY / EG 治理的已关闭清单内;
F1b-9 与 qa.synth 既有检查同面 (schema min(1) 已钉), F3-16 与 EG 轮的
sandbox.log 账目相邻但未被处理。

## 面 1a 状态机与 runner 编排 (raw-01a, 13 条)

| 编号 | 结论 | 严重度 | 复核证据与修复 |
|---|---|---|---|
| F1-1 续跑段不登记 executing, stop 落 cancelled 后管线继续并改写终态 | 坐实 | 高 | runner.service.ts: executing 只在 execute() 维护 (L185-188); answer/decide/decideDestructive 的续跑为裸 void Promise; stop() L400 以 `parked \|\| !executing.has` 立即 finalizeCancelled; RunsRepo.setStatus 无终态守卫 (runs.repo.ts:132 无条件 UPDATE)。修复: 续跑统一经 launchContinuation 登记 + stop 先查 executing + setStatus 终态守卫 |
| F1-2 buildStage 全程无 checkStop, stop 在构建段不生效且 stopRequested 泄漏 | 坐实 | 高 | build.stage.ts 全文无 checkStop; 最后检查点在 spec.stage.ts:50; stopRequested 仅 finalizeCancelled 删除。修复: buildStage 段间加 checkStop; failRun 与交付成功路径清理 stopRequested |
| F1-3 decide 不校验 run 状态, 已终结 run 的遗留审批单可复活管线 | 坐实 | 高 | decide() 全程不读 run.status; finalizeCancelled 不关待决审批; decideApproval 只判审批单自身 decision is null (runs.repo.ts:266)。修复: decide 在 decideApproval 前查 run 终态即拒 |
| F1-4 failRun 不防 succeeded, 交付后收尾异常把成功改写为 failed | 坐实 | 中 | runner.service.ts failRun 守卫只排除 failed/cancelled; build.stage.ts 尾段 setStatus(final) 后 appendMessage/setVersionAnchor/emit 均可抛错。修复: failRun 守卫补齐全部终态 + repo 守卫双保险 |
| F1-5 审批续跑按项目取最新工件, 未用审批单绑定的 artifactId | 坐实 | 中 | decide/decideDestructive 用 latestArtifact(projectId, kind); approvals 行有 artifact_id (decideApproval returning 含该列)。触发前提: 名额释放后新 run 产出同类工件且旧 run 迟到批准成功。修复: 按 decided.artifactId 取工件 (新增 repo getArtifact), 缺失才回落 latest |
| F1-6 answer 先查后清 pendingClarify, 并发提交启动两条管线 | 坐实 | 中 | answer() 检查与 updateState 清除之间隔 appendMessage/emit 两个 await, 无占位。修复: 检查后同步登记 executing 作占位 (与 F1-1 同机制) |
| F1-7 续跑入口缺迭代基线缺失检查 | 坐实 | 中 | execute() L241-244 有 `iterate && !base → failRun`; answer/decide/decideDestructive 三入口直接传 base=null 继续。修复: 三入口同口径补检 |
| F1-8 reject / SLOT_LOST / abstain 三路不 flushUsage | 坐实 | 中低 | decide reject 分支、reacquireSlot lost()、execute abstain 分支均无 flushUsage; usageByRun/stepCounts 残留。修复: 三路补 flushUsage |
| F1-9 状态提交与后续动作间抛错使 run 悬挂非终态 | 坐实 | 中 | (a) createRun 在 runs.create 后 updateState/appendMessage/emit 抛错 → run 停 queued 且 execute 未启动, 同 clientId 重试返回该 run 不再启动; (b) decide 在 decideApproval 落库后抛错 → 审批已决、run 停 awaiting_*; (c) decideDestructive 的 parse/createArtifact/updateState 在 try 外。修复: 三处包 try/catch → failRun 收口后重抛 |
| F1-10 PRD/Spec 重试循环吞全部异常类别 | 坐实 | 中 | prd.stage.ts:37-41 与 spec.stage.ts:40-45 的 catch 不分类型; STEP_LIMIT_EXCEEDED (step() 抛出) 被重试且终态统一改标 VALIDATION_FAILED。修复: 只重试 ZodError 与 VALIDATION_FAILED, 其余原样上抛并保留原错误类别终局 |
| F1-11 rollback 活跃检查与执行无互斥, 多步写入非原子 | 坐实 | 中低 | rollback() getActive 后多步写无锁; 中途失败留下代码面已回滚但版本行未建的状态。修复: 项目级在进程锁 (与 createRun 共用) + 失败补偿 (检出回原版本并重启沙箱) |
| F1-12 迭代 run 构建/QA 失败后不恢复项目代码面与设置 | 坐实 | 中 | build.stage.ts 在 QA 前已 writeAppFiles + applySchemaSql + 更新 settings.app + 启动沙箱; QA_FAILED 抛出后无恢复, currentVersion 仍指旧版但预览跑失败代码。修复: iterate 形态写文件后失败时按基线版本 commit 检出 app + 恢复 settings.app + 重启沙箱 (增量列为加列, 按数据面不动口径不回退) |
| F1-13 执行中 run 无进程级恢复; 续跑 catch 内二次异常无人接收 | 坐实 | 中 | index.ts 启动只 startSweeper, 无非终态 run 回收; 续跑段 void Promise 的 catch 内 failRun/finalizeCancelled 再抛错即未处理拒绝。修复: 启动回收执行态 run (置 failed/PROCESS_RESTARTED, 停泊态与 answering 可续跑不回收) + launchContinuation 外层 .catch 记日志 |

## 面 1b 事件通道与 QA 合成 (raw-01b, 11 条)

| 编号 | 结论 | 严重度 | 复核证据与修复 |
|---|---|---|---|
| F1b-1 退订函数非幂等, 重复调用删掉同项目其他订阅者的集合 | 坐实 | 中 | bus.ts:32-35 退订闭包捕获旧 set, 二次调用时 `set.size===0` 成立误删 Map 中新 set。修复: 删除前校验 `subs.get(projectId) === set` + 幂等标记 |
| F1b-2 冒烟探针把连接失败/超时/解析失败全判 fail | 坐实 | 中高 | qa-probes.ts:39-41 catch 全量 fail; 同文件 contract (L85) 与 ui (L102) 对同类异常落 abstain, 口径不一致, 违反弃权纪律 (E17)。修复: 取证类异常 (fetch 抛错/JSON 解析) 落 abstain; 已收到 HTTP 响应与内容不符仍 fail |
| F1b-3 冒烟写入后失败路径丢失 rowId, 样本行不清理 | 坐实 | 中 | probeSmoke 的 fail() 固定 rowId:null; POST 成功后 list 抛错即漏删; probeContract 在 rowId 为 null 时提前返回不进 finally 清理。修复: rowId 提升到外层作用域, 失败路径回传 rowId 供契约探针清理 |
| F1b-4 应用名原串子串匹配, HTML 转义时合法页面被判 fail | 坐实 | 低 | qa-probes.ts:19 与 :104 均 `html.includes(spec.core.appName)`; 生成页对 & < > 等转义时不命中。修复: 同时接受 HTML 转义形 |
| F1b-5 探针全部 fetch 无超时 | 坐实 | 中 | qa-probes.ts 六处 fetch 无 AbortSignal; 与 F3-9 同类。修复: 统一 AbortSignal.timeout(10s) |
| F1b-6 回滚检出不删后增文件 | 合并 | — | 与 F3-14 同一缺陷, 在 F3-14 修复 |
| F1b-7 仓库判定命中父级仓库 | 合并 | — | 与 F3-13 同一缺陷, 在 F3-13 修复 |
| F1b-8 gitCommitAll 确定性失败被重试三次 | 驳回 | — | (a) 空仓无 HEAD 场景不可达: 交付路径必先 writeAppFiles 且 HEAD 在回滚路径恒存在; (b) status 输出超 1MB 需约万条未跟踪条目, 未跟踪目录在 porcelain 中折叠为一行。残余风险以 maxBuffer 扩容在 F3-15 修复中顺带处理 |
| F1b-9 空检查集合成为 pass | 驳回 | — | shared qaReportSchema 的 checks 为 min(1) (packages/shared/src/agents.ts:143), synthesizeQa([]) 在 parse 处抛错, 不返回 pass; qa.synth 套件已钉此行为 |
| F1b-10 总线吞订阅者异常无信号 | 坐实 | 低 | bus.ts:17-21 catch 为空。修复: catch 内 logError 记一条 (不反噬生产者口径不变) |
| F1b-11 KnownEvent 兜底成员使按 type 收窄失效 | 存疑 | 低 | 类型层成立, 但全仓无 KnownEvent 消费方 (grep 仅定义与 dist), 无运行时后果; 处置需 shared 类型重构, 本轮不动, 登记残余 |

## 面 2 数据面 (raw-02-data, 12 条)

| 编号 | 结论 | 严重度 | 复核证据与修复 |
|---|---|---|---|
| F2-1 updateRow 把未提交字段全部写成 NULL | 坐实 | 高 | appdata.repo.ts:239 先把全部字段名展开再 presentFields, `in` 判断恒真; 部分更新使可选列被写 NULL、必填列缺失抛 422。修复: updateRow 直接以调用方 data 走 presentFields (部分更新语义); insertRow 不变 |
| F2-2 publishVersion 两条语句无事务 | 坐实 | 中高 | appdata.repo.ts:153-163 两条独立 query; 中间失败留下无 live 部署, 并发撞 one_live 裸 23505。修复: 合并为单语句数据修改 CTE (单语句原子) |
| F2-3 listMessages 截断丢最新; listRows 同形 | 部分坐实 | 中 | listMessages (runs.repo.ts:186) asc+limit 200, 消息超 200 后最新对话不可见 — 坐实, 修复为取最新 N 条后按时间正序返回。listRows 为生成应用列表口径 (无分页参数), 改动影响生成应用呈现契约 — 存疑, 不在本轮改 |
| F2-4 项目创建幂等先查后写, create 不处理唯一冲突 | 坐实 | 中 | projects.repo.ts:25-48 无 23505 分支, 并发同 clientId 第二个 INSERT 裸抛 500。修复: create 捕获 23505 后回查 findByClientId 返回既有 (与 runs.create 同口径)。软删后同 clientId 再建被唯一索引永久拒绝一节: 仓内暂无写 deleted_at 的路径, 属潜在项, 随本次修复在 FINDINGS 登记不另改索引 |
| F2-5 countActiveRuns 的活跃口径与名额释放不一致 | 坐实 | 中低 | projects.repo.ts:75-83 未排除 slot_released 与软删项目; 与 getActive/唯一索引口径分叉, 审批超时即永久占用用户并发额度。修复: 补 `and not r.slot_released and p.deleted_at is null` |
| F2-6 setStatus 不保护终态; updateState 整体覆盖 | 合并/存疑 | — | setStatus 项与 F1-1 同根, 在 F1-1 修复 (repo 终态守卫)。updateState 读改写竞态: 调用方均传完整快照, 无逐键合并 API, 修复需调用面改造 — 存疑登记残余 |
| F2-7 版本号与工件号 max+1 分配并发撞主键 | 坐实 | 中低 | appdata.repo.ts createVersion 与 runs.repo.ts createArtifact 均为 max+1 单语句, 并发下后者裸 23505。修复: 两处对 23505 有界重试 3 次 |
| F2-8 迁移无互斥, 回滚失败掩盖原始错误 | 坐实 | 低 | migrate.ts:19-31 无 advisory lock; catch 中 rollback 在断连时二次抛错覆盖原错误。修复: 会话级 advisory lock 包裹全程; rollback 加 .catch 吞二次错误; release(true) 标坏连接 |
| F2-9 coerce 放行非法值致 500 或静默改值 | 坐实 | 中 | appdata.repo.ts:37-53: date 只验格式 (2024-13-45 过验后 PG 22008 → 500); integer 无 int4 范围 (22003 → 500) 且 Number(" ")/Number([]) 得 0; boolean 任意值静默 false; text 含 NUL 时 PG 拒收 → 500。修复: date 真日历校验; integer/decimal 拒非数值类型与空白串 + int4 范围; boolean 只认 true/false/"true"/"false"/1/0 其余 422; text 含 NUL 抛 422 |
| F2-10 events.append 在项目不存在时抛 TypeError | 坐实 | 低 | events.repo.ts:38-47 CTE 命中 0 行时 rows[0]! 为 undefined。当前调用方 projectId 均来自既有项目, 触发面仅伪造 ID; 修复: 空结果抛 AppError NOT_FOUND |
| F2-11 连接池未设任何时限 | 坐实 | 中低 | pool.ts:7 只有 max:10。修复: connectionTimeoutMillis 10s + statement_timeout 30s + query_timeout 30s |
| F2-12 sumCostToday 按 run 创建日归集成本 | 存疑 | 低 | 口径事实成立 (projects.repo.ts:85-91), 但预算按创建日还是发生日属产品口径, 需裁决; 本轮不动 |

## 面 3 沙箱与进程管理 (raw-03-sandbox, 16 条)

| 编号 | 结论 | 严重度 | 复核证据与修复 |
|---|---|---|---|
| F3-1 平台重启后池进程成孤儿, bound 进程账本 pid 无法核验归属 | 坐实 | 高 | warm 池不入账本; bound 池进程 cmdline 为 .pool/server.mjs, isOurProcess (sandbox.service.ts:40-47) 恒 false, stop 只写 stopped 不发信号; 驱动无 shutdown, index.ts 无信号处理。修复: isOurProcess 扩展认 .pool 运行时路径; 启动期对账扫描 /proc 杀本驱动遗留进程; index.ts 加 SIGTERM/SIGINT → driver.shutdown() |
| F3-2 stop 用陈旧账本 pid, 冷启 upsert 失败时活子进程失登记成孤儿 | 坐实 | 高 | start() 就绪后 upsert 在 try 外 (L309-311), 抛错时 child 留在 children 而账本为旧行; stop() pid 取 row.pid 优先, ownedInMemory 为 false 且对旧 pid 核验失败 → 不发信号且删内存登记。修复: upsert 失败即杀 child 并写 error 行; stop 同时处置内存 child (pid 与账本不一致时以内存登记为准) |
| F3-3 驱动无项目级互斥 | 坐实 | 高 | start/stop/restart 全程无锁; 并发 start 覆盖 children 登记, 并发 stop 双重 /__unbind 可解绑他人条目 (releaseToPool 的检查与解绑间无串行)。修复: 驱动内项目级 promise 链互斥包 start/stop/restart |
| F3-4 端口分配 TOCTOU 无进程内预留; waitHealthy 不验应答者身份 | 坐实 | 高 | allocatePort 只读账本 usedPorts, 不排除池端口与并发分配; waitHealthy 只看 /healthz 200。修复: 驱动内预留端口集 (allocate/findPoolPort 共用, 同步占位); 模板 /healthz 回带 projectId, waitHealthy 校验应答身份 (冷启=项目 id, 池预热=空) |
| F3-5 两处 spawn 无 error 监听, 平台无 uncaughtException 处理 | 坐实 | 高 | sandbox.service.ts:163 与 :286 spawn 后只挂 stdout/stderr; src 全仓无 uncaughtException。修复: 两处补 child.on("error") 记日志并走失败收口 (冷启以 spawn 失败竞速 waitHealthy) |
| F3-6 stop 仅凭 pid 相等发 SIGTERM, 未查 exitCode | 坐实 | 中 | stop() L355 在 alive() 判定前先 kill; ownedInMemory 只比 pid 数值, 子进程已退出且 pid 被复用时误杀无关进程 (违反 D3)。修复: kill 前查 child.exitCode/signalCode, 已退出跳过信号 |
| F3-7 冷启子进程无 exit 监听, 崩溃后账本停在 ready | 坐实 | 中 | 冷启 child 无 exit 监听; 池 exit 监听只清内存表不回写账本。修复: 两路 exit 监听均回写账本 status=error (pid 匹配时) |
| F3-8 usedPorts 不分 status 全量计占, 端口段 100 个终身顶格 | 坐实 | 中 | sandboxes.repo.ts usedPorts 为 `where port is not null`; settings.ts:214-215 默认段 19100-19199。修复: 只计 status='ready' 行 |
| F3-9 waitHealthy 的 fetch 无 AbortSignal; 未查 signalCode | 坐实 | 中 | sandbox.service.ts:315-325 fetch 无超时 (undici 头部超时约 300s), 50 轮上限不成立; 被信号杀死的 child exitCode 为 null 要等满轮次。修复: 每轮 AbortSignal.timeout(1s) + 查 signalCode |
| F3-10 writeAppFiles 对 f.path 无路径封闭校验 | 坐实 | 高 | sandbox.service.ts:92-94 path.join 直拼; `../` 可写 workdir/.git/hooks, 下一次 gitCommitAll 以平台环境执行钩子。projectId 同理无校验。修复: dest resolve 后必须在 appDir 内; projectId 限定 /^[A-Za-z0-9][A-Za-z0-9_-]*$/ (拒 .pool 与分隔符) |
| F3-11 池进程 cwd 与日志跨项目共享 | 部分坐实 | 低 | pool.log 混写坐实 (L162/176); cwd 串扰驳回: 模板运行时按 APP_DIR 绝对路径读文件 (template/app/server.mjs), 绑定时切换 APP_DIR, 数据经平台 API, 无相对路径写面。修复: 池日志按条目当前绑定项目分流 (bound 写项目 sandbox.log, warm 写 pool.log) |
| F3-12 checkout 的 /__unbind 返回值未检查; releaseClaim 与回池非原子 | 坐实 | 中 | checkoutFromPool 的 upsert 失败分支 (L247-255) 无条件标 warm, unbind 失败时条目仍绑旧项目; stop 中 releaseClaim 抛错无兜底。修复: unbind 失败改为杀条目出池; releaseClaim 失败记日志 (账本残余分叉登记存疑尾项: 需账本对账机制, 超出本轮) |
| F3-13 gitCommitAll 仓库探测命中上级仓库 | 坐实 | 低 | git.ts:47-52 rev-parse --git-dir 在父仓内成功即跳过 init; 默认 projectsDir=/tmp/atoms-projects 不触发, 配置进 git 仓时触发。修复: 比对 --show-toplevel 与 workdir, 不等即 init |
| F3-14 rollback 的 gitCheckoutPaths 不删后续版本新增文件 | 坐实 | 中高 | git.ts:21-23 checkout 只覆盖目标树已有路径; 残留文件被随后的 gitCommitAll 提交为 restore 版本内容。修复: 检出后按目标树文件集删除多余已跟踪文件 + git clean 未跟踪 |
| F3-15 git execFileP 无 timeout; 残留 index.lock 永不清理 | 坐实 | 中 | git.ts 全部 execFileP 无 timeout/maxBuffer; commitWithRetry 只覆盖瞬时锁竞争。修复: timeout 30s + maxBuffer 16MB; gitCommitAll 前清理 mtime 超 30s 的 index.lock |
| F3-16 sandbox.log 被提交进版本; status 与暂存区判据竞态 | 坐实 | 中 | sandbox.log 位于 workdir 内, 无 .gitignore, git add -A 全量纳入; gitCommitAll 以工作区 status 判据决定是否 commit, 与暂存区内容可不一致。修复: gitCommitAll 写 .gitignore 排除 sandbox.log; 判据改 git diff --cached --quiet |

## 面 4 API 契约与前后端一致 (raw-04-api-contract, 11 条)

| 编号 | 结论 | 严重度 | 复核证据与修复 |
|---|---|---|---|
| F4-1 审批决策先执行后验归属 | 坐实 | 高 | runs.routes.ts:90-93 先 runner.decide 后比对 approval.runId; decide 签名无 run/project 入参, 跨用户审批单可被操作。修复: 路由先 getApproval 比对 runId 再调 decide |
| F4-2 发布扫描对象是当前工作目录, 与被发布版本号无绑定 | 坐实 | 中高 | publish.service.ts:67-74 扫描 workdir/app 当前内容, 留痕却记被请求 versionNo。修复: 只允许发布最新版本 (versionNo 非最新即 CONFLICT), 扫描对象与 live 内容同为当前工作区, 绑定成立 |
| F4-3 扫描取证失败或截断时按无发现放行 | 坐实 | 高 | publish.service.ts:25-39 readdir 失败返回空、超 200 文件静默截断、读失败记空串, 全部落 clean。修复: 取证失败/超限/读失败一律抛错拒绝发布 (fail-closed); walk 跳过 .git 与 node_modules 不占名额 |
| F4-4 赋值类规则只看首个匹配 | 合并 | — | 与 F6-5 同一缺陷, 在 F6-5 修复 |
| F4-5 幂等键在前端每次调用重新生成 | 坐实 | 中 | api.ts:52/59 每次调用 crypto.randomUUID(); 重试与双击永不命中服务端 clientId 去重。修复: api.createProject/createRun 接受可选 clientId; 页面层按一次提交意图生成并在成功后清除 (与 F5-10 同批) |
| F4-6 answer/publish/rollback/internal 未在边界校验请求形状 | 坐实 | 中 | runs.routes.ts:103-104/112/122-125: JSON null 体使 body.skip/body.versionNo 抛 TypeError → 500; answer text 无类型/长度; publish versionNo 接受 1.5; rollback parseInt("2abc")=2 被执行; internal rowId Number() 得 NaN 直达 repo → PG 报错 500。修复: 四处补齐形状校验 (null 体归一、text string 且 ≤2000、versionNo 正整数、no 全串数字、rowId 正整数) |
| F4-7 框架 HTTPException 被统一翻译为 500 INTERNAL | 坐实 | 中 | app.ts:96-106 onError 只识别 AppError; zValidator 对非法 JSON 体抛 HTTPException(400)。修复: onError 增加 HTTPException 分支, 按其状态码返回 VALIDATION_FAILED 体 |
| F4-8 SSE 补发与订阅之间存在丢事件窗口 | 坐实 | 中 | runs.routes.ts:213-224 先 listAfter 逐条写, 后 subscribe; 窗口内事件两面皆失。修复: 先订阅缓冲, 再补发, 最后冲刷缓冲中 seq 更大者 |
| F4-9 上传大小上限在整包入内存后才校验 | 坐实 | 中低 | runs.routes.ts:151-158 parseBody 后才比 file.size; 另无扩展名文件名为 "png" 时 split pop 得 "png" 过白名单。修复: parseBody 前按 content-length 预检 (上限 + 64KB multipart 余量); 扩展名要求含点号 |
| F4-10 访客入口无会话时不做 Origin 校验; 访客配额可重置 | 部分坐实 | 低 | (a) app.ts:70 无会话直接放行, 与 L65-66 注释口径不符 — 坐实, 修复: 无会话时对 /api/auth/* 仍执行 Origin 校验 (有 Origin 头才比对)。(b) 清 Cookie 重置访客配额 — 产品为用户定案的无登录形态, 限流属独立产品决策, 存疑登记 |
| F4-11 前端错误体本地定义, 丢 requestId/details, 非 JSON 响应抛未分类异常 | 坐实 | 中低 | api.ts:13-15/38-40 本地 ApiErrorBody; res.json() 无保护; api.decide 无 feedback 参数 (服务端 approvalDecisionInput 支持)。修复: 复用 shared ErrorBody, ApiClientError 带 requestId/details, json 解析兜底, decide 补 feedback |

## 面 5 前端状态与呈现逻辑 (raw-05-frontend, 14 条)

| 编号 | 结论 | 严重度 | 复核证据与修复 |
|---|---|---|---|
| F5-1 兜底术语正则把两位数版本号拆坏 | 坐实 | 中 | humanize.ts:269-270 `/第 (\d+)(?![ 版])/` 对 "第 12 版" 回溯匹配 "1", 输出 "第 1 版2 版"; 专用句式替换不 return, 结果仍进兜底。修复: 正则加 (?!\d) 防回溯拆数 |
| F5-2 发布过一次后界面不再有发布入口 | 坐实 | 中高 | WorkspacePage.tsx:582-604 detail.publish 非空分支只显示 live 信息, 新版本无发布按钮。修复: 已发布且有更新版本时并列显示「发布新版」按钮 |
| F5-3 「仍然发布」不绑定被拦截的版本 | 坐实 | 中高 | WorkspacePage.tsx publish(true) 不带 versionNo (api.publish 支持 versionNo 传参但页面未传); 与 F4-2 服务端绑定同批修复: 确认时带 publishBlocked.versionNo, 版本已被新版取代时服务端拒绝并提示重新检查; publishBlocked 在版本变化后自动失效 |
| F5-4 每事件一次无序号 refresh, 响应乱序覆盖 | 坐实 | 中 | WorkspacePage.tsx:95-129 每条事件 void refresh(), refresh 内 3-4 请求且无序号/串行保护。修复: refresh 串行化 (在飞时合并为一次尾随重跑) |
| F5-5 SSE 重连乱序与无错误处理 | 部分坐实 | 低 | (a) 驳回: 服务端 SSE 路由优先读 Last-Event-ID 头 (runs.routes.ts:207), 浏览器重连自动携带, 不从 after=0 重放; (b) 坐实: 无 onerror, 连接 CLOSED (如 401) 后静默停更 — 修复: onerror 且 readyState=CLOSED 时给提示; (c) 坐实: step.progress 在 slice(-120) 前未折叠, 长步骤挤出早期事件 — 修复: 入列时同 stepKey 的 progress 就地替换 |
| F5-6 重进已完成项目计划卡为空; 审批超时 run 重进后无法继续确认 | 坐实 | 中高 | WorkspacePage.tsx refresh 只取 activeRun 或本会话 runIdRef 的 runDetail; detail 无最近 run 字段, getActive 又排除 slot_released 的停泊 run。修复: ProjectDetailDTO 增 lastRunId (服务端取项目最近一条 run), refresh 回落用之 |
| F5-7 发布检查的规则码/路径/代码片段直达版本页签 | 坐实 | 中 | WorkspacePage.tsx:608-611 原样渲染 f.file/f.rule/f.snippet; snippet 可含密钥明文 (与 F6-7 同根)。修复: snippet 在扫描源头脱敏 (F6-7); 本页改显规则人话名 + 脱敏片段, 不显文件路径 |
| F5-8 发起生成失败后仍清空已输入的要求 | 坐实 | 中 | WorkspacePage.tsx:176-183 startRun 内部吞错, submitRequirement 无条件清空。修复: startRun 返回成败, 成功才清空 |
| F5-9 错误提示不清除; 重开预览失败无反馈 | 坐实 | 中低 | refresh 成功路径不 setError(null); L571 restartSandbox 调用链无 catch。修复: refresh 成功清错误; 重启预览补 catch 并以 nonce 强制 iframe 重挂 |
| F5-10 一句话入口半成功后留下空项目, 重试产生重复 | 坐实 | 中 | ProjectListPage.tsx:49-55 createProject 成功 createRun 失败时项目不可见且重试再建; 与 F4-5 同批修复: clientId 按意图复用 + 已建项目 id 记忆复用 + 失败后刷新列表 |
| F5-11 me 的任何失败都会新建匿名会话 | 坐实 | 中 | main.tsx:25-31 catch 不分类型即 guest(); 瞬时 5xx/网络错误会覆盖原会话 Cookie (guest 签发新 Cookie), 原项目「消失」。修复: 仅 401 才走 guest, 其余进错误视图 |
| F5-12 空回答被提交为「跳过」 | 坐实 | 中低 | WorkspacePage.tsx answer(false) 时 answerText.trim() || null 得 null, api.answer 以 text===null 编码 skip:true。修复: 非 skip 且文本为空时前端拦下提示 |
| F5-13 失败或停止后阶段刻度全部显示未开始 | 坐实 | 中低 | humanize.ts stageIndex 对 failed/cancelled 返回 -1; WorkspacePage 刻度以 curStage 派生。修复: 刻度用事件流中见过的最大阶段 (run.status 历史) 兜底终态 run |
| F5-14 回滚后「最新」标记与回滚按钮指向错误版本 | 驳回 | — | detail.latestVersionNo 取 projects.current_version_no (runs.routes.ts detail), 交付与回滚均以新行号 setCurrentVersion, 当前指针恒等于最新行号, 前提不成立。字段名与语义的混淆仅为命名问题, 不立项 |

## 面 6 配置、安全与可观测 (raw-06-config-security, 12 条)

| 编号 | 结论 | 严重度 | 复核证据与修复 |
|---|---|---|---|
| F6-1 读响应体阶段超时/断连未翻译为 LLM_UPSTREAM | 坐实 | 中高 | fastcode.provider.ts:138 res.json() 在 fetch 的 try 外, AbortError 原样上抛; .catch(()=>null) 把超时伪装成形状错误。修复: 读体包 try/catch 统一翻译, 超时点名 |
| F6-2 流式路径不校验完成信号, 截断输出按成功返回; 流内错误分片被丢弃 | 坐实 | 中高 | fastcode.provider.ts:152-190 不记录 [DONE]/finish_reason, chunk.error 不识别; build 段半截 HTML 只需含 "<" 即过 L217。修复: 记录 finish_reason 与 [DONE], 两者皆无即判截断 LLM_UPSTREAM; error 分片即抛 |
| F6-3 流式异常路径不取消读流 | 坐实 | 中 | finally 只 clearTimeout。修复: finally 中 ctrl.abort() + reader.cancel() 兜底 |
| F6-4 上游响应体与底层异常消息原样拼入 AppError 消息 | 坐实 | 中低 | fastcode.provider.ts:130/134 把 e.message 与上游 body 前 200 字拼入 message, 该消息经 step.failed 落事件与运行记录 (runner.service.ts step 摘要 500 字) 可达前端详细记录。修复: 非 2xx 只记状态码不带 body; 网络错误只记错误类名 |
| F6-5 赋值类规则每文件只看首个命中 (≡F4-4) | 坐实 | 高 | scan.ts:35-37 exec 无 g 标志; 首个命中为占位值即整文件豁免, 后续真密钥漏检; PLACEHOLDER 对整段匹配做无边界子串判定, 真值含 fake/sample/xxx 子串同样豁免。修复: 遍历全部匹配逐个判定; 占位判定只作用于赋值的值部分且要求全值匹配占位形态 |
| F6-6 secret-assignment 对带引号键名/模板字符串/类型标注整类漏检 | 坐实 | 中 | scan.ts:26 正则要求关键词后紧跟 [:=] 与 ['"]; 补: 引号键名、反引号、TS 类型标注、token/private_key 关键词、Bearer 字面量、连接串内嵌口令六类形态 |
| F6-7 扫描 snippet 携带被检出的密钥原文 | 坐实 | 中高 | scan.ts:38 snippet 为匹配前 80 字即完整密钥; findings 经 recordSecurityScan 落库、PublishResultDTO 回前端。修复: snippet 脱敏 (保留首 4 字 + ***, 赋值类只留键名与掩码值) |
| F6-8 字符串类配置用 ?? 取默认值, 空串通过校验带病运行 | 坐实 | 中 | settings.ts:189/193/213/220/221/223 六处不处理空串; FASTCODE_BASE_URL 不校验协议。修复: 字符串配置统一 str() 助手 (空串视为未设); FASTCODE_BASE_URL 须为 http(s) URL |
| F6-9 COOKIE_SECURE 只认字面量 "1" | 坐实 | 中低 | settings.ts:188 `=== "1"`, true/yes/on 静默落不安全侧且无点名。修复: 布尔配置统一解析 (1/true/yes/on 与 0/false/no/off 两组, 其余取值进 problems 点名); __Host- 前缀与 cookieSecure 不一致时点名 |
| F6-10 LLM_MODEL_PRICES 非对象 JSON 得空单价表; 在用模型缺价无信号 | 坐实 | 中低 | settings.ts:44-54 对 []/123/true 的 Object.entries 为空不报错; 1e999 得 Infinity 过非负校验; costCnyFor 表外模型静默 0。修复: 非纯对象点名; 价格须有限数; 在用模型 (默认+角色) 缺价时启动期 logError 点名 (不退出, 避免误伤未配置价格的部署) |
| F6-11 CSRF 令牌两个真源, 主密钥变更后存量会话全部写请求失败 | 坐实 | 中 | auth.service.ts: 签发存 sha256(令牌) 于库 (:38), me() 以当前密钥重派生下发 (:91), verifyCsrf 比对库内旧哈希 (:77)。修复: verifyCsrf 改为以当前密钥对 sessionIdHash 重派生期望令牌后比对哈希, 库内 csrfHash 不再参与校验 (单点真源=派生) |
| F6-12 app-token 无过期、无版本、无单项目吊销 | 存疑 | 中 | 事实成立; 令牌只在回环内部 API 与沙箱子进程环境内流转, 吊销设计 (版本位/有效期) 涉及模板运行时与全部校验点改造, 属产品安全决策, 本轮登记不改 |

## 存疑与残余清单 (不进本轮修复)

1. F1b-11 KnownEvent 类型收窄 — 无消费方, 待 shared 类型整理时处理。
2. F2-3 listRows 截断口径 — 生成应用列表契约, 待产品定分页/上限口径。
3. F2-6 updateState 读改写竞态 — 需逐键合并 API 改造, 待 runner 状态写入面统一时处理。
4. F2-12 成本按创建日归集 — 待预算口径裁决。
5. F4-10(b) 访客配额重置 — 无登录产品形态的固有面, 待限流产品决策。
6. F6-12 app-token 吊销 — 待令牌版本位设计裁决。
7. F3-12 账本残余分叉 — releaseClaim 失败后的账本/池条目分叉需对账机制, 本轮只做日志与防扩散。
8. F2-4(b) 软删后 clientId 复用 — 仓内尚无软删写路径, 接通软删时须同批改唯一索引为部分索引。

## 修复执行记录 (收尾回填)

测试载体: 新增套件 `apps/server/tests/review.fable.ts` (H1–H9 共九节),
已注册进 `scripts/test-all.mjs` 的 SUITES (随 338965a 落地)。各节均按
先红后绿执行: 先写断言复现缺陷形态, 再修实现转绿; 下表记 commit 与
断言规模, 红态证据在各节落地时的运行输出中留痕 (本文件不复述全文)。

| commit | 覆盖编号 | 新增测试 | 结果 |
|---|---|---|---|
| 338965a fix(runner) | F1-1..F1-13 | H1 节 21 项 (先红 15) | 全绿; runner.gaps/qa.synth 回归绿 |
| 501bdff fix(sandbox) | F3-1..F3-16 | H3 节 13 项 | 全绿; sandbox.pool 回归绿 |
| 81a4706 fix(bus/probes) | F1b-1..F1b-5, F1b-10 | H2 节 5 项 | 全绿 |
| 45c4dc8 fix(data) | F2-1..F2-11 | H4 节 15 项 (真实 PG) | 全绿; integration 回归绿 |
| 9facfcd fix(scan/publish) | F4-2, F4-3, F4-4≡F6-5, F6-6, F6-7 | H5 节 10 项 | 全绿; scan.unit 回归绿 |
| 7e0e3be fix(provider) | F6-1..F6-4 | H6 节 5 项 (stub 上游) | 全绿; provider.contract 回归绿 |
| edaadf4 fix(settings/auth) | F6-8..F6-11, F4-10(a) | H7 节 9 项 | 全绿; settings.unit 回归绿 |
| 383b0e3 fix(http) | F4-1, F4-6, F4-7, F4-8, F4-9, F5-6 (服务端) | H8 节 8 项 (真实服务) | 全绿 |
| 2b48427 fix(web) | F5-1..F5-13, F4-5, F4-11 | H9 节 3 项 (纯函数) + web tsc | 全绿; 其余前端项以代码复核 + 既有 ui 套件回归为验收面 |

修复口径备忘 (与审查原文建议有出入处, 以实现为准):
- F2-2 publishVersion: 单语句 CTE 方案经 H4 实测会误撞
  deployments_one_live 部分唯一索引, 改专用连接显式事务。
- F2-9 可选数值字段空白串: 定案归一为 null (未填), 不拒绝整行。
- F4-6 校验失败的 HTTP 状态: 沿用既有错误目录 VALIDATION_FAILED=422,
  缺陷本体 (500/静默放行) 已消除, 不改目录口径。
- F6-11 落库 csrf_hash 降为签发留痕, 校验真源收敛到现派生比对。

未修复项: 驳回 3 项 (F1b-8, F1b-9, F5-14) 与存疑 6 项 (F1b-11,
F2-12, F2-6 updateState 子项, F4-10(b), F6-12, F2-4 软删复用子项)
按定性结论不进修复队列, 残余清单见上文存疑节。

全量回归 (收尾): 另有 1093f47 fix(fitness) 收口审查修复与架构门的
三处冲突 (R6 config 层依赖 / R8 日志单点 / TS6059 rootDir)。
`scripts/test-all.mjs` 终局实跑: 21 个门/套件全 PASS, 464 项检查,
TEST:ALL ALL GREEN (含 ui-fullchain 69 项与 review.fable 88 项)。
ui-fullchain2 未注册进 test-all (他线套件, 本线未动); 其关键点由
ui-fullchain 与 e2e 系列覆盖, 未单独复跑 — 该面标 UNOBSERVED。
