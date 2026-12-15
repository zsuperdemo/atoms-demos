# Atoms-Demo

输入一句话需求，五个智能体（Mike 路由 / Emma 产品 / Bob 架构 / Alex 编码 / QA 判定）
协作生成一个可运行的全栈应用（React + Hono + Postgres），在工作区内实时预览、
真实交互，数据持久化保存，可对话迭代、版本回滚与发布。

设计真源：v4 定案稿与原型对齐附录（位于目标工作区 `goals/atoms-demo/files/`）。
实现按 P0–P3 分批落地，当前状态与全部实测证据见 `docs/STATUS.md`；
亮点与难点见 `docs/HIGHLIGHTS.md`；笔试提交对照说明见 `docs/SUBMISSION.md`。
介绍视频见 `docs/submission-video/atoms-demo-intro.mp4`（2 分 58 秒；旁白稿全文与关键数字出处见同目录 `README.md`）。

## 架构

```text
浏览器 (React + Vite, calm-workbench 定调)
  │  REST + SSE (Cookie 会话 + CSRF 同步令牌/Origin 双检)
  ▼
平台服务端 (Hono + TypeScript)
  ├─ http/routes        边界: Zod 校验、会话、错误翻译
  ├─ services/runner    生成管线编排 (runs 状态机, docs/state-machine.md)
  │    ├─ agents/ports  LLM 供应商端口 (Fake 测试替身 / FastCode 自建中转)
  │    ├─ agents/qa     QA 三态判定端口 (smoke/contract/ui 探针合成)
  │    ├─ codegen       确定性代码生成 (同 Spec 两次产物字节一致)
  │    └─ security/scan 发布前安全扫描门
  ├─ sandbox            生成应用子进程沙箱 (独立工作目录 + 端口账本)
  ├─ db/repositories    平台库访问 (单向依赖: routes -> services -> repositories)
  └─ events             事件落库 + 进程内总线 (SSE 续传以 seq 为准)
  │
  ├─ 平台 Postgres      users/sessions/projects/runs/events/versions/deployments 等
  └─ 项目专属 PG schema  生成应用的数据面 (平台内部数据 API 以 HMAC 令牌访问)

packages/shared         前后端共享契约: 错误代数 / 状态词汇 / 事件信封 / API Zod schema
template/               生成应用模板 (运行时骨架 + 受保护 DESIGN.md)
```

依赖方向单向向内：routes 只调 services，services 只依赖端口接口与
repositories；配置只经类型化 Settings 注入，业务代码不直读环境变量；
模型名走配置（含按角色覆盖），不硬编码。

## 起全栈（金路，开发模式，本仓库已实测走通）

前置：Node 20+、pnpm 10、一个可用的 PostgreSQL。

```bash
pnpm install                # 1. 安装依赖
cp .env.example .env        # 2. 配置: 至少改 DATABASE_URL 与 MASTER_KEY;
                            #    经 vite 代理访问时 PUBLIC_ORIGIN 须设为
                            #    http://localhost:5173 (见 .env.example 注记)
set -a; source .env; set +a # 3. 注入环境 (服务端只读进程 env, 不自动加载 .env)
pnpm db:migrate             # 4. 平台库迁移
pnpm dev                    # 5. server :8080 + web :5173
# 打开 http://localhost:5173 —— 无登录/注册, 打开即用 (静默访客会话)
```

容器形态（与开发模式等价的三服务打包）：

```bash
cp .env.example .env        # MASTER_KEY 生产须替换
docker compose up --build   # postgres + server + web, 打开 http://localhost:4173
```

注：本开发机无 Docker，compose 形态未在本机实跑（登记于 docs/STATUS.md）；
开发模式全链路已经真实浏览器走查验证（docs/ui-check/）。

LLM 供应商：默认 `LLM_PROVIDER=fake`（确定性测试替身，零付费，产物可复现）；
切真实智能：`.env` 设 `LLM_PROVIDER=fastcode` 与 `FASTCODE_API_KEY`，
可选 `LLM_MODEL` 与按角色覆盖 `LLM_MODEL_MIKE/EMMA/BOB/ALEX/QA`。

