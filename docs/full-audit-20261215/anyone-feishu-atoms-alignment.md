# `anyone` × 飞书五维 × `atoms.dev` 全链路深度对齐总账（2026-12-15，`e28ceab` → `1470461`）

- **时间**：2026-12-15
- **演进链路**：基线 `2ef1f72`（Windows 11 预览反代轮） → Wave 1 `e28ceab`（macOS 外置 ExFAT 卷 0 HARD 验收） → **Wave 2 结构升维终态 `1470461`（Villa 5D Grade S+ 100/100 · 27 门 823 项全绿）**
- **方法论**：`anyone` 四步循环（发现问题 → 理解问题 → 解决问题 → 总结智慧提升）+ `codespecs`（Villa 5D 架构与质量门）+ `uispecs`（设计系统与 8 维视觉门）
- **实测总日志**：Wave 1 `docs/full-audit-20261215/testall-macos-20261215.log`（759 项）；**Wave 2 终态 `docs/full-audit-20261215/testall-macos-v2-20261215.log`（27 门/套件，823 项 PASS，exit 0）**

---

## 一、发现问题（Wave 1 三路独立一手取证）

严格执行 OP-10 独立并行取证（只读不改码），从外部规格、后端与运行态、前端与生成应用三路同时暴露真问题：

1. **规格与交付面（`spec-scout`）**：
   - 推翻历史误判：飞书笔试原件（`https://my.feishu.cn/wiki/XQFKwIB2Mi6bCWknY8ScNz8xnmd`）**无需登录即可公开全文阅读**，逐字核验评估维度为精确 **5 维**（`完成度` / `工程思维` / `用户体验` / `创新性` / `可交付性`），明文要求**「无需注册功能」**，参考文档站指向 `https://support.mgx.dev/en`（重定向至 `https://help.atoms.dev/en`），且未提及 Atoms SDK 或要求自我介绍视频。
   - 发现飞书副本 3 项 P0 交付风险：GitHub 链接误填为 `zsuperdemo/atoms`（本仓远端为 `zsuperdemo/atoms-demos`）；在线可测试链接为空；第 2 节草稿声称「没有做 app 发布」，与仓库已落地五类四级安全扫描发布门严重冲突。
   - 发现仓内文档 **14 处**数字陈旧、状态表自相矛盾与 Markdown 断表（`SUBMISSION.md`、`HIGHLIGHTS.md`、`STATUS.md`、`state-machine.md`、`IMPLEMENTATION.md`、`FEATURE-MATRIX.md`、`submission-video/README.md`、`master-register.md`）。
2. **后端与运行态（`backend-auditor`）**：
   - `codespecs` 基线：**NotMet**（`code_design_lint` **14 HARD / 38 SCORED**，`codespecs audit` `avg_score=48.8`，`security_reliability=0`）。
   - 定位 1 项 P0（全仓 7 处遍历与忽略文件缺失 macOS ExFAT AppleDouble `._*` 过滤）与 13 项 P1 真实缺陷：澄清回答与参考文件未传 Emma、`repairStage` 未传 QA 失败证据、破坏性驳回后 `baseContext`/`rollback` 误取首份 spec（`.find` → `.at(-1)`）、`destructiveGate` `artifactId: null`、`PublishService` `incomplete.length > 0` fail-open 误删 ledger、`scanEncoded` 50 候选预算被正常代码吃满饥饿 URI 扫描且 base64url 解码损坏、SSE 订阅/心跳泄漏、沙箱 `/__bind` 端口泄漏与 `stopLocked` 退出竞态、`listRows` 硬限制 200 行导致 >200 行时 QA 冒烟 100% 必败、畸形 `X-Forwarded-For` / 非 UUID 触发 500、SQL 保留字未加双引号崩溃、多模型计费误价。
3. **前端与生成应用（`ui-auditor`）**：
   - `uispecs` 基线：`slop_scan` **4 WARN**；`template/DESIGN.md` 缺 YAML front matter 校验 **FAIL**；`check-tokens.mjs` 未过滤 `._*` 且漏检 `var(--warning-container, ...)`；`codespecs` `ui_craft=50`。
   - 定位 5 项 UI P0（`check-tokens` 盲区与未定义变量、发布徽记动画冒泡截断与闪回、`prefers-reduced-motion` 缺 blur 降级、390px 移动端 `clarify-box` 沉底与暗栏露白条、`.publish-live .muted` 1.52:1 对比度灾难）及 15 项 P1/P2 体验与无障碍缺口。
