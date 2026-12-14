# Atoms-Demo 全链路代码与机制审计 — 分片 A (代码机制)

审计时点: 2026-12-15; 仓库 HEAD 0d6cb66 (动效阶段三验收产物提交)。
范围: v4 定案以来全部主线 — P0–P3、B1–B7、治理 EG-01..06、fable 审查
76 修复、动效三段。方法: 只读审计, 逐面回代码原文核对 (grep + 定点
回读), 不采信文档自述; 本片不修代码, 不重跑测试套件 (回归计数沿
各线已落盘口径, 本片未独立复验, 该面标 UNOBSERVED)。
定性四类: 坐实缺陷 / 矛盾 / 缺口 / 观察。严重度: 高 / 中 / 低。

## 一、新发现清单

### A-01 SSE 补发单次 500 条上限, 长项目事件静默丢失 [坐实缺陷, 中]

- 位置: apps/server/src/db/repositories/events.repo.ts:53
  (listAfter 默认 limit=500); apps/server/src/http/routes/
  runs.routes.ts:268 (SSE 路由只调用一次, 无分页循环);
  apps/web/src/pages/WorkspacePage.tsx:132 (lastSeq 初值 0)、:423
  (时间线由事件流派生)、:140-147 (终态由事件重放派生)。
- 证据: seq 为项目内单调递增 (events.repo.ts:31-46, projects.
  event_seq 单点递增), 单 run 可产生数十至上百事件 (含 step.
  progress), 多轮迭代项目累计超 500 条属正常形态。新开页面以
  after=0 连接时, 补发只回最旧 500 条; 订阅缓冲只覆盖订阅后新
  事件, 第 501 条至连接时刻之间的存量事件两头落空, 永久不达
  前端 (数据在库内完整, 属呈现与派生面丢失)。受影响面: 时间线
  缺段、详细记录页签不全、终态重放派生在长项目上可能取不到
  最新 run 的 run.completed (REST 侧 lastRunId 回落可部分兜底
  状态呈现, 事件面本身无兜底)。
- 与既有结论的关系: F4-8 修复的是「补发与订阅之间的窗口」,
  本条是「补发本身有上限且不分页」, 不同缺陷, 未被既往任何
  一轮覆盖 (ui-fullchain 系列项目事件量未达 500, 未触发)。
- 修复方向: SSE 路由补发改分页循环 (按 seq 续拉直至不足一页),
  或 listAfter 增设「取最新 N 条」语义并在响应中标注截断; 补
  一条 >500 事件项目的重连契约测试钉住。

### A-02 终态集合多落点字面副本 [观察, 低]

- 位置: packages/shared/src/types.ts:18-20 (RUN_TERMINAL_STATUSES
  真源); apps/server/src/services/runner.service.ts:373,455,485,
  657 (四处内联字面数组 ["succeeded","succeeded_with_issues",
  "failed","cancelled"]); apps/web/src/pages/WorkspacePage.tsx:56
  (TERMINAL 同形字面); runs.repo.ts:125,151,160 与 projects.
  repo.ts:93 (SQL 谓词字面, 属必然落点)。
- 证据: 当前五处与真源逐值一致 (本轮逐项比对无漂移), runs.repo
  的 setStatus 守卫已消费真源 (runs.repo.ts:142)。风险形态为
  E11 型: 新增终态时 TS 层四处内联副本无编译或测试钉子强制
  同步, 静默漏改即守卫失效。
- 修复方向: runner.service 四处改引 RUN_TERMINAL_STATUSES;
  web 侧 TERMINAL 改由 shared 派生; SQL 谓词保留字面 (在迁移
  注释中指认真源即可)。

### A-03 错误目录三码从未被抛出 [观察, 低]

- 位置: packages/shared/src/errors.ts:11-12,17 (RATE_LIMITED /
  QUOTA_EXCEEDED / DB_UNAVAILABLE)。
- 证据: 全仓 grep 三码在 apps/server/src 与 apps/web/src 零
  抛出点。后果分两类: RATE_LIMITED/QUOTA_EXCEEDED 与现行口径
  一致地无消费 (22:31 令不限额、不设硬上限, 属预留码);
  DB_UNAVAILABLE 则不同 — DB 故障时请求路径无翻译, 统一落
  onError 的 INTERNAL 500 (app.ts onError 段), 与目录声明的
  503 语义不符, 监控按码告警会漏检 DB 面故障。
- 修复方向: 二选一 — 在 pool/DB 错误边界把 PG 连接类错误翻译
  为 DB_UNAVAILABLE 后删预留两码; 或从目录摘除三码并在目录头
  注释登记「按需新增」。不许维持声明与行为分叉。

