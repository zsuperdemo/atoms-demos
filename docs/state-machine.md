# runs 状态机转移表与终态枚举 (P1)

真源: runs.status 16 态 (packages/shared RUN_STATUSES 与平台库 CHECK 约束同源)。
统一生命周期投影 (定案 4.3 LifecyclePhase 五相位) 在文末。

## 终态集合

succeeded / succeeded_with_issues / failed / cancelled 为终态 (RUN_TERMINAL_STATUSES)。
终态无出边; 任何非终态必须至少有一条可达终态的路径 (LESSONS-GUARD A1), 下表逐态给出。

## 转移表

| 状态 | 进入条件 | 出边 (触发 → 目标) | reject / 超时处置 |
|---|---|---|---|
| queued | POST /runs 创建 (进程内执行, 无队列 — G-07: jobs 表已删) | runner 直接进入 → routing | 用户取消 → cancelled |
| routing | runner 启动 | Mike 结论 create 且项目无版本 → planning_prd; 结论 iterate 且有版本 → planning_prd (P2 已落地: kind 由 createRun 按项目有无版本派生, 基线 PRD/Spec 取当前版本 run 的工件, Emma 走 draftIterationPrd 增量 — 实体名变更判契约失败, Bob 表名以基线归一, build 只补新增列不动既有数据); Mike abstain → answering | — |
| planning_prd | 路由完成 | Emma 产 PRD 且契约校验过 → awaiting_prd; 校验失败重试 1 次仍败 → failed (CONTRACT_INVALID; 降级阶梯 P2) | — |
| awaiting_prd | PRD 审批单已开 (deadline_at 已记) | approve → planning_spec; reject → cancelled (记 APPROVAL_REJECTED + feedback, 项目回可再次提交态, 见下注); 超时 → 保持本态 + slot_released=true (释放项目单活跃名额, G1) + approval.timeout 事件; 超时后迟到 approve → 复查名额: 无其他活跃 run 则继续 planning_spec, 有则该审批单作废并记事件 (防双活跃) | reject 有转移, 不死锁; 超时不终结 run, 只释放名额 |
| planning_spec | PRD 已批准 | Bob 产 Spec 且分段校验过 → awaiting_spec; 校验失败重试 1 次仍败 → failed (CONTRACT_INVALID 按段记账) | — |
| awaiting_spec | Spec 审批单已开 | approve → building; reject → cancelled (同 awaiting_prd 口径); 超时 → 保持本态 + slot_released=true + 事件 | 同上 |
| building | Spec 已批准 | codegen + Alex 文件全落盘 + 项目库迁移应用 + 沙箱启动成功 → verifying; 任一步失败 → failed (error 记原文, A4: 结果未知时不删工作目录, 留现场) | — |
| awaiting_destructive | 破坏性迁移待审批 (G-04 已实现, 2026-12-15) | buildStage 入口以 codegenDestructiveChanges 对基线纯函数检测 (删字段/改类型): 命中且未处置 → 开 destructive_migration 确认并驻留本态, 清单落 state.pendingDestructive 经 RunDTO 投影呈现; approve → 按新 Spec 继续 building; reject → stripDestructiveChanges 派生剔除破坏性增量的新 Spec 工件后继续 building (run 不终结); 自动确认模式自动批准并留痕。迁移语义: 物理列只加不删, 破坏性仅作用于应用面 | 确认面三路实证 (e2e-p2 场景 C) |
| verifying | 沙箱已启动 | QA 三探针取证 (smoke/contract/ui) → QaJudgePort 合成 (P2): 全 pass → delivering; 有 abstain 无 fail → delivering 且终态 succeeded_with_issues; 有 fail → repairing (修复回路, 见下行); 复检 (修复后第二轮 verifying) 仍 fail → failed (QA_FAILED, 证据落 qa_report 工件) | — |
| repairing | QA 合成 fail (G-03 已实现, 2026-12-15) | Alex 按首检问题清单重新生成页面文件并重启沙箱 → verifying 复检一次; 复检 pass/abstain → delivering; 复检仍 fail → failed (QA_FAILED) 且问题清单以 QA 消息呈现给用户。只修页面, 数据面不动; 修复轮次上限 1 (不无限循环) | 修复消息与复检结论全程留痕 (消息流 + 两份 qa_report 工件) |
| delivering | QA 合成非 fail | git 提交成版本 + versions 行落账 (锚点 = 交付消息) → succeeded / succeeded_with_issues (按 QA 合成); git 失败重试上限 3 次, 超限 → failed (定案 4.3) | 重试有上限, 不无限循环 |
| answering | Mike abstain 或 question 类 run | 产出澄清问题消息 → succeeded (以提问收口, 用户回答后另起新 run) | LLM 失败出口: FakeProvider 本批不失败; 真实供应商接入后失败 → failed (登记) |
| succeeded | 交付完成 | 终态 | — |
| succeeded_with_issues | 带非阻断问题交付 (P2 已启用: QA 合成 abstain 时产生, unknown 计数在版本卡与 qa_report 工件可查) | 终态 | — |
| failed | 任一阶段不可恢复失败 | 终态 (error jsonb 记 {class, message, stage}) | — |
| cancelled | 用户取消或审批 reject 收口 | 终态 | — |

