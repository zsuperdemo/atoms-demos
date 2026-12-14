# Atoms-Demo codespecs 架构审计与打磨 (2026-12-15)

口径: 按技能 codespecs 的道 17 条与文法 13 句式逐项核当前实现
(HEAD e624bf0, 基线全量回归 256 项全绿)。分级沿技能分级合同:
HARD = 违反即打回; SCORED = 按证据评分、单维定点修; ADVISORY = 注明
代价的启发式, 破例留理由。已在 GAP-INVENTORY 关闭的项 (G-01..G-20)
不重复立项, 本表只记架构面新发现与复核结论。汇报分两层: 「条文要求」
见每项条文编号; 「本轮实测结果」见处置列与文末验收节。

## 审计表

### HARD

| 编号 | 条文 | 事项 | 证据 (文件:行) | 处置 |
|---|---|---|---|---|
| CS-H1 | Dao 11 / 硬规则: 格式化与 linter 进构建, 不过不合并 | 仓库无 formatter/linter (无 prettier/eslint/biome 依赖与脚本), 格式靠人工一致性 + tsc strict | package.json 三包 scripts 只有 build/typecheck/test; node_modules/.bin 只有 tsc/tsx | **偏离登记 (ADR D-2)**, 本轮不硬改: 全仓格式化产生巨型无行为 diff, 与 codegen 快照基线的风险收益不成比例; 机器门以 code_design_lint.py 对改动文件执行替代 (本轮实测见验收节) |
| CS-H2 | Dao 6 / 交付门 Structure: 依赖方向须由适应度测试守门, grep 证据只是首交付替代 | 分层只有包/目录纪律, 无任何依赖方向检查在测试面 | 本轮 grep 取证: shared 只依赖 zod 与自身 (packages/shared/src); web 只依赖 @atoms/shared (apps/web/src); agents 只引 config 类型 (apps/server/src/agents); codegen/security/lib 无跨层引 | **已修**: 新增 tests/arch.fitness.ts 把方向规则钉成可执行检查 (见 F-8 提交), 后续回归集包含它 |
| CS-H3 | Dao 17 (HARD): 判定三态, 弃权原样传播, 不被融合/记账层改写成失败 | QA 合成 fail 一票否决、abstain 单列不入分母; 路由 abstain 进 answering 不终局为失败; abstain 合成 succeeded_with_issues 而非 failed | apps/server/src/agents/qa.ts:16-22; apps/server/src/agents/mike.ts:8-15; runner.service.ts buildStage 终局合成; qa.synth 6 项 + G-16 变异 11 条已钉 | 已核实通过, 不动 |
| CS-H4 | 硬规则: 构造器注入接口, 禁业务代码 new 协作者/服务定位器/字段注入 | 全仓装配只在组合根 index.ts 与供应商注册表 providers.ts; services/agents 内 new 只有 AppError/Date/Set/Map 等值对象 | apps/server/src/index.ts:25-58; grep 'new [A-Z]' 于 services/agents 逐项核过 | 已核实通过, 不动 |
| CS-H5 | 硬规则: 技术异常在边界翻译进自有错误层级, 不裸漏业务层 | HTTP 边界 onError 统一翻译 AppError -> ErrorBody, 未知异常 -> INTERNAL + requestId; 上游供应商失败在适配器内翻译为 LLM_UPSTREAM | apps/server/src/http/app.ts:97-108; apps/server/src/agents/fastcode.provider.ts:87-98 | 已核实通过, 不动 |

### SCORED

