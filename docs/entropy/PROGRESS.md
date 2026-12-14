# 治理进度 (entropy 治理轮)

## 轮次记录

### 第一轮 (2026-12-15): 建图 + 清单 + 首批

- 基线: 主仓 HEAD 8276c91 (B5 落地时点; B6/B7 在主树施工中, 其文件
  域 runner/sandbox/qa/providers/settings 本轮实施批次全部避开)。
- 执行面: git worktree ~/workspace/atoms-demo-entropy, 分支 entropy-gov。
  worktree 的 node_modules 以符号链接借主仓各包 (pnpm 二进制缺失的
  环境绕行, 见 LESSONS-GUARD 既有口径); @atoms/shared 经主仓 dist
  解析 — 本轮批次不改 shared 源码, 该绕行不影响结论面。
- 基线行为证据 (改动前, worktree 内复跑): arch.fitness 全绿;
  轻量套件组 settings.unit / qa.synth / scan.unit / page.render /
  codegen.snapshot / provider.contract / pool.unit 逐套 ALL GREEN。
  需 PG 集群的套件 (integration/e2e 系/runner.gaps/ui-fullchain)
  未在 worktree 复跑: 其集群与端口属 B 线共享验证面, 按单写者纪律
  不另起; 本轮批次的验证面以类型检查 + 静态适应度 + 等价性脚本 +
  轻量套件组承担, 该边界如实登记。
- 产出: MAP.md (架构地图/状态所有权/数据流)、TASK-POOL.md (新发现
  EG-01..EG-05 + 衔接行 X-01..X-13 + 待确认 D-EG-1..3)、ADR-LOG.md
  (ADR-EG-1/2)。
- 首批: EG-01 + EG-02 (见下节逐批记录)。

## 逐批记录

(每批: 基线 -> 迁移 -> 删旧 -> 复审 -> 验证 -> 防回归约束, 逐批回写)

### EG-01 设计 token SSOT 收敛 (commit 86f4dc7)
- 基线: 三落点实测 — DESIGN front matter #EFEAE0 vs DESIGN Colors
  表与 tokens.css #EFEADE; 4 别名 var() 全仓零消费实测。
- 迁移与删旧: front matter 对齐 #EFEADE (ADR-EG-1, 渲染面零变化);
  删 --muted/--success/--warning/--surface-muted 四个同值别名。
- 复审与验证: check-tokens 正例通过; /tmp 副本注入漂移反例退出 1
  (能抓); web typecheck 绿; 改动后轻量套件组与对账复跑全绿。
- 防回归: apps/web/scripts/check-tokens.mjs 接入 web build 前置
  (映射一致/同值组白名单/var 引用有定义 三检)。

### EG-02 app-token HMAC 单点收敛
- 基线: 改动前 app-token.ts 原文留存于等价脚本内作基线实现。
- 迁移与删旧: appTokenFor 改委托 crypto.hmacSha256, verifyAppToken
  改委托 crypto.hashEquals; 内联 createHmac/timingSafeEqual 删除。
  app-token 模块保留 (Deletion Test: 删之令牌语义扩散到两处调用方)。
- 复审与验证: 等价脚本 200 组令牌逐字节一致 + 1000 组校验结果
  一致; arch.fitness R9 正例绿、向 app-token 注入 createHmac 反例
  转红、还原后复绿; server typecheck 绿。
- 防回归: arch.fitness R9 (密码学原语只许 lib/crypto.ts)。

## 第一轮收尾对账

- worktree 提交链: 62fb39b (基建) -> 86f4dc7 (EG-01) -> EG-02 ->
  本回写提交; 主仓工作树未动 (仅只读 git log/status 取证)。
- 全量回归口径对账: 基线 276 项中, 本轮在 worktree 实跑面 =
  arch.fitness (9 规则) + 轻量套件组 7 套 + web/server typecheck +
  check-tokens; 需 PG 集群的套件未复跑 (共享验证面单写者纪律,
  见本文件第一轮记录的边界登记), 故不宣称 276 项全量复跑 — 本轮
  批次的行为等价由等价脚本与静态门承担, 与批次风险面相称。
- 下一轮候选: EG-03 (发布结果契约迁 shared, 下批首选);
  EG-04/EG-05 待 B 线收尾后解锁。

## 轮次记录 (续)

### 第二轮 (2026-12-15): 无登录终局 (批次一) + 发布契约收敛 (批次二)

- 基线: worktree HEAD 2921772 (第一轮收尾); 改动前基线复跑 —
  arch.fitness + 轻量套件组 7 套全绿, server/web/shared 三面
  typecheck 全绿 (本轮会话内实测)。
- 批次一 EG-06 (用户 03:47 裁决优先): 见下节。

## 逐批记录 (第二轮)

### EG-06 账号体系终局摘除 (批次一)
- 基线: 全仓 grep 落点清单 — 路由/service/hasher/shared 契约/web
  api/装配 (index.ts 与 runner.gaps.ts 两处构造点)/integration
  测试段/迁移 0001 的 password_hash 列, 逐项分类为账号本体与同名
  无关 (沙箱 DB 口令、扫描词表)。
