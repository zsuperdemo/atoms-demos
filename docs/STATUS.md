# Atoms-Demo 状态账 (P1 简单核, 2026-12-14)

> 体例注记（2026-12-15 全链路梳理 G-DOC-4）：本文件按轮次逐段追加，
> 早期轮次的数字与口径会被后续轮次更新；同一事项前后表述冲突时，
> 以文件后部较新轮次的记录为准，文件头部的首轮内容只作历史留痕。

## 核心链形态 (已落地并 E2E 全绿)

游客静默会话 (无登录页, 22:24 令) → 建项目 → 一句话需求 → Mike 路由 (含澄清回合 N01)
→ Emma PRD → 计划确认面 (N02: PRD/Spec 双摘要同屏、一次确认、可分项驳回)
→ Bob Spec → 确定性 codegen → Alex 生成单实体 CRUD → 子进程沙箱运行
→ 工作区三栏 (对话/时间线 SSE/预览 iframe) → 数据进项目专属 PG schema
→ 刷新/沙箱重启后仍在 → git 成版本 (版本卡四要素 N03)。

## 验收证据

- E2E (apps/server/tests/e2e.ts, 真实 PG 手工集群 + 真实 HTTP + 真实子进程沙箱, FakeProvider):
  96 项检查 ALL GREEN。5 样例逐例全程走完 (待办/记账/图书/留言含澄清回合/库存含自动确认),
  每例含: 双审批点、预览 POST/GET 交互、沙箱重启后数据仍在、PG 直查行在、版本卡四要素。
  附加: SSE Last-Event-Id 续传无重复、审批超时释放名额、stop→cancelled 后可再建、
  reject→cancelled、文件上传白名单 (csv 过 / exe 422)。
- P0 集成测试: ALL INTEGRATION CHECKS PASSED (无回归)。
- codegen 快照: ALL CODEGEN CHECKS PASSED (同一 Spec 两次字节一致, 哈希钉住)。
- Provider 契约 (tests/provider.contract.ts, 本地 stub): 11 项 ALL GREEN。
- FastCode 真实冒烟 (2026-12-14, 一次最小调用): 经 FastCodeProvider.draftPrd 直调
  https://fastcode.world/v1/chat/completions, 模型 claude-haiku-4-5 (LLM_MODEL 默认值),
  客户端为 Node fetch (undici, 默认 UA; 未遇 Cloudflare 指纹 403, 该问题为 Python urllib
  指纹特有, 见 LESSONS-GUARD F5)。结果: PRD 经 prdSchema 校验通过 (title=待办事项管理应用,
  entity=todo_item, 12 字段), usage 落账 prompt=4421 / completion=2693 tokens。

## 形态差异登记 (本批形态 vs 生产形态, 不伪造)

- 沙箱: 本机子进程隔离 (独立工作目录 + 端口账本 + /proc 归属登记) — 生产形态为
  Docker 沙箱 (v3 第八章), P2 落地; 本批不伪造 Docker。
- 生成应用数据面: 子进程零依赖运行时经平台内部 API (/internal/apps/:id/data,
  HMAC 令牌) 访问项目专属 PG schema; Docker 形态改为应用直连项目库。
- LLM 默认: DeterministicFakeProvider 为测试替身 (明确标注, 不冒充真实智能);
  FastCodeProvider 已实现并经契约测试 + 一次真实冒烟, 经 LLM_PROVIDER=fastcode 切换。
- 限额 (N10): 上传单文件上限在边界强制校验; 沙箱 CPU/内存登记值已随
  G-12 摘除 (子进程形态无真实限制手段, Docker 形态不实跑, 无消费点)。
- 额度 (22:31 令): 不设 run 预算硬上限; runs.budget_cny 只作记账口径;
  用量 (token/调用数) 记 run.state.usage, 记账失败不拦截生成;
  防失控只保留技术上限: 单 run 步数上限 (PIPELINE_MAX_STEPS_PER_RUN, 默认 64)
  与单次请求超时 (B1 起按段标定: LLM_TIMEOUT_PRD_MS/SPEC_MS/BUILD_MS/ITERATION_MS,
  默认 120s/180s/300s/120s; 旧 LLM_REQUEST_TIMEOUT_MS 单值口径已删除)。
- 模型档位 (N08): 界面只暴露已实现档位; 供应商与模型由服务端配置决定
  (LLM_PROVIDER / LLM_MODEL)。专用 key 已切 default 分组 (57 模型可用),
  按 Agent 角色分模型为 P2 配置扩展 (端口与注册表已支持, 业务代码不硬编码模型名)。
- QA: P1 为冒烟门; P2 已升级为三态判定 (见文末 P2 节), 版本卡 testResult
  detail 三项 (smoke/contract/ui) 记真实三态结论, unknown 单列计数 (G2)。

## 已知缺口 (登记, 不静默)

- awaiting_destructive / repairing 状态: 转移表留位 (docs/state-machine.md), 本批不实现
  (简单核无破坏性迁移与修复回路)。
- 审批超时只释放名额不终结 run; 迟到 approve 抢名额失败以 SLOT_LOST 关旧 run。
- SSE 续传: HTTP 层以 ?after= 查询参数承载 Last-Event-Id 同等语义 (浏览器 EventSource
  不能自设请求头); 契约测试按该形态验证 seq 无重复续传。
- 预览 URL 为本机 127.0.0.1 直连端口 (子进程形态); 生产形态经平台反代, P2 随 Docker 沙箱落地。

## 规格变更登记

- 22:24 无登录令: Web 已移除登录/注册界面与路由守卫, 打开即用 (静默 guest 会话);
  P0 邮箱密码接口代码保留在服务端, 不接入界面、不作任何 API 前提。
- 22:28 范围收紧令: 非核心项一律不做 (见交接包未决清单「用户令砍除」组), 不再顺延。
- 对齐附录 N01-N10: 全部落地 (N10 限额执行面按形态分工, 见上)。N18 文档回写已完成
  (定案稿 R9 行关闭、第七节第 4 项销项)。

## P2 批次 (2026-12-14 落地)

核心面六项全部落地并有实测证据 (全量回归: P0 集成 / codegen 快照 / Provider
契约 17 / QA 合成 6 / 扫描单元 6 / P1 E2E 96 / P2 E2E 34, 全部 exit 0):

1. **对话迭代 run**: createRun 按项目有无版本派生 kind (create/iterate); 迭代
   基线 = 当前版本 run 的 PRD/Spec 工件; Emma 走 draftIterationPrd (Fake 为
   确定性字段解析, FastCode 为迭代提示词), 实体名变更判契约失败, Bob 表名以
   基线归一; build 只补新增列 (codegenAddedColumnsSql), 既有数据行不动。
2. **版本回滚**: POST /versions/:no/rollback — 只动代码面 (git checkout app
   路径 + 实体设置恢复 + 沙箱重启), 数据面不动; source=restore 新行落账,
   锚点 = 回滚系统消息 (进对话流); 有活跃 run 拒绝 (RUN_ACTIVE)。
3. **QA 三态合成**: smoke/contract/ui 三探针在真实预览面取证, QaJudgePort
   合成 (fail 一票否决 / abstain 单列不压 fail / 全 pass 才 pass); 报告落
   qa_report 工件 + qa.judged 事件; abstain → succeeded_with_issues 终态。
   contract/ui 由 not_run 转实跑。探针期望形按线面规范形派生 (LESSONS-GUARD G5)。
4. **基础发布 + 安全扫描门**: POST /publish — deployments one-live 落账,
   发布面 = 版本 preview_url (本机形态); 扫描 (私钥块/sk-/AKIA/ghp_/密钥赋值,
   占位与 env 引用豁免) 有发现默认 409 blocked, Resolve All (清除后复扫,
   记 resolved) 与 Publish Anyway (显式确认, 记 publish_anyway) 两路,
   全部决策进 security_scans 账。