### A-04 runs.budget_cny 只写不读 [观察, 低 — 与用户裁决一致]

- 位置: apps/server/src/services/runner.service.ts:168 (创建时
  写入 settings.pipeline.runBudgetCny); apps/server/src/db/
  repositories/runs.repo.ts:87,93 (落库)。
- 证据: 全仓无任何读取 budget_cny 的代码 (grep budgetCny 仅
  写侧三处)。与 22:31 用户令一致 (不设 run 预算硬上限, 只记
  账), STATUS.md 形态差异登记亦明示「只作记账口径」。定性为
  观察而非缺陷: 该列是每 run 的预算口径快照, 当前无呈现与
  裁决消费点; 若长期无消费计划, 可在后续清理轮与 A-03 同批
  裁决去留。

### A-05 沙箱项目锁 Map 不回收条目 [观察, 低]

- 位置: apps/server/src/sandbox/sandbox.service.ts:83,127-131
  (projectLocks Map, withProjectLock 只 set 不 delete)。
- 证据: 每个曾启动过沙箱的项目在 Map 中永久留一条已 resolved
  的 Promise 链。量级随项目总数线性增长, 单条占用小; 进程长
  期运行且项目量大时为缓慢内存增长面。runner 侧 stepCounts/
  usageByRun 有 flushUsage 统一清理 (runner.service.ts:343-346),
  沙箱锁面无对应清理。
- 修复方向: withProjectLock 在链尾且 Map 中仍为本链时删除条目
  (须防删后来者链, 与 bus 退订 F1b-1 同形处置)。

### A-06 发布扫描对符号链接文件静默跳过 [观察, 低]

- 位置: apps/server/src/services/publish.service.ts:44-77
  (collectAppFiles 以 Dirent.isFile()/isDirectory() 分流, 符号
  链接两者皆假, 不入 files 也不入 incomplete)。
- 证据: F4-3 修复后取证缺口均显式登记, 唯符号链接一类无声
  消失, 与该函数的 fail-closed 自述口径不完全一致。现行生成
  路径 (writeAppFiles 只写普通文件) 不产生符号链接, 触发面
  仅为手工放入工作目录的链接文件, 实际风险低。
- 修复方向: walk 中对 isSymbolicLink() 显式记 incomplete 一条
  (「符号链接未扫描」), 与既有缺口口径统一, 一行成本。

### A-07 DESIGN 弹簧第二使用点未实现 [缺口 — 已登记, 低]

- 位置: apps/web/DESIGN.md:304 (弹簧 token「只许用于发布成功
  徽记与完成态版本标记两处」); 实现面仅发布徽记一处
  (apps/web/src/styles/tokens.css:95 定义, 消费点为发布成功序)。
- 证据: 动效线阶段三交接已如实登记此未落项, 本轮复核确认
  现状未变。DESIGN 措辞为许可式 (只许用于) 而非已实现声明,
  不构成文档失真; 属落稿与实现之间一条已知的未闭合项。
- 修复方向: 二选一 — 给版本卡完成态标记补弹簧入场, 或修订
  DESIGN 该句为「现仅用于发布成功徽记」, 消除悬置许可。

### A-08 仓库未跟踪产物悬置 [观察, 低]

- 位置: git status — docs/ui-shots/ (整目录) 与 docs/
  ui-fullchain2/points-dump.txt 未跟踪。
- 证据: 前者为截图采集线正式产物 (14 张已在父会话交付引用),
  后者为测试线中间转储。两线交接均已点名留父代理处置, 至今
  未入仓亦未清理。风险: 后续会话误判其为正式证据面, 或清理
  时误删已交付引用截图。
- 修复方向: docs/ui-shots/ 入仓 (与 docs/ui-motion/shots 同
  例); points-dump.txt 删除或移入该线 hidden 区。

## 二、存疑 6 项逐项复查 (fable 轮登记, 本轮以新证据定性)

