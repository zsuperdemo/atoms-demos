# Atoms-Demo 全代码盘点表 (anyone 梳理, 第一阶段只读盘点)

盘点时点: 2026-12-15 00:2x CST; 仓库 HEAD fca8223; 方法 = 真源文档回读
(STATUS/HIGHLIGHTS/SUBMISSION/LESSONS-GUARD/GOAL/state-machine) 后逐项回代码面
grep 复核, 不以文档自述结案。性质分类五类: 真实缺陷 / 未落地的半成品 /
用户已裁决不做 / 环境受限无法验 / 需用户拍板。成本量级: 小 (半天内) /
中 (1-2 天) / 大 (多日或依赖外部条件)。

## 主要矛盾判定

遗留缺口不在核心链主干 (生成-预览-持久化-版本-发布已全程实测), 集中在
三层, 按层归类:

1. **消费点层 (最集中, 用户可感知)**: 多处「写了没人消费 / 能力建了没人用」——
   生成应用编辑能力 (后端 PUT 齐备, 页面无入口)、成本记账链 (usage 记了、
   cost_cny 永不落、quota 算了前端不显示)。这是主要矛盾: 交付面声称与
   用户实际能用到的不一致, 优先修。
2. **状态机与契约留位层**: repairing / awaiting_destructive 两态与
   revise / fix / question / stopping 等枚举成员只登记不运转, 属设计留位
   未落地; 不影响当前主干, 但枚举面与真实行为不一致, 长期留置会误导
   后续开发与评审。
3. **环境与验收层**: Docker 形态、变异测试门、真实供应商在新界面下的
   表现, 均为「本机验不了或未执行」, 不是代码缺陷, 但在提交口径里必须
   与已验面分开陈述。

修复优先序 (按用户可感知影响): G-01 编辑不可达 > G-02 日期呈现 >
G-05/G-06 成本与 quota 链 > G-15 真实供应商新界面复验 > 其余留位与
文档面收尾。

## 盘点表

### G-01 生成应用「编辑」不可达 (后端有能力, 页面无入口, 文档声称已支持)

- 位置: apps/server/src/agents/fake.provider.ts:260 (editingId);
  apps/server/src/agents/fastcode.provider.ts:24-27 (PAGE_SYSTEM);
  apps/server/src/http/routes/runs.routes.ts internalRoutes PUT 段;
  apps/server/src/db/repositories/appdata.repo.ts (updateRow)
- 现象: 平台内部数据 API 有 PUT 更新 (updateRow 已实现且模板运行时
  server.mjs 按 method 透传), 但确定性生成页里 editingId 只声明未赋值、
  行操作只有「删除」按钮、表单提交恒为 POST 新增; FastCode 的 PAGE_SYSTEM
  提示词只要求 GET/POST/DELETE, 同样不生成编辑。SUBMISSION.md 称预览中
  可「新增、查看、编辑、删除」, 与页面实际行为不符。
- 证据: grep editingId 全仓仅 fake.provider.ts:260 一处声明; tests/ 内
  grep 'PUT' 与 updateRow 零命中 (编辑路径零测试覆盖)。
- 分类: 真实缺陷
- 处置: 生成页模板补编辑入口 (行内编辑按钮 -> 回填表单 -> PUT 提交),
  PAGE_SYSTEM 同步加 PUT 要求; codegen 快照更新; E2E 补 PUT 一例。
  FastCode 真实模式下编辑是否出现取决于模型产出, 修复后仍须实测一例。
- 成本: 小
- 修复状态 (2026-12-15): 已关闭 — 由 UI 全链路测试线修复 (commit
  c605dde, A04 编辑不可达), 本缺口修复轮不重做; PUT 路径另有
  G-17 (c) 在 runner.gaps 的 API 层实证。

### G-02 生成应用日期值以 ISO 原始串呈现

- 位置: apps/server/src/agents/fake.provider.ts load() 渲染段
  (td.textContent = String(v)); 界面重做轮 docs/ui-check/09-long-app-values.png
- 现象: date 字段值经 PG 回读后在表格单元格内以原始串呈现并换行,
  未做日期格式化。界面重做轮已登记为「运行时数据格式, 不在呈现层范围」,
  本盘点按代码面复核确认根因在生成页渲染层无格式化分支 (布尔有徽记
  分支, 日期无)。