4. **Stage 3 macOS 实机验证额外暴露 4 项真机根因**：
   - ExFAT 卷上 PostgreSQL `initdb` 撞 AppleDouble `._*` `file_copy` 崩溃（`scripts/start-local.mjs`）；
   - 移动端 390px `display: contents` 下 `button.btn-text { background: none }` 覆盖 `.ws-rail > *` 背景致 `← 全部应用` 对比度塌陷；
   - `TimelinePane` `smooth` 滚动中间帧触发 `onScroll` 竞态导致 `M15` 误判用户上滚；
   - 首页加载与 `R04` 详细记录刷新竞态及 `render_check` RC2/RC4 移动端首屏可见性。

---

## 二、理解问题（主要矛盾判定与 OP-19 关键决策记录）

### 本质一句话与主要矛盾（F1）
本仓工程底座已远超普通 6–8 小时原型；决定笔试评审成败的主要矛盾已从「能否跑通」转为 **「高工程内核与最后一公里交付面（真机跨平台可用性 + 零 HARD 门禁 + 飞书五维与 `atoms.dev` 高感知体验闭环 + 零矛盾文档）之间的落差」**。

### OP-19 关键决策记录（主导维度 / 分界线 / 否决项 / 放弃面）

| 决策项 | 主导维度 | 分界线（做了什么 vs 不做什么） | 否决项（不可违背红线） | 明确放弃面 |
|---|---|---|---|---|
| **1. 范围内体验升维（E-04/09/10/13/14）** | 飞书「用户体验 + 工程思维 + 创新性」高杠杆加分 | 做零越界、直击 `atoms.dev` 真实体感的 5 项：引擎/演示标识、模板 SAST、计划验收标准+驳回意见、时间线智能跟随+完成小结、发布前 `publishDiff` | 严守 22:24/22:28/03:47 用户裁决：不加登录注册、不做 Race Mode/增长 4 Agent/支付/分享/自定义域名 | 放弃多模型下拉切换假入口（后端未配多档位时不虚构）、放弃 `E-11` 离线评测设施与 `E-12` 重型 checkpoint |
| **2. macOS ExFAT 兼容策略** | 飞书「可交付性」（任何机器 `pnpm start` 一条命令即跑） | 全部文件遍历器免疫 `._*`；`start-local.mjs` 仅在 macOS 检测到 ExFAT/FAT 卷时把 PGDATA 自动迁至本机 APFS，密钥与项目文件留在 `.atoms-local/` | 不要求用户手动搬仓库、不破坏 Windows/Linux 原 `.atoms-local/pg` 行为 | 不在 ExFAT 上硬改 PG 源码或尝试关闭系统 AppleDouble 机制 |
| **3. `codespecs` 0 HARD 治理** | 可维护性与安全门零硬债 | 拆分 `runs.routes.ts`、`fastcode.provider.ts`、`WorkspacePage.tsx`、`humanize.ts` 及测试超长函数，修正测试凭据字面量与 `web.bench.mjs` `eval` 命名 | 保持全部既有 API/契约/快照字节兼容，不借重构改写外部语义 | 保留 50 条低危 SCORED 复杂度提示（不为了凑分过度切碎薄脚本或引入形式主义间接层） |
| **4. 飞书交付与未验项口径** | `anyone` D1 实事求是（严禁粉饰） | 文档全部精确同步至 `e28ceab` 实测数字；为提交人备好一键可粘贴的飞书副本纠偏与三段说明 | 严禁虚报 Docker 实跑或付费真模型本轮重跑；严禁在仓内代替用户执行 `git push` 或修改飞书网页 | 公网部署链接（`E-01`）与飞书网页编辑由提交人最终执行 |

---

## 三、解决问题（量化前/后总账与双面对照）

### 3.1 量化前/后总账（Before `2ef1f72` vs After `e28ceab`）

