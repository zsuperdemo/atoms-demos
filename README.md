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
  ├─ sandbox            生成应用子进程沙箱 (独立工作目录 + 端口账本 + 常驻池)
  ├─ http/preview       预览/发布反代: 浏览器经同源路径 /p/<访问键>/ 访问生成应用
  │                     (CSP sandbox 隔离; 沙箱不在线时就地唤醒, 久无访问自动回收)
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

## 跑起来

三种方式，任选其一。浏览器打开后无登录/注册，打开即用（静默访客会话）。

### 一条命令（推荐：不用另装数据库，不用写配置）

前置：Node 20+。

```bash
pnpm install     # 没有 pnpm: npx --yes pnpm@10.28.0 install
pnpm start       # 等价于 node scripts/start-local.mjs
# 打开 http://localhost:8080
```

启动器依次做：起内置 PostgreSQL（embedded-postgres 自带的二进制，数据默认在
`.atoms-local/`，跨次保留）→ 首次运行生成并保存主密钥 → 构建界面 →
平台库迁移 → 以单端口形态启动（界面、API、生成应用预览同一个源）。
Ctrl+C 退出，再次 `pnpm start` 接着上次的数据继续。换端口：`PORT=9000 pnpm start`。
已在 Windows 11 与 macOS（Apple Silicon）实测走通（含真实浏览器全流程与跨重启持久化）；
macOS 下若仓库位于外置 ExFAT/FAT 卷，启动器会自动探测文件系统并将 PostgreSQL 数据目录
迁至本机 APFS（`~/Library/Application Support/atoms-demo/pg-<hash>`，可用
`ATOMS_LOCAL_PG_DIR` 覆盖），以规避 ExFAT AppleDouble 侧车文件（`._*`）与 PG `initdb`
的冲突，主密钥与项目文件仍保留在 `.atoms-local/` 且跨重启持久保留；Linux 以 root 运行时
PostgreSQL 拒绝启动，请用普通用户或下面的 Docker 方式。

### 开发模式（自备 PostgreSQL，前后端热更新）

```bash
pnpm install
cp .env.example .env        # 至少改 DATABASE_URL 与 MASTER_KEY;
                            # PUBLIC_ORIGIN 设为 http://localhost:5173
set -a; source .env; set +a # 服务端只读进程环境, 不自动加载 .env
pnpm db:migrate
pnpm dev                    # server :8080 + web :5173 (vite 代理 /api 与 /p)
# 打开 http://localhost:5173
```

### Docker（单镜像 + Postgres，部署用）

```bash
cp .env.example .env        # MASTER_KEY 必须替换: openssl rand -base64 32
docker compose up --build   # 打开 http://localhost:8080
```

一个镜像同时提供界面、API 与生成应用预览，只暴露 8080 一个端口；放到
自己的域名与 HTTPS 反代后面时，把 `.env` 的 `PUBLIC_ORIGIN` 设为对外
地址、`COOKIE_SECURE` 设为 1 即可。注：本开发机无 Docker，镜像与 compose
未在本机实跑（如实登记于 docs/STATUS.md）；同一套单端口形态已由
`pnpm start` 实测。

### 模型供应商

默认 `LLM_PROVIDER=fake`：内置 **5 套基准模板 + 16 领域语义合成引擎**（支持 CRM/预约/课程/设备工单/订单/招聘/报销等 16 领域、上传 CSV 表头与样本行强类型推断、中英文自由描述子句解析），纯函数确定性输出、不调用真实模型、零费用、产物可复现（首页与工作区会标明「演示模式」，接入真实模型后切换为真实引擎标识）。切真实模型：`.env` 设
`LLM_PROVIDER=fastcode` 与 `FASTCODE_API_KEY`，可选 `LLM_MODEL` 与按角色
覆盖 `LLM_MODEL_MIKE/EMMA/BOB/ALEX/QA`。

## 核心链

```text
一句话需求 (可 @Mike/@Emma/@Bob/@Alex 指定本轮主导, 缺省 Mike 路由)
  -> Mike 路由 (含澄清回合: 需求过短先提问, 可回答或跳过)
  -> Emma 生成 PRD -> 计划确认面 (PRD/Spec 双摘要同屏, 一次确认, 可分项驳回并支持「按修改意见重拟」一键重启新轮;
     审批超时自动释放项目名额, 不锁死项目)
  -> Bob 生成 Spec (核心/文件计划/依赖三段)
  -> 确定性 codegen + Alex 页面生成 (含实时 KPI 统计带、搜索/布尔筛选工具栏、行内切换与 CSV 导出) -> 子进程沙箱启动
  -> QA 三探针取证合成三态判定 (pass/fail/abstain, abstain 单列不压成 fail)
  -> git 成版本 (版本卡: 描述/分支/测试结果/预览链接四要素 + 任意版本只读源码检视器与 zip 导出)
  -> 工作区三栏: 对话与时间线 (SSE 流式) / 计划确认 / 预览 (设备切换 + Console + 源码检视)
  -> 对话迭代 (在当前版本基线上增量加字段, 既有数据不动)
  -> 版本回滚 (仅代码面, 数据不动, 回滚点即新对话锚点)
  -> 代码导出与在线源码检视 (任何一版都可只读检视源码或下载 zip, 旧版不必先回滚)
  -> 基础发布 (安全扫描门: 只有 critical 级发现默认拦截, Resolve All 复扫或
     带理由的 Publish Anyway 放行, 全部决策落 security_scans 账)
```