| 编号 | 条文 | 事项 | 证据 (文件:行) | 处置 |
|---|---|---|---|---|
| CS-S1 | Dao 1/3, SRP: 一个类一个变化原因; 骨架与阶段分离 | RunnerService 1102 行集编排/审批/回滚/超时扫描/QA 探针/记账于一身; 其中 QA 三探针 (smoke/contract/ui, 约 180 行) 无状态、只依赖 Spec 与 fetch, 是可独立成单元的取证面 | apps/server/src/services/runner.service.ts:855-972 (探针三方法) | **已修 (F-5, 纯重构)**: 探针抽到 src/services/qa-probes.ts 独立模块, verifyStage 改调用; 编排骨架其余部分按 Gall 不拆 (阶段顺序即该类的单一职责, 见取舍注) |
| CS-S2 | Dao 9 / B5 配置五件套之「校验」: 类型化对象启动全量校验、fail fast | loadSettings 两处校验缺口: (a) sandbox.portStart > portEnd 无交叉校验, 运行时 allocatePort 候选集为空、误报「端口账本已满」; (b) roleModels 超长条目 (>120) 被静默过滤丢弃, 与 fail-fast 口径不一致 | apps/server/src/config/settings.ts:170-175 (roleModels filter), 162-166 (portStart/portEnd 独立校验); sandbox.service.ts:88-111 | **已修 (F-2, 行为变更: 配置校验补齐)**: 端口交叉校验 + 超长角色模型点名报错; 新增 tests/settings.unit.ts 钉住 |
| CS-S3 | B2 同一事实单点真源 / Dao 7 | 角色模型解析两份实现: settings.modelForRole 与 FastCodeProvider.modelForRole 同口径各写一遍, 靠注释维持一致, 可漂移 | apps/server/src/config/settings.ts:9-11; apps/server/src/agents/fastcode.provider.ts:60-63 | **已修 (F-3, 纯重构)**: settings.ts 抽 resolveRoleModel 纯函数为单点, 两处改委托; 两面既有契约测试 (provider.contract) 原样复跑 |
| CS-S4 | Dao 8: 横切只存在于链层一份 | 日志无单点: console.error/log 散在 pool、runner (2 处)、http/app、index 共 5 处, 前缀格式靠手写维持 | grep console. 于 apps/server/src: db/pool.ts:11, services/runner.service.ts:159,1027, http/app.ts:103, index.ts:65 (db/migrate.ts 为 CLI 入口, 其 stdout 即界面, 不计) | **已修 (F-6, 纯重构)**: 新增 src/lib/log.ts (logInfo/logError) 为日志单点, 5 处改走它; migrate.ts CLI 保留直写并在此登记理由 |
| CS-S5 | 类型纪律 (strict + noUncheckedIndexedAccess 的同族面): 禁类型逃逸 | runner.step() 的 agent 参数放宽为 string 后以 `as never` 三处强转塞回 emit 的联合类型, 类型系统在此失效 | apps/server/src/services/runner.service.ts step() 内三处 `agent as never` | **已修 (F-4, 纯重构/仅类型)**: step 参数改 NonNullable<EventEnvelope["agent"]> 联合类型, 三处强转删除, tsc 守门 |
| CS-S6 | B5 配置五件套之「消费」/ Dao 9: 业务代码不直读 env | sandbox 驱动在 spawn env 里直读 process.env["PATH"], 是 settings 之外唯一的 env 读取点, 与 index.ts 文件头声明的规则不一致 | apps/server/src/sandbox/sandbox.service.ts:108 | **已修 (F-1, 纯重构)**: PATH 在 loadSettings 捕获为 settings.sandbox.pathEnv, 驱动改读 Settings; arch.fitness 加「src 内 process.env 只许出现在 settings.ts」规则钉住 |
| CS-S7 | Dao 2: 核心接口须有一套共享契约测试, 每个实现都跑同一套 | LLMProviderPort 两实现: FastCode 有专属契约套件 (provider.contract 17 项, 含角色模型); Fake 只经 e2e/page.render 间接覆盖, 未跑同一套契约断言 | apps/server/tests/provider.contract.ts; tests/page.render.ts | **登记不强改 (取舍)**: Fake 是确定性测试替身, 其行为面已被 96+34+14 项 e2e 与 10 项 page.render 钉住; 为它并入同一契约套件属新测试基建, 无现行失败挣得, 按 Gall 记触发器 — Fake 行为下次变更时同批并入契约套件 |
| CS-S8 | Dao 2 / ISP: 接口按读者拆分, 不留须功能探测的可选成员 | LLMProviderPort.draftIterationPrd 为可选成员, runner 调用点须三元探测后回落 draftPrd; 而两个实现 (Fake/FastCode) 实际都实现了它, 可选纯属虚设 | apps/server/src/agents/ports.ts:29; runner.service.ts producePrd 内探测分支; fake.provider.ts:145 与 fastcode.provider.ts 均有实现 | **已修 (F-9, 契约收紧/纯重构)**: 端口改必填, runner 探测分支删除直调; 两实现与测试替身 (继承 Fake) 不受影响 |

### ADVISORY (只登记)