- 证据: fake.provider.ts 渲染循环只有 boolean 分支, 其余一律 String(v);
  ui-check 09 截图实证。
- 分类: 真实缺陷
- 处置: 渲染层按字段类型格式化日期 (FIELDS 需带类型信息, 当前页面只
  传字段名列表, 需同步扩展); 快照与长值用例复验。
- 成本: 小
- 修复状态 (2026-12-15): 已修复 — FIELDS 改带 {name,type}; 表格 date 值经
  formatDate 渲染「YYYY年M月D日」, 编辑回填经 datePart 转 YYYY-MM-DD;
  FastCode PAGE_SYSTEM 与 template/DESIGN.md 同步同规; 新增
  tests/page.render.ts 10 项钉住 (函数原文抽出执行验算)。

### G-03 repairing 修复回路未实现

- 位置: packages/shared/src/types.ts:12 (RUN_STATUSES);
  apps/server/migrations/0001_init.sql:58-61 (status CHECK);
  docs/state-machine.md repairing 行
- 现象: 状态在枚举、DB 约束、前端 humanize 文案 (「发现小问题, 正在修」)
  三面都在, 但 runner 无任何转移写入该状态: QA fail 直接 -> failed 终局。
  STATUS.md 登记口径为「待真实失败样本出现后再立项」。
- 证据: grep repairing 于 apps/server/src 仅 runs.repo.ts 超时清扫的
  驻留态名单与 shared 定义, 无 setStatus/transition 写入点。
- 分类: 未落地的半成品 (已登记留位)
- 处置: 两选一 —— 按状态机登记规则实现 (总轮次 <=5 + 硬预算, 超限
  -> failed), 或从枚举/CHECK/humanize 三面同步摘除留位, 避免枚举面
  与行为不一致。前者须先有真实失败样本设计夹具。
- 成本: 中 (实现) / 小 (摘除)
- 修复状态 (2026-12-15): 已实现 — runner.repairStage: QA fail → repairing,
  Alex 按问题清单重生成页面 + 重启沙箱 → 复检一次; 复检仍 fail 才
  QA_FAILED 终局并把问题清单以消息呈现。修复轮次上限 1 (比登记规则
  更严: 单次修复 + 单次复检, 无多轮循环面)。tests/runner.gaps.ts 两条
  路径实证 (修复成功 succeeded / 修复仍失败 failed + 问题清单消息)。
  state-machine.md repairing 行已同步改写为已实现。

### G-04 awaiting_destructive 未实现, destructive_migration 审批类型从未发出

- 位置: packages/shared/src/events.ts:41 (ApprovalRequiredData.kind);
  apps/server/src/services/runner.service.ts (审批生成处只有 prd/spec);
  docs/state-machine.md awaiting_destructive 行
- 现象: 迭代 run 只做加列 (codegenAddedColumnsSql), 无破坏性迁移
  (删列/改类型) 的产生面, 故该状态与审批类型永不触发; runs.repo.ts:282
  超时清扫名单包含它, 属无害空转。前端 humanize 有对应文案
  (「有一处改动需要你确认」) 但永不出现。
- 证据: grep destructive_migration 于 apps/server/src 与 apps/web/src
  零命中 (仅 shared 类型定义)。
- 分类: 未落地的半成品 (已登记留位)
- 处置: 与 G-03 同批裁决: 若迭代后续要支持删列/改名, 先立破坏性
  变更检测再接该状态; 否则同步摘除三面留位。
- 成本: 中 (实现) / 小 (摘除)
- 修复状态 (2026-12-15): 已实现 — 迁移语义定案: 物理列只加不删,
  破坏性仅作用于应用面 (与确认面人话「之前填的内容会看不到」一致)。
  codegenDestructiveChanges 纯函数检测 (删字段/改类型) + buildStage
  入口门 + destructive_migration 审批三路 (确认继续 / 拒绝经
  stripDestructiveChanges 剔除增量继续 / 自动确认留痕); 待确认清单
  经 RunDTO.destructiveChanges 投影, 前端确认面人话呈现。
  e2e-p2 场景 C 三路实证全绿。state-machine.md 已同步改写。

### G-05 成本记账链断裂: cost_cny 永不写入, usedCny 恒为 0

- 位置: apps/server/migrations/0001_init.sql:65 (runs.cost_cny);
  apps/server/src/services/runner.service.ts:284-301 (usage 记账);
  apps/server/src/db/repositories/projects.repo.ts:85-92 (sumCostToday)
