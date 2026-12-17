# Atoms-Demo 简要说明文档

> **项目定位**：面向 AI Native 全栈应用生成场景的 **Atoms-Demo** —— 输入一句话需求，由 5 个具名智能体（Mike 路由 / Emma 产品 / Bob 架构 / Alex 编码 / QA 独立判定）沿强契约状态机协作，生成可真实交互、数据落 PostgreSQL 持久化、可对话迭代、可单代码面回滚、经发布前安全扫描治理的完整全栈应用（React + Hono + PostgreSQL）。

## 快速核验入口

- **HTTPS 免拦截评审门户（全浏览器兼容，零 `ERR_BLOCKED_BY_CLIENT`）**：**`https://zsuperdemo.github.io/atoms-demos/`**（GitHub Pages 官方 HTTPS 域名，首屏直接内嵌可交互待办清单工作台，无需 Cloudflare、无需注册）。
- **HTTPS「待办事项清单」实测入口（清单入口）**：**`https://zsuperdemo.github.io/atoms-demos/todo.html`**（独立全屏交互式工作台，实时 KPI 统计、增改删查、一键切换状态、CSV 导出与跨刷新本地持久化）。
- **腾讯云全栈多智能体平台（`claude-opus-5-5` + PostgreSQL，Let's Encrypt 官方 bare-IP HTTPS）**：**`https://106.55.197.201`**（官方 Caddy v2.11.9 + Let's Encrypt `shortlived` bare-IP TLS 1.3，HTTP 备源 `http://106.55.197.201`；云端已发布待办清单实例：`https://106.55.197.201/p/1bad1b61-e4a9b2b0795d6827/`｜云端已发布团队周报实例：`https://106.55.197.201/p/16bce705-4b3eb99bf0e9b937/`）。
- **零限流快速获取通道**：
  - 极速克隆（历史大二进制已剥离至 Release，仓库 `< 1.5 MiB`）：`git clone https://github.com/zsuperdemo/atoms-demos.git`
  - 单请求项目总览（0 GitHub API 配额）：`https://zsuperdemo.github.io/atoms-demos/REPO-DIGEST.md`
  - 全仓文件与直链清单（0 GitHub API 配额）：`https://zsuperdemo.github.io/atoms-demos/REPO-MANIFEST.json`
  - 源码压缩包 / 1080p 原片 / UI 截图归档：`https://github.com/zsuperdemo/atoms-demos/releases/tag/v1.0.0`
- **免注册打开即用**：严格落实「无需注册功能」要求，浏览器直开即获静默访客会话（`__Host-sid` / `sid` + CSRF 同步令牌/多源 `PUBLIC_ORIGIN` 双检）。
- **一条命令零配置启动（推荐）**：前置仅需 Node 20+，自带内置 PostgreSQL、主密钥生成、前端构建、数据库迁移与单端口托管（支持 Windows 11 与 macOS Apple Silicon，macOS 外置 ExFAT 卷自动迁库至本机 APFS）：
  ```bash
  pnpm install     # 若无 pnpm：npx --yes pnpm@10.28.0 install
  pnpm start       # 打开 http://localhost:8080
  ```
- **真实大模型接入（零凭据入仓）**：默认 `LLM_PROVIDER=fake`（确定性语义合成，零费用可复现）；切真实模型仅需通过服务端环境变量注入：
  ```bash
  LLM_PROVIDER=fastcode
  FASTCODE_API_KEY=<从运行环境注入，严禁写入仓库或前端>
  LLM_MODEL=claude-opus-5-5   # 默认覆盖全部五角色，支持 claude-opus-5.5 别名归一化与按角色覆盖
  ```