- 迁移与删旧: 见 TASK-POOL EG-06 处置节与 ADR-EG-3; 测试改写 =
  integration 删注册/登录 4 项检查、后续 CSRF/项目/幂等/列表/登出
  段改由游客会话承担 (anonCookie), 匿名金路成为唯一会话来源;
  runner.gaps 同步构造签名。
- 复审与验证: 残留 grep 代码面清零 (同名无关逐项登记); shared
  源码独立 outDir 构建产物中 registerInput 零命中 (防主仓旧 dist
  掩盖); 改动后轻量套件组 7 套 + arch.fitness 全绿、三面
  typecheck 绿; integration/runner.gaps 语法级检查通过 (需 PG,
  按共享验证面单写者纪律未在 worktree 实跑, 不宣称该两套实跑)。
- 防回归: 无账号体系属删除型收敛, 防回归面 = 本节残留 grep 清单
  与 shared 契约面; 后续轮次扫描沿用同一 grep 口径复查。
- 附带处置: pnpm-lock.yaml 的 argon2 三段条目已手工精准删除并过
  YAML 解析校验; 其传递依赖 (@phc/format 等) 的孤儿条目待主仓
  合并时以 pnpm install 终局对账 (worktree 环境无 pnpm 二进制)。

### EG-03 发布结果契约收敛 (批次二)
- 基线: 三落点实测 — publish.service 的 PublishResult (含 scanId)、
  web api.ts 的 PublishResultDTO (无 scanId, 已漂移)、WorkspacePage
  第 65 行内联 findings 形状; ScanFinding 仅 scan.ts 定义、
  publish.service 消费。
- 迁移与删旧: shared/types.ts 新增 ScanFindingDTO 与
  PublishResultDTO (唯一真源); scan.ts 删本地 ScanFinding 并以 DTO
  为 scanAppFiles 返回类型; publish.service 删本地 PublishResult,
  返回类型改 PublishResultDTO; web api.ts 删本地 DTO 改 import;
  WorkspacePage 的 useState findings 改 ScanFindingDTO。三处旧定义
  全部删除, 无平行保留。
- 复审与验证: 本地定义 grep 仅剩 shared 两处; worktree 内重建
  shared dist 后产物含新 DTO; 因 node_modules 整体借主仓、默认
  typecheck 解析落主仓旧 dist (批次一同型掩盖面), 本批改用临时
  tsconfig 以 paths 映射 worktree shared 源码做真源码面验证 —
  server/web 双面全绿 (临时配置验后删除, 不入仓); 轻量套件组
  7 套 + arch.fitness 全绿 (scan.unit 覆盖扫描形状面)。
- 防回归: arch.fitness 新增 R10 — server/web 源码再现
  interface PublishResult*/ScanFinding* 本地定义即红; 向 web api.ts
  注入反例实证转红、还原复绿。
- 边界: 需 PG 的 e2e-p2 发布场景未在 worktree 实跑 (共享验证面
  纪律), 发布链行为等价由类型面 + scan.unit + 既有 e2e 证据承担,
  不宣称全量复跑。第二轮两批至此收尾; 下一轮候选 EG-04/EG-05
  仍待 B 线收尾解锁。

### 合并轮: entropy-gov 合入主仓 (2026-12-15)
- 合并提交 40fb509 (master e9aa1b4 之上)。零文本冲突;
  WorkspacePage.tsx 自动合并经语义复核为真并集 (EG-03 DTO
  类型化 + B6 EVENT_TYPES 单点)。治理四文件随分支入主仓。
- 合并树全量对账: 16 套件全绿零红 (逐套件计数见主仓
  docs/STATUS.md「治理分支合并轮」节); arch.fitness R1–R10
  并集全绿; 三面 typecheck 全绿 (shared dist 重建后, 陈旧
  构建产物非代码缺陷)。
- 基线变更登记: integration 检查项 17 → 13 (EG-06 删
  register/login 4 项), 为合并后新基线。
- 锁文件: pnpm 10.28.0 经 npx 恢复, 隔离副本 frozen
  lockfile 校验通过; argon2 孤儿条目合并结果零残留。
- 匿名金路: ui-fullchain 69/69 + e2e.fastcode 2 例全绿,
  EG-06 删账号路径未伤游客金路 (实证)。
- 本 worktree 保留, 下一轮治理 (EG-04/EG-05) 在此继续。

## 轮次记录 (续二)

### 第三轮 (2026-12-15): 角色集合收敛 (批次一) + 全量回归统一入口 (批次二)

- 基线: worktree 先 merge master (ace368a, 治理一二轮已合入) 更新
  基线, 再开工; 改动前基线复跑 — arch.fitness + 轻量套件组 9 套
  (settings.unit / qa.synth / scan.unit / page.render /
  codegen.snapshot / provider.contract / pool.unit / sandbox.pool +
  arch.fitness) 全绿 (本轮会话内实测)。