- 现象: token 用量记入 run.state.usage (内存聚合后 updateState 落盘),
  但无任何代码把 usage 折算并写入 runs.cost_cny; sumCostToday 对
  cost_cny 求和恒得 0, MeDTO.quota.usedCny 因此恒为 0。22:31 令的
  口径是「只记账不拦截」, 当前连记账金额面都是恒零。
- 证据: grep cost_cny/costCny 于 apps/server/src 仅 projects.repo.ts
  一处读取, 写入点零。
- 分类: 真实缺陷 (只写不消费的镜像: 只读恒零)
- 处置: 在 usage 落盘同点按模型单价表 (配置面, 禁硬编码) 折算
  cost_cny 并写入; 或明确废弃金额面、只保留 token 记账并同步删
  cost_cny 与 usedCny。前者与「记账」口径一致, 建议前者。
- 成本: 小-中
- 修复状态 (2026-12-15): 已修复 — Settings.llm.prices 单价表 (默认两模型,
  env LLM_MODEL_PRICES JSON 整体覆盖, costCnyFor 单点折算); flushUsage
  同点写 state.usage.costCny 明细 + RunsRepo.addCostCny 累加汇总列;
  tests/runner.gaps.ts 记账场景钉住: cost_cny=0.42 非零、calls=3、
  sumCostToday 非零。

### G-06 MeDTO.quota 无前端消费点

- 位置: apps/server/src/services/auth.service.ts:116-128 (me 组装 quota);
  packages/shared/src/types.ts:40-44 (MeDTO)
- 现象: 服务端每次 /me 都计算 dailyBudgetCny/usedCny/activeRuns,
  前端全仓无任何 quota 引用 (无登录口径下界面也不显示用户面)。
  与 G-05 同链: 即使修好 cost_cny, 该数据仍无呈现面。
- 证据: grep quota 于 apps/web/src 零命中。
- 分类: 未落地的半成品 (只写不消费)
- 处置: 与 G-05 同批裁决: 要么在界面合适处呈现 (如项目列表页角落
  用量提示), 要么从 MeDTO 与 me() 中摘除 quota 计算。
- 成本: 小
- 修复状态 (2026-12-15): 已修复 — 项目列表页页眉消费 quota: 进页刷新
  me 后呈现「今天的使用量约 ¥X.XX」与进行中生成数 (人话文案, 无技术词)。

### G-07 jobs 表为死模式, 且状态机文档表述与代码不符

- 位置: apps/server/migrations/0001_init.sql:197-212 (jobs 表与三索引);
  docs/state-machine.md queued 行 (「jobs 租约排队」)
- 现象: jobs 表从未被任何代码读写 (grep jobs 于 apps/server/src
  零命中), runner 实际为进程内执行; 文档却表述为租约排队, 后续
  读者会按不存在的队列机制理解系统。
- 证据: 同上 grep; runner.service.ts 内无 jobs/lease 引用
  (lease 仅 events.repo.ts 的 client.release 误命中)。
- 分类: 未落地的半成品 (死模式 + 文档失真)
- 处置: 二选一 —— 删表迁移 + 修订状态机文档表述为进程内执行;
  或把 runner 改走 jobs 队列 (多实例部署才有必要, 当前形态不建议)。
- 成本: 小 (删表改文档) / 中 (接队列)
- 修复状态 (2026-12-15): 已摘除 — 迁移 0005_cleanup.sql 删除 jobs 表;
  state-machine.md queued 行改写为「进程内执行, 无队列」与代码实情一致。


### G-08 Result<T> / ok / err 契约定义零消费

- 位置: packages/shared/src/errors.ts:41-44
- 现象: 定案要求的 Result 类型与 ok/err 构造器已定义, 全仓零调用;
  服务层实际以 throw AppError 贯穿, HTTP 层统一翻译。属定义了
  没人用的契约面, 与 B2「无消费点不立规」相悖。
- 证据: grep 'Result<' 与 'ok('/'err(' 于 apps/packages (排除 dist)
  仅定义处命中。
- 分类: 未落地的半成品 (冗余契约)
- 处置: 摘除 Result/ok/err, 或在端口层 (agents/ports) 真实接线
  二选一; 当前 throw 形态已自洽, 建议摘除并在定案文档登记差异。