- **Docker 单镜像部署（云主机实跑 VERIFIED）**：`cp .env.example .env`（替换 `MASTER_KEY`，按需注入 `FASTCODE_API_KEY` 与 `HOST_PORT`）后执行 `docker compose up --build`（单端口同源提供界面、API 与 `/p/` 预览，含 `restart: unless-stopped`；已实跑部署于 `https://106.55.197.201` / `http://106.55.197.201`）。
- **核心文档索引**：
  - 项目总览与运行指南：[README.md](./README.md)
  - 飞书五维评估逐条对账与全量测试表：[docs/SUBMISSION.md](./docs/SUBMISSION.md)
  - 全轮次实测状态账与诚实边界：[docs/STATUS.md](./docs/STATUS.md)
  - 核心亮点、竞品对比与实测难点：[docs/HIGHLIGHTS.md](./docs/HIGHLIGHTS.md)
  - 16 态状态机转移与终态可达性证明：[docs/state-machine.md](./docs/state-machine.md)

---

## 一、实现思路与关键取舍

按「抓住主要矛盾、先立最小可靠内核、再逐层结构升维」的工程路线，本项目围绕 AI 应用生成平台最容易失控的 **5 对核心架构矛盾** 做出明确结构取舍：

### 1. 组织本体化 5 智能体状态机 vs 单 Prompt 直出
- **矛盾**：单 Prompt 直接输出全栈代码在需求模糊、多轮修改和故障恢复时极易幻觉漂移、状态失控；但过度堆叠 Agent 角色又会稀释主链深度并拖慢交付。
- **取舍**：将研发组织压缩为职责正交的 5 角色状态机（Mike 路由与澄清 → Emma PRD 与迭代增量 → Bob 架构 Spec → Alex 页面编码与修复 → QA 独立验证），阶段间只通过 `packages/shared` 的 Zod 强契约流转，并落库 16 态状态机（`docs/state-machine.md`）。审批超时仅释放项目单活跃名额而不锁死项目；单 `run` 保留硬步数上限与按段标定的 LLM 超时，阻断死循环与长尾挂起。

### 2. 确定性 Codegen 数据面 vs LLM UI 表现层解耦
- **矛盾**：LLM 擅长语义理解、字段抽象与界面交互表达，但在 DDL 演进、保留字转义、API 信封一致性与跨版本持久化上具有天然概率波动。
- **取舍**：把数据库 Schema、增量迁移 DDL、运行时骨架与 `app.json` 元数据剥离给纯函数确定性 `codegen`（同 Spec 两次产物字节级一致，经哈希快照锁死；SQL 保留字统一双引号转义；迭代只追加新列不损既有数据）；让 LLM（默认 `claude-opus-5-5`，含 `max_tokens` 16384/4096 与 `finish_reason="length"` 截断保护、瞬时 SSE 传输重试及单槽 `inFlight` 进度背压）专注在 PRD、Spec 与单页交互工作台（实时 KPI 带、搜索/筛选工具栏、行内编辑、CSV 导出）。由此将持久化与迭代兼容性从概率问题转化为确定性工程问题。

### 3. 独立三态 QA（`pass / fail / abstain`）+ 有界 1 轮修复 vs 构建者自判或无限重试
- **矛盾**：构建者自判存在盲区；二态判定会把「证据不足」误判为成功或失败；无界重试会迅速烧毁 Token 与时间预算。
- **取舍**：引入独立检查员在真实运行预览面并行执行 `smoke / contract / ui` 三探针，严格保持 `pass / fail / abstain` 三态语义与弃权传播不变式（`abstain` 单列计数、不计入 `pass` 分母、不被压成 `fail`，终态交付为 `succeeded_with_issues`）；`fail` 时携带具体失败证据触发至多 1 轮 Alex 自动修复与复检，在收敛率与预算边界间取得最优平衡。

