# Atoms-Demo 单请求全仓总览（REPO-DIGEST）

> **定位**：面向在线评审与自动化代码审阅工具的**单请求零限流总览文档**（托管于 `https://zsuperdemo.github.io/atoms-demos/REPO-DIGEST.md`，不消耗 `api.github.com` 60 req/hr 配额）。配套全仓逐文件直链清单见 [`REPO-MANIFEST.json`](./REPO-MANIFEST.json)。

---

## 一、全部公网 HTTPS 实测与获取入口（零 Cloudflare）

| 入口类别 | 地址 | 说明 |
|---|---|---|
| **HTTPS 免拦截评审主门户** | `https://zsuperdemo.github.io/atoms-demos/` | GitHub Pages 官方 HTTPS 域名，首屏内嵌可交互待办清单工作台，全浏览器零 `ERR_BLOCKED_BY_CLIENT` |
| **HTTPS「待办事项清单」实测入口** | `https://zsuperdemo.github.io/atoms-demos/todo.html` | 独立全屏交互式工作台：KPI 统计带、增改删查、一键切换完成态、搜索/筛选/排序、UTF-8 BOM CSV 导出与 `localStorage` 持久化 |
| **腾讯云全栈多智能体平台（HTTPS）** | `https://106.55.197.201` | 官方 Caddy v2.11.9 + Let's Encrypt `shortlived` bare-IP TLS 1.3 证书 + Docker Compose（`postgres:16` + `atoms-demo-app`），真实接入 `claude-opus-5-5`（HTTP 备源：`http://106.55.197.201`） |
| **云端已发布：待办事项清单（PG 持久化）** | `https://106.55.197.201/p/1bad1b61-e4a9b2b0795d6827/` | 实跑 `claude-opus-5-5` 生成并预置 3 条真实任务的线上持久化实例 |
| **云端已发布：团队周报收集（PG 持久化）** | `https://106.55.197.201/p/16bce705-4b3eb99bf0e9b937/` | 公网 24/24 Chrome E2E 冒烟实测发布实例 |
| **1080p 产品演示视频（2 分 58 秒）** | `https://zsuperdemo.github.io/atoms-demos/submission-video/watch.html` | GitHub Release `v1.0.0` HTTPS 流式原片（HTTP 206）+ 中文字幕 + 7 段章节直达 |
| **极速源码克隆与 Release 归档** | `git clone https://github.com/zsuperdemo/atoms-demos.git` | 历史大二进制（49.5 MiB）已剥离至 [Release v1.0.0](https://github.com/zsuperdemo/atoms-demos/releases/tag/v1.0.0)（含 `atoms-demos-source.tar.gz`、`atoms-demo-intro.mp4`、`ui-verification-screenshots.zip`），仓库瘦身至 `< 1.5 MiB` |

---

## 二、核心架构与严格单向分层

```text
浏览器 (React + Vite, calm-workbench 光学触感工作台 + C^1 Hermite 动力学)
  │  REST + SSE (免注册静默访客 Cookie 会话 + CSRF 同步令牌 + 多源 PUBLIC_ORIGIN / x-forwarded-proto 校验)
  ▼
平台服务端 (Hono + TypeScript, .codespecs.json enforce_transitive=true 传递分层门禁)
  ├─ http/routes        边界层: Zod 校验、会话、CSRF、错误翻译、SSE 续传与反代
  ├─ services/runner    生成编排层 (16 态 runs 状态机, 见下文)
  │    ├─ agents/ports  LLM 供应商端口 (DeterministicFake 16 领域 + CSV 语义合成 / FastCode 真实中转)
  │    ├─ agents/qa     独立三态 QA 判定端口 (smoke/contract/ui 并行探针 + abstain 传播不变式)
  │    ├─ codegen       确定性代码生成 (同 Spec 两次字节一致 + SQL 保留字双引号转义 + 增量 DDL)
  │    └─ security/scan 发布前五类四级安全扫描与 scan_finding_ledger 放行治理门
  ├─ sandbox            生成应用子进程沙箱 (独立工作目录 + 端口账本 + 16-64ms 常驻空白池 + 闲置回收)
  ├─ http/preview       同源恒定反代 /p/<项目id>-<HMAC>/ (CSP: sandbox 不透明源隔离 + 单飞按需唤醒)
  ├─ db/repositories    平台库访问层 (严格单向: routes -> services -> repositories/ports)
  └─ events             事件落库 + 进程内总线 (SSE 按 seq 无上限分页续传 + 单槽 inFlight 进度背压)
  │
  ├─ 平台 Postgres      users/sessions/projects/runs/events/versions/deployments/security_scans/ledger
  └─ 项目专属 PG schema  生成应用数据面 (内部数据 API 以 HMAC 令牌鉴权)

packages/shared         前后端共享强契约: 错误代数 / 16 态词汇 / 角色单点 / 事件信封 / Zod schema
template/               生成应用零依赖运行时骨架 + 受保护 DESIGN.md
```

---

## 三、五大核心工程取舍（对齐 BRIEF.md）

1. **组织本体化 5 智能体状态机 vs 单 Prompt 直出**：职责正交的 5 角色（Mike 路由澄清 → Emma PRD/迭代 → Bob 架构 Spec → Alex 页面编码/修复 → 独立三态 QA），阶段间由 `packages/shared` Zod 强契约隔离；审批超时仅释放单活跃名额而不锁死项目；单 run 设硬步数上限与分段超时。
2. **确定性 Codegen 数据面 vs LLM UI 表现层解耦**：数据库 Schema、增量迁移 DDL、运行时骨架与 `app.json` 由纯函数 `codegen` 确定性生成（哈希快照锁死）；LLM（默认 `claude-opus-5-5`，带 `max_tokens` 16384/4096 与 `finish_reason="length"` 截断守卫、瞬时 SSE 重试与进度背压）专注在 PRD、Spec 与单页交互工作台（KPI 统计带、搜索筛选、行内编辑、CSV 导出）。
3. **独立三态 QA（`pass / fail / abstain`）+ 有界 1 轮修复**：并行执行 `smoke / contract / ui` 三探针；`abstain` 单列计数且绝不压成 `fail`，终态交付为 `succeeded_with_issues`；`fail` 携具体证据触发至多 1 轮 Alex 自动修复与复检。
4. **同源 `/p/<id>-<hmac>/` 反代 + `CSP: sandbox` + 常驻热池**：对外地址恒定不随端口/重启漂移；`CSP: sandbox`（无 `allow-same-origin`）隔离在不透明源阻断越权访问平台会话；常驻空白池把构建启动压至 16–64ms。
5. **严守「无需注册」与发布安全治理深度**：彻底移除登录/注册页改为打开即用静默访客会话；主动裁剪增长 4 Agent、Race Mode、支付等范围外项，聚焦发布前五类四级安全扫描门（仅 `critical` 默认阻断、`Resolve All`、`Publish Anyway` 必选理由、`scan_finding_ledger` 自动销账与 fail-closed 保护）、任意版本只读源码检视器与 ZIP 导出、Villa 5D Grade S+ 架构治理与全链路实测。

---

## 四、16 态状态机核心转移摘要（完整版见 `docs/state-machine.md`）

- **16 个状态（真源 `packages/shared/src/types.ts` 与 DB CHECK 约束同源）**：
  - 正常主链：`queued` → `routing` → (`answering` 短需求澄清) → `planning_prd` → `awaiting_prd` → `planning_spec` → `awaiting_spec` → `building` → (`awaiting_destructive` 破坏性迁移确认门) → `verifying` → (`repairing` QA fail 限 1 轮修复) → `delivering` → `succeeded` / `succeeded_with_issues`。
  - 终态集合（4 态）：`succeeded`、`succeeded_with_issues`、`failed`、`cancelled`；任一非终态均已证明存在可达终态路径，无死锁、无无限循环。
  - 项目单活跃名额约束：`runs_one_active_per_project` 唯一索引保障同项目至多 1 个未释放名额的活跃 run；审批超时仅置 `slot_released=true` 释放名额，迟到审批复查名额防双活跃。
  - 版本回滚与发布（项目级）：回滚只切代码面不删数据并落对话锚点；发布先过五类四级安全扫描门并维护 `deployments` 单 live 唯一索引。

---

## 五、核心源码模块地图

| 模块路径 | 职责说明 |
|---|---|
| `packages/shared/src/` | `agents.ts`（角色单点真源）、`api.ts`（请求校验）、`errors.ts`（错误代数）、`events.ts`（事件常量）、`types.ts`（16 态/PRD/Spec/DTO 强契约） |
| `apps/server/src/config/settings.ts` | 类型化配置单点注入（端口、多源 `PUBLIC_ORIGIN`、按角色模型、Claude 单价表、分段超时、熵阈值） |
| `apps/server/src/http/app.ts` & `routes/` | Hono 应用组装、多源 Origin + `x-forwarded-proto` + CSRF 防护、`auth`/`projects`/`runs` 路由、`/healthz` & `/readyz` |
| `apps/server/src/http/static.ts` | 单端口前端产物与 HTTP 206 字节范围媒体流托管 |
| `apps/server/src/http/preview.ts` | `/p/<id>-<hmac>/` 同源反代、`CSP: sandbox` 隔离、桥接脚本注入、按需单飞唤醒 |
| `apps/server/src/services/runner.service.ts` & `runner/` | 16 态状态机编排、澄清/双摘要审批/破坏性门/修复回路/git 成版/源码检视与 ZIP 导出、进度单槽背压 |
| `apps/server/src/services/publish.service.ts` | 发布前 `publishDiff` 差异对比、安全扫描治理门、放行账本销账与 `deployments` 切换 |
| `apps/server/src/agents/` | `fastcode.provider.ts`（真实 Claude SSE 流式 + 别名归一化 + 截断守卫）、`fake.provider.ts` / `fake-domains.ts` / `fake-page.ts`（16 领域 + CSV 语义合成与工作台渲染）、`qa-probes.ts`（独立三态探针） |
| `apps/server/src/codegen/` | 确定性 DDL、增量列迁移、破坏性变更检测与裁剪、应用运行骨架生成 |
| `apps/server/src/security/scanner.ts` | 五类四级发布安全扫描（数据访问越界/自有凭据/编码变体/高熵串/令牌前缀）与模板 SAST 预检 |
| `apps/server/src/sandbox/` | 子进程沙箱池、端口账本让位、闲置回收、父进程退出自清理 |
| `apps/web/src/` | `pages/`（免注册项目首页 + 三栏工作区）、`components/`（双摘要确认卡、设备框预览、`SourceInspector` 源码检视、发布安全门）、`lib/`（`randomUuid()`、`createHermite1D` 动力学、`humanize` 人话映射）、`styles/tokens.css`（与 `DESIGN.md` 双向门禁同步） |
| `scripts/` | `start-local.mjs`（一键零配置启动 + macOS ExFAT 自动迁库 APFS）、`lib/pg-local.mjs`、`test-all.mjs`（统一全量回归入口） |

---

## 六、最新全量实测与质量门收据（VERIFIED）

- **架构与代码质量门**：`codespecs.py audit` **Villa 5D Audit: Met | Grade S+ | OP-17 min-dim=100/100**（`0 HARD`、`0 SCORED`、`cycles=0`、`avg_D=0.01`）；`arch.fitness` **12/12 PASS**；仓库与 Git 全历史 **0 密钥泄露**。
- **UI 与无障碍五工具门**：`validate_design --strict-contrast`（0 err/0 warn）、`slop_scan`（0 FAIL/0 WARN/0 NOTE）、`interaction_audit`（100/100）、`appearance`（0 collision）、`render_check`（EXIT 0，覆盖 `1440×900` 与 `390×844`），8 维视觉审评全 **≥ 9.1/10**。
- **非付费全量回归（`pnpm test:all`）**：**27/27 门与套件 PASS，835 项检查**（含 `preview.unit` 93 项覆盖多源 `PUBLIC_ORIGIN` / `x-forwarded-proto` 与 HTTP 206 流式、`ui-fullchain2` 104 点真实 Chrome、`extreme.chaos` 48 项并发/SIGKILL/模糊/12/12 变异检验）。
- **真实付费大模型实测（`claude-opus-5-5`）**：
  - `pnpm test:fastcode`（真实后端 E2E）：**2/2 ALL GREEN**（`待办清单` 183.4s / `¥4.31`，`记账本` 135.3s / `¥3.32`，QA 3/3 `pass`，预览 CRUD + 沙箱重启持久化全过）；
  - `pnpm test:fastcode:ui`（本地 Chrome 38 项）：**38/38 ALL GREEN**（184.5s，自定义 CRM 需求，iframe 内真实增改删查 + 刷新持久化，顶栏 `¥4.03 / 限额 ¥10.00`，0 console/page/HTTP 报错）；
  - **腾讯云公网部署实测（`https://106.55.197.201`）**：Chrome 端到端冒烟 **24/24 ALL GREEN**（团队周报 `/p/16bce705-4b3eb99bf0e9b937/`），并新增实跑发布「待办事项清单」`/p/1bad1b61-e4a9b2b0795d6827/`（137s `succeeded`，预置 3 条 PG 持久化任务，`200 OK`）；官方 Caddy v2.11.9 + Let's Encrypt `shortlived` bare-IP TLS 1.3 实测信任通过（无 `-k`），同时保留 HTTP 备源。

## 七、诚实工程边界

1. **应用级沙箱隔离形态**：当前为本机子进程沙箱（独立工作目录 + 端口账本 + 回环监听 + HMAC 内部数据 API）+ 浏览器侧 `CSP: sandbox` 不透明源隔离，尚未切换为每应用独立容器/MicroVM（上层已抽象 `SandboxDriver` 端口，列为 P0 演进项）。
2. **评测统计口径**：全部全绿记录均为带独立验证器的单次通过口径（`pass@1` + 失败时至多 1 轮修复 = `pass@2`），不外推为多轮统计一致率 `pass^k`。
3. **范围护栏**：按题目「无需注册功能」移除登录/注册页，主动不实现增长 4 Agent、Race Mode、支付、公开社区分享等范围外功能。