| 指标维度 | Before（`2ef1f72` 基线） | After（`e28ceab` 独立实测） | 跃升 / 变化 |
|---|---:|---:|---|
| **`code_design_lint.py` HARD 数** | 14 HARD（NotMet） | **0 HARD**（Met，exit 0，100 files） | **-14 HARD（清零）** |
| **`codespecs.py audit` 综合评定** | NotMet（`avg_score=48.8`） | **Met**（`avg_score=77.6`） | **+28.8 分（NotMet → Met）** |
| **`codespecs` `security_reliability`** | 0 / 100（7 HARD） | **100 / 100**（0 HARD） | **+100 分** |
| **`codespecs` `ui_craft`** | 50 / 100（2 HARD） | **94 / 100**（0 HARD） | **+44 分** |
| **`slop_scan.py` 告警** | 4 WARN（且混入 `._*`） | **0 FAIL / 0 WARN**（19 files） | **清零** |
| **`validate_design.py --strict-contrast`** | `apps/web` PASS / `template` **FAIL** | **双 PASS**（11/11 + 8/8 全部 ≥4.5:1） | **模板设计系统入机器门** |
| **8 维视觉审评（桌面 + 390px 移动）** | `.publish-live .muted` 1.52:1 / 移动暗栏塌陷 | **全 8 维 ≥ 8.5**（Focus 9 / Direction 9 / Color 9 / 其余 8.5） | **全面达标** |
| **`ui-fullchain2` 真实 Chrome 验收** | 88 / 88 | **100 / 100**（主面 98 + 双仿真各 1） | **+12 自动化检查点** |
| **`pnpm test:all` 单次全量回归** | 25 门/套件，711 项（Win11） | **26 门/套件，759 项**（macOS，exit 0） | **+1 新套件，+48 项检查** |
| **`pnpm start` macOS ExFAT 启动与持久化** | `initdb` `file_copy` 崩溃 | **自动迁库 APFS + 跨重启持久化 PASS** | **零配置跨平台闭环** |
| **仓内文档矛盾与断表** | 14 处数字/表文/排版矛盾 | **0 处残留（全部同步 `e28ceab`）** | **清零** |

### 3.1b Wave 2 结构升维三代记分牌（`2ef1f72` → `e28ceab` → `1470461`）

| 关键维度 | 基线 `2ef1f72` | Wave 1 `e28ceab` | **Wave 2 终态 `1470461`（独立只读复核）** |
|---|---:|---:|---|
| **`codespecs.py audit`（Villa 5D）** | Grade D（min-dim=0，14H/38S） | Grade D（min-dim=0，0H/50S） | **Grade S+（100/100，5/5 维全满，0 HARD / 0 SCORED，104 files）** |
| **`pnpm test:all` 全量回归** | 25 门/套件，711 项 | 26 门/套件，759 项 | **27 门/套件，823 项 PASS（exit 0，7m16s）** |
| **`ui-fullchain2` 真实 Chrome** | 88 / 88 | 100 / 100 | **104 / 104**（新增 `A12`/`R17`/`M04c`/`V05`） |
| **混沌/并发/SIGKILL/变异防线** | 未覆盖（原 VERDICT §4 待探） | 未覆盖 | **`extreme.chaos` 48 / 48 PASS**（含 12/12 变异全检出） |
| **架构与生成应用覆盖** | `arch.fitness` 11 / `page.render` 10 | `arch.fitness` 11 / `page.render` 16 | **`arch.fitness` 12**（含 `.codespecs.json` 传递分层）/ **`page.render` 22**（16 领域 + CSV + KPI/搜索/CSV 工作台） |
| **`uispecs` 5 工具门 + 8 维视觉** | 4 WARN / `template` FAIL | 0 FAIL / 0 WARN，全 ≥ 8.5 | **全 5 工具 PASS（`render_check` 0 FAIL / 0 WARN），全 8 维 ≥ 9.1/10**（Focus 9.4 / Hierarchy 9.3 / Rhythm 9.1 / Direction 9.5 / Color 9.4 / Craft 9.4 / States 9.3 / Mobile 9.2） |

> 诚实边界（UNOBSERVED）：Docker daemon 本机缺失（仅静态核对）；付费 `e2e.fastcode` 本轮未重跑（上次基线 2/2 PASS）。Wave 2 新增 3 条实战教训（**H7–H9**：RC14 半透明托盘解耦、前端多产物 `.at(-1)` 投影、E2E `waitPublishLive` DOM 挂载防 SSE 竞态）已同步蒸馏至 `docs/LESSONS-GUARD.md`。

### 3.2 飞书 5 维评估逐维对账