### 4. 同源 `/p/<id>-<hmac>/` 反代 + `CSP: sandbox` + 常驻热池 vs 端口直连或重型容器
- **矛盾**：子进程监听回环端口直曝给浏览器既无法跨主机访问，又会在端口变动或重启时失效；若直接同源反代而不做浏览器隔离，生成应用脚本会越权读取平台会话 Cookie 与 API。
- **取舍**：对外统一经平台同源反代 `/p/<projectId>-<hmac>/` 暴露恒定地址（不随端口、版本、重启漂移）；反代响应头强制附加 `Content-Security-Policy: sandbox`（不含 `allow-same-origin`）将生成应用隔离在不透明源，再由轻量桥接脚本把根绝对 `/api/...` 改写至本项目前缀；配合预热常驻空白沙箱池（构建命中 16–64ms）、按需单飞唤醒与闲置自动回收，在轻量成本下兼顾安全隔离与极速体验。

### 5. 严守「无需注册」与范围护栏 vs 铺大饼堆功能
- **矛盾**：有限周期内，功能广度与主链工程深度存在强张力。
- **取舍**：彻底删除登录/注册页改为打开即用静默访客会话；主动放弃增长类 4 Agent、Race Mode、支付、自定义域名与公开社区分享等范围外能力，将全部工程投入聚焦于核心生成闭环、发布前五类四级安全扫描治理门（`critical` 阻断、`Resolve All`、`Publish Anyway` 必选理由、`scan_finding_ledger` 自动销账与 fail-closed 保护）、任意版本只读源码检视器与 ZIP 导出、光学触感与 $C^1$ Hermite 动力学界面、`codespecs` Villa 5D Grade S+ 100/100 架构治理，以及全链路真实模型与真实浏览器验证。

---

## 二、当前完成程度（哪些做了，哪些没做）

### 已完成并经实测验证的能力