## 核心链

```text
一句话需求 (可 @Mike/@Emma/@Bob/@Alex 指定本轮主导, 缺省 Mike 路由)
  -> Mike 路由 (含澄清回合: 需求过短先提问, 可回答或跳过)
  -> Emma 生成 PRD -> 计划确认面 (PRD/Spec 双摘要同屏, 一次确认, 可分项驳回;
     审批超时自动释放项目名额, 不锁死项目)
  -> Bob 生成 Spec (核心/文件计划/依赖三段)
  -> 确定性 codegen + Alex 页面生成 -> 子进程沙箱启动
  -> QA 三探针取证合成三态判定 (pass/fail/abstain, abstain 单列不压成 fail)
  -> git 成版本 (版本卡: 描述/分支/测试结果/预览链接四要素)
  -> 工作区三栏: 对话与时间线 (SSE 流式) / 计划确认 / 预览 (设备切换 + Console)
  -> 对话迭代 (在当前版本基线上增量加字段, 既有数据不动)
  -> 版本回滚 (仅代码面, 数据不动, 回滚点即新对话锚点)
  -> 基础发布 (安全扫描门: 有发现默认拦截, Resolve All 复扫或
     Publish Anyway 显式放行, 全部决策落 security_scans 账)
```

生成应用的数据经平台内部数据 API 写入项目专属 PG schema，
页面刷新与沙箱重启后数据仍在（E2E 逐例验证）。

## 测试

全部测试为真实 PG + 真实 HTTP + 真实子进程沙箱，不 mock 自有代码；
LLM 默认走确定性替身，FastCode 真实模式单列小样。

```bash
cd apps/server
npx tsx tests/integration.ts      # P0 集成: 迁移/会话/CSRF/项目幂等 (17 项)
npx tsx tests/codegen.snapshot.ts # codegen 确定性快照 (8 项)
npx tsx tests/provider.contract.ts# 供应商契约 + 按角色分模型 (17 项)
npx tsx tests/qa.synth.ts         # QA 三态合成 (6 项)
npx tsx tests/scan.unit.ts        # 安全扫描规则与豁免 (4 项)
npx tsx tests/e2e.ts              # P1 简单核五样例端到端 (96 项)
npx tsx tests/e2e-p2.ts           # P2 迭代/回滚/发布门 (34 项)
npx tsx tests/e2e-p3.ts           # P3 @ 指定主导智能体 (14 项)
npx tsx tests/page.render.ts      # 生成页渲染 (字段类型/日期呈现, 10 项)
npx tsx tests/pool.unit.ts        # 连接池故障注入与自愈
npx tsx tests/runner.gaps.ts      # 缺口修复回归 (记账/修复回路/失败出口等)
npx tsx tests/sandbox.pool.ts     # B3 沙箱常驻池 (进程复用/数据不串扰/控制面鉴权)
npx tsx tests/settings.unit.ts    # 配置校验 (含端口段交叉校验, 15 项)
npx tsx tests/arch.fitness.ts     # 架构适应度: 依赖方向 + env/日志单点 (8 项)
npx tsx tests/e2e.fastcode.ts     # FastCode 真实模式小样 (2 例, 产生真实用量)
pnpm build && pnpm typecheck      # 仓库根: 全量构建与类型检查
```

E2E 的 PG 供给在本机走手工集群路线（embedded-postgres 在 root 身份下
提权交接失效，见 docs/LESSONS-GUARD.md D4），harness 头注释有完整步骤。

## 目录

```text
apps/server   平台服务端 (Hono + TS)
apps/web      平台前端 (React + Vite)
packages/shared  共享契约
template/     生成应用模板
docs/         STATUS.md 状态账 / HIGHLIGHTS.md 亮点与难点 /
              SUBMISSION.md 提交说明 / state-machine.md 状态机转移表 /
              LESSONS-GUARD.md 防错清单 / ui-check/ 界面终检证据
```