5. **按角色分模型**: Settings LLM_MODEL_MIKE/EMMA/BOB/ALEX/QA (缺省回落
   LLM_MODEL), FastCodeProvider 按方法路由角色 (draftPrd/draftIterationPrd→emma,
   draftSpec→bob, draftAppPage→alex), modelForRole 可观测; 契约测试覆盖。
6. **FastCode 真实 E2E 小样** (tests/e2e.fastcode.ts, claude-sonnet-5):
   待办 42.3s / 记账 45.2s, 两例 run succeeded, PRD/Spec 工件 schema 校验通过,
   QA 三项全 pass, usage 落账 (各 3 次调用, prompt 约 19.5k tokens),
   预览 CRUD + 沙箱重启后数据仍在。

形态差异与未决 (P2 新增登记):
- 发布面为本机预览地址 (子进程沙箱形态); 生产形态的独立部署地址随 Docker
  沙箱形态落地, 本批不伪造。
- repairing 修复回路仍未实现: QA fail 直接终局; 待真实失败样本出现后再立项
  (状态机文档已登记规则)。
- 对齐附录 N11 (@ 指定/切换智能体) / N13 (模板文件存储) / N14 (生成应用
  邮箱+会话认证) / N15 (项目缩略图) 不在本批六项范围内, 未做, 登记待后续
  批次按核心面优先级排期; N12 (回滚+对话锚点) 本批已落地。
- 测试环境依赖: E2E harness 按 D4 口径用 /opt/atoms-pg 手工集群 (atomspg
  用户); 本轮环境重建步骤 (复制 embedded-pg native + ldconfig 注册 lib)
  已实测可复现。

## P3 批次 (2026-12-14 落地)

1. **N11 @ 指定/切换智能体**: createRunInput 新增 leadAgent 字段 (枚举
   mike/emma/bob/alex, QA 为判定环节不入候选); 服务端解析优先级 =
   显式字段 > 需求文本开头 @ 前缀 (parseLeadMention, 大小写不敏感) >
   缺省 mike。主导者存 runs.state.leadAgent (单点真源), RunDTO 投影
   回读; 被指定者担任路由步执行与署名、澄清/弃权消息署名, 并在指定时
   发主导解说消息进对话流; 其余协作分工不变。前端: 需求输入 @ 候选
   浮层 (选中清除 @ 片段并显示主导 chip)、时间线标注本轮主导者、
   澄清检测不再绑 mike 署名。证据: tests/e2e-p3.ts 14 项全绿
   (@Bob 文本指定 / 缺省 mike / 字段指定 emma / qa 被 422 边界拒绝)。
2. **全链最终回归**: P0 集成 17 / codegen 快照 8 / Provider 契约 17 /
   QA 合成 6 / 扫描单元 4 / P1 E2E 96 / P2 E2E 34 / P3 E2E 14 /
   FastCode 真实 E2E 2 例, 全部 exit 0, 无红项 (总表见
   docs/SUBMISSION.md)。订正: P2 节记「扫描单元 6」与实测不符,
   scan.unit.ts 实际检查为 4 项 (其中一项合并断言三条命中规则),
   以本批实测为准。
3. **交付文档**: README 整篇更新 (架构/核心链/金路/测试口径,
   金路经本批实测走通); docs/HIGHLIGHTS.md (亮点六项 + 难点七项,
   只记实测发生过的); docs/SUBMISSION.md (硬性要求逐条对照与
   未做项清单)。
4. **工作区界面终检**: chrome-headless-shell + CDP 真实浏览器走查
   20 项全绿 (项目列表→建项目→工作区→@ 浮层→生成→版本卡→发布门;
   无登录页残留、无空白页、--primary 与字体栈同 DESIGN 定调一致),
   证据在 docs/ui-check/ (5 截图 + 5 DOM 文本)。终检首跑发现并修复
   一处真实缺陷: 浏览器写操作被 Origin 校验拒绝 (根因与处置见
   docs/HIGHLIGHTS.md 难点 3 与 LESSONS-GUARD G6), 修复面 =
   compose PUBLIC_ORIGIN 默认值 + .env.example 注记, 复验全绿。

P3 后未决 (登记, 不静默):
- 对齐附录 N13 (模板文件存储) / N14 (生成应用邮箱+会话认证) /
  N15 (项目缩略图) 仍未做, 按核心面优先级后续排期; N11 本批已落地,
  N12 已于 P2 落地。
- N16 发布安全扫描门本体已随 P2 落地; P3 发布子系统 (slug 子域名 /
  暂停取消发布 / 独立部署地址) 属 22:28 范围令砍除面, 不做。
  分享链接/数据库浏览/自定义域名/压测设施同令不做, 不排期。
- Docker 沙箱形态、compose 本机实跑: 维持 P1/P2 节登记口径不变
  (2026-12-15 补静态校验: compose/Dockerfile 五面一致, 实跑仍
  UNOBSERVED, 见 GAP-INVENTORY G-13)。

缺口修复轮 (2026-12-15, 全代码盘点 20 项逐项处置, 真源
docs/code-audit/GAP-INVENTORY.md):
- 已修复: G-02 日期本地可读呈现 (模板与 PAGE_SYSTEM 同规);
  G-03 repairing 修复回路 (QA fail 后 Alex 按问题清单修复 + 复检
  一次); G-04 awaiting_destructive 破坏性变更确认门 (确认/拒绝
  剔除/自动确认三路); G-05+G-06 成本记账链 (单价表配置面折算
  cost_cny 落账, 项目列表页人话用量呈现); G-14 .env.example
  键集补齐; pg 连接池 error 监听与自愈 (UI 测试登记项)。
- 已摘除 (枚举面与行为对齐): G-07 jobs 表 (迁移 0005) 与状态机
  文档进程内执行口径; G-08 Result/ok/err; G-09 stopping 相位;
  G-10 kind 的 fix/question (CHECK 与类型收窄 create/iterate);
  G-11 decision 的 revise; G-12 沙箱 cpuCores/memoryMb 登记值;
  G-18 runs.trace_id 死列。
- 测试面: G-17 补测三项 (delivering git 重试 — 此前无实现, 已补
  commitWithRetry 上限 3 次; answering 供应商失败出口; 数据 API
  PUT 路径), (d) 沙箱启动失败路径保持 UNOBSERVED; G-16 有界
  手工变异 11 条全被抓 (docs/code-audit/MUTATION.md)。
- 已复验: G-15 FastCode 真实 E2E 2 例全绿 (新 PAGE_SYSTEM +
  记账链真实落账 costCny 0.984); 全量回归 11 套件 256 项全绿,
  server/web 双 typecheck 0。
- 不做/待用户: G-19 (N13/N14/N15) 用户已裁决不做; G-20 项目
  链接 (部署点选未回复) 与自我介绍视频 (须用户本人录制)。

## codespecs 架构打磨轮 (2026-12-15, HEAD 见 git log)

- 审计: docs/code-audit/CODESPECS-REVIEW.md — 按 codespecs 道 17 条
  与文法 13 句式逐项核, HARD 5 / SCORED 8 / ADVISORY 8; 偏离登记
  D-1 (错误代数 throw AppError 口径) 与 D-2 (formatter 未进构建)。
- 已修 9 项 (逐项一 commit, 重构与行为变更分开): PATH 经 Settings
  单点捕获; 配置校验补齐 (端口段交叉校验 + 角色模型超长点名,
  新增 settings.unit 12 项); 角色模型解析单点真源; runner step
  类型逃逸 (as never) 清除; QA 三探针抽独立模块 (runner
  1102 -> 991 行); 日志单点 lib/log.ts; codegen 死条件清除;
  draftIterationPrd 端口改必填; 架构适应度套件 arch.fitness
  8 项落地 (依赖方向 + env/日志单点, 反例自检可红)。