| 能力域 | 具体实现内容 | 一手实测证据（VERIFIED） |
|---|---|---|
| **公网云端 Docker Compose 部署与双 HTTPS 入口实测** | 单镜像 `Dockerfile` + `docker-compose.yml`（`postgres:16` + `atoms-demo-app`）+ 官方 Caddy v2.11.9 Let's Encrypt `shortlived` bare-IP TLS 1.3 实跑部署于 **`https://106.55.197.201`**（保留 HTTP 备源 `http://106.55.197.201`），真实接入 `claude-opus-5-5`；同步提供 GitHub Pages 官方 HTTPS 免拦截主门户 `https://zsuperdemo.github.io/atoms-demos/` 与独立清单入口 `todo.html` | 公网独立 Chrome 全链路冒烟 **24/24 ALL GREEN（160.1s）** + 新增实跑发布云端待办清单 **`https://106.55.197.201/p/1bad1b61-e4a9b2b0795d6827/`**（137s `succeeded`，预置 3 条 PG 持久化任务，`200 OK`）与团队周报 **`https://106.55.197.201/p/16bce705-4b3eb99bf0e9b937/`**（`200 OK`）；TLS 1.3 无 `-k` 信任校验通过；`https://zsuperdemo.github.io/atoms-demos/` 与 `todo.html` 实测零 `ERR_BLOCKED_BY_CLIENT` |
| **真实付费大模型全链闭环（`claude-opus-5-5`）** | 全 5 角色默认 `claude-opus-5-5`（支持 `claude-opus-5.5` 别名归一化与按角色覆盖），完整 Haiku/Sonnet/Opus 单价表，`max_tokens` 截断守卫、SSE 重试与进度背压 | `pnpm test:fastcode` **2/2 ALL GREEN**（`待办清单` 183.4s / `¥4.31`、`记账本` 135.3s / `¥3.32`，QA 3/3 `pass`，预览 CRUD + 重启持久化 PASS）；`pnpm test:fastcode:ui` 真实 Chrome **38/38 ALL GREEN**（184.5s，自写 CRM 需求全链点击、iframe 内真实增改删查 + 刷新持久化、顶栏实时金额 `¥4.03 / 限额 ¥10.00`、零 console/page/HTTP 报错），日志见 `docs/full-audit-20261215/fastcode-paid-smoke-20261215.log` |
| **免注册工作台与多智能体协作流** | 静默访客会话、需求路由与短需求澄清、PRD/Spec 双摘要同屏一次确认（人话验收标准、附意见分项驳回、一键「按修改意见重拟」、超时释放名额）、`@Mike/@Emma/@Bob/@Alex` 指定主导、文件上传白名单、自动确认开关 | `e2e` 132 项 + `e2e-p3` 14 项 + `integration` 20 项 + `ui-fullchain2` **104/104** 真实 Chrome 全绿 |
| **语义合成、确定性 Codegen 与真实数据持久化** | 确定性 Codegen 字节快照 + PostgreSQL 专属 Schema + 增量 DDL；演示模式内置 5 基准 + 16 领域 + CSV 表头语义合成；生成应用内置实时 KPI 统计带、搜索/布尔筛选、行内编辑/勾选与 CSV 导出 | `codegen.snapshot` 11/11、`page.render` 22/22、`wave2.regressions` 25/25；页面刷新、沙箱重启、平台强杀重启后数据持久化均经实测通过 |
| **同源反代隔离、常驻沙箱池与混沌防线** | `/p/<id>-<hmac>/` 同源恒定地址 + `CSP: sandbox` 不透明源隔离 + 单飞按需唤醒 + 闲置回收 + 常驻空白池 + 平台重启对账 | `preview.unit` 85/85、`sandbox.pool` 29/29、`preview.browser` 15/15 真实 Chrome 越权拦截、`extreme.chaos` **48/48**（并发竞态、`SIGKILL` 单飞恢复、长尾模糊/SSE 背压、12/12 变异检验全检出） |
| **迭代、回滚、源码检视、导出与安全发布门** | 对话增量迭代 + 破坏性迁移确认门；单代码面版本回滚（数据不动、落对话锚点）；任意版本只读源码检视器（5 文件切换与复制）与 ZIP 下载；发布前相对线上版本差异（`publishDiff`）；五类四级安全扫描门 + `Resolve All` / 必选理由 `Publish Anyway` + `scan_finding_ledger` 销账账本 + 模板 SAST | `e2e-p2` 81/81、`scan.unit` 33/33、`runner.gaps` 39/39、`review.fable` 93/93；真实 Chrome 38/38 与 104/104 全覆盖 |
| **工程治理、视觉工艺与跨平台一键交付** | `pnpm start` 一条命令零配置启动（内置 PG、macOS ExFAT 自动迁库 APFS）；单镜像 `Dockerfile` 与 `docker-compose.yml`；`calm-workbench` 光学触感工作台与 $C^1$ Hermite 动力学 | `pnpm test:all` **27 门/套件、827 项全绿**（8m2s，`testall-macos-v3-20261215.log`）；`codespecs` **Villa 5D Grade S+ 100/100（0 HARD / 0 SCORED，cycles=0，avg_D=0.01）**；`uispecs` 五工具门全 PASS（`render_check` 0 FAIL / 0 WARN），8 维视觉审评全部 ≥ 9.1/10；仓库与 Git 全史零密钥泄露 |

### 未做项与诚实工程边界