- 成本: 小
- 修复状态 (2026-12-15): 已摘除 — Result/ok/err 从 shared errors.ts
  删除, 文件头注释改写为现行 throw AppError 口径; 全仓 typecheck 通过。


### G-09 LifecyclePhase 的 stopping 成员永不产生

- 位置: packages/shared/src/types.ts:6;
  apps/server/src/services/runner.service.ts:61-76 (phaseOf)
- 现象: 五相位含 stopping, 但 phaseOf 对任何 status 都不返回它
  (stop 走协作取消直接落 cancelled/stopped), state-machine.md
  投影表同样无 stopping 行。枚举面比实际行为多一态。
- 证据: grep stopping 全仓仅 types.ts 定义一处。
- 分类: 未落地的半成品 (冗余枚举)
- 处置: 从 LifecyclePhase 摘除 stopping, 或在 stopRequested 置位时
  投影 stopping 并补前端呈现; 当前 stop 为阶段边界协作取消、
  无独立驻留期, 建议摘除。
- 成本: 小
- 修复状态 (2026-12-15): 已摘除 — LifecyclePhase 删除 stopping 成员
  并在类型注释登记理由 (stop 为阶段边界协作取消, 无独立驻留期)。


### G-10 runs.kind 的 fix / question 两值从未写入

- 位置: apps/server/migrations/0001_init.sql:57 (kind CHECK);
  apps/server/src/services/runner.service.ts:138 (kind 派生)
- 现象: CHECK 允许 create/iterate/fix/question 四值, 代码只写
  create 与 iterate (按项目有无版本派生); 澄清回合复用普通 run
  (state.pendingClarify 区分), 不写 question; 无修复回路故无 fix。
- 证据: grep '"fix"'/'"question"' 作为 kind 写入点零命中。
- 分类: 未落地的半成品 (冗余枚举, 与 G-03 联动)
- 处置: 随 G-03 裁决联动: 实现 repairing 则 fix 落地; question
  若不打算独立成 kind, 从 CHECK 摘除并在文档注明澄清复用口径。
- 成本: 小
- 修复状态 (2026-12-15): 已摘除 — G-03 落地形态为 run 内 repairing
  状态而非独立 fix run; question 澄清复用普通 run 为现行口径。
  迁移 0005 将 kind CHECK 收窄为 create/iterate, RunDTO.kind 类型同步。


### G-11 审批 decision 的 revise 值在契约面存在, API 面不存在

- 位置: packages/shared/src/types.ts:75 (ApprovalDTO.decision);
  packages/shared/src/events.ts:50 (ApprovalDecidedData.decision);
  packages/shared/src/api.ts:41 (approvalDecisionInput 只 approve/reject);
  apps/server/src/services/runner.service.ts:485 (decide 签名)
- 现象: DTO 与事件数据类型含 revise, 但输入 schema 与 decide()
  只收 approve/reject, revise 永不产生。定案原文要求 reject 回
  planning 的 revise 语义, v4 改为 reject -> cancelled + 项目层
  重提, 差异已在 state-machine.md 登记; 但契约面残留 revise 未清。
- 证据: grep revise 全仓仅 types.ts:75 与 events.ts:50 两处定义。
- 分类: 未落地的半成品 (已登记差异的残留枚举)
- 处置: 从两处类型摘除 revise (与现行行为对齐), 或实现同 run 内
  revise 循环 (须先修订状态机表)。建议摘除。
- 成本: 小 (摘除) / 中 (实现)
- 修复状态 (2026-12-15): 已摘除 — ApprovalDTO.decision 与
  ApprovalDecidedData.decision 删除 revise, 与输入 schema 及 decide()
  的 approve/reject 两值对齐。


### G-12 沙箱资源限额 cpuCores / memoryMb 只登记不消费

- 位置: apps/server/src/config/settings.ts sandbox 段 (SANDBOX_CPU_CORES /
  SANDBOX_MEMORY_MB)
- 现象: 两值经 Settings 解析校验齐备, 但全仓零消费点 (子进程形态
  不做资源限制)。STATUS.md 已登记「子进程形态不强制, Docker 形态
  按登记值执行」, 属已知形态差异, 非静默缺口。
- 证据: grep '.cpuCores'/'.memoryMb' 于 settings.ts 外零命中。
- 分类: 未落地的半成品 (形态登记, 随 G-13 联动)
- 处置: 随 Docker 形态落地时在容器参数消费; 若 Docker 形态裁决
  不做, 两值应从 Settings 摘除以免误导。