- 回归: 基线 256 项保绿 + 新增 20 项 = 276 项全绿; 三面包
  typecheck 0。runner.gaps 首跑因他线基准集群占用其写死端口
  55437 在自举阶段崩 (0 项执行, 环境面撞车非回归), 已在隔离
  副本平移端口原样复跑全绿, 仓库测试文件未动。
- 机器门注记: code_design_lint.py 只覆盖 Python, 对本仓 TS 文件
  全部 SKIP (退出码 0 但 0 文件受检); 实际机器门为 tsc strict +
  arch.fitness + 测试套件。

## 极致化可落地子集 B1–B7 (2026-12-15, HEAD 见 git log)

- 逐批结果与量级对照: docs/extreme/IMPLEMENTATION.md (本轮唯一对账面)。
- B1 正确性: 超时按段标定 + 失败步错误摘要落账与前端可达; 默认配置
  e2e.fastcode 2 例全绿 (修复默认 60s 截断 build 段缺陷)。
- B2 QA 并行 + 事件单语句落库: 事件写 0.85 → 0.42 ms/条 (2.0×);
  整轮墙钟收益约 20–30ms (预期 −60–100ms 系高估, 已分类)。
- B3 沙箱常驻池: 池命中 build 步 16–64ms (冷启约 230ms); 回池账本
  释放与状态清理有 sandbox.pool 15 项钉住 (数据零串扰)。
- B4 流式透传: step.progress 增量字数事件 + 前端折叠呈现; 真实 2 例
  流式下 usage 落账完整。
- B5 前缀缓存: 系统提示词字节级稳定钉死 + cachedTokens 观测面;
  真实 2 例缓存命中率 71%/80% (VERIFIED), 延迟收益 CLAIMED。
- B6 代码收敛: 生产净 −13 行 / 测试净 −119 行; 中档目标未达 —
  审计估算基于打磨前形态, D1/D2/D3/D8 经实测复核不实施 (逐项对账
  在 IMPLEMENTATION.md)。
- B7 runner 拆分: 1028 → 644 行 + services/runner/ 五模块, 纯重构。
- 收尾复测: 16 套件全绿 (检查项累计约 310, 基线 276); 基准总复跑
  Fake 全链路稳态 785–814ms/轮 (基线 779–831), 沙箱重启 p50 330ms
  (基线 445), API p50 1.7–4.9ms (基线 4.3–7.0), bundle JS 181.2 kB
  (基线 180.6); e2e.fastcode 默认配置 2 例全绿 (60.9s/48.2s)。

## 治理分支合并轮 (2026-12-15, merge 40fb509)

- 合并: entropy-gov (基线 8276c91, EG-01/02/03/06 四批 + 治理基建)
  合入 master (e9aa1b4)。git ort 策略零文本冲突; 唯一自动合并文件
  WorkspacePage.tsx 经语义复核为真并集 (EG-03 的 ScanFindingDTO
  类型化与 B6 的 EVENT_TYPES 单点同时在位)。arch.fitness 合并后
  R1–R10 并集全绿 (主仓 R1–R8 + 治理侧 R9/R10)。
- 锁文件: pnpm 经 npx 恢复 (10.28.0), 在 /tmp 隔离副本以
  `pnpm install --frozen-lockfile --lockfile-only` 校验通过 —
  合并后锁文件与四份 workspace 清单一致; argon2 孤儿条目在合并
  结果中为零 (grep 全仓零命中, 含 package.json 与源码)。
- 全量对账 (合并树实跑, 16 套件全绿零红): settings.unit 18 /
  qa.synth 6 / scan.unit 4 / page.render 10 / codegen.snapshot 8 /
  provider.contract 28 / pool.unit 2 / arch.fitness 10 /
  sandbox.pool 14 / runner.gaps 38 / integration 13 / e2e 96 /
  e2e-p2 45 / e2e-p3 14 / ui-fullchain 69 / e2e.fastcode 22。
  计数口径注记: 上表为各套件运行时 PASS 计数实测; 与 B7 收尾
  「约 310 项」的差异源于计数口径 (断言行计数 vs 场景计数),
  非检查项增减。唯一实质增减: integration 因 EG-06 删除
  register/login 4 项检查 (register 201 / 重复 409 / 错密码 401 /
  登录 200), 由 17 项降为 13 项, 此为新基线。
- typecheck: 三面全绿。注记: 首跑 server/web 报 ScanFindingDTO /
  PublishResultDTO 缺失, 根因为主仓 packages/shared/dist (git
  忽略的构建产物) 未随 EG-03 源码更新重建; 重建 dist 后全绿 —
  属构建产物陈旧, 非合并代码缺陷。
- 匿名金路抽验: ui-fullchain 浏览器面 69/69 (游客会话建项目 →
  生成 → 发布全程), integration 匿名金路与 e2e.fastcode 真实
  2 例同轮全绿 — EG-06 删除账号路径未伤金路。
- worktree ~/workspace/atoms-demo-entropy 保留, 后续治理轮继续用。

## 全量回归统一入口 (entropy EG-05, 2026-12-15)

- 入口: 仓库根 `pnpm test:all` (node scripts/test-all.mjs)。构成:
  前置校验 (tsx/tsc 在位 + /opt/atoms-pg 原生 PG 二进制可执行;
  缺失即以明确原因 exit 2 中止, 不运行任何套件、不静默跳过)
  -> shared 构建 (防 dist 陈旧假红, 合并轮实证教训) -> 静态门
  (shared/server/web 三面 typecheck + check-tokens) -> 15 个
  非付费套件串行实跑, 逐套件输出检查数/结果/耗时与总退出码。
- 套件清单 (与 scripts/test-all.mjs 的 SUITES 同源, 新增套件须
  同批登记入清单): arch.fitness / settings.unit / qa.synth /
  scan.unit / page.render / codegen.snapshot / provider.contract /
  pool.unit / sandbox.pool / integration / runner.gaps / e2e /
  e2e-p2 / e2e-p3 / ui-fullchain。
- 计数口径: 运行时 PASS 行计数 (ui-fullchain 用其 DONE 汇总的
  pass= 值); 第三轮实跑基线 = 376 项 (合并轮 375 + EG-04 的
  arch.fitness R11 新增 1)。
- 付费面: e2e.fastcode 不在 test:all 内, 独立入口
  `pnpm test:fastcode`; test:all 输出首尾显式标注未跑。

## 治理第三轮合并 (2026-12-15, merge 6692ff3)

- EG-04 角色集合收敛: AGENT_ROLES/AgentRole/DraftAgentRole 归
  shared 单点, server/web/shared 自身的内联角色联合与本地名单
  全删改派生; humanize 呈现表以 Record<AgentRole> 钉键集 (漏登
  即编译红); arch.fitness 新增 R11 守门 (反例实证)。
- EG-05 全量回归统一入口已落地并回写上节口径; 合并树以
  test:all 实跑对账: 376 项全绿 (基线 375 + R11 新增 1),
  e2e.fastcode 付费面仍走独立入口, 本轮未跑。

## 发布门增强包 E-06+E-07+E-08 (2026-12-15, 用户点选)

- 提交: 7fbb2c3 (E-06 扫描扩面) / 9427124 (E-07 分级) / f6a2a3e
  (熵校准修正) / 2ee2dba (E-08 放行治理) / 本节文档回写。
- **门语义变化**: 发布门由「任一 finding 阻断」改为「仅 critical
  阻断」; high 及以下提示后直接发布 (decision=warnings 留痕);
  scan-incomplete 仍 critical 且不可放行。
- 扫描面: 数据访问规则、自有凭据值匹配、base64/URI 编码复扫、
  高熵串 (阈值配置化)、令牌前缀识别; 发现带 severity/category/
  指纹进 shared ScanFindingDTO 单点契约。