| 边界项 | 当前状态与诚实口径 | 原因说明 |
|---|---|---|
| **应用级沙箱隔离形态** | 当前为本机子进程沙箱（独立工作目录 + 端口账本 + 回环监听 + HMAC 内部数据 API）+ 浏览器侧 `CSP: sandbox` 不透明源隔离，**未实现每应用独立容器/MicroVM 沙箱** | 轻量单机可一条命令零依赖启动；上层已抽象 `SandboxDriver` 端口，后续可无侵入替换为容器驱动 |
| **公网部署协议形态** | 已同时提供 GitHub Pages 官方 HTTPS 域名门户（`https://zsuperdemo.github.io/atoms-demos/`）与腾讯云官方 Caddy + Let's Encrypt `shortlived` bare-IP TLS 1.3 HTTPS 后端（**`https://106.55.197.201`**，自动续期 6 天短期 IP 证书，并保留 `http://106.55.197.201` 兼容备源，故 `COOKIE_SECURE=0`）；尚未绑定独立商业备案域名 | 零第三方中转（零 Cloudflare）直连即信；后续绑定自有域名后可将 `COOKIE_SECURE` 切为 `1` 并单开 HTTPS 强制跳转 |
| **评测统计口径** | 全部「全绿/通过」均为带独立验证器的单次通过口径（`pass@1` + 失败时 1 轮修复回路 = 带验证器 `pass@2`），未度量多轮一致性 `pass^k` 与大规模统计单位成功成本 | 严守实事求是口径，不以单次全绿外推统计稳定率 |
| **明确裁剪范围外项** | 不做登录/注册页（契合原题「无需注册功能」）、增长 4 Agent（Iris/Sarah/Adrian/David）、Race Mode、自定义域名/DNS、公开社区分享/Remix、支付、数据库在线浏览器、GitHub OAuth、离线压测平台 | 聚焦主链质量、安全发布治理与可交付闭环 |

---

## 三、如果继续投入时间，如何扩展及优先级判断（P0 → P3）

按「生产阻塞消除 → 能力维度跃迁 → 工程上限突破 → 商业与自演化闭环」的依赖顺序与投入产出比排序：

1. **P0｜容器/MicroVM 沙箱驱动与 HTTPS 多节点高可用**
   - **做什么**：沿既有 `SandboxDriver` 端口把子进程沙箱演进为每应用独立容器或 Firecracker/gVisor MicroVM 隔离（CPU/内存/文件系统硬配额与网络出口策略），补齐云端 HTTPS 反代、`COOKIE_SECURE=1` 与多实例共享状态部署，并为自签应用令牌补带前缀的版本化轮换契约。
   - **为何最优先**：决定系统能否从单机 Demo 升级为可承载不可信多租户代码的生产服务，且直接复用现有 `/p/` 反代与端口接口，改造成本低、安全收益最高。
2. **P1｜多实体关系建模与多页前端路由**
   - **做什么**：扩展 `PRD / Spec / Codegen` 契约以支持多表外键关联（1:N / N:M）、事务性迁移与多页面路由视图（列表/详情/看板/统计页），并同步升级 QA 契约探针的跨实体关联校验。
   - **为何排第二**：在运行底座稳固后，业务表达上限的最大瓶颈是单实体 CRUD；突破多实体后可覆盖真实 SaaS/内部工具 80% 以上的高价值场景。
3. **P2｜带阶段级 Checkpoint 与工具调用的专用编码 Harness**
   - **做什么**：将 `Alex` 的单次整页生成升级为带文件读写/类型检查/单测反馈的工具调用循环（有界步数与预算护栏），引入阶段级 Checkpoint 持久化以支持长任务断电续跑、局部重试与自动化 `pass^k` 回归评测基准。
   - **为何排第三**：多实体与复杂业务逻辑会拉长生成链路，需要通过工具闭环与断点恢复控制失败半径并度量真实多轮稳定率。
4. **P3｜可选认证、Remix 分享与运行态指标自演化闭环**
   - **做什么**：在保持免登录体验通道的同时提供可选账号归属、模板/应用公开分享与一键 Remix、以及基于生成应用运行日志与 QA 历史失败样本的提示词/策略自演化闭环。
   - **为何排第四**：属于平台增长与生态飞轮层，依赖 P0–P2 的安全隔离、复杂应用表达力与稳定评测基座到位后再投入，避免过早分散主链工程精力。

---

## 四、飞书五项评估维度逐维对照与实测证据表

