# 提交说明（对照飞书笔试原文与五维评估）

项目：**Atoms-Demo** —— 一句话需求经多智能体协作生成可运行全栈应用的平台。  
需求来源：DeepWisdom ROOT / AI Native 全栈工程师岗位笔试（飞书原件已于 2026-12-15 通过公开链接逐字核验；参考文档站 `https://support.mgx.dev/en` → `https://help.atoms.dev/en`）。  
全链路深度对齐总账（含 `anyone` 四步循环量化对比与飞书副本更新文案）见 `docs/full-audit-20261215/anyone-feishu-atoms-alignment.md`。

---

## 一、飞书五维评估逐维对照表

飞书笔试原件第 3 节明确的评估维度共 **5 维**（以下逐维对照已实测证据与诚实边界）：

| 评估维度（飞书原文） | 核心关注点 | 本项目已实测证据（VERIFIED，`1470461`） | 诚实边界 / 未验项 |
|---|---|---|---|
| **1. 完成度** | 功能完整性、稳定性与基本工程质量 | 全链跑通：免注册静默访客 → 澄清回合 → 双摘要同屏一次确认（含功能清单、人话验收标准、分项驳回与「按修改意见重拟」一键重启新轮）→ 16 领域 + CSV 表头语义合成 + 确定性 codegen + 含实时 KPI/搜索/CSV 工具栏的生成应用工作台 → 子进程沙箱与常驻池 → QA 三态探针与自动修复 1 轮 → git 成版 → 对话迭代 → 破坏性迁移确认门 → 版本回滚 → 任意版本只读源码检视器与 zip 代码导出 → 五类四级安全扫描发布门与放行治理账本 → `@` 指定主导。**27 个门/套件、823 项检查单次全绿**（`docs/full-audit-20261215/testall-macos-v2-20261215.log`，含 `extreme.chaos` 48/48 并发/SIGKILL/模糊/变异验证）；独立审查坐实 76 项全修；`codespecs.py audit` **Villa 5D Grade S+ 100/100**（`code_design_lint` **0 HARD、0 SCORED**，覆盖 104 个代码文件）。 | Docker daemon 未在本机安装（镜像仅静态校验，单端口同构形态已由 `pnpm start` 实测）；付费真实模型套件 `e2e.fastcode` 本轮未重跑（此前基线 2 例全绿，单轮 42–79s）。 |
| **2. 工程思维** | 任务拆解、技术选型、复杂度控制与取舍能力 | 严格单向分层（`routes → services → repos/ports`）+ `.codespecs.json` 传递分层策略（`enforce_transitive=true`）+ **12 条 `arch.fitness`** 架构适应度门禁 + ADR 权衡文法记录（`docs/entropy/ADR-LOG.md`）；确定性 codegen（字节级快照）与 LLM 页面层解耦；QA 三态弃权传播（`abstain` 单列不压成 `fail`）；`docs/state-machine.md` 16 态逐类终态可达性证明与审批超时名额释放；`docs/extreme/VERDICT.md` 以实测证伪伪需求，并以 `extreme.chaos` 48 项实测覆盖并发竞态、`SIGKILL` 单飞恢复、长尾模糊/SSE 背压与 12/12 程序化变异检验；同源反代 `/p/<id>-<hmac>/` + CSP sandbox 不透明源隔离；macOS ExFAT 自动迁库到 APFS 的跨平台自愈设计。 | 子进程沙箱而非每应用一容器（已在下方诚实登记）；不越界堆叠登录/支付/增长 Agent 等范围外能力。 |
| **3. 用户体验** | 交互是否清晰、流程是否顺畅、是否“可用” | 100% 契合飞书「无需注册功能」，打开即用；`calm-workbench` 光学触感工作台（Tray-in-Card 琥珀微光输入托盘、顶光层级与深色精密设备框、$C^1$ 速度连续三次 Hermite 动力学）+ `DESIGN.md` 单点真源；普通视图零技术术语；双摘要同屏一次确认 + 驳回附意见与一键「按修改意见重拟」；任意版本只读源码检视器（`app.json` / `db/schema.sql` / `web/index.html` 等一键切换与复制）；生成应用内置实时 KPI 统计带、搜索/布尔筛选、行内勾选与 CSV 导出；团队芯片实时展示谁在工作/谁已完成；时间线自动跟随且上滚暂停不抢滚 + 完成态总耗时与步数事实小结；发布前结构化呈现相对线上版本的变更差异（`publishDiff`）；全站触控 ≥40px、完整 WAI-ARIA 键盘可达性、全屏单琥珀主按钮；**`ui-fullchain2` 104/104 真实浏览器全过**，`uispecs` 五工具门全绿（`render_check` EXIT 0 / 0 FAIL / 0 WARN），8 维视觉审评全部 **≥ 9.1/10**。 | 默认 `LLM_PROVIDER=fake` 演示模式内置 5 套基准 + 16 领域 + CSV 表头语义合成（首页与工作区均诚实标明「演示模式」）；接真实大模型需配置 `FASTCODE_API_KEY`。 |
| **4. 创新性** | 是否有亮点设计、独特视角或可扩展潜力 | ① **组织本体化多智能体契约 + 独立三态 QA**：同类参考产品均无显性独立三态检查员与 `abstain` 传播；② **发布前五类四级安全扫描与放行治理闭环**：数据访问越界/自有凭据/编码变体/高熵串/常见令牌，仅 `critical` 阻断，支持 `Resolve All` 与必选理由的 `Publish Anyway`、`scan_finding_ledger` 待复扫自动销账、误报 baseline 及 fail-closed 保护；③ **16 领域 + CSV 语义合成工作台与只读任意版本源码检视 + 同源反代 CSP sandbox + 16–64ms 常驻空白沙箱池 + 光学 $C^1$ Hermite 动力学**。详见 `docs/HIGHLIGHTS.md`。 | 评测口径诚实标注为带验证器的单次通过（pass@2），未宣称多次一致率 pass^k。 |
| **5. 可交付性** | 文档清晰度、可运行程度、整体完成质量 | `pnpm install && pnpm start` 一条命令零配置启动（自带 PG、主密钥、构建、迁移、单端口托管），已在 Windows 11 与 macOS（含外置 ExFAT 卷自动迁库跨重启持久化，实测自定义 6 字段 CRM 线索系统生成、写入与 `--skip-build` 重启持久化）实测通过；`Dockerfile` 单镜像单端口就绪；`README.md`、`SUBMISSION.md`、`HIGHLIGHTS.md`、`STATUS.md`、`state-machine.md`、`LESSONS-GUARD.md` 全部与实测对齐；另附 2 分 58 秒产品介绍视频 `docs/submission-video/atoms-demo-intro.mp4` 作为可选加分展示素材。 | **公网在线可测试链接**需在目标云主机部署并填入飞书回收通道；飞书副本第 4 节 GitHub 链接须核对为 `https://github.com/zsuperdemo/atoms-demos`。 |