注 (reject 语义): 定案 4.3 定 awaiting_prd/spec 的 reject「去向为回 planning 并记原因,
用户可再次提交」。本批落地形态: run 本身以 cancelled 终态收口 (保单活跃约束与终态枚举),
项目层回到可再次提交态 (无活跃 run, 用户修改需求后新建 run 即重新进入 planning_prd),
reject 原因与 feedback 记入 run.error 与消息流。该形态与定案的差异点在此登记,
P2 若引入同 run 内 revise 循环须先修订本表。

## 版本回滚与发布 (P2, 非 run 状态机, 项目级动作)

- 回滚 POST /projects/:id/versions/:no/rollback: 有活跃 run 时拒绝 (RUN_ACTIVE);
  只动代码面 (git checkout 目标提交的 app 路径 + 恢复该版本实体设置 + 沙箱重启),
  数据面不动; 落 source=restore 新版本行 (锚点 = 回滚系统消息), 当前版本指向新行,
  后续迭代以该行工件为基线。回滚到当前版本本身 → CONFLICT_VERSION。
- 发布 POST /projects/:id/publish: 安全扫描门先行 — 只有 critical 级发现阻断
  (E-07): 含 critical 且未 confirmAnyway → 409 blocked (security_scans 记
  blocked); 两路出路: 修掉问题重发 (复扫通过记 resolved) 或 confirmAnyway=true
  且带理由 anywayReason (fix-later / false-positive / urgent, 必选; 记
  publish_anyway, 被放行的发现入待复扫清单或误报 baseline, E-08);
  只有 high 及以下发现时不阻断, 随发布留痕 (记 warnings); 无发现记 clean。
  发布动作 = deployments 旧 live 置 superseded + 新行 live (one_live 唯一索引兜底)。
- 预览与发布地址 = 平台反代路径 /p/<项目id>-<访问键>/ (访问键由主密钥对项目
  id 做 HMAC 派生, 无状态可复算), 与平台同源; 沙箱的本机回环端口是平台内部
  事实, 不出 HTTP 边界 (QA 探针仍直连回环取证)。同一时刻只有当前版本在运行,
  地址恒定不随版本、端口、平台重启变化。

## 沙箱生命周期 (项目级, 非 run 状态机)

沙箱账本 (sandboxes 表) 的状态: ready (在线, 持有端口) / stopped / error。
不变量: 只有 ready 行计作端口占用; stopped/error 行留着的端口只是重启时的
优先复用线索, 别的项目分到同一端口时旧行让出登记。

| 触发 | 处置 |
|---|---|
| 构建 / 修复 / 回滚 | 构建链亲手启停 (building、verifying、repairing、delivering 期间反代与回收都不插手) |
| 预览或发布地址被访问, 沙箱不在线 | 反代就地唤醒 (项目须已有版本; 同一项目的并发访问合并为一次启动); 唤醒不成回 503 提示页 |
| 账本显示在线但端口连不上 (账本陈旧) | 反代唤醒后重发一次 — 连接被拒的请求从未到达应用, 写请求重发不会重复生效; 中途重置只重发读请求; 超时不重发 |
| 在线超过 SANDBOX_IDLE_STOP_MS (默认 15 分钟) 无访问 | 回收停掉让出进程与端口; 判定与停止在同一把项目锁内, 与并发启动不互相误伤; 下次访问再唤醒 |
| 平台进程启动 | 对账: 上一代登记的 ready 行全部改记 stopped (沙箱是平台子进程, 不跨平台重启存活) |
| 平台进程退出 (含被强杀) | 正常退出时主动清理全部沙箱子进程; 被强杀时沙箱运行时自检父进程已不在, 1 秒内自行退出 (POSIX 看 ppid 变化, Windows 探测原父进程) |

## 项目单活跃名额与审批解耦 (G1)

- 唯一索引 runs_one_active_per_project: 非终态且 slot_released=false 的行每项目至多一行。
- 审批超时只置 slot_released=true, 不改 run 状态; 名额释放后新 run 可创建,
  旧 run 的迟到审批按上表复查规则处置, 不出现双活跃。
- 名额占用检查在应用层与唯一索引双面执行 (索引为硬约束, 应用层给友好错误码 RUN_ACTIVE)。

## LifecyclePhase 投影