- 放行治理: 理由必选枚举 (fix-later/false-positive/urgent),
  scan_finding_ledger 账本 (open 待复扫清单 + 复扫销账 +
  baselined 误报过滤), 放行绑版本与扫描 id, 发布后复扫
  scanAlert 提示不自动下线。
- 验收: scan.unit 28 / e2e-p2 70 / ui-fullchain2 发布面
  R08–R14 全过 (子集轮 82/82); test-all 首轮 484 项中
  e2e-p3、review.fable 两套件因 /tmp 磁盘耗尽失败、单独复跑
  全绿 (环境问题非回归), 单次全跑全绿凭据 UNOBSERVED;
  e2e.fastcode 未跑 (正交面)。详见总册第九节。
- 残余: B5 平台自签令牌加类型前缀的契约变更未在本包内
  (只做识别侧), 待裁决。

## 补跑轮 (2026-12-15): test-all 单次全绿凭据取得

- `pnpm test:all` 单次全跑 ALL GREEN (退出码 0, 21 个门/套件,
  529 项检查), 上轮「单次全跑全绿凭据 UNOBSERVED」关闭。
  完整输出: docs/full-audit-20261215/testall-rerun-20261215.log。
- 容量根因处置: 五个套件 (integration/e2e/e2e-p2/e2e-p3/
  review.fable) 的 PG 数据/项目目录常量自 /tmp 迁至盘面
  /opt/atoms-test-scratch/ (ui-fullchain 先例), 全量以
  TMPDIR 指向该盘面运行; 他线 /tmp 占用未动, 本线陈旧残留
  已清 (清单见总册第九节补跑凭据)。
- 期间 VM 重建清掉测试 PG 环境, 已按 D4 路线重建
  (embedded-postgres native 全树 + atomspg 用户)。

## 预览反代与全链路梳理轮 (2026-12-15, commit 2ef1f72)

本轮在一台 Windows 11 开发机 (东八区, 无 Docker) 上完成并实测。上文
「已知缺口」里的「预览 URL 为本机 127.0.0.1 直连端口」自本轮起关闭。

### 形态变化

- **预览与发布地址改为平台同源反代**: `/p/<项目id>-<访问键>/`, 访问键由
  主密钥派生; 沙箱的回环地址与端口不再出 HTTP 边界 (检查员探针仍走
  回环)。地址不随端口、版本、沙箱重启、平台重启变化。
- **浏览器一侧的隔离**: 反代响应一律带 CSP sandbox, 生成应用落在不透明
  源 — 读不到平台会话 cookie, 调平台接口被跨源策略拦下; 页面里
  `fetch("/api/items")` 这类根绝对写法由注入的桥接脚本改写到本项目
  前缀, 既有项目不必重新生成。
- **沙箱生命周期**: 打开地址时按需唤醒 (单飞, 生成进行中不抢跑);
  闲置回收 (SANDBOX_IDLE_STOP_MS, 默认 15 分钟, 0 关闭); 平台启动时
  对账 (上一个进程留下的 ready 行一律标 stopped); 沙箱在平台进程消失
  后自行退出 (Windows 上同样生效)。
- **单端口与一条命令**: 设 WEB_DIST_DIR 后 server 同端口托管界面;
  `pnpm start` (scripts/start-local.mjs) 自带数据库、主密钥、构建、
  迁移, 不需要任何预先配置。仓库根 Dockerfile 为同一形态的单镜像。
- **工作区有自己的地址**: `/projects/<id>`, 可刷新、可前进后退、可直接
  打开; 打不开的地址说人话并回首页。
- **演示模式如实标明**: 平台用内置示例生成器时, /api/me 带
  platform.demoMode, 首页输入框下方标明「演示模式」及其含义。
- **代码导出 (总册乙类 E-05)**: 版本卡「下载代码」, 任何一版都能导出
  zip (取该版提交里的 app 目录 + 说明文件), 旧版不必先回滚。
  E-05 原列为待裁决项 (实现或撤销); 本轮按「对齐参考产品、补全缺失」
  的整体指令实现, 不涉及花费与不可逆动作, 如不需要可整块撤掉
  (runner.exportVersion / gitArchiveZip / 一条路由 / 一个链接)。

### 本轮查出并修复的真实缺陷 (每条有对照证据)

1. **端口账本撞唯一约束**: stopped/error 行仍占着端口号, 而端口分配只
   把 ready 行算作占用 — 另一个项目分到同一端口时写账本即报
   sandboxes_port_unique。修法: 写入时先让非 ready 的旧行让出端口。
   证据: sandbox.pool 的让位检查, 撤掉修复即以该约束报错失败。
2. **日期读出来是前一天**: date 列被驱动解析成「本机时区零点」这个
   时刻, 再序列化成 UTC 时间戳; 平台跑在东八区时, 用户填的 12 月
   15 日显示成 12 月 14 日 (此前的验证机在零时区, 所以从未显形)。
   修法: 连接池对 date 列按原文读出 (src/db/pool.ts)。证据: e2e 把
   服务进程钉在东八区, 撤掉修复读回的是 "2026-12-14T16:00:00.000Z"。
3. **界面全链路第一轮套件空跑却报全绿**: 不带 --only 时把 argv[0]
   当成场景过滤集, 一个场景都不跑, 照样打印上一次的结果。修掉后
   暴露出它的断言早已与改版后的界面不符; 该脚本的全部编号已并入
   第二轮套件, 故退役 (apps/server/tests/ui-fullchain.ts 删除,
   docs/ui-fullchain/ 留作历史)。全量回归改跑第二轮套件的三相。
4. **版本卡旧版的「打开这一版」名不副实**: 每张卡都挂着预览链接, 但
   预览跑的永远是当前版, 点旧版打开的其实是最新版。现在只有最新版
   给「打开这一版」, 旧版给「回到这一版」与「下载代码」。
5. **开发形态两处 (本轮引入、同轮查出并修复)**: vite 代理键 "/p" 是
   前缀匹配, 把界面自己的 /projects/<id> 吞给了 server, 刷新即 404;
   vite 自带的跨源中间件抢答预检, 预览里的写操作全被浏览器拦下。
   改为正则键 + cors:false。单端口形态不经 vite, 不受影响。
6. 界面套件里一处等待早已改掉的文案 (每轮白等 15 秒)、全量跑合并
   旧账本 (改名或删除的编号会带着旧的 pass 留在账上) 一并清掉。

### 测试面

- 套件全部跨平台 (Windows 与 Linux 同一条命令): 数据库集群的发现与
  启停收敛到 scripts/lib/pg-local.mjs 一处, 套件与启动器共用。
- 新增套件: preview.unit (反代/唤醒/回收/界面托管)、preview.browser
  (真实 Chrome 隔离实测, 含平台强杀重启后同一地址就地恢复)。
- 界面全链路 (ui-fullchain2): 88 点, 全量回归里按主面 / sim-flaky /
  sim-broken 三相各起一套服务栈实跑。本轮新增 H14 (演示模式)、
  R15 (下载代码)、X05 (工作区地址)、X06 (打不开的地址); K01/K02
  (键盘可达性) 由「以代码为据」改为真实按键在浏览器里实测;
  R05、X03 按新行为改写。点位清单见 docs/ui-fullchain2/FEATURE-MATRIX.md。
- **全量回归实测**: `node scripts/test-all.mjs` 单次全跑 ALL GREEN
  (退出码 0, 25 个门/套件, 711 项检查, 运行时 PASS 计数口径), 完整
  汇总: docs/full-audit-20261215/testall-preview-proxy-round.txt。
  逐套件: arch.fitness 11 / settings.unit 22 / qa.synth 6 / scan.unit 28 /
  page.render 10 / codegen.snapshot 8 / provider.contract 28 / pool.unit 2 /
  preview.unit 85 / sandbox.pool 29 / integration 20 / runner.gaps 39 /
  e2e 132 / e2e-p2 81 / e2e-p3 14 / preview.browser 15 /
  ui-fullchain2 主面 86 + sim-flaky 1 + sim-broken 1 / review.fable 93。
  与上一轮 529 项不可直接相减: 第一轮界面套件的 69 项退役 (其结果
  本就是空跑沿用的旧账), 新增与扩充的检查见上。