---

## 二、飞书建议说明文档三段正文

### 1. 实现思路与关键取舍

- **核心判断（先立骨，再长肉）**：Atoms 的本质不是单一代码生成输入框，而是把研发团队组织结构落成「具名智能体角色 + 结构化契约流水线 + 可运行验证与发布闭环」。因此本项目从一开始就避开“单次 prompt 直接吐全栈代码”的脆弱路径，采用 **DDD 分层 + 状态机 + 确定性底座与 LLM 表达层解耦** 的架构。
- **关键取舍 1：确定性 codegen 与 LLM 表现层分离**：数据库 schema、增量 DDL、运行时骨架和 `app.json` 元数据由纯函数 codegen 确定性生成（同 Spec 两次字节一致），LLM 专注在需求/PRD、架构 Spec 与单页交互 UI。这样把数据持久化与迭代兼容性从概率问题变成确定性工程问题。
- **关键取舍 2：三态 QA 独立于构建者**：引入独立检查员（`smoke / contract / ui` 三探针）并坚持 `pass / fail / abstain` 三态，绝不把「判断不了」静默压成失败或成功；`fail` 时携带具体问题清单触发至多 1 轮自动修复，避免无限死循环烧预算。
- **关键取舍 3：同源反代 + CSP sandbox 解决可用性与隔离矛盾**：生成应用经 `/p/<projectId>-<hmac>/` 同源反代暴露，地址不随沙箱端口、版本迭代或平台重启漂移；响应头强制 `Content-Security-Policy: sandbox` 将生成页隔离在不透明源，阻断对平台会话与接口的越权访问，再通过轻量桥接脚本兼容根绝对 `/api/...` 请求。
- **关键取舍 4：严格守住范围护栏，聚焦主链深度**：严格落实飞书「无需注册功能」要求，彻底移除登录/注册页改为打开即用的静默访客会话；主动不做增长类 4 Agent、Race Mode、支付、自定义域名与公开社区分享，把全部精力投入主链稳定性、安全扫描发布门、Villa 5D S+ 工程质量门与 104 点真实浏览器验收。