- 成本: 随 G-13
- 修复状态 (2026-12-15): 已摘除 — Docker 形态不实跑 (G-13 仅静态
  校验), cpuCores/memoryMb 从 Settings 与 .env.example 删除,
  STATUS.md 限额登记同步改写。


### G-13 Docker 沙箱形态与 compose 本机未实跑

- 位置: apps/server/Dockerfile; apps/web/Dockerfile; docker-compose.yml;
  docs/STATUS.md 形态差异登记
- 现象: compose 与两份 Dockerfile 齐备且 PUBLIC_ORIGIN 默认值已按
  终检结论补齐, 但开发机无 Docker, 从未实跑; 相应地预览地址为
  本机 127.0.0.1 直连、发布面地址即 preview_url、生成应用经平台
  内部 API 访问数据 (Docker 形态应为应用直连项目库), 三处形态
  差异均已登记未消除。
- 证据: STATUS.md 与 SUBMISSION.md 未做项登记; 本机 docker 命令
  不存在 (既往轮次实测, 本轮未复测, 标 UNOBSERVED 的部分为
  compose 实际启动结果)。
- 分类: 环境受限无法验
- 处置: 在有 Docker 的机器上跑 compose 金路一遍 (建项目 -> 生成
  -> 预览交互 -> 发布), 结果回写 STATUS; 与部署决策 (G-16) 可
  合并执行。
- 成本: 中 (依赖机器条件)
- 静态校验 (2026-12-15, 本机 docker 命令不存在, 实跑保持
  UNOBSERVED): docker-compose.yml 经 YAML 解析通过 — 服务
  db/server/web 三件齐备, server depends_on db (service_healthy),
  web depends_on server, 卷 pgdata 声明; 端口 8080/4173 与两份
  Dockerfile 的 EXPOSE 一致; server 环境键 (DATABASE_URL /
  MASTER_KEY / PORT / HOST / COOKIE_SECURE / PUBLIC_ORIGIN) 均在
  Settings 键集内, MASTER_KEY 以 ${...:?} 强制要求; 两份
  Dockerfile 引用的 build 脚本 (shared/server/web) 均存在,
  pnpm-lock.yaml 在位可支撑 --frozen-lockfile; server CMD 的
  migrate.js CLI 入口存在。静态面无不一致; compose 实际启动
  结果仍 UNOBSERVED, 待有 Docker 的机器或部署点选后实跑。

### G-14 .env.example 缺 13 个可选配置键说明

- 位置: .env.example; apps/server/src/config/settings.ts (loadSettings)
- 现象: settings 解析的 APPROVAL_TIMEOUT_MS / APPROVAL_SWEEP_MS /
  AUTO_APPROVE / PIPELINE_MAX_STEPS_PER_RUN / PROJECTS_DIR /
  RUN_BUDGET_CNY / SANDBOX_CPU_CORES / SANDBOX_MEMORY_MB /
  SANDBOX_PORT_START / SANDBOX_PORT_END / SESSION_COOKIE_NAME /
  UPLOAD_MAX_FILE_BYTES 未在 .env.example 出现 (FASTCODE_API_KEY
  以注释行存在)。全部有默认值, 不构成启动失败; 但 B5 配置五件套
  的「可观测」面不全, 使用者无从知道这些键存在 (含防死循环的
  步数上限与审批超时两个关键值)。
- 证据: .env.example 键集与 settings.ts 字面量键集 comm 对照,
  差集 12 个全默认键 + 1 个注释键 (见上)。
- 分类: 真实缺陷 (文档面, 低)
- 处置: .env.example 按分组补齐注释键与默认值说明。
- 成本: 小
- 修复状态 (2026-12-15): 已修复 — .env.example 按 server/pipeline/sandbox/
  upload 分组补齐全部缺失键 (名称/默认值/用途一行), 与 settings.ts 键集
  脚本对照差集为零。

### G-15 FastCode 真实供应商在新界面下未复验

- 位置: apps/server/tests/e2e.fastcode.ts; docs/ui-check/ (界面重做轮终检)
- 现象: 真实 E2E 2 例最后一次实跑在界面重做之前 (P2 期); 界面重做
  轮终检使用本地 Fake 供应商, 交接包已如实标 FastCode 真实模式
  界面表现 UNOBSERVED。呈现层改动理论上不影响供应商链, 但
  PAGE_SYSTEM 与模板规范在界面轮有改动 (标题带/卡片/斑马纹),
  真实模型产出是否跟随新规范未验。