### UNOBSERVED (未实测, 不作结论)

- Docker 镜像与 docker compose: 本机无 Docker, 只做了静态核对; 同一套
  单端口形态由 `pnpm start` 实测。
- Linux 上的复跑: 本轮全部实测在 Windows 上; 套件此前在 Linux 上跑过,
  但本轮改动之后没有在 Linux 复跑。
- e2e.fastcode (付费, 真实模型): 本轮未跑。
- 启动器在终端窗口被直接关掉时的收尾: 已接 SIGHUP/SIGBREAK (先停平台
  再停数据库), 但本机无法模拟触发, 未实测。实测到的是另一条路: 启动器
  被强杀后数据库留在后台, 下一次 `pnpm start` 能接管并继续 (数据仍在)。
- 飞书文档里的「评估维度」原文: 当轮未读到原文（**已于下节 `e28ceab` 轮实测公开可读并逐字核验关闭**）。
- anyone / codespecs / uispecs 三个技能: 当轮宿主机读取受限（**已于下节 `e28ceab` 轮在 macOS 本机完整加载并运行全部门禁脚本关闭**）。

## anyone × 飞书 × atoms.dev 全链路深度对齐与 macOS 实机验收轮 (2026-12-15, e28ceab)

本轮在 macOS（Apple Silicon，外置 ExFAT 卷 `/Volumes/DATA/atoms-demos`）上以 `anyone` 四步循环 + `codespecs` + `uispecs` 全量工具链完成一轮三线协同深度治理与独立只读验收（基线 `2ef1f72` → 提交链 `946b0a4` / `cd5ca87` / `da9b2eb` / `ab4d46c` / `dad00ab` / `e28ceab`）。完整四盒总账见 `docs/full-audit-20261215/anyone-feishu-atoms-alignment.md`。

### 核心闭环与变化
1. **一手规格核验**：实测飞书原件（`https://my.feishu.cn/wiki/XQFKwIB2Mi6bCWknY8ScNz8xnmd`）公开可读并逐字提取精确 5 维评估标准（完成度 / 工程思维 / 用户体验 / 创新性 / 可交付性）及「无需注册功能」原文明文要求；同步实读 `atoms.dev` 与 `help.atoms.dev/en` 9 篇帮助文档完成逐面对标。
2. **后端与运行态根因清零（`946b0a4` / `da9b2eb` / `e28ceab`）**：
   - 全仓 7 处文件遍历 + `.gitignore` / `.dockerignore` + `git.ts` 补齐 ExFAT AppleDouble（`._*` / `.DS_Store`）过滤，并补 `pnpm.onlyBuiltDependencies` 放行 `@embedded-postgres/*` 平台包安装脚本；
   - `scripts/start-local.mjs` 在 macOS ExFAT/FAT 卷自动探测并把 PGDATA 迁至本机 APFS（`~/Library/Application Support/atoms-demo/pg-<hash>`），同时在 `git.ts` 与启动器补齐 `/var` → `/private/var` `realpath` 规范化；
   - 修复澄清回答与参考文件未传 Emma、`repairStage` 未传 QA 失败证据、破坏性驳回后 `baseContext/rollback` 误取首份 spec（`.find` → `.at(-1)`）、`destructiveGate` `artifactId: null`、`PublishService` `incomplete.length > 0` fail-open 误删 ledger、`scanEncoded` 预算饥饿与 base64url 解码、SSE 订阅/心跳泄漏、沙箱 `/__bind` 端口泄漏与 `stopLocked` 退出竞态、`listRows` >200 行导致 QA 冒烟必败、畸形 `X-Forwarded-For` / 非 UUID 500、SQL 保留字未加双引号、多模型计费误价等缺陷；
   - 落地 `E-09`（模板层 SAST 预检门）、`E-14`（`publishDiff` + `/versions/diff`）、`E-04`（`platform.engineLabel`）、`C-存疑-1`（`KnownEvent` 类型收窄修复），并拆分 `runs.routes.ts` 与 `fastcode.provider.ts` 清零全部 `codespecs` HARD。
3. **前端与生成应用体验升维（`cd5ca87` / `dad00ab` / `e28ceab`）**：
   - 清零 5 项 UI P0（`check-tokens.mjs` `var(--x, fallback)` 漏检 + `--warning-container`、发布徽记冒泡截断与闪回、`prefers-reduced-motion` blur 第三降级面、390px 移动端 `clarify-box` 顺序与暗栏 `← 全部应用` 11.8:1 对比度修复、`.publish-live .muted` 1.52:1 → 7.92:1）；
   - 落地 `E-04`（工作区模式/引擎标识 + 首页用量/限额）、`E-10`（计划卡功能与人话验收标准 + 驳回修改意见）、`E-13`（时间线智能跟随与同步滚底防竞态 + 完成态总耗时/步数小结）、`E-14`（发布前版本差异对比）、团队芯片实时协作态（`working/done/idle`）、全站 ≥40px 触控与样式化文件/单选控件、全屏单琥珀主按钮、生成应用去 `alert()` 与内联反馈/200 行提示；`slop_scan` 4 WARN → **0 FAIL / 0 WARN**，`template/DESIGN.md` 补齐 YAML front matter 并通过严格对比度门。

### 实机验收证据（独立只读复核 `e28ceab`）
- **单次全量回归（`pnpm test:all`）**：**EXIT 0（`TEST:ALL ALL GREEN`），26 个门/套件，759 项 PASS 检查**（耗时 11m52s），完整日志存档 `docs/full-audit-20261215/testall-macos-20261215.log`：
  - 静态门 5/5：`shared build` / `typecheck shared` / `typecheck server` / `typecheck web` / `check-tokens`；
  - 套件 21/21：`arch.fitness` 11 / `settings.unit` 22 / `qa.synth` 6 / `scan.unit` 33 / `page.render` 16 / `codegen.snapshot` 11 / `provider.contract` 30 / `pool.unit` 2 / `preview.unit` 85 / `sandbox.pool` 29 / `integration` 20 / `runner.gaps` 39 / `e2e` 132 / `e2e-p2` 81 / `e2e-p3` 14 / `preview.browser` 15 / `ui-fullchain2 (main)` **98** + `(sim-flaky)` **1** + `(sim-broken)` **1**（合计 **100/100**）/ `review.fable` 93 / `wave2.regressions` **20**。
- **一键生产启动（`scripts/start-local.mjs`）macOS ExFAT + 跨重启持久化实测**：在 ExFAT `/Volumes/DATA/atoms-demos` 直起，自动迁库至 APFS `~/Library/Application Support/atoms-demo/pg-3b84f64a`；`/readyz` 200 → 生成应用并经 `/p/<slug>/api/items` 写入验证行 → `SIGTERM` 干净退出 0 → `--skip-build` 重启后 `/readyz` 200 且同一验证行 200 读回（`EXFAT_START_LOCAL_PERSISTENCE_PASS: true`），退出后零孤儿进程。
- **`codespecs` 门禁**：`code_design_lint.py` **Met（exit 0，100 files，0 HARD，50 SCORED）**；`codespecs.py audit` **Met（exit 0，avg_score=77.6：`architecture_layering=100`、`security_reliability=100`、`governance_specs=94`、`ui_craft=94`、`complexity_maintainability=0 [0H/50S]`）**。
- **`uispecs` 五工具门 + 8 维看图审评**：`validate_design.py --strict-contrast` 双 PASS（`apps/web/DESIGN.md` 11/11、`template/DESIGN.md` 8/8）；`slop_scan.py` **0 FAIL / 0 WARN**；`render_check.py` **EXIT 0（0 FAIL，0 初始 401，390px 移动首屏 253 字全可见零漏字）**；8 维视觉审评全部 **≥ 8.5**（Focus 9 / Hierarchy 8.5 / Rhythm 8.5 / Direction 9 / Color 9 / Craft 8.5 / States 8.5 / Mobile 8.5）。