### 2. 当前完成程度（哪些做了，哪些没做）

#### 已完成并有实测证据（覆盖基本流程 + 多项延展能力）
1. **真实交互与生成应用工作台**：预览内生成应用支持完整新增、查询、编辑、删除、实时 KPI 统计带、搜索/布尔筛选工具栏、行内勾选与一键 CSV 导出（无阻塞 `alert()`、内联成功与错误反馈、防连点、>200 行分页与截断提示）；工作区对话、澄清、审批、驳回意见、一键「按修改意见重拟」、停止、迭代、回滚、发布、任意版本只读源码检视与下载代码全部为真实接口交互（`e2e` 132 项 + `ui-fullchain2` 104 点 + `page.render` 22 项全绿）。
2. **数据持久化**：平台数据与生成应用专属 PG schema 全部落 PostgreSQL；页面刷新、沙箱重启、平台重启后数据仍在（`e2e` 132 项、`e2e-p2` 81 项、`preview.browser` 15 项、`extreme.chaos` 48 项及 `pnpm start` macOS ExFAT 自定义 6 字段 CRM 跨重启实测全绿）。
3. **多智能体全链协作**：Mike（路由/澄清/弃权）、Emma（PRD/迭代增量）、Bob（Spec）、Alex（页面生成/自动修复）、独立检查员 QA（三态判定），契约由 `packages/shared` Zod schema 强校验；演示引擎内置 5 套基准 + 16 领域 + CSV 表头语义合成；支持 `@Mike/@Emma/@Bob/@Alex` 指定本轮主导（`e2e-p3` 14 项）与按角色配置不同模型（`provider.contract` 30 项）。
4. **流式输出与实时体验**：SSE 事件落库推送，支持 `Last-Event-Id` / `?after=<seq>` 无上限分页续传、流式生成字数折叠提示、智能跟随（上滚暂停不抢滚）、$C^1$ Hermite 动力学微动效与完成态事实小结。
5. **六大延展与治理能力**：
   - 合并计划确认面（双摘要同屏、人话验收标准、支持附修改意见分项驳回与一键「按修改意见重拟」、超时释放名额）；
   - 对话增量迭代 + 破坏性变更确认门（确认 / 剔除后继续 / 自动确认三路）；
   - 版本历史、单代码面回滚（数据不动，对话流落锚点）、任意版本只读源码检视器（`GET /versions/:ver/files`）与任意版本 zip 代码导出；
   - 发布前相对线上版本的差异对比（`publishDiff`）；
   - 发布前五类四级安全扫描门 + `Resolve All` 复扫 + 必选理由的 `Publish Anyway` + `scan_finding_ledger` 待复扫自动销账与误报 baseline（`scan.unit` 33 项、`e2e-p2` 81 项）；
   - 一条命令零配置启动 `pnpm start`（内置 PG + macOS ExFAT 自动迁库至 APFS）与单镜像 `Dockerfile`。