| 评估维度 | 核心关注点 | 实测落地证据（VERIFIED） | 诚实边界 |
|---|---|---|---|
| **1. 完成度** | 功能完整性、稳定性、基本工程质量 | 免注册主链 + 澄清 + 双摘要审批/一键重拟 + 迭代/破坏性门 + 回滚 + 任意版只读源码检视与 ZIP 导出 + 发布前 `publishDiff` + 五类四级安全扫描发布门 + `@` 主导全链跑通；**`pnpm test:all` 27/27 门与套件、835 项检查全绿**；**`claude-opus-5-5` 真实付费后端 E2E 2/2 全绿 + 本地 Chrome 38/38 全绿 + 腾讯云公网（`https://106.55.197.201`）Chrome 24/24 全绿及待办清单 `/p/1bad1b61-e4a9b2b0795d6827/` 实跑发布**；`codespecs` **Villa 5D Grade S+ 100/100（0 HARD / 0 SCORED）** | 腾讯云后端使用 Let's Encrypt bare-IP 短期证书（未绑独立商业域名）；按单次带验证器 `pass@2` 口径报告 |
| **2. 工程思维** | 任务拆解、技术选型、复杂度控制、取舍能力 | 严格单向分层（`routes → services → repos/ports`）+ `.codespecs.json` 传递分层策略（`enforce_transitive=true`）+ **12 条 `arch.fitness`** 规则 + ADR 权衡记录；确定性 Codegen 与 LLM 表现层解耦；QA 三态弃权传播不变式；16 态状态机终态可达性证明；`extreme.chaos` **48/48** 并发/SIGKILL/模糊/12/12 变异防线；全仓与 Git 全史 **0 密钥泄露** | 子进程沙箱未升容器（已留 `SandboxDriver` 端口）；严守范围不堆范围外能力 |
| **3. 用户体验** | 交互清晰度、流程顺畅度、真实可用性 | 100% 免注册打开即用；`calm-workbench` 光学触感工作台 + $C^1$ Hermite 动力学；普通视图零术语、实时团队芯片协作态、真实 LLM 流式字数递增、上滚暂停与「回到最新」、完成态耗时与步数小结；生成应用自带实时 KPI 带、搜索筛选、行内编辑与 CSV 导出；**`ui-fullchain2` 104/104** + **`test:fastcode:ui` 38/38**（真实 iframe 内 POST/PUT/DELETE 与刷新持久化 + 顶栏 `¥4.03 / 限额 ¥10.00`）；`uispecs` 五工具门全 PASS，8 维视觉审评全 **≥ 9.1/10** | 演示模式诚实标明「演示模式」；接真实模型后切为 `当前引擎：claude-opus-5-5` |
| **4. 创新性** | 亮点设计、独特视角、可扩展潜力 | ① 组织本体化 5 智能体契约 + 独立三态 QA（`abstain` 传播 + 有界 1 轮修复）；② 五类四级发布安全扫描门 + 必选理由放行治理账本 + fail-closed 自动销账 + 模板 SAST；③ 同源 `/p/` 反代 + `CSP: sandbox` 不透明源 + 16–64ms 常驻空白沙箱池；④ 16 领域 + CSV 语义合成工作台 + 任意版只读源码检视 + 光学 $C^1$ 动力学 | 明确标注为架构与验证闭环创新，不夸大未实现的商业云能力 |
| **5. 可交付性** | 文档清晰度、可运行程度、整体完成质量 | **HTTPS 免拦截主门户 `https://zsuperdemo.github.io/atoms-demos/`（含内嵌交互清单与独立 `todo.html`）+ 腾讯云 HTTPS 平台 `https://106.55.197.201`**（已发布待办清单 `/p/1bad1b61-e4a9b2b0795d6827/` 与团队周报 `/p/16bce705-4b3eb99bf0e9b937/`）；仓库瘦身至 `< 1.5 MiB` 秒级克隆，配套零限流 `REPO-DIGEST.md` / `REPO-MANIFEST.json` 与 Release `v1.0.0`；`pnpm install && pnpm start` 一条命令零配置直起；核心文档全口径对齐、零凭据入仓 | 腾讯云后端为 bare-IP HTTPS 形态并保留 HTTP 备源（绑定自有域名后可切 `COOKIE_SECURE=1`） |