| 飞书评估维度（原文） | 本轮核心补强 | 终态实测锚点 |
|---|---|---|
| **完成度**（功能完整性、稳定性与基本工程质量） | 修复 13 项 P1 后端运行/安全/管线根因 + 新增 `wave2.regressions` 20 项 + 清零 `codespecs` 14 HARD | `pnpm test:all` 26 门/套件 **759/759 PASS**（`testall-macos-20261215.log`）；`code_design_lint` **0 HARD** |
| **工程思维**（任务拆解、技术选型、复杂度控制与取舍能力） | 拆分巨型路由/Provider/页面组件；强化 fail-closed 扫描账本与模板 SAST 门；补全 `SUBMISSION.md` 飞书三段结构化取舍说明 | `architecture_layering=100`、`security_reliability=100`、`arch.fitness` 11/11、`state-machine.md` 断表修复 |
| **用户体验**（交互是否清晰、流程是否顺畅、是否“可用”） | 修复 5 项 UI P0 + 落地计划验收标准/驳回意见/时间线智能跟随/完成小结/发布前 diff/团队实时协作态/引擎标识 + 生成应用去 `alert()` 与 200 行提示 | `ui-fullchain2` **100/100**、`slop_scan` **0 WARN**、`render_check` **0 FAIL**、8 维视觉全 **≥ 8.5** |
| **创新性**（是否有亮点设计、独特视角或可扩展潜力） | 固化独立三态 QA、确定性 codegen + LLM 解耦、五类四级安全门 + fail-closed 销账账本 + 模板 SAST、同源 CSP 反代 + 常驻池、ExFAT 自动迁库 | `docs/HIGHLIGHTS.md` 8 大亮点 + 同类产品（Atoms/Lovable/Bolt/v0/Replit）结构对照表 |
| **可交付性**（文档清晰度、可运行程度、整体完成质量） | 修复 macOS ExFAT `pnpm start` 崩溃并双验跨重启持久化；清零 14 处仓内文档矛盾；输出即复制即用的飞书副本更新稿 | `EXFAT_START_LOCAL_PERSISTENCE_PASS: true`；`git status` 零 `._*` 残留；全仓文档口径统一 |

### 3.3 对标 `atoms.dev` 核心面收敛表

| 产品面 | `atoms.dev` 参考标准 | Atoms-Demo 终态（`e28ceab`） | 定性 |
|---|---|---|---|
| 多智能体协作可见性 | 具名团队分工 + `@mention` + 进度视图 | 5 角色具名 + `@` 选主导 + 芯片实时 `working/done/idle` + 流式字数 + 完成小结 | 核心闭环对齐（增长 4 位按范围令不做） |
| 计划澄清与确认 | Plan/Build 模式 + 澄清 + 签字批准 | 短需求澄清 + 双摘要同屏一次确认（含功能与人话验收标准、附意见分项驳回）+ 自动确认开关 + 破坏性迁移门 | 核心对齐且在破坏性迁移与分项驳回面更严谨 |
| 预览与版本回滚 | 托管预览 + 设备切换 + 历史回滚 + 导出 | 同源 `/p/` CSP sandbox + 三档设备框 + 新窗口打开 + 单代码面回滚 + 任意版 zip 导出 + 发布前 `publishDiff` | 核心对齐（以 `publishDiff` 弥补子进程不并发跑旧版预览） |
| 发布与安全扫描 | Security scan + `Resolve All` / `Publish Anyway` | 五类四级扫描 + 仅 `critical` 阻断 + 必选理由放行 + `scan_finding_ledger` 自动销账 + 误报 baseline + 模板 SAST + fail-closed 保护 | **核心亮点与超越项** |
| 账号与模型入口 | 账号登录 + 模型选择器 | 免注册静默访客（100% 契合飞书「无需注册功能」）+ 按角色配置模型 + 工作区透明展示演示模式/真实引擎名 + 首页用量/限额 | 符合范围与原题约束，消除悬置项 |

---

## 四、总结智慧提升（`anyone` Step 4 蒸馏与收口）

本轮验证中暴露并经实机闭环的 6 条高复用工程教训已正式入账 `docs/LESSONS-GUARD.md`（**H1–H6**）：
1. **H1**：macOS ExFAT AppleDouble（`._*`）污染全仓遍历器且与 PG `initdb` `file_copy` 冲突 → 遍历统一过滤 + 探测卷自动迁库 APFS + `COPYFILE_DISABLE=1` / `dot_clean`。
2. **H2**：macOS `/var` → `/private/var` 软链导致路径等价判断误判 → 目录比较前双边 `realpath` 规范化。
3. **H3**：pnpm v10 `onlyBuiltDependencies` 拦截 `@embedded-postgres/*` postinstall（`hydrate-symlinks.js`）→ 根 `package.json` 显式放行全平台包。
4. **H4**：CSS `display: contents` 展平容器内 `button.btn-text { background: none }` 压过容器背景导致移动端对比度塌陷 → 显式高权重锁定暗面按钮背景。
5. **H5**：自动跟随 `smooth` 滚动中间帧触发 `onScroll` 竞态误判用户上滚 → 改为同步滚底 + `jumpingRef` 保护 + 上移增量判定。
6. **H6**：安全扫描存在 `incomplete` 覆盖缺口时不可自动销账 `open` 历史发现 → 强制守卫 `incomplete.length === 0` 维持 fail-closed。