- 验证环境注记: 本轮改动 shared 源码, worktree 的 node_modules
  借主仓解析会落主仓旧 dist (EG-03 同型掩盖面); 本轮改法 =
  worktree 内重建 shared dist + apps/server 与 apps/web 的
  node_modules 改 overlay 目录 (条目仍链回主仓, 唯 @atoms/shared
  指向 worktree packages/shared), 运行时实测解析落 worktree 新
  dist 后再跑套件。overlay 为未跟踪本地结构, 收尾恢复原符号链接。

### EG-04 角色集合三落点收敛 (批次一)
- 基线: 三落点实测 — settings.ts:4-6 本地 AgentRole 联合 +
  AGENT_ROLES 数组; web humanize.ts:14-20 AGENTS 键表自维护;
  shared 无全集定义 (仅 LEAD_AGENTS 子集)。另普查出同集手写面:
  shared 自身 types.ts/events.ts 两处内联联合、api.ts leadAgent
  zod 字面、runner.service/stage-context/fastcode.provider 三处
  子集联合 ("emma"|"bob"|"alex")。
- 迁移与删旧: 见 TASK-POOL EG-04 收敛结果节。全集与子集均归
  shared 单点: 全集 AGENT_ROLES/AgentRole、主导子集 LEAD_AGENTS
  (既有)、起草子集 DraftAgentRole (Exclude 派生不另立名单);
  各落点旧定义全部删除, 无平行保留。humanize 呈现表改
  Record<AgentRole, ...> 逐键登记 + AGENT_ROLES.map 派生顺序 —
  shared 新增角色而 web 漏登由静默 null 降级变为编译红。
- 复审与验证: 改动后同集对照 — 轻量套件组 9 套全绿; shared /
  server / web 三面 typecheck 全绿 (解析落 worktree 新 dist);
  check-tokens 通过; 角色名单字面 grep 在 server/web 源码零命中
  (shared 除外)。
- 防回归: arch.fitness 新增 R11 — server/web 再现角色联合或名单
  数组字面即红; 向 server lib/log.ts 注入本地联合反例实证转红、
  还原复绿。

### EG-05 全量回归统一入口 (批次二)
- 基线: 无统一入口 — 15 个非付费套件靠逐个 tsx 直跑 + README/
  STATUS 文档清单人工对账 (合并轮口径 375 项); 付费 e2e.fastcode
  22 项另行实跑。
- 迁移: 新增 scripts/test-all.mjs 并接根 package.json 的 test:all;
  server 补 test:e2e-fastcode、根补 test:fastcode passthrough
  (付费面独立入口成形)。入口构成: 前置校验 -> shared 构建 ->
  静态门 (三面 typecheck + check-tokens) -> 15 套件串行; PG 集群
  沿各套件既有手工集群自举 (harness/integration 的 /opt/atoms-pg
  路线), 入口只校验二进制在位, 缺失即 exit 2 并明示受影响套件
  与恢复路径, 不运行任何套件、不作跳过处理 (失败路径以改指
  PG_BIN 的副本实证)。
- 复审与验证: 入口实跑一轮全绿 — 20 个门/套件全 PASS, 逐套件
  计数与合并基线逐项一致 (arch.fitness 11 = 基线 10 + R11;
  integration 13、e2e 96、e2e-p2 45、e2e-p3 14、ui-fullchain 69
  等), 合计 376 项; 总耗时约 80 秒。计数口径 = 运行时 PASS 行
  计数 (ui-fullchain 用其 DONE 汇总 pass= 值)。
- 防回归: 入口本身即防回归面 — STATUS「全量回归统一入口」节
  已回写口径 (见主仓 docs/STATUS.md); 后续新增套件须同批把
  套件名加入 scripts/test-all.mjs 的 SUITES 清单, 否则全量口径
  与实跑面脱节的风险在该节登记。
- 第三轮收尾: 两批均合回主仓 (合并纪律同前两轮: --no-ff、
  语义复核自动合并文件、合并树复跑受影响套件); worktree 的
  node_modules overlay 在合并验证后恢复原符号链接形态。

### 合并轮: 第三轮 entropy-gov 合入主仓 (2026-12-15)
- 合并提交 6692ff3 (master ace368a 之上, --no-ff)。基线即
  ace368a 本身, 零冲突、零自动合并文件 (17 文件: EG-04 十三
  文件 + EG-05 入口/清单/文档)。
- 合并树全量对账: 以新入口 test:all 在主仓实跑 — 20 个门/套件
  全 PASS, 376 项检查, 与 worktree 内实跑逐项一致 (arch.fitness
  11 含 R11; integration 13、e2e 96、ui-fullchain 69 等)。
  首跑曾被整机瞬时内存压力 SIGKILL 中断 (无套件失败行), 重跑
  全绿 — 环境面, 非合并缺陷。
- 入口自带的 shared 构建已刷新主仓 dist, EG-04 的 AGENT_ROLES
  在主仓产物面在位 (合入后 typecheck 三面由入口静态门实证)。
- worktree ~/workspace/atoms-demo-entropy 保留 (node_modules
  overlay 已恢复原符号链接形态), 后续治理轮继续用。
