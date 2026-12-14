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