| 编号 | 复查证据 (本轮实读) | 结论 |
|---|---|---|
| F1b-11 KnownEvent 收窄失效 | packages/shared/src/events.ts:61-66 兜底成员 EventEnvelope<EventType, Record<string, unknown>> 仍在; 全仓 grep KnownEvent 仅定义一处, 消费方仍为零 | 维持存疑。无运行时后果的事实未变; shared 类型整理时顺带处置即可, 不升格为缺陷 |
| F2-3 listRows 子项 | apps/server/src/db/repositories/appdata.repo.ts:264-269 仍为 order by id asc limit 200 无分页参数、无总数回传; 内部数据 API (runs.routes.ts:318-323) 原样返回该结果 | 维持存疑。行为事实未变: 生成应用第 201 行起静默不可见。属生成应用列表契约口径 (分页/上限提示), 需产品裁决; 本轮补一条观察 — 截断无任何信号 (无 hasMore/总数), 裁决时建议至少要求截断可知 |
| F2-6 updateState 子项 | apps/server/src/db/repositories/runs.repo.ts:179-181 仍为整 jsonb 覆盖写; 调用方传完整快照的事实未变, 同 run 写入由 runner 单写者形态承担 | 维持存疑。无并发写同 run state 的第二写者证据; 待 runner 状态写入面统一时处置 |
| F2-12 成本按创建日归集 | apps/server/src/db/repositories/projects.repo.ts:99-106 sumCostToday 仍以 r.created_at >= date_trunc('day', now()) 归集 | 维持存疑。口径事实未变, 属预算呈现口径裁决; 附带观察: date_trunc 以 DB 会话时区为准, 部署时区与用户时区 (Asia/Shanghai) 不一致时「今日」边界偏移, 裁决时应一并定明 |
| F4-10(b) 访客配额可重置 | auth.service.ts:47-53 guest 每次签发新 guest 用户行; errors.ts 的 QUOTA_EXCEEDED 从未抛出 (见 A-03), 即当前无任何按用户配额的强制面, quota 仅呈现 (MeDTO) | 维持存疑。「清 Cookie 重置配额」的前提 (存在被强制执行的配额) 当前不成立 — 无强制即无重置问题; 待限流产品决策时与 A-03 一并处置 |
| F6-12 app-token 无过期/版本/吊销 | apps/server/src/lib/app-token.ts:7-16 仍为 masterKey 对 projectId 的确定性 HMAC 派生, 无 exp/版本位; 校验点 runs.routes.ts:303-309 | 维持存疑。事实未变; 补充取证面: 令牌确定性派生意味着同一项目令牌恒定, 泄露后在 masterKey 轮换前不可单独吊销, 且轮换会同时作废全部项目令牌 (无灰度面)。仍属产品安全决策, 不在本轮改 |

另两项残余 (非存疑 6 项口径内, 一并复查): F3-12 账本残余分叉
(需对账机制) 与 F2-4(b) 软删后 clientId 复用 (仓内仍无写
deleted_at 的路径, 本轮 grep 复证) — 两项触发前提均未出现,
维持登记。

## 三、驳回 3 项复核 (确认驳回成立, 防后续重复立项)

| 编号 | 复核证据 | 结论 |
|---|---|---|
| F1b-8 gitCommitAll 重试 | 前提 (空仓无 HEAD / status 超 1MB) 在交付路径不可达的论证未被新代码推翻; git.ts 已带 timeout 30s 与 maxBuffer 16MB (F3-15) | 驳回维持 |
| F1b-9 空检查集合成 pass | packages/shared/src/agents.ts:143 qaReportSchema.checks 为 min(1), synthesizeQa (agents/qa.ts) 在 parse 处抛错不返回 pass | 驳回维持 |
| F5-14 回滚标记指向 | 回滚以新行号 setCurrentVersion、detail.latestVersionNo 取 current_version_no, 指针恒等最新行的论证未变 | 驳回维持 |

## 四、codespecs 偏离登记 D-1 / D-2 现状复核

- D-1 (错误代数 Result): 现状未变。packages/shared/src/
  errors.ts:1-3 文件头即现行口径 (throw AppError 贯穿 + HTTP
  边界统一翻译, Result 已摘除留痕); 全仓 grep Result< 于 src
  零命中; AppError 构造以 ErrorCode 类型强制 (errors.ts:22-36),
  代码表外错误码不可构造。退出条件 (出现把业务失败当值组合
  的调用面) 未触发 — 本轮审计未发现批量逐项成败汇总类新面。
  偏离登记继续有效, 无静默扩大。
- D-2 (formatter/linter 未进构建): 现状未变。四份 package.json
  无 prettier/eslint/biome 依赖与脚本 (本轮 grep 复证); 机器门
  仍为 tsc strict + arch.fitness (R1–R11)。退出条件 (第二位
  长期维护者接入 / 首例格式事故) 均未出现。偏离登记继续有效。

## 五、逐面复核无问题登记 (查无问题, 备查)