### UNOBSERVED（未实测，如实边界）
- Docker daemon / 容器沙箱驱动：本机未安装 Docker，镜像与 `docker-compose.yml` 保持静态核对（单端口形态已由 `pnpm start` 实测）。
- 付费真实模型套件 `e2e.fastcode`（`pnpm test:fastcode`）：本轮未重跑（上一次实跑 2 例全绿）。
- `e28ceab` 在原生 Windows 与 Linux 上的复跑（本轮全部实测于 macOS；前置 `2ef1f72` 已在 Windows 11 实测）。
- Hover 态对比度与像素级文字遮挡采样（`render_check` 当前核未覆盖项）。

## 结构升维与 Villa S+ 锻造轮 (2026-12-15, commit 1470461)

本轮在 `e28ceab` 基础上围绕「产品体验结构升维 + 全仓 Villa 5D Grade S+ 100/100 治理 + 混沌/并发/变异实证补齐 + 视觉与 E2E 零毛刺清零」推进（提交链 `7b000c7` / `02e7fe8` / `b18bfc9` / `94bcb1b` / `86454cf` / `1470461`），并由独立只读验收方在 `1470461` 单次全绿签收。

### 核心升维与变化
1. **架构与治理满格（`7b000c7` / `b18bfc9` / `02e7fe8` / `94bcb1b`）**：
   - 新增根目录 `.codespecs.json`（`enforce_transitive: true`）并入 `arch.fitness` 第 12 条规则（含 `apps/` 与 `packages/` 零 `._*` 卫生检查）；补齐 `docs/entropy/ADR-LOG.md` ADR 权衡文法；
   - 系统化拆分后端、前端与全部测试文件中的超长函数与高复杂度块，全仓 104 个代码文件在 `code_design_lint.py` 达成 **0 HARD、0 SCORED**，`codespecs.py audit` 跃升至 **Villa 5D Grade S+ 100/100**（五维全部 100/100，`avg_D=0.01`，`cycles=0`）。
2. **产品能力与生成应用工作台升维（`b18bfc9` / `02e7fe8`）**：
   - 语义合成引擎升级（`fake-domains.ts` + `fake-page.ts`）：保持 5 套基准模板 100% 兼容的同时扩展 16 套常见业务领域模板、上传 CSV 表头与样本行强类型推断、中英文自由描述与修订子句解析；生成应用内置实时 KPI 统计带（`#kpiStrip`）、搜索/布尔筛选工具栏（`#toolbar`）、枚举 `datalist`、行内布尔切换与一键 CSV 导出；
   - 任意版本只读源码检视器：新增 `GET /api/projects/:id/versions/:ver/files` 与 `SourceInspector.tsx`，支持从版本卡直达详细记录页签切换检视与复制任意历史/当前版本源码；
   - 一键按修改意见重拟：计划确认面新增「按修改意见重拟」闭环（取消当前轮并携意见自动拉起新轮）；前端多产物投影统一改用 `.filter(...).at(-1)`；
   - 光学触感工作台与 $C^1$ Hermite 动力学：新增 Tray-in-Card 输入托盘（半透明 `--tray-wash` + 透明 `.kbd-hint` 兼顾光学质感与 RC14 零嵌套卡门禁）、顶光材质层级、深色精密设备框、$C^1$ 速度连续三次 Hermite 补间（`createHermite1D`）及慢启动 `app-boot-title` 防 RC6 溢出。
3. **混沌工程与全链路浏览器验收扩围（`94bcb1b` / `86454cf` / `1470461`）**：
   - 新增 `apps/server/tests/extreme.chaos.ts`（48 项），覆盖并发竞态、并发 AppData CRUD、沙箱 `SIGKILL` 故障注入与单飞恢复、长尾/对抗模糊与 SSE 慢消费者背压、程序化 `codegen`/`scan` 12/12 变异检验；
   - `ui-fullchain2` 新增 `A12`（生成应用 KPI/搜索/CSV 工作台）、`R17`（只读版本源码检视器）、`M04c`（按修改意见重拟）、`V05`（390px 移动 Tray-in-Card 与对称 2×2 示例卡）4 点，并修复 `waitPublishLive`（等待 `.publish-live` 挂载而非早匹配 SSE 时间线文案）与 `clickTextRetry("开始生成")` 竞态断言。

### 实机验收证据（独立只读复核 `1470461`）
- **单次全量回归（`pnpm test:all`）**：**EXIT 0（`TEST:ALL ALL GREEN`），27 个门/套件，823 项 PASS 检查**（耗时 7m16s），完整日志存档 `docs/full-audit-20261215/testall-macos-v2-20261215.log`：
  - 静态门 5/5：`shared build` / `typecheck shared` / `typecheck server` / `typecheck web` / `check-tokens`；
  - 套件 22/22：`arch.fitness` **12** / `settings.unit` 22 / `qa.synth` 6 / `scan.unit` 33 / `page.render` **22** / `codegen.snapshot` 11 / `provider.contract` 30 / `pool.unit` 2 / `preview.unit` 85 / `sandbox.pool` 29 / `integration` 20 / `runner.gaps` 39 / `e2e` 132 / `e2e-p2` 81 / `e2e-p3` 14 / `preview.browser` 15 / `ui-fullchain2 (main)` **102** + `(sim-flaky)` **1** + `(sim-broken)` **1**（合计 **104/104**）/ `review.fable` 93 / `wave2.regressions` **25** / `extreme.chaos` **48**。
- **一键启动与自定义 CRM 端到端实测（`scripts/start-local.mjs`，macOS ExFAT）**：自动迁库至 APFS，`/readyz` 200；输入自由需求「做一个客户线索跟进系统，记录客户姓名、预算金额、签约日期和是否重点跟进」合成 6 字段 `leads` schema（非通用兜底），`/versions/1/files` 返回全量 5 文件，预览含 `#kpiStrip`/`#toolbar`/`导出 CSV`；写入 2 条线索（总额 `247000`）经 `SIGTERM` 停机再 `--skip-build` 重启后完整读回 2 条，退出后零孤儿进程。
- **`codespecs` 满格门禁**：`code_design_lint.py` **Met（exit 0，104 files，0 HARD，0 SCORED）**；`codespecs.py audit` **Villa 5D Audit: Met | Grade S+ | OP-17 min-dim=100/100（5/5 active dimensions）**（`architecture_layering=100 cycles=0`、`security_reliability=100`、`complexity_maintainability=100 avg_D=0.01`、`governance_specs=100`、`ui_craft=100`）。
- **`uispecs` 五工具门 + 8 维看图审评**：`validate_design.py --strict-contrast` 双 PASS（0 err / 0 warn）；`slop_scan.py`（20 files，**0 FAIL / 0 WARN / 0 NOTE**）；`interaction_audit.py`（**Met | 100/100 | 0 HARD, 0 SCORED**）；`render_check.py` **EXIT 0（0 FAIL，0 WARN）**（桌面 `1440×900` 与移动 `390×844` 双 PASS，含 `RC6`、`RC14 nested-cards`、0 初始 401）；8 维视觉审评全部 **≥ 9.1/10**（Focus `9.4` / Hierarchy `9.3` / Rhythm `9.1` / Direction `9.5` / Color `9.4` / Craft `9.4` / States `9.3` / Mobile `9.2`，Signature Moment Pass）。