**诚实边界（UNOBSERVED）**：Docker daemon 未在本机安装（仅静态校验）；付费真模型套件 `pnpm test:fastcode` 本轮未重跑；`e28ceab` 尚未在原生 Windows/Linux 复跑；公网在线可测试链接（`E-01`）待提交人部署后回填。

---

## 五、飞书文档副本更新建议（可直接复制粘贴）

> 以下清单针对飞书副本 `【请创建副本后使用】ROOT 全栈岗位笔试——朱遇平副本` 当前内容给出逐项纠偏与定稿文案：

### 5.1 必改纠偏 4 项（第 2 节与第 4 节）
1. **修正第 4 节 GitHub 代码链接（P0）**：
   - 原填：`https://github.com/zsuperdemo/atoms`
   - 改为：**`https://github.com/zsuperdemo/atoms-demos`**（与本仓 `origin` 一致，并确认仓库为 Public）。
2. **补填第 4 节「已部署的可测试链接」（P0）**：
   - 将仓库根 `Dockerfile` / `docker-compose.yml` 部署至公网主机后，填入可公网直开且无需注册的 HTTPS 链接（推荐配置 `LLM_PROVIDER=fastcode` 与真实模型 Key，避免评审自由输入仅命中演示模板）。
3. **删除第 2 节草稿中与事实冲突的「没有做 app 发布」（P0）**：
   - 仓库不仅完整实现了「应用发布 + 同源恒定访问路径」，还深度实现了「发布前版本差异对比 + 五类四级安全扫描门 + 必选理由放行治理账本 + 待复扫自动销账」，绝不能在自述中误写为未做。
4. **补填第 4 节「你的笔试文档」（P1）**：
   - 可直接贴 `https://github.com/zsuperdemo/atoms-demos/blob/main/docs/SUBMISSION.md`，并将下方 5.2 三段定稿粘贴到飞书第 2 节对应位置。

### 5.2 第 2 节三段说明定稿（直接复制粘贴）

#### 实现思路与关键取舍
> Atoms 的本质不是单一代码生成输入框，而是把研发团队的组织结构本体化为「具名 AI 员工 + 结构化契约流水线 + 可运行验证与发布治理闭环」。本项目按 DDD 单向分层（`routes → services → repos/ports` + `.codespecs.json` 传递分层门禁）与状态机先立最小可运行内核，再围绕真实工程痛点逐层加固至 **Villa 5D Grade S+ 100/100（0 HARD / 0 SCORED）**，关键取舍有四点：
> 1. **确定性 codegen 与 LLM 表达层解耦**：数据库 schema、增量 DDL、运行时骨架和元数据由纯函数确定性生成（同 Spec 两次字节一致），内置 5 套基准 + 16 领域 + CSV 表头语义合成与实时 KPI/搜索/CSV 生成应用工作台，LLM 聚焦需求/PRD、架构 Spec 与页面交互，把持久化与迭代兼容性从概率问题变成确定性工程问题。
> 2. **独立三态 QA（pass / fail / abstain）+ 有界自动修复 + 混沌防线**：引入独立检查员执行 `smoke / contract / ui` 三探针，`abstain` 单列传播不压成 `fail`，`fail` 时携带具体失败证据触发至多 1 轮自动修复；辅以 `extreme.chaos` 48 项实测验证并发竞态、并发 AppData CRUD、沙箱 `SIGKILL` 单飞恢复、长尾模糊/SSE 背压与 12/12 程序化变异检出。
> 3. **同源反代 `/p/<id>-<hmac>/` + CSP sandbox + 常驻空白沙箱池**：地址不随端口、版本或平台重启漂移；浏览器侧用不透明源阻断生成页访问平台会话/接口；预热空白沙箱池将构建启动压至 16–64ms 并验证零串扰。
> 4. **严守范围护栏**：严格落实「无需注册功能」，打开即用静默访客会话；主动不做增长 4 Agent、Race Mode、支付、自定义域名与公开分享，把算力与工程精力聚焦在主链可靠性、安全发布门、光学触感与 $C^1$ Hermite 动力学体验，以及 104 点真实浏览器验收。

