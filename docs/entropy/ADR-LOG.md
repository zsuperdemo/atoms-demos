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

## ADR-EG-3: 无登录注册口径终局 — register/login 全落点摘除, DB 以 0006 删 password_hash 列收尾

- 背景: 飞书需求文档从未要求账号体系; 2026-12-14 22:24 裁决为
  register/login 接口保留代码不接界面; 2026-12-15 03:47 用户再次
  明确「不需要登录注册」, 要求按 anyone 对齐飞书需求做终局处置
  (TASK-POOL 待确认 D-EG-2 就此裁决关闭)。
- 决策: 删除账号体系全部代码落点 — 服务端 /api/auth/register 与
  /api/auth/login 路由、AuthService.register/login 方法、
  lib/password.ts (PasswordHasher/Argon2Hasher) 与 argon2 依赖
  (含 lock 条目与 onlyBuiltDependencies 登记)、shared 的
  registerInput/loginInput 与 RegisterInput/LoginInput 契约、
  web api 的 login/register 方法、专属错误码 EMAIL_TAKEN 与
  INVALID_CREDENTIALS、users.repo 的 findByEmail 与 password_hash
  读写面。integration 测试的注册/登录段删除, 后续 CSRF/项目/登出段
  改由游客会话承担 (匿名金路保留并成为唯一会话来源)。
- DB 处置: 新增迁移 0006_no_password_hash.sql 删除
  users.password_hash 列 (自此无任何写入与读取路径); users 表保留
  (projects.owner_id 与 sessions.user_id 的所有者锚点); email 列
  保留 (匿名口径下恒 NULL, UserDTO.email 的 nullable 契约不动 —
  删列收益为零而契约面成本实存); role 列与 CHECK 保留 (访客过期
  判断依赖 role='guest'; 'user'/'admin' 自此无产生路径, 登记为
  保留枚举面)。历史迁移 0001 原文不改 (迁移账本不可变, 0006 为
  收尾面)。
- 边界 (不许误删): 匿名会话不是账号体系 — guest 签发、sessions
  表、CSRF 派生全部保留; 生成应用令牌 (lib/app-token, HMAC 派生)
  不是账号体系, 保留; projects.db_password_enc 是生成应用沙箱的
  每项目数据库口令、security/scan 的 password 词表是密钥扫描功能
  本体, 均同名无关保留。
- 复审: 若未来飞书需求变更引入真实账号体系, 按新需求重新立项
  实现, 不以恢复本批删除代码为默认路径。
