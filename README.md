# Atoms-Demo

一句话需求 → 多智能体 (路由/PRD/架构/编码/QA) 生成可运行的 React + Hono + Postgres
全栈应用, 实时预览、真实交互、数据持久化。

设计真源: v4 定案稿 (需求对齐、三路审查处置、架构与界面定案、路线图)。
本仓库按定案路线图分批实现: P0 脚手架与最小面 (本批) → P1 简单核端到端 →
P2 Agent 工具集与 QA → P3 发布与收尾。

## 起全栈 (Integrate 金路, ≤3 步)

需要 Docker:

```bash
cp .env.example .env        # 1. 配置 (MASTER_KEY 生产须替换)
docker compose up --build   # 2. 起 postgres + server + web (server 启动自动跑迁移)
# 3. 打开 http://localhost:4173, 点「以访客身份进入」即可体验
```

无 Docker 的开发模式:

```bash
pnpm install                # 本机经 corepack 或独立 pnpm 10
# 自备一个 PostgreSQL, 建库 atoms_platform 后:
DATABASE_URL=postgres://... MASTER_KEY=<32字节base64> pnpm db:migrate
pnpm dev                    # server :8080 + web :5173 (vite 代理 /api)
```

本机 (root 身份 VM) 跑集成测试的 PG 供给走 LESSONS-GUARD D4 路线:
embedded-postgres 的二进制以非 root 系统用户手工建集群, 详见
apps/server/tests/integration.ts 头注释。

## 验证

```bash
pnpm build             # shared + server + web 全量构建
pnpm typecheck         # 全仓类型检查
pnpm test:integration  # 真实 PG + 真实 HTTP: 迁移/游客/注册/登录/CSRF/项目幂等
```

## 结构

```text
apps/server   平台服务端 (Hono + TS): 组合根 index.ts 唯一装配,
              routes -> services -> repositories 单向依赖,
              配置走类型化 Settings, 错误统一 AppError (packages/shared)
apps/web      平台前端 (React + Vite): calm-workbench token 落 CSS 变量
packages/shared  共享契约: 错误代数 / 状态词汇 / 事件信封 / API Zod schema
template/     生成应用模板 (P1/P2 实现本体, 现为占位)
```

## P0 已落地

- 平台库迁移 0001: users/sessions/projects/runs/run_steps/events/versions 等
  17 张表; runs 项目级单活跃部分唯一索引; runs.status CHECK 约束
- 认证最小面: 游客默认进入 (匿名会话) + 邮箱密码注册/登录 (argon2id),
  服务端 session 表 + httpOnly Cookie, CSRF = 同步令牌 + Origin 同源双检
- /healthz 与 /readyz (DB 探活)
- 项目空壳: 创建 (clientId 幂等) + 列表

未做 (按路线图后置): 生成管线、SSE、沙箱 (P1); QA 三态、工具集、回滚 (P2);
发布、分享、数据库浏览 (P3)。