| 编号 | 条文 | 事项 | 处置 |
|---|---|---|---|
| CS-A1 | Dao 12 错误代数原文: 业务错误应为返回值 (Result) | 本项目现行口径为 throw AppError (类型化代码表 + retryable 标记) 贯穿、HTTP 边界统一翻译; Result 形态已于 G-08 摘除并留痕 | **偏离登记 (ADR D-1)**: 见偏离节 |
| CS-A2 | Dao 13-16 (分布式四纪律) | 单进程单机形态, 无第二节点/第二写者/评判管线跨节点面 | 按条文 scope 记 ADR 触发器: 出现第二节点或第二写者时启用, 本轮不交税 |
| CS-A3 | Dao 8 重试单点 | PRD/Spec 两处「失败重试 1 次」循环结构平行但体不同 (产物落账与消息面各异), 未抽公共重试帮手 | 登记: n=2 且体不同, 抽取的间接层成本高于收益; 第三处同形重试出现时再抽 |
| CS-A4 | Dao 7 统一模型 | EventEnvelope 的 data 只对 4 类事件有判别类型 (KnownEvent), 其余 Record<string, unknown> | 登记: 前端 humanize 按 type 逐个收窄消费, 无现行误判; 全量判别化属契约面大改, 无失败挣得 |
| CS-A5 | 分层方向细节 | appdata.repo.ts 引 codegen.appSchemaName (纯命名函数) — db 层对 codegen 的一条横向边, 无环 | 登记: 函数为纯派生且 codegen 只依赖 shared, 方向无环可测; arch.fitness 规则中显式放行并注明 |
| CS-A6 | 命名角色后缀 | FastCodeConfig 用 Config 后缀, 与全仓 Settings 口径并存 | 登记: Config 在此指「适配器构造选项」而非应用配置, 语义可分; 改名波及契约测试构造点 5 处, 收益低, 不改 |
| CS-A7 | Dao 12 历史面 | 无独立 CHANGELOG.md; 变更史以 git log + docs/STATUS.md 承担 | 登记: 单人演示项目, git 史即审计面; 出现对外发布面时再立 CHANGELOG |
| CS-A8 | Dao 3 骨架+回调 | runner 头注释自述「回调注册面 P2 随执行模式增多再抽」— 当前执行模式只有一条主链, 回调面未挣得 | 登记为已知延后项, 与类头注释同源, 不另立项 |

## 偏离登记 (ADR 一行式: 偏离什么 / 为什么 / 退出条件)

- D-1 (对应 CS-A1): 偏离 Dao 12「业务错误为返回值 Result」— 本项目以
  throw AppError (类型化代码 + http 映射 + retryable 标记) 为唯一错误
  表达, HTTP 边界统一翻译。为什么: Result 形态曾定义但零消费 (G-08
  实证), 双轨并存比单轨 throw 更易漂移; 代码表本身即类型化错误代数,
  可重试性由代码表 retryable 字段承载, 与 Dao 12 的「可重试性从错误
  类型标签读」一致。退出条件: 出现需要把业务失败当值组合的调用面
  (如批量逐项成败汇总) 时, 在该面引入 Result 并修订本登记。
- D-2 (对应 CS-H1): 偏离 Dao 11「formatter + linter 进构建」— 当前以
  tsc strict + noUncheckedIndexedAccess 与 code_design_lint.py (对改动
  文件) 为机器门, 无 formatter。为什么: 存量 3900 行风格已一致, 全仓
  格式化产生巨型无行为 diff, 且 codegen 快照以字节钉住生成面, 风险
  收益不成比例 (Gall: 机制须由真实问题挣得, 当前无格式致害实例)。
  退出条件: 第二位长期维护者接入, 或出现首例格式不一致导致的评审/
  合并事故时, 引入 formatter 并一次性格式化全仓。

## 打磨施工清单 (逐项一 commit; 重构与行为变更分开)

| 修复 | 对应审计项 | 性质 | 内容 |
|---|---|---|---|
| F-1 | CS-S6 | 纯重构 | Settings 捕获 PATH (sandbox.pathEnv), 沙箱驱动改读 Settings |
| F-2 | CS-S2 | 行为变更 (配置校验补齐) | loadSettings 端口交叉校验 + 角色模型超长点名; 新增 tests/settings.unit.ts |
| F-3 | CS-S3 | 纯重构 | resolveRoleModel 单点真源, settings 与 FastCodeProvider 改委托 |
| F-4 | CS-S5 | 纯重构 (仅类型) | runner.step agent 参数改联合类型, 删除三处 as never |
| F-5 | CS-S1 | 纯重构 | QA 三探针抽至 src/services/qa-probes.ts |
| F-6 | CS-S4 | 纯重构 | src/lib/log.ts 日志单点, 5 处 console 改走它 |
| F-7 | (craft) codegen 死条件 | 纯重构 | codegenSchemaSql 中 `|| true` 死三元删除 (快照测试钉字节) |
| F-8 | CS-H2 | 新增适应度测试 | tests/arch.fitness.ts 依赖方向 + env 单点规则; README 测试清单同步 |
| F-9 | CS-S8 | 契约收紧 (纯重构) | draftIterationPrd 改必填, runner 探测分支删除 |

取舍注 (CS-S1 只抽探针不拆 RunnerService 其余部分): 该类的阶段顺序
(routing -> PRD -> 审批 -> Spec -> building -> verifying -> delivering)
即管线骨架本身, 审批/回滚/扫描是同一 run 生命周期上的方法而非独立
变化轴; 在演示规模下整类拆分会把阶段间共享的 run 状态 (executing/
stopRequested/stepCounts/usageByRun) 变成跨类传递, 耦合反升。探针是
其中唯一无状态、无共享面的部分, 故只抽它。此判断与类头注释「回调
注册面随执行模式增多再抽」同向: 第二条执行模式出现时重审拆分。