#### 当前完成程度（哪些做了，哪些没做）
> **已完成（经 macOS 实机单次全量回归验证：27 个门/套件 823 项全绿，`ui-fullchain2` 真实 Chrome 104/104 通过，`extreme.chaos` 48/48 通过，`codespecs` Villa 5D Grade S+ 100/100 [0 HARD / 0 SCORED]，`uispecs` 五工具门全绿且 8 维视觉审评全部 ≥ 9.1/10）**：
> - **核心全链**：免注册静默访客 → 需求路由与短需求澄清 → PRD/Spec 双摘要同屏一次确认（含功能清单、人话验收标准、附意见分项驳回与一键「按修改意见重拟」、超时自动释放项目名额）→ 16 领域 + CSV 语义合成 + 确定性 codegen + Alex 页面生成 → 子进程沙箱与常驻池 → QA 三态探针与自动修复 → git 成版 → 工作区三栏光学触感流式实时协作（Tray-in-Card 输入托盘、$C^1$ Hermite 动力学、SSE 断线续传、团队芯片实时状态、时间线智能跟随、完成态耗时与步数小结）。
> - **真实交互与持久化**：生成应用内置实时 KPI 统计带、搜索/布尔筛选工具栏、行内勾选、一键 CSV 导出与完整 CRUD（内联成功/错误提示、防连点、>200 行分页与截断提示），数据写入项目专属 PostgreSQL schema，页面刷新、沙箱重启、平台重启后数据完整保留（含自定义 6 字段 CRM 线索系统在 macOS ExFAT 卷自动迁库 APFS 后的跨重启持久化实测）。
> - **六项延展与治理能力**：① 对话增量迭代 + 破坏性迁移确认门；② 单代码面版本回滚（数据不动、对话流落锚点）；③ **任意版本只读源码检视器（`app.json`/`db/schema.sql`/`web/index.html` 等一键切换与复制）** 与任意版本 zip 代码导出；④ 发布前相对线上版本的结构化差异对比（`publishDiff`）；⑤ **应用发布 + 五类四级安全扫描门**（数据访问越界/自有凭据/编码变体/高熵串/常见令牌，仅 `critical` 阻断，支持 `Resolve All` 复扫与必选理由 `Publish Anyway`、`scan_finding_ledger` 待复扫自动销账、误报 baseline 与模板层 SAST）；⑥ `@Mike/@Emma/@Bob/@Alex` 指定本轮主导与按角色分模型配置；另支持 `pnpm start` 一条命令零配置启动（内置 PG，Windows 11 与 macOS ExFAT 均实测通过）。
>
> **未做项与诚实边界**：
> - **明确按范围裁剪不做**：登录注册（符合题目「无需注册功能」）、公开分享链路、自定义域名/DNS、Race Mode、增长类 4 Agent（Iris/Sarah/Adrian/David）、支付接入、数据分析/广告归因面板、离线压测评测平台。
> - **形态与环境边界**：沙箱当前为本机子进程 + 浏览器侧 CSP sandbox 不透明源隔离，未做每应用独立容器沙箱；本机无 Docker daemon，单镜像 `Dockerfile` 仅做静态核对（同一单端口形态已由 `pnpm start` 实测）；默认 `LLM_PROVIDER=fake` 方便零费复现（支持 5 基准 + 16 领域 + CSV 表头确定性语义合成），真实大模型能力经自建 FastCode 中转接入（付费套件 `e2e.fastcode` 本轮未重跑，此前基线 2 例全绿）。

#### 如果继续投入时间，你会如何扩展，以及优先级判断
> 1. **P0（公网生产化与真模型常驻验证）**：完成 HTTPS 单镜像云端部署并默认接入真实模型网关，实跑 Docker 构建与真模型回归，让自由需求输入具备完整生产体验。
> 2. **P1（多租户容器隔离与安全契约演进）**：基于既有 `SandboxDriver` 端口接口与 `/p/` 反代契约将子进程沙箱平滑升级为容器/微虚拟机隔离，并为应用自签令牌补齐带前缀的版本化轮换契约。
> 3. **P2（多实体建模与专用编码 Harness）**：把代码生成从单实体 CRUD 升级为多表关系与多页应用；将 `buildStage` 演进为带工具调用、阶段级 checkpoint 断点恢复与自动修复闭环的专用编码 Harness。
> 4. **P3（增长与自演化闭环）**：在构建主链足够稳定后再引入用户认证、公开分享/Remix、运行期指标与事件驱动的自演化反馈闭环。