- 证据: 界面重做交接包未决清单; STATUS.md P2 节真实 E2E 记录
  时间早于界面轮。
- 分类: 环境受限无法验 (本轮只读, 未发起付费调用)
- 处置: 跑 e2e.fastcode 2 例 + 浏览器以 fastcode 模式走一例并
  截图, 重点看生成页是否符合新模板规范与编辑要求 (与 G-01 联动)。
- 成本: 小 (2-3 次真实调用, token 量级同 P2 实测约 20k/例)
- 修复状态 (2026-12-15): 已复验 — 全部修复后重跑 e2e.fastcode
  2 例全绿 (待办 + 记账本, 模型 claude-sonnet-5): PRD/Spec 契约
  校验通过, QA 三探针全 pass, 预览 POST/读回/沙箱重启后数据仍在;
  记账本例 usage 真实落账 (calls=3, prompt 19879 / completion 5399,
  costCny 0.984)。浏览器 fastcode 模式截图一例未做 — 该面属 UI
  线浏览器工装, 本轮以真实 E2E 的 QA ui 探针 (应用名/字段输入项/
  主色 token 检出) 代替, 截图面标 UNOBSERVED。

### G-16 变异测试门登记未执行

- 位置: docs/LESSONS-GUARD.md C4; 全仓测试设施
- 现象: 防错清单 C4 要求核心模块变异分数 >=70%, 但仓库无任何
  变异测试工具与记录 (grep stryker/mutat 于 package.json 等
  零命中), 该门从未被消费。196 项检查全绿的口径不含变异面。
- 证据: 同上 grep; SUBMISSION.md 回归总表无变异行。
- 分类: 未落地的半成品 (验收门未接线)
- 处置: 对核心模块 (runner 状态机 / qa 合成 / scan) 引入变异
  测试并登记基线分数, 或修订 C4 为本项目不适用并写明理由;
  不许维持「有门无消费」状态。
- 成本: 中
- 修复状态 (2026-12-15): 已执行有界手工变异 — 11 条变异注入
  (QA 合成 4 / phaseOf 3 / 破坏性检测与剔除 3 / 重试上限 1)
  全部被抓, 存活 0, 分数 11/11; 变异前先补 phaseOf 与默认上限
  两处基线断言。完整记录见 docs/code-audit/MUTATION.md (口径为
  有界枚举集, 不外推全代码面)。scan 面未纳入本轮变异集, 保留
  为后续扩面项, 不冒充已覆盖。

### G-17 测试未覆盖的生产路径清单

- 位置: apps/server/tests/ (8 个套件, 196 项 + 真实 2 例)
- 现象: 以下生产路径无测试证据 —— (a) delivering 的 git 失败
  重试 3 次与超限 -> failed (state-machine.md 登记规则, tests 内
  无对应检查); (b) answering 在真实供应商失败 -> failed 出口
  (state-machine.md 自登记 Fake 不失败, 未测); (c) 内部数据 API
  PUT 更新路径 (与 G-01 联动, 零覆盖); (d) 沙箱启动失败 ->
  building failed 的错误原文落账路径 (UNOBSERVED, 本轮未在
  tests 中定位到对应检查)。
- 证据: grep delivering/git 失败/重试 于 tests 零命中; grep
  answering 于 tests 仅 e2e.ts:154-155 澄清进入检查。
- 分类: 未落地的半成品 (测试面缺口)
- 处置: 按 (a)(b)(c) 顺序补夹具测试; (d) 先定位再定。
- 成本: 中
- 修复状态 (2026-12-15): (a)(b)(c) 已补测, 均落 tests/runner.gaps.ts ——
  (a) delivering 此前无重试实现 (与状态机登记不符), 已实现
  commitWithRetry (上限 3 次) 并接入交付与回滚两处提交点, 单元实证
  失败 2 次后成功 / 持续失败恰 3 次抛错 / 一次成功不重试;
  (b) FailingPrdProvider 注入: 短需求手动模式停 answering, 回答后
  draftPrd 抛错 → run failed 且 error 留痕;
  (c) 生成应用数据 API POST → PUT → GET 读回实证 (标题与 done 均改)。
  (d) 沙箱启动失败路径仍 UNOBSERVED: 本轮未定位对应检查, 保留登记,
  不冒充已覆盖。