### UNOBSERVED（未实测，如实边界）
- Docker daemon / 容器沙箱隔离：本机未安装 Docker，镜像与 `docker-compose.yml` 保持静态核对（同构单端口形态已由 `pnpm start` 实测）。
- 付费真实模型套件 `e2e.fastcode`（`pnpm test:fastcode`）：本轮未重跑（**已于下节 `claude-opus-5-5` 真实付费全链路验证轮实跑通过并关闭**）。
- `1470461` 在原生 Windows 与 Linux 上的复跑（本轮全部实测于 macOS；基线 `2ef1f72` 已在 Windows 11 实测）。

## `claude-opus-5-5` 真实付费全链路验证、零密钥审计与文档交付收口轮 (2026-12-15)

本轮在 `1116a40` 基础上完成默认真实大模型升级与生产加固、真实付费 FastCode 后端 E2E + 真实 Chrome 全界面点击冒烟、27 套件 827 项全量回归、全仓与 Git 全历史零密钥审计，以及根目录 `BRIEF.md` 与交付文档全口径对齐（待云主机部署阶段完成 Docker 实跑）。

### 核心变化
1. **默认模型升级与真实 LLM 运行态加固**：
   - `apps/server/src/config/settings.ts` 与 `.env.example` 默认模型统一升级为 `LLM_MODEL=claude-opus-5-5`（覆盖全部 5 智能体角色，支持 `LLM_MODEL_MIKE/EMMA/BOB/ALEX/QA` 按角色覆盖），补全 Claude Haiku/Sonnet/Opus 实时单价表（含 `claude-opus-5-5` / `claude-opus-5.5` 35/175 与 `claude-haiku-4-5` 兼容）；
   - `apps/server/src/agents/fastcode.provider.ts` 新增 `normalizeFastCodeModel` 透明点号别名归一化（`claude-opus-5.5 -> claude-opus-5-5`）、`max_tokens`（16384/4096）+ 非流式/SSE `finish_reason="length"` 截断守卫、瞬时 SSE 传输重试，以及 `SPEC_SYSTEM` 枚举明确化与 `PAGE_SYSTEM` 静态表单 `name` 约束；
   - `apps/server/src/services/runner.service.ts` 为 `progressSink` 补单槽 `inFlight` 背压 + 600ms 时间窗节流，防止高速 SSE 分片争抢 `pg.Pool` 与 `projects.event_seq` 行锁；
   - `docker-compose.yml` 增加 `restart: unless-stopped` 与 `${HOST_PORT:-8080}:8080`；`scripts/lib/pg-local.mjs` 在临时测试集群（`reset=true`）关闭 `fsync`/`synchronous_commit` 消除 macOS APFS 45s+ checkpoint 卡顿（本地持久化模式 `reset=false` 保持完整落盘）；
   - `package.json` 新增 `pnpm test:fastcode:ui` 入口，落地 `apps/server/tests/ui-fastcode.smoke.ts` 真实付费 Chrome 全界面点击测试，并将截图目录改为可配置环境变量/临时工作目录（无本机硬编码路径）。
2. **交付文档对齐与零密钥安全收口**：
   - 新增根目录 `BRIEF.md`（与 `README.md` 同级），按飞书第 4 节要求系统呈现实现思路与 5 组关键取舍、当前完成程度与诚实边界、P0–P3 后续扩展优先级及飞书五维逐维实测对照表；
   - 全量更新 `README.md`、`docs/SUBMISSION.md` 与 `docs/STATUS.md`，消除历史“付费套件未重跑”陈旧注记并统一至最新实测数字。

### 实机验收证据（VERIFIED，2026-12-15）
- **真实付费 FastCode 后端 E2E（`pnpm test:fastcode`，`claude-opus-5-5`）**：**`FASTCODE E2E ALL GREEN`（2/2 PASS）**，完整日志 `docs/full-audit-20261215/fastcode-paid-smoke-20261215.log`：
  - `待办清单`：`183.4s`，`succeeded`，QA `pass` 3/3（`smoke=pass, contract=pass, ui=pass, unknownCount=0`），`calls=3`，`promptTokens=11312`，`completionTokens=22371`，`cachedTokens=5138`，`costCny=¥4.31`（`4.310845`），预览 `GET 200` + `POST 201` + 读回 + 沙箱重启持久化 PASS；
  - `记账本`：`135.3s`，`succeeded`，QA `pass` 3/3，`calls=3`，`promptTokens=11925`，`completionTokens=16596`，`cachedTokens=5790`，`costCny=¥3.32`（`3.321675`），预览 `GET 200` + `POST 201` + 读回 + 沙箱重启持久化 PASS。
- **真实付费 Chrome 全界面点击冒烟（`pnpm test:fastcode:ui`，`claude-opus-5-5`）**：**`UI FASTCODE SMOKE ALL GREEN`（38/38 PASS，184.5s）**，完整日志同上：
  - 真实引擎标识 `当前引擎：claude-opus-5-5`（无演示标签）、4 示例卡、空白项目创建、自定义 CRM 需求（`36 / 2000`）、`@` 提及弹层键盘/鼠标、文件上传控件、自动确认开关、Emma 真实计划卡确认、真实 SSE 流式字数递增（`samples=3,12,19,367,395,507`）、上滚暂停与「回到最新」、Bob+Alex+QA 完成（`总耗时 2 分 49 秒 完成 9 步`）、设备切换、`/p/30d77ced-90e4e439f56f3cba/` 预览 iframe 内真实点击 `POST`×2 → `PUT` 编辑 → `DELETE` 删除 → 刷新持久化、`SourceInspector` 5/5 文件切换与复制、48 条事件与运行日志、版本卡与 ZIP 下载（`200`/`PK`）、发布应用与直开 `200 OK`、**顶栏实时估算金额 `访客 今天的使用量约 ¥4.03 / 限额 ¥10.00`（> ¥0.00）**、**0 console / 0 page / 0 401/5xx 报错**。
- **全量非付费回归（`pnpm test:all`）**：**EXIT 0（`TEST:ALL ALL GREEN`），27 个门/套件、827 项检查（耗时 8m2s）**，完整日志 `docs/full-audit-20261215/testall-macos-v3-20261215.log`（含 `provider.contract` 34/34、`ui-fullchain2` 104/104、`extreme.chaos` 48/48）。
- **`codespecs` 与 `uispecs` 质量门**：`codespecs.py audit` **Villa 5D Audit: Met | Grade S+ | OP-17 min-dim=100/100（0 HARD，0 SCORED，cycles=0，avg_D=0.01）**；`arch.fitness` **12/12 PASS**；`uispecs` 五工具门全 PASS（`validate_design --strict-contrast` 0 err/0 warn、`slop_scan` 0 FAIL/0 NOTE、`interaction_audit` 100/100、`appearance` 0 collision、`render_check` EXIT 0 / 0 FAIL / 0 WARN，覆盖 `1440×900` 与 `390×844`）。
- **零密钥安全与卫生审计**：全仓 tracked/untracked 文件、存档日志及 `git log -p --all` 全历史扫描结果为 `0` 真实 API Key（`sk-...`）、`0` 非空 `FASTCODE_API_KEY=`、`0` 服务器口令、`0` `.env` 文件、`0` 私钥块；ExFAT `._*` 侧车文件清理归零。

### UNOBSERVED（未实测，如实边界）
- Docker daemon / 容器沙箱隔离：本机未安装 Docker，单镜像 `Dockerfile` 与 `docker-compose.yml` 保持静态校验（**已于下节云主机 Docker Compose 部署与公网验收轮实跑通过并关闭**）。
- 原生 Windows 与 Linux 上的最新提交复跑（本轮实测于 macOS；基线 `2ef1f72` 已在 Windows 11 实测）。