- 状态机终态与可达性: 16 态全部有真实写入点 (queued 由 create
  默认、routing/answering 各有 setStatus、succeeded_with_issues
  由 build.stage.ts:137 按 QA abstain 合成派生、repairing 由
  G-03 修复回路写入、awaiting_destructive 由 G-04 破坏性门
  写入); 终态四态在 shared 常量、DB CHECK (0001_init.sql:58-74
  及 0005 收窄后)、唯一索引谓词 (runs_one_active_per_project)
  三面一致; phaseOf (runner.service.ts:56-69) 全态有投影,
  G-09 摘除的 stopping 无残留引用。
- 判定三态与弃权传播: synthesizeQa (agents/qa.ts) fail 一票
  否决、abstain 单列 unknownCount 且不进 pass/fail 分母
  (agents.ts:144-148 schema 注释与实现一致); 冒烟探针取证类
  异常落 abstain (F1b-2 修复后口径, qa-probes.ts 三探针一致);
  abstain 合成落 succeeded_with_issues 而非 failed, 传播链
  无压扁点。
- 契约单点: EVENT_TYPES (shared/events.ts:7-28)、AGENT_ROLES
  (shared/agents.ts)、PublishResultDTO/ScanFindingDTO、
  HMAC 原语 (lib/crypto) 均单点且有 arch.fitness R9/R10/R11
  机器钉; 错误码目录由 TS 类型强制消费, 无目录外码。
- 只写不消费面: 20 个事件类型全部有服务端发出点; 前端
  humanize 对 18 类有呈现分支, run.status 与 message.created
  两类经 humanize.ts:247-248 显式登记为不进普通视图 (由状态
  派生与消息列表面消费), 非静默无消费。MeDTO.quota 已有项目
  列表页消费 (G-06 关闭)。新字段 humanize chars/progressBase
  (动效轮) 有 WorkspacePage.tsx:38-39 消费点。
- fail-closed 面: 发布扫描取证不完整即拒绝 (publish.service.
  ts:25-39 注释口径与 collectAppFiles 实现一致, 见 A-06 唯一
  例外); 扫描规则遍历全部匹配且 snippet 脱敏 (scan.ts:72-88);
  Origin/CSRF 双检对无会话写请求亦生效 (app.ts:70-88);
  /internal 面以 app-token 校验为唯一入口 (runs.routes.ts:
  303-309); 沙箱池绑定/解绑控制面校验在 B3 落地, 本轮未见
  回退。
- 资源与技术上限: 单 run 步数上限有真实消费 (runner.service.
  ts:296-301, 默认 64 与 STATUS 登记一致); LLM 按段超时经
  providers.ts:26 注入并在 fastcode.provider.ts:109 消费;
  上传上限双检 (内容长度预检 + file.size, runs.routes.ts:
  186-200); 审批超时由 sweeper 释放名额 (runner.service.ts:
  789-807) 且消息留痕; 连接池 error 监听在位 (pool.ts:16)。
- 配置面: 业务代码直读 process.env 由 arch.fitness R7 钉住;
  B1 后旧键 requestTimeoutMs 已随按段超时结构退役 (settings.
  ts:129,270-273 为 timeouts 四段), GAP-INVENTORY 中以旧键名
  记述的消费证据属历史口径, 非现行矛盾。
- 文档与代码一致面: state-machine.md 的 verifying/repairing/
  delivering 行与 build.stage 实现逐项对上 (修复上限 1、git
  重试上限 3 与 commitWithRetry 实现一致); DESIGN.md 动效
  token 与 tokens.css:75-97 逐值对齐且 check-tokens 守门;
  玻璃面 backdrop-filter 全站仅 app.css:257-260 一处 @supports
  块 (提及浮层), 与 DESIGN overlay-only 口径一致。

## 六、未验面 (UNOBSERVED)

- 本片为只读审计: 未重跑 test-all / ui-fullchain2, 「464 项
  全绿」「78/78」为各线已落盘口径, 本片未独立复验。
- Docker/compose 实跑、G-17(d) 沙箱启动失败落账路径、真实
  供应商浏览器面截图 — 沿 GAP-INVENTORY G-13/G-17 登记,
  本轮无新取证面, 状态不变。
- A-01 的实际触发频次 (存量项目事件量分布) 未做数据面统计,
  定性基于静态证明 (上限存在且无分页), 频次面 UNOBSERVED。

## 七、汇总

新发现 8 条: 坐实缺陷 1 (A-01, 中)、缺口 1 (A-07, 低,
已登记)、观察 6 (A-02..A-06, A-08, 均低)。存疑 6 项全部
维持存疑且证据已更新至当前行号; 驳回 3 项复核维持; codespecs
偏离 D-1/D-2 现状未变、退出条件均未触发。逐面复核无问题面
7 组已登记备查。