## 五方便验收 (交付时逐轴回填, 见文末验收节)

(施工完成后回填: Integrate / Use / Extend / Develop / Maintain 五轴
证据状态, 无证据标 UNOBSERVED。)

## 验收节 (本轮实测结果, 与条文要求分开)

### 施工结果

F-1..F-9 全部落地, 逐项一 commit (43835b2 审计表 / 694c9a2 F-1 /
ead2266 F-2 / 7a25fcf F-3 / d254b0a F-4 / d6c6e49 F-5 / 6db91a7 F-6 /
b12f2d6 F-7 / 70726af F-8 / d4e7307 F-9)。性质分布: 纯重构 6 项
(F-1/F-3/F-4/F-5/F-6/F-7)、行为变更 1 项 (F-2 配置校验补齐)、
契约收紧 1 项 (F-9)、新增适应度测试 1 项 (F-8); 重构与行为变更
未混提交。

### 机器门与回归 (实测原文口径)

- code_design_lint.py: 对本轮全部 13 个改动文件执行, 退出码 0 —
  但该工具只覆盖 Python, 13 个 TS 文件全部 SKIP (0 files checked),
  此结果不构成对 TS 代码的设计校验, 如实记录; 本仓实际机器门为
  tsc strict + arch.fitness + 测试套件三者。
- typecheck: shared / server / web 三面包全部 exit 0。
- 全量回归: 基线 11 套件逐套 exit 0 (integration / codegen.snapshot /
  provider.contract / qa.synth / scan.unit / page.render / pool.unit /
  e2e / e2e-p2 / e2e-p3 + runner.gaps), 基线 256 项保绿零红;
  新增 2 套件 settings.unit 12 项、arch.fitness 8 项全绿, 合计
  276 项。arch.fitness 另做反例自检: 注入违规 import 后 R3 转红、
  删除后恢复全绿 (能抓, 非恒绿摆设)。
- runner.gaps 首跑红的分类 (C2 基线对照纪律): 该套件在自举阶段
  pg_ctl 起不来 — 其写死端口 55437 被另一条工作线的基准集群
  (/tmp/atoms-pg-data-bench, 非本线进程) 占用, 0 项检查执行即崩,
  属环境面共享验证面撞车, 非代码回归 (本轮改动不触端口与该套件)。
  未杀他线进程、未改仓库内测试; 改在 /tmp 隔离副本中把该套件的
  PG/HTTP 端口平移后原样复跑: RUNNER GAPS ALL GREEN, exit 0。
  仓库本体测试文件未为此改动一字。

### 五方便验收 (逐轴证据状态)

- Integrate 接入: VERIFIED (套件面) — integration 套件经 README
  金路 (迁移 -> 起服务 -> 真实 HTTP) 全程实跑通过; README 测试
  清单本轮补齐到与实际套件集一致。真人首试 UNOBSERVED。
- Use 使用: VERIFIED (结构面) — 命名与落点由 arch.fitness R1-R6
  机器钉住, 角色后缀经审计表逐项核过 (Repo/Service/Provider/
  Port/Settings); 真人「猜落点」试验 UNOBSERVED。
- Extend 扩展: VERIFIED (结构面) — 供应商扩展面为注册表一行 +
  一个适配器文件, 本轮 F-3/F-9 对 runner 的供应商使用面零改动
  (F-9 只动端口定义与 runner 内一处调用形态); 本轮未做新增
  供应商的实作演练, 该演练面 UNOBSERVED。
- Develop 开发: VERIFIED — runner.gaps 以替身 Provider 直接构造
  RunnerService 驱动; qa.synth / page.render / settings.unit /
  arch.fitness / pool.unit 均不启动框架即跑, 本轮全部实跑通过。
- Maintain 维护: VERIFIED — F-5 抽取 (runner 1102 -> 991 行,
  探针独立成 118 行模块) 与 F-3 双面委托均为 impl-only 变更,
  共享契约未动 (F-9 除外, 已单列为契约收紧), 变更后全量回归
  276 项全绿即该轴证据。

### 诚实边界

- CS-S7 (Fake 未跑同一契约套件) 按取舍登记未修, 触发器已写明。
- CS-H1 的 formatter 缺位以 ADR D-2 登记偏离, 未硬改。
- e2e.fastcode (真实付费 2 例) 本轮未重跑: 本轮改动不触供应商
  请求面 (F-3 只改模型解析委托, provider.contract 已以 stub
  复跑全绿), 沿用 G-15 既有实测证据。