| runs.status | phase |
|---|---|
| queued | starting |
| routing / planning_prd / awaiting_prd / planning_spec / awaiting_spec / building / awaiting_destructive / verifying / repairing / delivering / answering | running |
| succeeded / succeeded_with_issues | stopped |
| failed | failed |
| cancelled | stopped |

## 逐状态类终态可达性证明 (A1)

- 正常类: queued→routing→planning_prd→awaiting_prd→planning_spec→awaiting_spec→building→verifying→delivering→succeeded, 每步有出边。
- 弃权类: routing→answering→succeeded。
- 拒绝类: awaiting_*→cancelled (终态), 项目可再次提交。
- 超时类: awaiting_* 保持 + 名额释放; 迟到决策或用户新 run 均可推进, 无死等。
- 失败类: planning_*/building/verifying/delivering 各有 →failed 边, delivering 重试有上限。
- 取消类: queued 及任一 awaiting/answering 可由用户停止 → cancelled (N06 stop 端点, 本批已落地; 执行中状态在下一阶段边界协作取消)。

## 澄清回合 (N01, 对齐附录增补)

- routing 决策为 route 且需求过短 (确定性规则: trim 后 <8 字) 时, 先进 answering 驻留: Mike 提 1 个澄清问题 (真实供应商后扩 0-3), run.state.pendingClarify 记问题, 时间线与消息流留痕。
- answering --(用户回答 / 跳过)--> planning_prd 续跑; 自动确认模式直接跳过澄清并留痕, 不驻留。
- 与弃权类的 answering 用途以 pendingClarify 是否存在区分: 弃权 = 无 pendingClarify 且直接收口 succeeded; 澄清 = 有 pendingClarify 等待 answer 端点。
- 澄清驻留期间 stop 端点可取消 → cancelled。

## 主动停止 (N06, 对齐附录增补)

- POST /projects/:id/runs/:runId/stop: 驻留态 (queued/awaiting_*/answering) 立即 → cancelled (error class USER_STOPPED); 执行中状态记 stopRequested, 在阶段边界 (routing 后 / PRD 后 / Spec 门后 / build 前) 检查并以 StopSignal 协作取消 → cancelled, 不进 failed。
- 终态 (succeeded/succeeded_with_issues/failed/cancelled) 调 stop 返回 409 CONFLICT_VERSION。
- cancelled 后项目单活跃名额释放, 可立即再建 run (E2E 已验)。

## 确认门纪律 (2026-12-15 全链路梳理 B18)

- 服务重启时的 run 处置（与 runner.recoverInterrupted 实现一致）：
  queued 的 run 重新拉起执行；停泊态（answering、awaiting_prd、
  awaiting_spec、破坏性变更确认）原样保留，用户回来仍可继续作答或
  决策；执行中的 run（routing、planning_prd、planning_spec、building、
  verifying、repairing、delivering）置 failed 并记 PROCESS_RESTARTED，
  提示重新提交 — 不做断点续跑（执行态的内存上下文已随进程丢失，
  半途重入会重复产出消息与工件）。版本只在 delivering 落地时产生，
  中断不留半个版本。
- 恢复值做类型校验：门后消费的 PRD/Spec 产物在每次使用前经 Zod
  schema 重新校验（runner 内 safeParse/parse），存量产物形状不符即
  按失败处置，不以未校验的存量 JSON 直接驱动状态转移；run.state
  的轻量字段（pendingClarify 等）读取时带缺省兜底。
- 门的判定面不因呈现合并而减：计划确认在界面上合并为一次确认
  （F-UI-01），服务端仍是 prd、spec 两道顺序门，各自独立落审批记录。

## SSE 事件流协议口径 (2026-12-15 全链路梳理 B22)

按现行实现成文（事实源：runs.routes.ts 的 SSE 处理与工作区客户端）：

- 订阅端点 GET /projects/:id/events?after=<seq>：先订阅进缓冲，再
  补发 after 之后的全部存量事件（按 500 条分页循环拉取直至尾页，
  无条数上限，A-01），随后按 seq 去重冲刷缓冲并转实时推送；每帧
  带 id: <seq>，客户端以最后收到的 seq 续传。
- 连接保活：服务端每 15 秒发送 heartbeat 帧；服务端不因 run 到达
  终态主动关流，连接随页面生命周期存续，终态以 run.status /
  run.completed 事件帧表达。
- 客户端重连：连接被彻底关闭（readyState=CLOSED）时以固定 3 秒
  间隔重连并按最后 seq 续传；页面卸载即停止重连。进行中的 run 另
  有定时刷新兜底，事件流中断不阻塞状态收敛。
- 停止语义：停止动作经 stop 端点提交并返回确认，不依赖断开事件
  连接表达；cancelled 终态帧照常经事件流推送。