#### 未做项与诚实边界（如实列明，不伪造）
- **沙箱隔离形态**：当前为本机子进程沙箱（独立工作目录 + 端口账本 + 仅监听回环 + HMAC 数据接口）配合浏览器侧同源反代 CSP sandbox 不透明源隔离，**未实现每应用独立容器沙箱**。
- **在线可测试部署链接**：仓库已备好单镜像 `Dockerfile` 与 `docker-compose.yml`（单端口 8080 同源提供界面、API 与 `/p/` 预览），但公网访问链接需在目标云主机实际部署后填入飞书回收通道。
- **Docker 实跑与付费模型复跑**：本机无 Docker daemon，镜像与 compose 仅通过静态核对（同一单端口形态已由 `pnpm start` 实测）；付费真模型套件 `pnpm test:fastcode` 本轮未重跑（上次实跑 2 例全绿，单轮约 42–79s）。
- **明确裁剪范围外项**：登录/注册页（契合飞书「无需注册功能」）、自定义域名、公开分享链接、数据库在线浏览器、Race Mode、增长 4 Agent（Iris/Sarah/Adrian/David）、支付、GitHub OAuth、发布后暂停/下线、离线评测压测平台。
- **历史口径澄清（Atoms SDK 与视频）**：飞书现行原件指向的文档站为 `https://support.mgx.dev/en`（自动跳转 `https://help.atoms.dev/en`），全文未提及 Atoms SDK，也未要求提交自我介绍视频；早期仓内曾记录旧版口径中 `atoms.dev/docs/sdk` 404 的核查结论，现按现行原件口径厘清。仓内已附 2 分 58 秒产品演示视频 `docs/submission-video/atoms-demo-intro.mp4`（录制于 529 项/80 点基线）作为可选加分展示素材。

### 3. 后续扩展与优先级判断

1. **P0（上线与真实智能交付）**：完成公网单镜像 HTTPS 部署并配置真实模型网关（`LLM_PROVIDER=fastcode`），在目标机器实跑 `docker compose up --build` 与一次 `pnpm test:fastcode` 真模型闭环。
2. **P1（多租户与运行态加固）**：将子进程沙箱演进为容器/微虚拟机隔离（复用既有 `SandboxDriver` 端口接口与 `/p/` 反代契约，上层零侵入）；为自签应用令牌补带前缀的版本化轮换契约（B5 残余）。
3. **P2（多实体与 Harness 能力升级）**：从单实体全栈 CRUD 演进为多表关系与多页路由；把 `buildStage` 升级为带工具调用与阶段级 checkpoint 恢复的专用编码 Harness（对齐可中断、可续跑、可评估的长任务工程闭环）。
4. **P3（产品增长与数据闭环）**：在主链成熟后再引入用户认证、公开分享/Remix、应用运行指标与事件驱动的自演化反馈闭环。

---

## 三、全量回归与质量门实测（2026-12-15，macOS `1470461`）

统一入口 `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 COPYFILE_DISABLE=1 pnpm test:all`（`scripts/test-all.mjs`）：**27 个门/套件、823 项检查单次全绿（exit 0，耗时 7m16s）**，完整日志存档于 `docs/full-audit-20261215/testall-macos-v2-20261215.log`。