### G-18 runs.trace_id 死列

- 位置: apps/server/migrations/0001_init.sql:66
- 现象: trace_id 列存在, 代码零写入零读取 (grep trace_id/traceId
  于 apps/server/src 零命中)。
- 证据: 同上 grep。
- 分类: 未落地的半成品 (死列, 无害)
- 处置: 随 G-07 同批迁移清理, 或接线为请求级 trace 贯穿
  (requestId 已在 http 层存在, 落 run 时写入即可)。
- 成本: 小
- 修复状态 (2026-12-15): 已摘除 — 随 G-07 同批迁移 0005 删除
  runs.trace_id 列 (requestId 已在 HTTP 层存在, 无 run 级贯穿需求)。


### G-19 N13 / N14 / N15 (模板文件存储 / 生成应用认证 / 项目缩略图)

- 位置: docs/STATUS.md P2/P3 节登记; GOAL.md 22:28 范围令
- 现象: 三项均未做。
- 证据: STATUS.md 明文登记; 代码面无对应实现 (本轮未逐项 grep,
  以登记 + 父轮交接口径为准, 标 CLAIMED 级别)。
- 分类: 用户已裁决不做 (22:28 范围令: 核心面外不做, 需用户点名
  才立项)
- 处置: 不修复, 不排期; 仅在提交材料中保持如实列明。
- 成本: 不适用

### G-20 部署形态与提交物两项待用户侧动作

- 位置: docs/SUBMISSION.md 未做项; GOAL.md 完成记录
- 现象: (a) 项目链接尚未形成 —— 当前只有本机地址, 评审方无法
  打开, 部署机器/域名待用户点选 (父会话已呈报, 用户未回复);
  (b) 自我介绍视频须提交人本人录制, 不在仓库交付范围 (脚本已备)。
- 证据: SUBMISSION.md 明文列视频为仓库外; 部署决策在仓库文档
  中无落点, 状态以父会话呈报为准 (本盘点标 UNOBSERVED)。
- 分类: 需用户拍板 (a) / 用户本人动作 (b)
- 处置: 用户点选部署面后执行部署 + 公网复验; 视频由用户录制。
- 成本: 小 (用户决策后)

## 已核实无缺口面 (逐项复核, 非自述)

- 事件面: shared 定义 19 个 EventType 全部有服务端发出点且全部有
  前端 humanize 消费分支 (逐个 grep 对照: run.created 起至
  file.uploaded 止, 发出在 runner.service.ts / publish.service.ts /
  runs.routes.ts, 消费在 humanize.ts switch 全覆盖), 无只发不消费
  事件。
- 状态面: 16 态中 14 态有真实转移写入; 除外两态即 G-03/G-04。
  终态四态与 RUN_TERMINAL_STATUSES、DB CHECK、唯一索引谓词
  三面一致 (types.ts:17-19 / 0001_init.sql:58-74 对照)。
- 配置面: 除 G-12 两值外, Settings 全部字段有消费点 (逐字段 grep:
  runBudgetCny/guestTtlDays/sessionTtlDays/cookieSecure/
  approvalSweepMs/maxStepsPerRun/requestTimeoutMs/maxFileBytes/
  portStart/portEnd/autoApprove 均 >=1 处); 业务代码无直读
  process.env (仅 sandbox.service.ts:108 子进程环境透传 PATH,
  属正当用途)。
- 占位标记面: 全仓 grep TODO/FIXME/XXX/未实现 于源码零命中
  (命中均为 SQL 占位符、扫描器占位豁免词表与输入框 placeholder
  文案等正当用法)。
- 认证面: register/login 接口保留但不接界面, 为 22:24 用户令的
  裁决形态, 非缺口; 静默访客会话全链已实测。
- dist 产物: packages/shared/dist 等未被 git 跟踪 (git ls-files
  零命中), 无陈旧产物入库问题。

## 未核实 (UNOBSERVED)

- docker compose 实际启动结果 (本机无 Docker, G-13)。
- G-17(d) 沙箱启动失败路径的测试存在性未定位完成。
- N13/N14/N15 的代码面零实现未逐项 grep 复核 (G-19 标 CLAIMED)。
- 本轮为只读盘点, 未重跑任何测试套件; 196 项全绿为 STATUS/
  SUBMISSION 登记口径, 本轮未独立复验。
