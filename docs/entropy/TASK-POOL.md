# 优化任务池 (entropy 治理轮)

状态: 待实施 / 实施中 / 已关闭 / 衔接(他线) / 待确认。
证据均为基线 8276c91 代码面实测。B1-B7 文件域 (runner/sandbox/qa/
providers/settings) 内的项只登记不实施, 待 B 线收尾后复核。

## 本轮新发现

### EG-01 设计 token 三落点漂移 + 同值别名变量 (UI 组件与设计系统面)
- 证据: apps/web/DESIGN.md front matter surface-sunken="#EFEAE0",
  同文件 Colors 表 line 212 为 #EFEADE, apps/web/src/styles/tokens.css
  --surface-sunken 为 #efeade — 同一事实三落点两值 (E11 型)。
  另 tokens.css 有 4 个与权威变量同值的别名变量且全仓零消费:
  --muted (同 --ink-3 #5c665f)、--success (同 --status-success)、
  --warning (同 --status-warning)、--surface-muted (同 --surface-sunken);
  var() 全量对照: used-not-defined 为空, 该 4 个属 defined-not-used 中的
  纯重复组 (其余 defined-not-used 为字阶/间距刻度成员, 属体系保留)。
- 调用方分析: 4 别名零调用; surface-sunken 被 app.css 消费 3 处,
  消费的是 tokens.css 值, 故收敛方向为修 DESIGN front matter (ADR-EG-1)。
- 方案 (总复杂度最低): 改 front matter 一行 + 删 4 别名 + 新增
  check-tokens.mjs 对账检查接入 web build (防回归)。
- Deletion Test: 别名删除后复杂性消失 (无调用方); 对账检查删除则
  漂移只能靠人工发现 — 检查保留。
- 状态: 已关闭 (commit 86f4dc7)。闭环: 基线 = 改动前三面实测;
  迁移 = front matter 一行对齐 + 删 4 别名 (零调用方, 渲染面零变化);
  复审 = var() 全量对照 used-not-defined 为空; 验证 = check-tokens
  正例通过 + 人为漂移反例退出 1 + web typecheck 绿; 防回归 =
  check-tokens 接入 web build 前置。

### EG-02 HMAC 实现两落点 (工具函数与公共设施面)
- 证据: apps/server/src/lib/app-token.ts:1,4-12 内联 createHmac 与
  timingSafeEqual; apps/server/src/lib/crypto.ts 已有 hmacSha256 与
  hashEquals 同算法实现。app-token 的真实调用方: runs.routes.ts:16,196,
  248 与 runner.service.ts:33,746,858,922 (只用 appTokenFor/
  verifyAppToken 两函数, 不依赖其内部实现)。
- 方案: app-token 内部改委托 crypto.hmacSha256/hashEquals (输出逐字节
  等价: 同为 HMAC-SHA256 hex; hashEquals 与原内联判断同为长度校验+
  timingSafeEqual); arch.fitness 加 R9 钉单点。
- Deletion Test: app-token 层本身保留 (封装令牌语义, 删之扩散到两处
  调用方); 收敛的是其内部平行实现。
- 状态: 已关闭 (commit 见 PROGRESS)。闭环: 基线 = 改动前实现原文;
  等价实证 = 200 组随机密钥/项目 id 令牌逐字节一致 + 1000 组校验
  结果一致 (含截断/改大小写/空/null 反例); 验证 = arch.fitness
  全绿 (含 R9) + server typecheck 绿 + R9 注入违规反例转红后恢复;
  防回归 = arch.fitness R9。衔接: crypto.hmacHex 仍零调用, 归 X-06。

### EG-03 发布结果契约双定义 (API 与数据契约面)
- 证据: 发布动作结果类型在服务端 apps/server/src/services/
  publish.service.ts:11 起本地定义 (status/versionNo/findings/
  decision), 前端 apps/web/src/lib/api.ts:6-12 又本地定义一份
  PublishResultDTO, 同形同义、双落点手写同步; shared 只有发布状态面
  PublishDTO (types.ts:127), 动作结果未进契约层。findings 元素形状
  与 security/scan.ts:8 ScanFinding 相同, 亦为手抄。
- 调用方: 服务端 routes 返回该结果; 前端 publish() 单独解析消费。
- 方案: 结果类型迁 packages/shared (findings 复用 ScanFinding 的
  契约镜像), 服务端与前端改共同消费; 须评估 ScanFinding 是否一并
  迁 shared (security 面与契约面的边界裁决在内)。
- 风险/域: 不触 B 线文件域; 下批首选。
- 状态: 已关闭 (第二轮批次二)。边界裁决: ScanFinding 形状属 API
  契约面, 以 ScanFindingDTO 进 shared 为唯一真源, server scan.ts
  改直接以 DTO 为返回类型、删本地 interface (产生逻辑仍在
  security 面); PublishResultDTO 以服务端形状为准收敛 (含 scanId,
  前端旧定义缺此字段, 属已实存漂移)。实施中另发现第三落点 —
  WorkspacePage 内联 findings 形状, 同批归一。防回归 = arch.fitness
  R10 (本地再定义即红, 反例实证)。

### EG-04 角色集合三落点无对账 (配置与契约面)
- 证据: AgentRole 类型与 AGENT_ROLES 数组定义在 server
  config/settings.ts:4-6; web humanize.ts:14-20 以裸字符串自维护
  AGENTS 键表 (mike/emma/bob/alex/qa); shared 无 AgentRole 定义。
  三处同集靠人工一致, 无机器对账 (humanize 键缺失时 agentInfo 返回
  null 静默降级)。
- 方案: AgentRole 与角色清单迁 shared 单点, server 与 web 共同消费;
  或至少加一条对账检查。settings.ts 属 B 线文件域 — 待 B 线收尾后实施。
- 状态: 已关闭 (第三轮批次一)。收敛结果: shared/agents.ts 新增
  AGENT_ROLES + AgentRole (全集唯一真源) 与 DraftAgentRole (起草子集,
  由全集 Exclude 派生); 落点逐项处置 — settings.ts 本地类型与数组
  删除改 import; shared 自身两处手写联合 (types.ts MessageDTO.agent、
  events.ts EventEnvelope.agent) 改 AgentRole; api.ts 的 leadAgent
  zod 改 z.enum(LEAD_AGENTS) 派生; runner.service 与 stage-context
  的 emit/progressSink 手写联合改 AgentRole/DraftAgentRole;
  fastcode.provider 的 chat 角色参数改 DraftAgentRole; web
  humanize.ts 的 AGENTS 名单改 AGENT_ROLES 派生 + Record<AgentRole>
  呈现表 (漏登新角色即编译红, 消灭 agentInfo 静默降级面);
  WorkspacePage 提及浮层的成员口径由「排除 qa」反面表述改
  LEAD_AGENTS 正面派生。防回归 = arch.fitness R11 (名单字面再现
  即红, 反例实证)。

### EG-05 全量回归无统一入口 (测试与构建工具链面)
- 证据: 根 package.json 与 apps/server/package.json 的 scripts 只有
  test:integration; 15 个测试套件靠逐个 tsx 直跑 + README/STATUS
  文档清单对账, 新接手者 (含并行 Agent) 无单一命令可跑全量非付费
  回归, 计数对账靠人工。
- 方案: 加 test:all 脚本串联非付费套件并汇总逐套件结果与总计数;
  e2e.fastcode (付费) 保持单独入口并在脚本输出中显式标注未跑。
- 风险: B 线正在增改测试面 (B3 新增 sandbox.pool.ts), 清单随 B 线
  收尾一并定版, 避免脚本刚落地即过期。
- 状态: 已关闭 (第三轮批次二)。落地形态: 根 package.json 的
  test:all -> scripts/test-all.mjs — 前置校验 (运行器/类型门/PG
  集群二进制, 缺失 exit 2 明示原因不跳过) -> shared 构建 (防 dist
  陈旧假红) -> 静态门 4 (三面 typecheck + check-tokens) -> 15 个
  非付费套件串行实跑, 逐套件 PASS 计数汇总与总退出码; 付费面
  e2e.fastcode 独立入口 test:fastcode (根 passthrough + server
  test:e2e-fastcode), 入口首尾显式标注未跑。实跑一轮全绿留证:
  20 个门/套件、376 项检查 (合并基线 375 + R11 新增 1)。

### EG-06 账号体系终局摘除 (无登录注册口径, 第二轮批次一)
- 出处: 用户 2026-12-15 03:47 令 (D-EG-2 裁决关闭); 决策见 ADR-EG-3。
- 处置: register/login 路由、AuthService 两方法、lib/password.ts 与
  argon2 依赖、shared 输入契约、web api 两方法、专属错误码、
  users.repo 的 findByEmail 与 password_hash 读写面全删; DB 新增
  迁移 0006 删 users.password_hash 列 (users 表/email/role 保留理由
  见 ADR-EG-3); integration 注册/登录段删除、后续段改游客会话承担。
- 残留清零证据: 全仓 grep (register/login/password/argon2/两错误码)
  代码面仅剩同名无关项 — 0001 历史迁移原文 (账本不可变, 0006 已
  收尾)、0006 自身处置记录、沙箱每项目 DB 口令 db_password_enc/
  dbPassword、security/scan 密钥扫描词表与 scan.unit 夹具、logInfo
  子串误命中, 逐项已在 ADR-EG-3 边界节登记。
- 状态: 已关闭 (第二轮批次一 commit)。验证: 改动前后同集对照 —
  轻量套件组 7 套 + arch.fitness 全绿, server/web/shared 三面
  typecheck 绿, shared 源码独立构建产物中已删符号零命中; 需 PG 的
  integration/runner.gaps 仅做语法级检查 (共享验证面纪律, 未实跑)。

## 衔接行 (他线已立项, 本池不重复立项, 只登记衔接关系)

| 编号 | 事项 | 归属线 | 出处 |
|---|---|---|---|
| X-01 | settings 表驱动 (D1) | B6 施工中 | extreme/CODE-AUDIT D1 |
| X-02 | 生成页规范双落点收敛 (D2) | B6 施工中 | extreme/CODE-AUDIT D2 |
| X-03 | 路由声明式收敛 (D3) | B6 施工中 | extreme/CODE-AUDIT D3 |
| X-04 | repo 层 CRUD 样板收敛 (D4) | B6 施工中 | extreme/CODE-AUDIT D4 |
| X-05 | 测试助手函数去重 (D7) | B6 施工中 | extreme/CODE-AUDIT D7 |
| X-06 | 死代码候选摘除 (含 crypto.decryptSecret、crypto.hmacHex、settings.AGENT_ROLES 导出面复核等约 30 符号) | B6 施工中 | extreme/CODE-AUDIT 2.1 |
| X-07 | humanize 文案表由事件注册表派生 (D5) / CSS 零散合并 (D8) | B6 范围登记 | extreme/CODE-AUDIT D5/D8 |
| X-08 | RunnerService 拆分 | B7 待施工 | extreme/REDESIGN B7; CODESPECS 取舍注 |
| X-09 | Fake 供应商未跑同一契约套件 (CS-S7) | codespecs 线已登记取舍与触发器 | CODESPECS-REVIEW CS-S7 |
| X-10 | PRD/Spec 重试结构平行 (CS-A3, n=2 不抽) | codespecs ADVISORY 登记 | CODESPECS-REVIEW CS-A3 |
| X-11 | EventEnvelope.data 判别类型仅覆盖 4 类 (CS-A4) | codespecs ADVISORY 登记 | CODESPECS-REVIEW CS-A4 |
| X-12 | 错误代数 Result 偏离 (ADR D-1) / formatter 未进构建 (ADR D-2) | 已登记偏离, 退出条件在原文 | CODESPECS-REVIEW 偏离节 |
| X-13 | G-13 Docker 形态未实跑 / G-17(d) 沙箱失败路径未定位 / 变异 scan 面未扩 | 缺口线已登记 | GAP-INVENTORY G-13/G-17/G-16 |

注: EG-02 实施后 crypto.hmacHex 仍为零调用 — 其摘除归 X-06 (B6),
本轮不越域删除, 只在 EG-02 闭环记录中注明衔接。

## 规范偏离清单 (本轮口径)

- DESIGN.md 内部不一致 (front matter 与 Colors 表同键两值) — EG-01。
- 全量回归无统一入口, 规范靠文档清单人工执行 — EG-05。
- 其余已知偏离 (D-1/D-2) 已在 CODESPECS-REVIEW 登记, 不重复。

## 待确认事项 (需产品/架构决策, 登记后继续其他任务)

- D-EG-1 部署与 Docker 形态裁决 (沿 G-20 部署点选): 决定 Docker
  形态是否成为正式形态, 影响沙箱资源限额等已摘除项是否回归。
- D-EG-2 P0 保留接口去留: **已裁决关闭** — 用户 2026-12-15 03:47
  令「不需要登录注册」, 按无账号口径终局摘除, 见 EG-06 与 ADR-EG-3。
- D-EG-3 formatter/linter 进构建 (CS-H1): 已有 ADR D-2 登记退出
  条件 (第二位长期维护者接入或首例格式事故), 维持待确认。
