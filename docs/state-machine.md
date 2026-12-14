# runs 状态机转移表与终态枚举 (P1)

真源: runs.status 16 态 (packages/shared RUN_STATUSES 与平台库 CHECK 约束同源)。
统一生命周期投影 (定案 4.3 LifecyclePhase 五相位) 在文末。

## 终态集合

succeeded / succeeded_with_issues / failed / cancelled 为终态 (RUN_TERMINAL_STATUSES)。
终态无出边; 任何非终态必须至少有一条可达终态的路径 (LESSONS-GUARD A1), 下表逐态给出。

## 转移表

| 状态 | 进入条件 | 出边 (触发 → 目标) | reject / 超时处置 |
|---|---|---|---|
| queued | POST /runs 创建 (jobs 租约排队) | runner 领取 → routing | 用户取消 → cancelled |
| routing | runner 启动 | Mike 结论 create 且项目无版本 → planning_prd; 结论 iterate 且有版本 → planning_prd (迭代形态 P2 补齐, 本批同路); Mike abstain → answering | — |
| planning_prd | 路由完成 | Emma 产 PRD 且契约校验过 → awaiting_prd; 校验失败重试 1 次仍败 → failed (CONTRACT_INVALID; 降级阶梯 P2) | — |
| awaiting_prd | PRD 审批单已开 (deadline_at 已记) | approve → planning_spec; reject → cancelled (记 APPROVAL_REJECTED + feedback, 项目回可再次提交态, 见下注); 超时 → 保持本态 + slot_released=true (释放项目单活跃名额, G1) + approval.timeout 事件; 超时后迟到 approve → 复查名额: 无其他活跃 run 则继续 planning_spec, 有则该审批单作废并记事件 (防双活跃) | reject 有转移, 不死锁; 超时不终结 run, 只释放名额 |
| planning_spec | PRD 已批准 | Bob 产 Spec 且分段校验过 → awaiting_spec; 校验失败重试 1 次仍败 → failed (CONTRACT_INVALID 按段记账) | — |
| awaiting_spec | Spec 审批单已开 | approve → building; reject → cancelled (同 awaiting_prd 口径); 超时 → 保持本态 + slot_released=true + 事件 | 同上 |
| building | Spec 已批准 | codegen + Alex 文件全落盘 + 项目库迁移应用 + 沙箱启动成功 → verifying; 任一步失败 → failed (error 记原文, A4: 结果未知时不删工作目录, 留现场) | — |
| awaiting_destructive | 破坏性迁移待审批 | **本批不实现**: 简单核只有建表迁移, 无破坏性迁移; 状态保留在枚举内, 转移规则按定案登记: approve → building; reject → 回 Bob 改 Spec 且同指纹不得二次送审 (指纹封口); P2 随迭代 run 落地 | 登记留位 |
| verifying | 沙箱已启动 | 冒烟自检 (预览首页 200 + 写入一行 + 列表读回) 全过 → delivering; 不过 → failed (SMOKE_FAILED; 修复阶梯 P2 的 repairing) | — |
| repairing | QA/冒烟失败后的修复态 | **本批不实现** (P2): 登记规则: 总轮次 ≤5 + 硬预算, 超限 → failed | 登记留位 |
| delivering | 冒烟通过 | git 提交成版本 + versions 行落账 → succeeded; git 失败重试上限 3 次, 超限 → failed (定案 4.3) | 重试有上限, 不无限循环 |
| answering | Mike abstain 或 question 类 run | 产出澄清问题消息 → succeeded (以提问收口, 用户回答后另起新 run) | LLM 失败出口: FakeProvider 本批不失败; 真实供应商接入后失败 → failed (登记) |
| succeeded | 交付完成 | 终态 | — |
| succeeded_with_issues | 带非阻断问题交付 (本批冒烟全过才交付, 暂不产生; P2 QA 三态接入后启用) | 终态 | — |
| failed | 任一阶段不可恢复失败 | 终态 (error jsonb 记 {class, message, stage}) | — |
| cancelled | 用户取消或审批 reject 收口 | 终态 | — |

注 (reject 语义): 定案 4.3 定 awaiting_prd/spec 的 reject「去向为回 planning 并记原因,
用户可再次提交」。本批落地形态: run 本身以 cancelled 终态收口 (保单活跃约束与终态枚举),
项目层回到可再次提交态 (无活跃 run, 用户修改需求后新建 run 即重新进入 planning_prd),
reject 原因与 feedback 记入 run.error 与消息流。该形态与定案的差异点在此登记,
P2 若引入同 run 内 revise 循环须先修订本表。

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
