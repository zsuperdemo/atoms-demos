# 架构决策记录 (entropy 治理轮)

格式: 编号 / 决策 / 理由 / 退出或复审条件。既有偏离登记 (错误代数
Result 偏离 D-1、formatter 偏离 D-2) 在 docs/code-audit/CODESPECS-REVIEW.md,
本表不复述, 只登记治理轮新决策。

## ADR-EG-1: surface-sunken 色值以 #EFEADE 为准, 修 DESIGN.md front matter

- 背景: 同一色值三落点两值 — DESIGN.md front matter 写 #EFEAE0,
  DESIGN.md Colors 表 (line 212) 与 tokens.css 均为 #EFEADE, 且实际
  渲染面 (tokens.css) 为 #EFEADE。
- 决策: front matter 改为 #EFEADE; 不动 tokens.css 与渲染面。
- 理由: 两面一致 + 已交付截图均为 #EFEADE 渲染; 改 front matter 是
  零渲染风险方向。front matter 判定为笔误面。
- 复审: 下次设计改版若有意调整沉降面色值, 走 DESIGN.md 先行 + 对账
  检查 (EG-01 落地的 check:tokens) 的正常流程。

## ADR-EG-2: 项目令牌的 HMAC 实现收敛到 lib/crypto 单点

- 背景: lib/app-token.ts 内联 createHmac + timingSafeEqual, 与
  lib/crypto.ts 的 hmacSha256/hashEquals 平行实现同一算法面。
- 决策: app-token 保留为深模块 (封装令牌派生语义与校验, Deletion
  Test: 删除它会把派生细节扩散到 runs.routes 与 runner 两处调用方),
  但其内部实现改委托 lib/crypto; arch.fitness 新增 R9 钉住
  createHmac/createCipheriv/createDecipheriv 只许出现在 lib/crypto.ts。
- 复审: lib 出现第二个令牌族时重审 app-token 的边界。
