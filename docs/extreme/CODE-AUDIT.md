# 代码量审计 (2026-12-15, 极致化轮)

取证面: `find + wc -l` 全仓实测 (排除 node_modules/dist/.git); 未用导出为 grep 粗扫
(取证面 = 符号名在其他文件的引用计数, 类型符号存在同文件内消费与测试面消费的
假阳性, 逐项定性须再过 tsc/人工复核, 本表只给候选与量级)。

## 1. 现行代码量 (实测)

| 面 | 行数 | 文件数/备注 |
|---|---|---|
| server 生产 (apps/server/src) | 4,410 | TS |
| web 生产 (apps/web/src) | 1,773 | TS/TSX/CSS (含 app.css 398 + tokens) |
| shared 生产 (packages/shared/src) | 443 | TS |
| 模板 (template/) | 33 | 生成应用骨架 |
| **生产合计** | **6,659** | 其中 TS/TSX 6,134 |
| server 测试 (apps/server/tests) | 3,654 | 14 个套件文件 |
| 迁移 SQL | 311 | 5 个迁移 |
| 文档 (docs/*.md) | 1,307 | 不含本轮 extreme/ |

大文件: runner.service.ts 992 行 (单类承载路由/PRD/Spec/构建/QA/修复/回滚/
发布协作, 全仓最大); WorkspacePage.tsx 666; fake.provider.ts 377;
runs.repo.ts 329; runs.routes.ts 294; appdata.repo.ts 253; settings.ts 232。

## 2. 死代码与重复面普查

### 2.1 未用导出候选 (grep 粗扫, 30 个符号, 须逐项复核后才可删)
- 真死概率高 (运行时符号, 非类型): `crypto.decryptSecret`、`crypto.hmacHex`
  (lib/crypto.ts — 加密面只写不读的同型问题, 与 G-18 死列同类)、
  `settings.AGENT_ROLES`、`providers.PROVIDER_REGISTRY` (注册表被直引常量替代?)、
  `runner.parseLeadMention` 的 export 修饰 (函数本身被内部与测试使用,
  候选为降格非删除)。
- 类型符号候选 (多为同文件内消费或 DTO 预留): PublishResult/PublishDeps/
  RunnerDeps/FastCodeConfig/GeneratedAppFiles/SessionRow/IssuedSession/
  extractJson/codegenSchemaSql/codegenApiTypes/codegenManifest (codegen 的
  分段导出, 疑似只被 codegen 主函数内部消费)、shared 面 ERROR_CODES/
  RUN_STATUSES/DestructiveChangeDTO/PublishDTO/RunStatusData/
  ApprovalRequiredData/ApprovalDecidedData/KnownEvent/RegisterInput/LoginInput
  (P0 保留接口的输入类型, 与 22:24 无登录裁决面关联, 删否须连裁决面一起判)。
- 量级: 全部坐实并删除约 120–220 行 (含连带类型与 re-export), 占生产 2–3%。

### 2.2 重复与可表驱动收敛点 (逐项点名)
| # | 收敛点 | 现状 | 可削估算 | 风险 |
|---|---|---|---|---|
| D1 | settings.ts 配置解析 | 232 行, 约 30 个键逐个手写 env 读取/默认值/校验 | 表驱动 (键/类型/默认/校验声明表 + 单解析器) 可削 90–110 行 | 低: 有 settings.unit 测试钉值; 配置五件套的可观测面须保留 |
| D2 | 生成页规范双落点 | fake.provider.ts 内嵌确定性页生成 (377 行) 与 fastcode.provider.ts 的 PAGE_SYSTEM 提示词 (25 行起) 是同一页规范的两种表达, 靠人工同步 (G-02 修复时双改已实证此成本) | 抽共享页规范数据 (字段渲染规则/文案表) 单点派生两面, 可削 60–90 行且消除漂移面 | 中: 快照测试钉字节, 派生后须同集对照 |
| D3 | 路由层样板 | 3 个 routes 文件共约 700 行, 每端点重复 envelope/参数解析/错误映射骨架 (AppError 抛出点全仓 58 处) | 声明式端点表 (schema+handler) 收敛, 可削 120–180 行 | 中: 契约测试与 E2E 是现成回归面 |
| D4 | repo 层 CRUD 样板 | runs.repo 329 + appdata.repo 253 + 其余 repo, 行映射/JSONB 编解码逐表手写 | 轻量行映射 helper 收敛可削 80–120 行 | 中: G5 线面规范形 (bigint 字符串) 是手写映射的存在理由, 收敛不得丢规范形处理 |
| D5 | humanize.ts 文案映射 | 261 行事件/状态→人话映射表 | 本质即数据表, 已是表形; 与 shared 事件类型清单存在双落点, 可由事件注册表派生骨架, 可削 40–60 行 | 低 |
| D6 | 前端页面状态样板 | WorkspacePage 666 行单文件多状态面 | 拆分易读但行数不减反增, 不计入削减 | — |
| D7 | 测试面重复 | e2e.ts/e2e-p2/e2e-p3/ui-fullchain 各自重写 guest/api/waitRun/readSse 助手 (e2e.ts 内同名助手约 120 行 × 4 份近似复制) | 抽 tests/harness.ts 共享, 测试面可削 300–400 行 (测试总行数降, 证据不降) | 低: 逐套件复跑验收 |
| D8 | CSS | app.css 398 行 + tokens; 界面轮已 token 化, 剩余为组件样式本体 | 仅零散合并 20–40 行 | 低 |

### 2.3 结构问题 (非行数问题, 与 codespecs 线分工)
- runner.service.ts 992 行单类多职责: 是可维护性首要面, 拆分按步骤端口
  (route/plan/build/qa/deliver/repair) 切分后行数基本不变 (+接口约 5%),
  收益在可测性与变异面, 不在削减。归 codespecs 打磨线处置, 本表只登记。

## 3. 可达削减区间 (前提: 不删功能、不删测试证据)

口径: 分母 = 生产代码 6,659 行 (TS/TSX/CSS/SQL 模板合计 6,134+33+  迁移不计)。
测试面削减单列, 不混入生产分母。

| 档 | 生产可削 | 占生产比 | 构成 |
|---|---|---|---|
| 保守 | 280–380 行 | 4–6% | 2.1 死代码坐实删除 + D1 + D5 + D8 |
| 中档 | 550–750 行 | 8–11% | 保守 + D2 + D3 + D4 |
| 极限 | 900–1,100 行 | 14–17% | 中档 + 生成页改声明式渲染 (页规范即数据, 生成器只剩解释器约 150 行) + repo 全表驱动 |

测试面另可削 300–400 行 (D7, 占测试 8–11%), 削后检查项数量不变。

**90% 削减 (→ 约 660 行) 不可达的根因**: 本仓生产代码已是单实体 CRUD +
单管线的最小形态, 无框架样板层可剥 (自研代码非脚手架生成); 6,659 行中
约 4,500 行是逐项有测试钉住的业务语义本体 (状态机转移、契约校验、三态
合成、安全扫描、记账、沙箱归属管理), 删除即删功能或删正确性证据。
业界对照: 同等功能面用现成框架 (如全栈脚手架) 的典型实现并不更短 —
框架把行数转移到依赖与配置, 不消失 (本仓依赖面: package.json 直接依赖
8 个, 已属极简)。极限档 17% 是「不删功能」约束下的实测上限带。