## 云主机 Docker Compose 部署与公网 Chrome 全链路验收轮 (2026-12-15)

本轮完成云主机单镜像 Docker Compose 正式上线与跨公网独立真实 Chrome 端到端验收，并捕获修复了一处仅在公网纯 HTTP 非安全上下文暴露的前端真实缺陷。

### 核心部署与修复
1. **云主机单镜像 Docker Compose 部署（`http://106.55.197.201`）**：
   - 运行形态：`postgres:16`（`atoms-demo-db-1`, `Up (healthy)`）+ `atoms-demo-app`（`atoms-demo-app-1`, `Up (healthy)`, `0.0.0.0:80->8080/tcp`），全量数据库迁移 `0001_init.sql`..`0009_finding_ledger.sql` 自动执行，`LLM_PROVIDER=fastcode`、`LLM_MODEL=claude-opus-5-5`、`SANDBOX_POOL_SIZE=2`；远端 `.env` 严格 `chmod 600`，零凭据进入仓库。
2. **公网纯 HTTP 实测捕获并修复真实缺陷（commit `abc83ee`）**：
   - 根因：本地 `localhost`/`127.0.0.1` 被浏览器视为安全上下文（`window.isSecureContext === true`），而公网纯 HTTP IP（`http://106.55.197.201`）下 `window.isSecureContext === false`，Chrome 不暴露 `crypto.randomUUID`，导致首页/工作区建项与发起生成抛 `TypeError: crypto.randomUUID is not a function`；
   - 修复：在 `apps/web/src/lib/api.ts` 新增 RFC 4122 v4 `randomUuid()` 辅助函数（优先 `crypto.randomUUID()`，非安全上下文回退 `crypto.getRandomValues`），替换 `api.ts`、`useWorkspaceActions.ts`、`ProjectListPage.tsx` 全部 4 处调用并热重建云端容器上线；`arch.fitness` 12/12 与 `codespecs` Villa 5D Grade S+ 100/100 零退化。

### 公网实机验收证据（VERIFIED，2026-12-15）
- **独立公网 Chrome 全链路端到端冒烟（`http://106.55.197.201`，`claude-opus-5-5`）**：**`PROD LIVE SMOKE ALL GREEN`（24/24 PASS，耗时 160.1s）**，完整日志存档 `docs/full-audit-20261215/prod-smoke-106-20261215.log`：
  - 公网健康探针：`GET /healthz` `200 {"status":"ok"}`、`GET /readyz` `200 {"status":"ready","db":true}`；
  - 首页与工作区：公网直开免注册，引擎标识 `当前引擎：claude-opus-5-5`（非演示模式），4 张示例卡可见，输入自定义需求「做一个团队周报收集应用，包含成员姓名、本周产出、阻塞项和是否已完成」跳转工作区 `/projects/16bce705`；
  - 公网 HTTP 真实 SSE 流式与协作完成：观测到公网 SSE 流式字数递增（`samples=12,18,19,323,463,547,699,724`）→ 到达 Emma 真实计划确认卡 → 点击「确认, 开始搭建」→ Bob + Alex + QA 到达终态 `succeeded`（`做好了`，`总耗时 2 分 32 秒 完成 9 步`）；
  - 远程预览 iframe CRUD 与 `postgres:16` 持久化：公网预览 iframe `/p/16bce705-4b3eb99bf0e9b937/` 填表提交真实周报记录返回 **`POST 201`**，刷新预览 iframe 后远程 `postgres:16` 持久化记录（`林知夏`）完整保留；
  - 源码检视与正式发布：`详细记录` `SourceInspector` 完整加载全部 5 个版本文件（`app.json`、`db/schema.sql`、`web/api.d.ts`、`web/index.html`、`server.mjs`）；`版本` 页签点击「发布应用」，`.publish-live` 展示公网地址 **`http://106.55.197.201/p/16bce705-4b3eb99bf0e9b937/`**，公网直开返回 `200 OK` 并干净渲染持久化记录；
  - 实时用量与零报错：顶栏实时用量显示 **`访客 今天的使用量约 ¥3.67 / 限额 ¥10.00`**（严格 > ¥0.00）；全链路 **0 console / 0 page / 0 HTTP 401/403/5xx 报错**。

### 剩余诚实边界（UNOBSERVED / 明确边界）
- 生成应用运行时仍为本机子进程沙箱 + 浏览器 `CSP: sandbox` 隔离，未实现每应用独立容器/MicroVM 沙箱；
- 原生 Windows 上的最新提交复跑（Linux 云端 Docker Compose 与 macOS 均已实测最新提交；基线 `2ef1f72` 已在 Windows 11 实测）。

## 零 Cloudflare 双 HTTPS 入口、仓库瘦身（< 1.5 MiB）与零限流交付加固轮 (2026-12-17)

针对外部评审链路暴露的三类根因问题——(1) 浏览器访问纯 HTTP IP 或中转域名触发 `ERR_BLOCKED_BY_CLIENT`、(2) 历史大二进制（49.45 MiB）导致公网 `git clone` 易断流、(3) 自动化评审受限于 `api.github.com` 60 req/hr 限流——执行零 Cloudflare 全栈根治：

1. **官方 HTTPS 双通道（零 Cloudflare）**：
   - 彻底清理 `106.55.197.201` 上的 `cloudflared` 残留，确认腾讯云 `:443` 入站可达后部署官方 **Caddy v2.11.9** + **Let's Encrypt `shortlived` bare-IP TLS 1.3**（`https://106.55.197.201`，含 `default_sni 106.55.197.201` 无 SNI 裸 IP 握手支持与 HTTP 备源 `http://106.55.197.201`），`curl --noproxy '*' -fsS https://106.55.197.201/readyz` 无 `-k` 信任验证返回 `200 {"status":"ready","db":true}`；
   - 服务端 `apps/server/src/http/app.ts` 支持逗号分隔多源 `PUBLIC_ORIGIN` 与 `x-forwarded-proto` 校验（`preview.unit.ts` 新增 5 项单测至 93 项全绿），并在腾讯云实跑 `claude-opus-5-5` 生成、预置 3 条真实中文任务并发布 **「待办事项清单」应用**（`https://106.55.197.201/p/1bad1b61-e4a9b2b0795d6827/`，`200 OK`，与团队周报 `/p/16bce705-4b3eb99bf0e9b937/` 并行在线）；
   - 在 GitHub Pages 官方 HTTPS 域名新增 **`https://zsuperdemo.github.io/atoms-demos/`**（`docs/index.html` 评审主门户，首屏内嵌交互工作台）与 **`https://zsuperdemo.github.io/atoms-demos/todo.html`**（`docs/todo.html` 独立清单入口，实时 KPI/增改删查/一键切换完成态/筛选排序/UTF-8 BOM CSV 导出/`localStorage` 持久化）。
2. **仓库瘦身与 GitHub Release `v1.0.0` 分离托管**：
   - 历史 8.7 MiB 视频原片与 5 个截图目录 PNG 全部无损备份并迁移至 **GitHub Release `v1.0.0`**（`atoms-demos-source.tar.gz`、`atoms-demo-intro.mp4`、`ui-verification-screenshots.zip`），重写 `main` 历史使 `.git` 打包体积由 `49.45 MiB` 降至 `< 1.5 MiB`；`watch.html` 与 `apps/web/public/watch.html` 改为优先流式拉取 Release `v1.0.0` HTTPS 原片（HTTP 206）并保留腾讯云备源。
3. **零限流静态总览与全仓清单**：
   - 新增 `docs/REPO-DIGEST.md`（单请求读全仓）与 `docs/REPO-MANIFEST.json`（全仓跟踪文件字节/行数/直链清单，0 `api.github.com` 消耗）；全仓门禁保持 `codespecs` **Villa 5D Grade S+ 100/100（0 HARD / 0 SCORED）** 与零密钥泄露。