生成应用的数据经平台内部数据 API 写入项目专属 PG schema，
页面刷新、沙箱重启、平台重启后数据仍在（E2E 与真实浏览器逐例验证）。
预览与发布地址是平台同源路径 `/p/<项目id>-<访问键>/`，不随端口、版本、
平台重启变化；每个应用的工作区地址是 `/projects/<id>`，可刷新、可收藏。

## 测试

全部测试为真实 PG + 真实 HTTP + 真实子进程沙箱，界面与预览隔离面用真实
Chrome，不 mock 自有代码；LLM 默认走确定性替身，FastCode 真实模式单列小样。

```bash
pnpm test:all       # 一条命令: 构建 + 三面类型检查 + 设计令牌门 + 全部非付费套件
pnpm test:fastcode  # 付费面 (真实模型, 产生真实用量), 不在 test:all 内
cd apps/server && node --import tsx tests/<套件>.ts   # 单跑某一个套件
```

`test:all` 自己起停数据库与浏览器，不需要预先准备任何服务（要求本机有
PostgreSQL 二进制 — `pnpm install` 带来的 embedded-postgres 即可 — 与
Chrome/Chromium，位置特殊时用 `CHROME_BIN` 指定）。Windows、macOS 与 Linux 同一条命令；
最新单次全绿实测为 **27 个门/套件、823 项检查全绿**（含 `ui-fullchain2` 104/104、`extreme.chaos` 48/48；`codespecs` **Villa 5D Grade S+ 100/100**，`code_design_lint` **0 HARD / 0 SCORED**；`uispecs` 五工具门全绿，8 维视觉审评全部 **≥ 9.1/10**），逐套件
检查数与完整日志见 `docs/SUBMISSION.md`「全量回归」、`docs/STATUS.md` 末节与
`docs/full-audit-20261215/testall-macos-v2-20261215.log`。

| 套件 | 验什么 |
|---|---|
| arch.fitness | 架构适应度：依赖方向、env/日志/HMAC 单点、`.codespecs.json` 传递分层策略与零 `._*` 卫生等 12 条规则 |
| settings.unit | 配置校验（端口段交叉、界面产物目录、闲置回收时长等） |
| qa.synth / scan.unit | QA 三态合成；安全扫描规则、分级与放行治理 |
| page.render / codegen.snapshot | 16 领域与 CSV 语义合成、生成应用实时 KPI/搜索/CSV 工作台渲染（22 项）；codegen 字节级确定性（11 项） |
| provider.contract | 供应商契约与按角色分模型 |
| pool.unit | 连接池故障注入与自愈 |
| preview.unit | 预览反代：访问键、地址桥接、隔离头、按需唤醒、闲置回收、界面托管 |
| sandbox.pool | 沙箱常驻池：进程复用、数据不串扰、端口让位、回收与重启并发、启动对账 |
| integration | 迁移、会话、CSRF、项目幂等、SSE 补发、上传白名单 |
| runner.gaps | 记账、修复回路、失败出口等缺口回归 |
| e2e / e2e-p2 / e2e-p3 | 五样例端到端；迭代、回滚、代码导出、发布门；@ 指定主导 |
| preview.browser | 真实 Chrome：发布地址直开、不透明源、越权读写被拦、平台强杀重启后就地恢复 |
| ui-fullchain2 | 真实 Chrome 全界面逐点行为驱动（主面 102 + 两路修复仿真各 1 = 104 点），点位清单见 docs/ui-fullchain2/ |
| review.fable | 代码审查发现项的回归 |
| wave2.regressions | 深度缺陷与 Wave 2 契约回归（25 项）：ExFAT `._*` 免疫、>200 行分页、任意版本源码接口、语义合成工作台、$C^1$ Hermite 动力学、`publishDiff` 等 |
| extreme.chaos | 混沌与极端边界套件（48 项）：并发竞态压测、并发 AppData CRUD、沙箱 `SIGKILL` 故障注入与单飞恢复、长尾/对抗模糊与 SSE 背压、程序化 `codegen`/`scan` 12/12 变异检验 |

## 目录

```text
apps/server   平台服务端 (Hono + TS)
apps/web      平台前端 (React + Vite)
packages/shared  共享契约
template/     生成应用模板
docs/         STATUS.md 状态账 / HIGHLIGHTS.md 亮点与难点 /
              SUBMISSION.md 提交说明（飞书五维对照）/ state-machine.md 状态机转移表 /
              LESSONS-GUARD.md 防错清单 / ui-fullchain2/ 104点界面验收证据 /
              full-audit-20261215/anyone-feishu-atoms-alignment.md 深度对齐总账
```
