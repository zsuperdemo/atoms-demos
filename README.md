# Atoms-Demo

> **笔试/评审简要说明文档**：请先阅读根目录 **[BRIEF.md](./BRIEF.md)**（实现思路与关键取舍、当前完成程度与诚实边界、P0–P3 后续扩展优先级、飞书五维评估逐维实测对照）。  
> **HTTPS 免拦截评审门户（全浏览器兼容，零 `ERR_BLOCKED_BY_CLIENT`）**：**`https://zsuperdemo.github.io/atoms-demos/`**（首屏即内嵌交互实测工作台，无需 Cloudflare、无需注册）  
> **HTTPS「待办事项清单」实测入口（清单入口）**：**`https://zsuperdemo.github.io/atoms-demos/todo.html`**  
> **腾讯云全栈多智能体平台（`claude-opus-5-5` + PostgreSQL，Let's Encrypt 官方 bare-IP HTTPS）**：**`https://106.55.197.201`**（HTTP 备源：`http://106.55.197.201`；云端已发布待办清单：`https://106.55.197.201/p/1bad1b61-e4a9b2b0795d6827/`｜云端已发布团队周报：`https://106.55.197.201/p/16bce705-4b3eb99bf0e9b937/`）  
> **零限流快速获取通道**：`git clone https://github.com/zsuperdemo/atoms-demos.git`（已瘦身至 `< 1.5 MiB`）｜单请求总览 [`REPO-DIGEST.md`](https://zsuperdemo.github.io/atoms-demos/REPO-DIGEST.md)｜全仓文件清单 [`REPO-MANIFEST.json`](https://zsuperdemo.github.io/atoms-demos/REPO-MANIFEST.json)｜源码包与高清原片 [Release v1.0.0](https://github.com/zsuperdemo/atoms-demos/releases/tag/v1.0.0)

输入一句话需求，五个智能体（Mike 路由 / Emma 产品 / Bob 架构 / Alex 编码 / QA 独立判定）协作生成一个可运行的全栈应用（React + Hono + PostgreSQL），在工作区内实时预览、真实交互，数据持久化保存，支持对话迭代、版本回滚、任意版本源码检视与导出、以及发布前五类四级安全扫描治理。

- **文档导航**：[BRIEF.md](./BRIEF.md)（简要说明与五维对照）｜[docs/REPO-DIGEST.md](./docs/REPO-DIGEST.md)（单请求零限流总览）｜[docs/REPO-MANIFEST.json](./docs/REPO-MANIFEST.json)（全仓文件与直链清单）｜[docs/SUBMISSION.md](./docs/SUBMISSION.md)（提交对账与全量测试清单）｜[docs/STATUS.md](./docs/STATUS.md)（全轮次实测状态账）｜[docs/HIGHLIGHTS.md](./docs/HIGHLIGHTS.md)（亮点、竞品对比与实测难点）｜[docs/state-machine.md](./docs/state-machine.md)（16 态状态机转移表）

## 产品演示视频（2 分 58 秒）

[![点击播放 Atoms-Demo 产品演示视频（2 分 58 秒，1080p 有声中字）](docs/submission-video/atoms-demo-poster.png)](https://zsuperdemo.github.io/atoms-demos/submission-video/watch.html)

- **▶️ 在线即点即播（GitHub Pages HTTPS 流式 + 旁白中字 + 7 段章节跳转）**：**[点击立即播放演示视频（02:58）](https://zsuperdemo.github.io/atoms-demos/submission-video/watch.html)**
- **备用播放源（腾讯云 HTTPS 直连）**：[https://106.55.197.201/watch.html](https://106.55.197.201/watch.html)
- **高清原片 Release 归档与讲稿**：[Release v1.0.0 — atoms-demo-intro.mp4](https://github.com/zsuperdemo/atoms-demos/releases/download/v1.0.0/atoms-demo-intro.mp4)（1920×1080，H.264 + AAC + 内嵌中文字幕，8.7 MiB，`faststart`，支持 HTTP 206 流式拖拽）｜[分镜结构与旁白全文](./docs/submission-video/README.md)

## 架构

```text
浏览器 (React + Vite, calm-workbench 光学触感工作台 + C^1 Hermite 动力学)
  │  REST + SSE (免注册静默访客 Cookie 会话 + CSRF 同步令牌/Origin 双检)
  ▼
平台服务端 (Hono + TypeScript, 严格单向分层 + .codespecs.json 传递分层门禁)
  ├─ http/routes        边界: Zod 校验、会话、错误翻译
  ├─ services/runner    生成管线编排 (16 态 runs 状态机, docs/state-machine.md)
  │    ├─ agents/ports  LLM 供应商端口 (Fake 16 领域语义合成 / FastCode 真实中转)
  │    ├─ agents/qa     独立 QA 三态判定端口 (smoke/contract/ui 并行探针合成)
  │    ├─ codegen       确定性代码生成 (同 Spec 两次产物字节一致 + 增量 DDL)
  │    └─ security/scan 发布前五类四级安全扫描与放行账本治理门
  ├─ sandbox            生成应用子进程沙箱 (独立工作目录 + 端口账本 + 常驻空白池)
  ├─ http/preview       预览/发布反代: 同源恒定路径 /p/<项目id>-<访问键>/
  │                     (CSP: sandbox 不透明源隔离; 按需单飞唤醒, 闲置自动回收)
  ├─ db/repositories    平台库访问 (单向依赖: routes -> services -> repositories)
  └─ events             事件落库 + 进程内总线 (SSE 按 seq 无上限续传 + 进度背压)
  │
  ├─ 平台 Postgres      users/sessions/projects/runs/events/versions/deployments/security_scans 等
  └─ 项目专属 PG schema  生成应用数据面 (平台内部数据 API 以 HMAC 令牌访问)

packages/shared         前后端共享契约: 错误代数 / 状态词汇 / 角色单点 / 事件信封 / Zod schema
template/               生成应用模板 (零依赖运行时骨架 + 受保护 DESIGN.md)
```

依赖方向单向向内：`routes` 只调 `services`，`services` 只依赖端口接口与 `repositories`；配置经类型化 `Settings` 单点注入，业务代码不直读环境变量、不硬编码模型名。

## 快速跑起来

三种方式，任选其一。浏览器打开后**无需注册/登录**，打开即用（静默访客会话）。

### 1. 一条命令启动（推荐：无需另装数据库、无需手写配置）

前置：Node 20+。

```bash
pnpm install     # 若无 pnpm: npx --yes pnpm@10.28.0 install
pnpm start       # 等价于 node scripts/start-local.mjs
# 打开 http://localhost:8080
```

启动器自动完成：启动内置 PostgreSQL（`embedded-postgres`，数据默认存于 `.atoms-local/` 跨重启保留）→ 首次运行生成并保存主密钥 → 构建前端 → 执行数据库迁移 → 单端口同源启动（界面、API、`/p/` 预览同源）。`Ctrl+C` 退出，再次 `pnpm start` 接着上次数据继续；换端口可用 `PORT=9000 pnpm start`。

- 已在 **Windows 11** 与 **macOS（Apple Silicon）** 实测走通（含真实浏览器全流程与跨重启持久化）。
- macOS 下若仓库位于外置 ExFAT/FAT 卷，启动器自动探测卷文件系统并将 PostgreSQL 数据目录迁至本机 APFS（`~/Library/Application Support/atoms-demo/pg-<hash>`，可用 `ATOMS_LOCAL_PG_DIR` 覆盖），规避 ExFAT AppleDouble（`._*`）与 `initdb` 冲突；主密钥与项目文件仍保留在 `.atoms-local/` 且跨重启持久化。
- Linux 下 PostgreSQL 拒绝以 `root` 运行，请使用普通用户或下方 Docker 方式。

### 2. 开发模式（自备 PostgreSQL，前后端热更新）

```bash
pnpm install
cp .env.example .env        # 至少配置 DATABASE_URL 与 MASTER_KEY;
                            # PUBLIC_ORIGIN 设为 http://localhost:5173
set -a; source .env; set +a # 服务端只读进程环境, 不自动加载 .env
pnpm db:migrate
pnpm dev                    # server :8080 + web :5173 (vite 代理 /api 与 /p)
# 打开 http://localhost:5173
```

### 3. Docker 单镜像部署（单端口 + Postgres）

```bash
cp .env.example .env        # MASTER_KEY 必须替换: openssl rand -base64 32
                            # 接真实模型按需设置 LLM_PROVIDER=fastcode 与 FASTCODE_API_KEY
HOST_PORT=8080 docker compose up --build   # 打开 http://localhost:8080
```

单个镜像同源提供界面、API 与 `/p/` 预览，支持 `HOST_PORT` 宿主机端口映射与 `restart: unless-stopped` 守护；已在腾讯云实跑验证（Docker Compose `postgres:16` + `atoms-demo-app` + 官方 Caddy v2.11.9 Let's Encrypt `shortlived` bare-IP TLS 1.3，公网入口 **`https://106.55.197.201`** 与 HTTP 备源 `http://106.55.197.201`，支持逗号分隔多源 `PUBLIC_ORIGIN` 与 `x-forwarded-proto` 校验，并内置前端 `crypto.getRandomValues` 非安全上下文兼容回退）。

### 模型供应商与环境变量配置

- **默认演示模式（`LLM_PROVIDER=fake`）**：内置 **5 套基准模板 + 16 领域语义合成引擎**（支持 CRM/预约/课程/设备工单/订单/招聘/报销等 16 领域、上传 CSV 表头与样本行强类型推断、中英文自由描述子句解析），纯函数确定性输出、零费用、产物可复现；首页与工作区诚实标明「演示模式」。
- **接入真实大模型（`LLM_PROVIDER=fastcode`）**：所有凭据仅通过服务端环境变量注入（严禁写入仓库或前端代码）：
  ```bash
  LLM_PROVIDER=fastcode
  FASTCODE_BASE_URL=https://fastcode.world/v1
  FASTCODE_API_KEY=<从运行环境注入>
  LLM_MODEL=claude-opus-5-5   # 默认覆盖全部五角色; 支持 claude-opus-5.5 透明别名归一化
  # 可选按角色单独覆盖 (缺省回落 LLM_MODEL):
  # LLM_MODEL_MIKE=claude-opus-5-5
  # LLM_MODEL_EMMA=claude-opus-5-5
  # LLM_MODEL_BOB=claude-opus-5-5
  # LLM_MODEL_ALEX=claude-opus-5-5
  # LLM_MODEL_QA=claude-opus-5-5
  ```
- 服务端内置完整 Claude Haiku/Sonnet/Opus 记账单价表（含 `claude-opus-5-5`、`claude-opus-5.5`、`claude-sonnet-5-5`、`claude-haiku-4-5` 等），具备 `max_tokens`（16384/4096）+ `finish_reason="length"` 截断保护、瞬时 SSE 传输重试与单槽 `inFlight` 进度背压；切换真实模型后界面自动显示真实引擎标识（如 `当前引擎：claude-opus-5-5`）与顶栏实时估算用量。

## 核心协作链

```text
一句话需求 (可 @Mike/@Emma/@Bob/@Alex 指定本轮主导, 缺省 Mike 路由)
  -> Mike 路由 (需求过短先触发澄清回合, 可回答或跳过)
  -> Emma 生成 PRD -> 合并计划确认面 (PRD/Spec 双摘要同屏一次确认, 含功能清单、人话验收标准、
     附意见分项驳回与「按修改意见重拟」一键重启新轮; 审批超时释放名额不锁死项目)
  -> Bob 生成结构化 Spec (核心模型 / 文件计划 / 依赖声明)
  -> 确定性 codegen + Alex 页面生成 (内置实时 KPI 统计带、搜索/布尔筛选、行内编辑/勾选与 CSV 导出)
     -> 子进程沙箱启动 (常驻空白池命中 16-64ms)
  -> QA 独立检查员三探针并行取证合成三态判定 (pass/fail/abstain; fail 携证据自动修复 1 轮)
  -> git 成版本 (版本卡四要素 + 任意版本只读源码检视器 + 任意版本 ZIP 导出)
  -> 工作区三栏: 对话与时间线 (SSE 流式进度、上滚暂停不抢滚、完成态小结) / 计划确认 / 实时预览
  -> 对话迭代 (增量追加字段, 既有数据不动; 破坏性变更走独立确认门)
  -> 版本回滚 (仅代码面回滚, 数据不动, 对话流落回滚锚点)
  -> 应用发布 (发布前相对线上版本 publishDiff 差异对比 + 五类四级安全扫描门:
     仅 critical 默认阻断, Resolve All 复扫或必选理由 Publish Anyway 放行, 决策全入账)
```

生成应用的数据经平台内部数据 API 写入项目专属 PostgreSQL schema，页面刷新、沙箱重启、平台重启后数据仍在；预览与发布地址恒定为平台同源路径 `/p/<项目id>-<访问键>/`；工作区路由 `/projects/<id>` 可刷新、可收藏。

## 测试与质量门

全部测试采用真实 PostgreSQL + 真实 HTTP + 真实子进程沙箱，界面与隔离面采用真实 Chrome，不 mock 自有代码。

```bash
pnpm test:all         # 一条命令: 构建 + 三面 typecheck + 令牌门 + 全部 22 个非付费套件
pnpm test:fastcode    # 真实付费后端 E2E (默认 claude-opus-5-5, 产生真实用量), 需注入 FASTCODE_API_KEY
pnpm test:fastcode:ui # 真实付费 Chrome 全界面点击冒烟 (默认 claude-opus-5-5, 38 项), 需注入 FASTCODE_API_KEY
cd apps/server && node --import tsx tests/<套件>.ts   # 单跑指定套件
```

### 最新实测结果总览（2026-12-15，macOS）

- **公网云端 Docker Compose 实时 Chrome 端到端冒烟（`http://106.55.197.201`，`postgres:16` + `atoms-demo-app`，`claude-opus-5-5`）**：**24/24 ALL GREEN（160.1s）— `PROD LIVE SMOKE ALL GREEN`**（`/healthz` & `/readyz` `200 {"status":"ready","db":true}`、公网首页与工作区真实引擎标识 `当前引擎：claude-opus-5-5`、自定义团队周报需求公网 SSE 流式字数递增、Emma 计划卡确认、Bob+Alex+QA `succeeded` `总耗时 2 分 32 秒 完成 9 步`、公网预览 iframe 填表 `POST 201` 写入远程 `postgres:16` 并刷新持久化、`SourceInspector` 5/5 文件加载、发布直开 `http://106.55.197.201/p/16bce705-4b3eb99bf0e9b937/` `200 OK`、顶栏实时金额 `¥3.67 / 限额 ¥10.00`、**0 console / 0 page / 0 HTTP 401/403/5xx 报错**；存档：`docs/full-audit-20261215/prod-smoke-106-20261215.log`）。
- **全量非付费回归（`pnpm test:all`）**：**27/27 门与套件 PASS，830 项检查（含 HTTP 206 字节范围流式单测），耗时 8m2s — `TEST:ALL ALL GREEN`**（存档：`docs/full-audit-20261215/testall-macos-v3-20261215.log`）。
- **真实付费后端 E2E（`pnpm test:fastcode`，`claude-opus-5-5`）**：**2/2 ALL GREEN — `FASTCODE E2E ALL GREEN`**（`待办清单` 183.4s / `succeeded` / QA 3/3 `pass` / `calls=3` / `promptTokens=11312` / `completionTokens=22371` / `cachedTokens=5138` / `¥4.31`；`记账本` 135.3s / `succeeded` / QA 3/3 `pass` / `calls=3` / `promptTokens=11925` / `completionTokens=16596` / `cachedTokens=5790` / `¥3.32`；两例预览 `POST 201` + `GET 200` + 沙箱重启持久化全过；存档：`docs/full-audit-20261215/fastcode-paid-smoke-20261215.log`）。
- **真实付费 Chrome 全界面点击冒烟（`pnpm test:fastcode:ui`，`claude-opus-5-5`）**：**38/38 ALL GREEN（184.5s）— `UI FASTCODE SMOKE ALL GREEN`**（引擎标识 `当前引擎：claude-opus-5-5`、自定义 CRM 需求、Emma 真实计划卡确认、真实 SSE 流式字数递增、上滚暂停与「回到最新」、Bob+Alex+QA 完成 `总耗时 2 分 49 秒 完成 9 步`、预览 iframe 内真实点击新增×2/编辑/删除与刷新持久化、`SourceInspector` 5/5 文件检视与复制、ZIP 下载 `200`/`PK`、发布应用与直开 `200 OK`、顶栏实时金额 `¥4.03 / 限额 ¥10.00`、**0 console / 0 page / 0 401/5xx 报错**；存档同上）。
- **架构与界面质量门**：
  - `codespecs`：**Villa 5D Audit: Met | Grade S+ | OP-17 min-dim=100/100**（`0 HARD`、`0 SCORED`、`cycles=0`、`avg_D=0.01`）；
  - `uispecs` 五工具门全 PASS：`validate_design --strict-contrast`（0 err / 0 warn）、`slop_scan`（0 FAIL / 0 WARN / 0 NOTE）、`interaction_audit`（100/100）、`appearance`（0 collision）、`render_check`（EXIT 0 / 0 FAIL / 0 WARN，覆盖 `1440×900` 与 `390×844`），8 维视觉审评全 **≥ 9.1/10**。

| 套件 | 检查数 | 验什么 |
|---|---:|---|
| 静态构建与类型/令牌门（5 门） | 5/5 门 | `shared` 构建、三面 `typecheck`、`DESIGN.md` 双向令牌与裸色值门 |
| `arch.fitness` | 12 | 依赖方向、env/日志/HMAC/角色单点、`.codespecs.json` 传递分层与零 `._*` 卫生 |
| `settings.unit` | 22 | 端口段交叉、超时分段、熵阈值、模型角色与闲置回收校验 |
| `qa.synth` / `scan.unit` | 6 / 33 | QA 三态合成与弃权传播；五类四级安全扫描、编码复扫与模板 SAST 门 |
| `page.render` / `codegen.snapshot` | 22 / 11 | 16 领域 + CSV 语义合成与 KPI/搜索/CSV 工作台渲染；Codegen 字节级确定性 |
| `provider.contract` | 34 | 供应商契约、按角色分模型、`claude-opus-5.5` 别名归一化、`max_tokens` 与 `finish_reason="length"` 截断守卫 |
| `pool.unit` / `preview.unit` / `sandbox.pool` | 2 / 93 / 29 | 连接池故障自愈；反代访问键/桥接/CSP 隔离/按需唤醒/HTTP 206 媒体流/多源 `PUBLIC_ORIGIN`；沙箱常驻池零串扰与端口让位 |
| `integration` / `runner.gaps` | 20 / 39 | 迁移、会话、CSRF、幂等、SSE 续传、上传白名单；记账、修复回路与状态机边界 |
| `e2e` / `e2e-p2` / `e2e-p3` | 132 / 81 / 14 | 五样例全链与持久化；迭代/破坏性门/回滚/ZIP/发布治理；`@` 指定主导 |
| `preview.browser` | 15 | 真实 Chrome：发布直开、不透明源、越权拦截、强杀重启就地恢复 |
| `ui-fullchain2`（主面 + 双修复仿真） | 104 | 真实 Chrome 104 点逐点行为验收（清单见 `docs/ui-fullchain2/`） |
| `review.fable` / `wave2.regressions` | 93 / 25 | 独立代码审查坐实项回归；ExFAT 免疫、>200 行分页、源码检视、$C^1$ Hermite、`publishDiff` 等 |
| `extreme.chaos` | 48 | 并发竞态、并发 AppData CRUD、沙箱 `SIGKILL` 单飞恢复、长尾模糊/SSE 背压与 12/12 变异检验 |
| `test:fastcode` / `test:fastcode:ui`（付费独立） | 2 例 / 38 项 | 真实 `claude-opus-5-5` 后端全链与真实 Chrome 全界面点击持久化冒烟 |

## 目录结构

```text
BRIEF.md           面向笔试/评审的简要说明文档（思路取舍、完成边界、P0-P3 路线、五维对照）
README.md          项目总览、运行指南、环境变量与测试体系
.env.example       全部环境变量说明与空占位符（零凭据）
Dockerfile         单镜像单端口生产构建文件
docker-compose.yml Postgres + 平台单端口编排（支持 HOST_PORT 与 restart: unless-stopped）
apps/server        平台服务端 (Hono + TypeScript + 全部自动化测试套件)
apps/web           平台前端 (React + Vite + DESIGN.md)
packages/shared    前后端共享强契约 (Zod / 错误代数 / 角色与事件单点)
template/          生成应用零依赖运行时模板与 DESIGN.md
scripts/           一键启动器 (start-local.mjs)、本地 PG 封装 (lib/pg-local.mjs) 与统一回归入口 (test-all.mjs)
docs/              STATUS.md 状态账 / SUBMISSION.md 提交对照 / HIGHLIGHTS.md 亮点与难点 /
                   state-machine.md 状态机转移表 / LESSONS-GUARD.md 防错清单 /
                   ui-fullchain2/ 104 点验收证据 / full-audit-20261215/ 全链路审计与实测日志
```