| 门 / 套件 | 检查数 | 耗时 | 说明 |
|---|---:|---:|---|
| 门：shared 构建 + 三面 typecheck + check-tokens | 5/5 全过 | 5.3s | 含 `DESIGN.md` 双向差集与裸色值扫描 |
| 架构适应度 `arch.fitness` | 12 | 0.2s | 依赖方向、env/日志/角色单点、`.codespecs.json` 传递分层与零 `._*` 等 12 条规则 |
| 设置单元 `settings.unit` | 22 | 0.2s | 端口交叉、超时分段、熵阈值、闲置回收等 |
| QA 合成 `qa.synth` | 6 | 0.2s | 三态合成与 `abstain` 传播不变式 |
| 扫描单元 `scan.unit` | 33 | 0.2s | 五类四级扫描、base64url/URI 编码复扫、模板 SAST 门 |
| 生成应用渲染 `page.render` | 22 | 0.2s | 16 领域 + CSV 语义合成、KPI/搜索/CSV 工具栏、枚举 datalist、布尔行内切换与主色对比度 |
| 代码生成快照 `codegen.snapshot` | 11 | 0.2s | 字节级确定性 + SQL 保留字双引号安全 |
| 供应商契约 `provider.contract` | 30 | 0.7s | 角色路由、流式拼装、前缀缓存字节稳定性 |
| 连接池单元 `pool.unit` | 2 | 2.8s | PG 连接池故障注入与自愈 |
| 预览反代 `preview.unit` | 85 | 0.3s | 访问键、地址桥接、CSP 隔离头、唤醒/回收、托管 |
| 沙箱池 `sandbox.pool` | 29 | 4.7s | 进程复用、零串扰、端口让位、并发与启动对账 |
| P0 集成 `integration` | 20 | 2.2s | 迁移、会话、CSRF、幂等、SSE 620 条补发、上传白名单 |
| Runner 缺口 `runner.gaps` | 39 | 8.6s | 记账、修复回路、失败出口与状态机边界 |
| P1 E2E `e2e` | 132 | 19.5s | 五样例全链、预览 CRUD、重启持久化、超时/停止/驳回 |
| P2 E2E `e2e-p2` | 81 | 10.3s | 迭代、回滚、破坏性变更门、zip 导出、发布扫描治理 |
| P3 E2E `e2e-p3` | 14 | 4.4s | `@` 指定主导智能体与边界校验 |
| 预览隔离·真实浏览器 `preview.browser` | 15 | 5.6s | 发布直开、不透明源、越权拦截、强杀重启恢复 |
| UI 全链路 `ui-fullchain2`（主面 102 + 两路仿真各 1） | 104 | 346.8s | 真实 Chrome 104 点全过（含 `A12`/`R17`/`M04c`/`V05`，见 `docs/ui-fullchain2/`） |
| 独立审查回归 `review.fable` | 93 | 12.7s | fable-5.2 独立代码审查坐实项回归 |
| 深度缺陷与 Wave 2 回归 `wave2.regressions` | 25 | 2.8s | ExFAT `._*` 免疫、>200 行分页、版本源码接口、工作台契约、$C^1$ Hermite、`publishDiff` 等 |
| 混沌与极端边界 `extreme.chaos` | 48 | 7.7s | 并发竞态、并发 AppData CRUD、`SIGKILL` 单飞恢复、长尾模糊/SSE 背压与 12/12 变异检验 |
| **合计** | **823（27 门/套件）** | **7m16s** | **TEST:ALL ALL GREEN（exit 0）** |

- 工程与界面质量门（`1470461` 同轮独立只读复核）：
  - `code_design_lint.py`：**Met（exit 0，104 files，0 HARD，0 SCORED）**；
  - `codespecs.py audit`：**Villa 5D Audit: Met | Grade S+ | OP-17 min-dim=100/100（5/5 active dimensions）**（`architecture_layering=100 cycles=0`、`security_reliability=100`、`complexity_maintainability=100 avg_D=0.01`、`governance_specs=100`、`ui_craft=100`）；
  - `uispecs` 五工具门全 PASS：`validate_design.py --strict-contrast`（`apps/web/DESIGN.md` 与 `template/DESIGN.md` 双 PASS，0 err / 0 warn）、`slop_scan.py`（20 files，**0 FAIL / 0 WARN / 0 NOTE**）、`interaction_audit.py`（**Met | 100/100 | 0 HARD, 0 SCORED**）、`render_check.py`（**EXIT 0，0 FAIL，0 WARN**，桌面 `1440×900` 与移动 `390×844` 双 PASS，含 `RC6` / `RC14 nested-cards` / 0 初始 401）；
  - 8 维视觉审评全部 **≥ 9.1/10**（Focus `9.4` / Hierarchy `9.3` / Rhythm `9.1` / Direction `9.5` / Color `9.4` / Craft `9.4` / States `9.3` / Mobile `9.2`，Signature Moment Pass）；
  - `pnpm start`（`scripts/start-local.mjs`）在 macOS 外置 ExFAT 卷实测自动迁库至本机 APFS，实测自定义 6 字段 CRM 线索系统生成、5 文件只读检视、写入 2 条业务数据并经 `SIGTERM` 停启二次验证跨重启持久化通过。
- 未跑项（诚实 UNOBSERVED）：Docker daemon 未在本机安装；`pnpm test:fastcode`（付费真实模型套件）本轮未重跑（上一次实跑 2 例全绿）。
