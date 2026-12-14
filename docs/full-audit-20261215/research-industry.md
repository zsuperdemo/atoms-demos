# 业界与前沿对照调研 — Atoms-Demo 全链路梳理 · 分片 R

日期：2026-12-15。性质：只读调研，未改任何代码。
范围：同类产品形态、多智能体构建系统方案与论文、生成应用质量门与安全扫描、前端体验前沿，共四面。
方法：四片并行调研后由父级做跨片对账（消解重复、标注互证与冲突）再归约成文。
证据等级：VERIFIED = 一手原文实读；CLAIMED = 仅摘要或二手转述，未打开原文或数字为自报未复现。
初判口径：借鉴 = 可直接进梳理候选池；适配 = 借思想、按我方形态改造后才可用；不借 = 与我方形态/用户令冲突或收益未过线，写明理由。

## 计数总表

| 片 | 条目 | VERIFIED | CLAIMED |
|---|---|---|---|
| 一、同类产品形态（Atoms/Lovable/Bolt/v0/Replit） | 25 | 19 | 6 |
| 二、多智能体方案与论文 | 20 | 6 | 14 |
| 三、质量门与安全扫描 | 19 | 15 | 4 |
| 四、前端体验前沿 | 19 | 10 | 9 |
| 合计 | 83 | 50 | 33 |

注：第二片部分一手源经镜像/摘要通道取得，数字多为论文或厂商自报，已逐条注明；不因来源权威而升格。

## 跨片综合结论（Reduce 对账）

### A. 收敛面 — 我方与业界同向，有一手互证，不需改动

1. **固定流水线 + 结构化产物传递**：Anthropic《Building Effective Agents》五模式中，我方形态正是 prompt chaining + routing，原文主张复杂性只在实测有收益时增加（二-01，VERIFIED）；MetaGPT 的 SOP + 结构化产物传递与其自报对比中胜过 ChatDev 自由聊天链（二-07/08）。我方以确定性模板 codegen 替代 LLM 逐行写代码，消除了 MetaGPT 自承的写码幻觉与调试面，是相对同类方案的结构性优势。
2. **回滚只动代码面**：Lovable、Bolt、Replit 三家官方明文一致（默认只恢复代码、数据不随回滚，Replit 生产库永不经回滚），与我方契约完全同向（一-2-3 / 3-3 / 5-3）。
3. **发布安全门形态**：Atoms 原型即 Publish 面板安全扫描 + Resolve All 复扫 / Publish Anyway 留痕，与我方逐字同构（一-1-5，VERIFIED）；Lovable、Replit 是同门的加强版（一-2-5 / 5-5、三-18 / 19）。我方默认 409 阻断严于两家的「阻断开关默认关」，决策入账亦已具备；差距只在扫描面宽（见 B1）。
4. **计划确认已成标配**：Lovable / Replit / Bolt 均有 Plan mode 类形态，Atoms 以多点 sign-off 实现（一-1-2 / 2-2 / 3-2 / 5-2）；我方分项驳回粒度居中偏细。
5. **QA 独立判定有评估学支撑**：行业另一路线是 Replit 式单 Agent 自测环（一-5-1），但 Berkeley RDI 实证评估器与被测体不隔离时 8 个主流基准可被刷至近满分（二-11），SWE-bench Verified 官方亦承认原集 61.1% 样本测试可能误拒正确解（二-09，VERIFIED）——独立判定 + 探针不可被生成侧篡改是我方应守的面。
6. **续传形态**：我方 ?after= 事件级游标续传粒度细于 Vercel AI SDK 的整流级重放，且无其官方明示的「续传与 abort 不兼容」代价（四-1.1，VERIFIED）；?after= 即 Last-Event-ID 在 fetch 式消费下的等价承载（四-1.4，WHATWG 原文）。
7. **等待与动效尺度**：40–45 秒生成在 NN/g 口径下须用 percent-done 或步数型指示，我方阶段刻度属合法步数型替代（四-3.1，VERIFIED）；预览框骨架不承担进度表达，合骨架屏红线（四-3.3）；发布成功单点庆祝合 Apple 配额口径（四-3.4）。

### B. 差距面 — 候选清单（初判汇总，逐条出处见正文）

| # | 候选 | 初判 | 出处 |
|---|---|---|---|
| B1 | 发布门扩面：数据访问规则检查（我方对应物 = PG schema 授权与 HMAC 令牌作用域静态核对） | 借鉴 | 三-18、一-2-5/5-5 |
| B2 | finding 分级：仅 critical 阻断，warning/info 留痕不阻断 | 借鉴 | 三-18、一-2-5 |
| B3 | 密钥扫描补面：平台自有密钥值匹配 + base64/URI 编码变体扫描 | 借鉴 | 三-4 |
| B4 | 密钥扫描补面：熵阈值、指纹级忽略、baseline 只报新增 | 借鉴 | 三-1 |
| B5 | 平台自签令牌加类型前缀，提升正则精确率、降误报 | 适配 | 三-5 |
| B6 | Publish Anyway 治理：理由枚举化（测试/误报/稍后修复），仅 fix-later 保留 open 待复扫销账 | 借鉴 | 三-3 |
| B7 | 放行有效期：Publish Anyway 绑定产物版本或设有效期，版本变更自动失效 | 适配 | 三-13 |
| B8 | 发布后复扫：模板或扫描规则更新后对已发布应用批量复扫记账 | 借鉴 | 三-19 |
| B9 | 模板层安全门：SAST 式检查前移到模板变更时（硬编码密钥/SQL 拼接/eval/未转义输出），不对每应用重复跑 | 适配 | 三-6 |
| B10 | 预览隔离待核：预览嵌入须独立 origin 或 iframe sandbox（不得同时 allow-scripts + allow-same-origin） | 借鉴（先核现状） | 三-14 |
| B11 | 版本契约补明：已接受的数据结构变更不随代码回滚撤销 | 适配 | 一-2-3 |
| B12 | 计划面：分段批注只改该节（与分项驳回衔接）；批准后计划归档留痕 | 借鉴 | 一-2-2 |
| B13 | 计划面：Spec 摘要补 Verification（如何验收）要素 | 借鉴 | 一-5-2 |
| B14 | 评测口径：以 pass^k 一致性 + cost per success 为对外口径；现行单次 QA + 一轮 repair 如实标注为带验证器的 pass@2 | 借鉴 | 二-12/13 |
| B15 | 评测面：QA 探针评估器隔离自查（生成侧读不到期望值、探针执行不可被生成产物篡改） | 借鉴 | 二-11/10 |
| B16 | 黄金任务集方法：FAIL_TO_PASS / PASS_TO_PASS 分工 + 人工筛查欠规范样例 | 借鉴 | 二-09 |
| B17 | 恢复语义：阶段级 checkpoint + 已完成阶段不重跑（pending-writes 语义） | 借鉴 | 二-15 |
| B18 | 确认门纪律成文：门前工作须可幂等重跑、恢复值做类型校验 | 适配 | 二-16 |
| B19 | 缓存防线：系统提示词可缓存前缀做字节稳定性回归检查（哈希入日志），防 71–80% 命中率静默塌陷 | 适配 | 二-19 |
| B20 | 完成面小结：补一行事实小结（总耗时 + 完成步数），生成前给粗粒度总时长预期 | 借鉴 | 四-3.1/3.2 |
| B21 | 时间线跟随纪律：用户上滚时暂停自动跟随 + 回到最新入口 | 借鉴 | 四-1.7 |
| B22 | SSE 协议面成文：终态以 204/终态事件关流、客户端退避上限、续传中停止语义写死 | 适配 | 四-1.1/1.5 |
| B23 | reduced-motion 验收清单扩为三项：CSS（C39）+ JS（SCR40）双面 + blur 计入 motion | 适配 | 四-4.1 |
| B24 | 发布前呈现与上一发布版本的 diff | 适配 | 一-4-4 |

### C. 不借面（已裁决，防后续重复提议）

- Race Mode 与增长类智能体：用户 22:28 令砍除（一-1-1 仅借 Mike 的全队状态一览+决策日志呈现）。
- 动态多智能体编排（orchestrator-workers 动态拆分、模型驱动 handoffs）：多智能体约 15× token（Anthropic 自报，二-18），我方任务可预先分解，无实测收益不引入（二-01/02/03）。
- 单 Agent 自测包办判定：与独立 QA 契约冲突（一-5-1 仅借「生成后真实浏览器自测」作 QA 前置自检的候选）。
- 扫描自动改码（Bolt 审计即修复）：与我方显式确认文化冲突，Resolve All 显式触发更稳（一-3-5）。
- microVM / E2B 类隔离：针对任意代码执行场景，我方为模板 CRUD、威胁等级更低；升级触发条件已登记（三-15/16/17）。与 extreme/REDESIGN 的 B8 后置口径一致。
- View Transitions：跨文档 Firefox 未转正、reduced-motion 须手动关断，收益未过线，登记观察项（四-4.2）。
- 开放式生成式 UI（tool parts 部件生成）：我方产物形态固定，无消费点（四-1.2/1.3）。
- PR/CI 嵌入发布流：我方无代码托管现状，不借（一-4-4）。

### D. 与既有文档的衔接（不重复展开）

| 既有文档 | 本调研衔接点 |
|---|---|
| extreme/REDESIGN（B1–B9 蓝图） | B8 microVM ↔ 三-15/17（本调研给不借初判与触发条件，与蓝图后置口径一致）；B5 按段选模型 ↔ 二-20（路由粒度以角色为界、动态降级仅澄清段候选）；B4 流式 ↔ 四-1（已落地，本轮补协议面成文候选 B22） |
| extreme/IMPLEMENTATION（B5 缓存实测 71–80%） | 二-19 给出防塌陷的字节稳定性回归检查候选（B19） |
| ui-motion/DISTILL（14 库动效蒸馏） | 四-第 4 节仅两条口径更新（B23 与 View Transitions 观察项），弹簧/stagger/数值补间/物体恒存不重复 |
| 原型对齐附录 2.5（发布安全扫描门） | 一-1-5 以 Atoms 官方帮助原文互证，形态同构结论升级为 VERIFIED |
| 定案稿（QA 独立判定为本方案自设） | 一-五产品样本中无一家做独立 QA，显性度最高属实；二-11 为独立判定提供评估学支撑 |

### E. 未查得 / UNOBSERVED

- Atoms 的 Git 分支语义、驳回后路径官方细则未查得（一片尾段清单）。
- v0 的 2025 年计划确认一手源未查得，仅二手（一-4-2，CLAIMED）。
- Bolt 与 v0 的官方进度呈现文档本轮未取得可实读一手页，未立条（四片未覆盖声明）。
- OWASP LLM05 条目仅读搜索摘要（三-9，CLAIMED）；Pearce et al. 40% 数字为二手转述且属高压场景上限（三-7，CLAIMED）。

---


## 第一节 同类产品近一年形态变化

调研日期：2026-12-15。对象：Atoms、Lovable、Bolt、v0、Replit Agent。维度：①多智能体编排 ②计划确认 ③版本管理 ④预览与发布 ⑤安全扫描。
证据等级：VERIFIED = 官方一手源原文已实读（browser.open 全文）；CLAIMED = 仅官方搜索摘要/二手转述，未全文实读。
说明：各家官方文档现行版本多已迭代至 2026 年形态，条目中凡属 2025 年里程碑（发布日期可考）单独标注；现行文档形态标注「现行文档」。

---

## 一、Atoms（atoms.dev）

| # | 产品+维度 | 发现要点 | 来源链接 | 定性 | 与我方现状对照 | 初判+理由 | 证据等级 |
|---|---|---|---|---|---|---|---|
| 1-1 | Atoms / 多智能体编排 | 8 名具名专员固定流水线：Mike（Team Leader）把一个 prompt 拆成有序计划（research→scope→design→build→ship→grow），按任务把工作分给 Iris（调研）/Emma（PM，出 PRD）/Bob（架构）/Alex（工程师）/Sarah（SEO）/Adrian（广告）/David（数据）；各 Agent 读上游产物（Iris 调研进 Emma 的 PRD、Sarah 关键词进 Alex 代码）；Mike 提供全队 done/in-progress/blocked 一览与决策日志。另有 Race Mode（Max 档）：同一任务并行跑最多 4 支独立「团队」（不同模型配置走完整工作流），自动按构建/运行/启发式信号打分排名，用户点选一个方案落为主线，其余清除并留摘要落账（官方博客自报内部基准 pass rate 0.30→0.85，属厂商自测数字） | https://atoms.dev/ai-agents/team-leader-agent ；https://atoms.dev/blog/introduce-race-mode | 一手 | 与我方 4 端口（Mike/Emma/Bob/Alex）+QA 同构，但我方无调研/增长类 Agent（用户令砍除面），且无并行竞速 | 借鉴：Mike 的「全队状态一览+决策日志」呈现；不借：Race Mode 与增长 Agent（用户已令砍除） | VERIFIED |
| 1-2 | Atoms / 计划确认 | 无独立 plan mode 文档；确认点内嵌于 Mike 编排：Mike 在每个「有意义的决策点」暂停，用户须对 direction、scope、stack、launch 四类事项逐项 sign-off 后团队才继续，执行不得超出已批准范围。确认粒度 = 按决策事项，非单一文档整体确认；驳回后路径（改计划再呈）未查得官方细则 | https://atoms.dev/ai-agents/team-leader-agent | 一手 | 我方为 PRD/Spec 双摘要同屏一次确认+可分项驳回，比 Atoms 的分散决策点更收敛 | 适配：四类决策点清单（方向/范围/技术栈/上线）可作我方确认面检查项；不借其分散确认形态，理由：我方单面确认更适合非技术用户 | VERIFIED |
| 1-3 | Atoms / 版本管理 | History 面板 Versions 列表（标题+时间区分），可 Load preview 检查旧版，Restore/Restore to this version 经确认后使旧版成为当前版；恢复前官方明确提醒：若出现数据库同步选项，须先向数据负责人确认是否会改动该版本之后录入的记录（如 bookings）——即数据是否随恢复同步是显式选项、语义不默认。另有 Remix 把旧版分叉为独立项目试验。Git 分支：官方帮助未查得（仅代码导出/GitHub 同步，见二手源，本表不采） | https://help.atoms.dev/ko/articles/12129634-view-and-restore-previous-versions | 一手 | 我方回滚只动代码面、数据面不动且写死契约；Atoms 把数据同步做成恢复时的人工确认选项，语义更含混 | 不借：其「恢复时再问数据同步」形态，理由：我方代码/数据分离的固定语义更可预期；借鉴：恢复前「先 Load preview 核对目标版本」一步 | VERIFIED |
| 1-4 | Atoms / 预览与发布 | 发布前官方清单：在 Preview/App Viewer 以访客身份跑通主流程、查桌面+移动布局、确认示例数据/密码/API key 不可见；Publish 面板给 `[name].pub.atoms.world` 地址，后续改动留在编辑器、点 Update 才刷新线上；发布后须再开线上 URL 复测主流程；Cloud 应用有 Live/Paused/Unpublished 三态 | https://help.atoms.dev/en/articles/12129577-publish-your-project | 一手 | 与我方「预览 iframe+设备切换、发布面=版本 preview_url」基本同构；我方无暂停/下线态（不在本期范围） | 借鉴：发布前清单中「确认密钥/示例数据不可见」一条与发布后线上复测一步，成本低；不借：自定义域名（用户已令砍除） | VERIFIED |
| 1-5 | Atoms / 安全扫描 | Publish 面板底部内置 Security scan：扫描进行中须等待，结果为 Security checked 或列出 findings；发现问题点 **Resolve All** 并复扫；仍可 **Publish Anyway**（官方要求理解并接受剩余风险、记录理由、关键风险不得绕过）；扫描未完成时点发布同样给 Cancel 等待 / Publish Anyway 两路。FAQ 明示扫描覆盖暴露的 secrets、认证、权限、用户数据、不安全外部访问 | https://help.atoms.dev/en/articles/12129577-publish-your-project | 一手 | 与我方发布前安全扫描门几乎逐字同构（密钥扫描 + Resolve All 复扫 / Publish Anyway 留痕）——我方形态即源于此原型；差异：Atoms 扫描面更宽（认证/权限/RLS 类），我方现为密钥正则单面 | 适配：把扫描面从密钥单面扩到认证/权限类检查列为候选，理由：Atoms 官方 FAQ 已把这几类列为同一门的检查项；不借：无 | VERIFIED |

## 二、Lovable

| # | 产品+维度 | 发现要点 | 来源链接 | 定性 | 与我方现状对照 | 初判+理由 | 证据等级 |
|---|---|---|---|---|---|---|---|
| 2-1 | Lovable / 多智能体编排 | 非具名角色团队：单一主 Agent（Build mode）执行，Plan mode 与 Build 过程中可派出 subagents 做项目调研（按量计费）；官方文档未见固定角色分工或并行竞速形态 | https://docs.lovable.dev/features/plan-mode | 一手 | 我方为具名 4 端口+独立 QA，分工显性度高于 Lovable；其 subagent 只做调研辅助 | 不借：无可借的编排形态，理由：其编排弱于我方现状；仅记录其「计划阶段派调研 subagent」可作 Emma 前置调研的参考 | VERIFIED |
| 2-2 | Lovable / 计划确认 | Plan mode：先调查（查文件/日志/上下文、可派 subagent 调研）再写结构化计划（总览、关键决策与假设、组件/数据模型/API、实施步骤、可选图），计划在 Plan view 中可全文编辑、可选中任意片段评论令其只改该节；Approve 后才切 Build mode 实施，另有 Skip 跳过；计划本身有版本历史（undo/redo 浏览、旧版可 Save 恢复为最新），工作稿存 `.lovable/plan.md`，批准后归档为 `.lovable/plan/` 下带日期文件，历史计划可在聊天记录重开对照。Plan mode 永不改代码；每条 Plan 消息 1 credit + subagent 调研费 | https://docs.lovable.dev/features/plan-mode | 一手 | 我方双摘要同屏一次确认+分项驳回，与之同向；Lovable 更进一步：计划可分段批注修订、计划本身有版本与归档 | 借鉴：①计划分段批注（选中片段只改该节）与我方分项驳回天然衔接；②批准后计划归档留痕（带日期文件）可作我方确认落账的形态参考 | VERIFIED |
| 2-3 | Lovable / 版本管理 | 每次变更自动成版（无保存按钮），History 面板分 History/Bookmarks 两页，可快照预览旧版、Revert（先确认、显示目标版本日期）；**Revert 只恢复代码**并同步重部署 edge functions，**不恢复数据库数据**，且已接受 draft 对数据库结构的变更也不被 Revert 撤销；聊天历史保留、后续编辑仍在可重演；另可编辑历史消息走 Revert and resend 从该点分叉重走。数据库另有每日备份可单独恢复 | https://docs.lovable.dev/features/projects/history | 一手（官方文档搜索摘要，未全文实读） | 与我方「回滚只动代码面、数据面不动」语义完全一致，且多一条：结构变更（migration 类）也不随代码回滚——我方契约未明确此点 | 适配：在我方版本契约中补明「数据结构变更不随代码回滚」一句，理由：Lovable 已把该边界写成明文，我方现契约留白易致误解 | CLAIMED |
| 2-4 | Lovable / 预览与发布 | Publish 对话框：给 `your-app.lovable.app` 地址、选受众（Public/组织/工作区/Invite only），部署一份拷贝到线上 URL，线上保持已发布版本、后续改动须 Publish changes 才上线；按钮上有未发布变更圆点提示；发布前对话框同步跑自动安全检查并单行呈现结果（见 2-5）；构建错误时对话框以 Try to fix 替代发布按钮（先修复才能发） | https://docs.lovable.dev/features/publish | 一手 | 我方发布面=版本 preview_url，与其「发布指定版本拷贝」同构；我方无受众分级（分享链接为砍除面，不作缺口） | 借鉴：构建失败时发布按钮被修复入口替代（发布面前置构建校验），理由：防止把坏版本发上线且交互成本低 | VERIFIED |
| 2-5 | Lovable / 安全扫描 | 两层扫描：Quick scan 每次打开 Publish 对话框自动跑（数据库访问规则/RLS 错误、依赖包漏洞、无认证暴露的 MCP server），免费；Deep/advanced scan 在 Security view 手动跑，审代码级问题（访问控制、未认证端点、注入、泄露 secrets、支付与登录缺陷）。默认 findings 不阻断发布；内置后端项目有未决 critical 时弹 Review security findings 对话框，三路：Review / **Publish anyway** / **Try to fix**（一键把全部 critical 交 Agent 修，占用 10 次免费修复额度）。工作区可开 **Block publishing with critical issues** 硬阻断（开启后各发布通道含 API/MCP 一律拦，changelog 明示）；另有 PII 敏感数据扫描（Google Cloud DLP+AI 复核）可独立设发布阻断/审批策略 | https://docs.lovable.dev/features/publish ；https://docs.lovable.dev/changelog | 一手 | 我方为密钥正则单面扫描+两路放行（复扫/留痕），弱于其 Quick/Deep 两层与 critical 分级；其「默认不阻断、可升级为硬阻断」与我方 Publish Anyway 留痕同向 | 借鉴：①扫描分级（critical 才进发布门、warning 只提示）；②「Try to fix 一键修复全部 critical」与我方 Resolve All 同构可互证；适配：硬阻断开关做成工作区级策略而非默认，理由：非技术用户默认硬阻断易卡死发布 | VERIFIED |

## 三、Bolt（bolt.new / StackBlitz）

| # | 产品+维度 | 发现要点 | 来源链接 | 定性 | 与我方现状对照 | 初判+理由 | 证据等级 |
|---|---|---|---|---|---|---|---|
| 3-1 | Bolt / 多智能体编排 | 官方词汇表定义为单一 **Bolt Agent**（负责规划、写码、排障），无角色分工团队；二手源称 2026 年起分 Standard/Max 两个构建 Agent 档位（模型与推理深度差异，非多智能体协作），2025 年内形态未查得官方原文 | https://support.bolt.new/reference/glossary ；https://sailop.com/blog/bolt-new-honest-review-2026 | 一手+二手 | 我方多端口分工显著强于 Bolt 的单 Agent；其档位制只是算力分档 | 不借：单 Agent+分档对我方无增量，理由：我方编排形态已更细 | CLAIMED |
| 3-2 | Bolt / 计划确认 | Plan Mode（2025 年 8 月由 Discussion Mode 改名，二手源）：与 Bolt 讨论而不改代码，可读项目代码与数据库结构（只读）、可联网检索并标注来源；产出可执行计划后以快捷按钮 **Implement this plan** 一键切 Build Mode 实施，另有 Refine this idea 继续改计划。无正式「审批/驳回」语义，确认粒度=整份计划一键实施 | https://support.bolt.new/prompting/plan-mode.md | 一手 | 我方确认面有分项驳回，粒度细于 Bolt 的整份一键实施；Bolt 的计划前只读数据库结构值得注意 | 借鉴：计划阶段允许只读查看数据结构（不改数据）以提高计划准确度，理由：与我方数据面不动原则兼容 | VERIFIED |
| 3-3 | Bolt / 版本管理 | 每处理一条 prompt 自动存一版；Version history 时间线可预览、改名、Bookmark 任意版本，Restore this version 经确认恢复且不耗 token；**恢复只影响项目代码，不改 Bolt/Supabase 数据库，也不回滚已部署的 server functions**（官方排障页明文）；分支走 GitHub 集成（Bolt 内可建/切分支，合并与 PR 只能在 GitHub 做，Bolt 内不支持合并） | https://support.bolt.new/managing-projects/rollback-backup.md ；https://support.bolt.new/troubleshooting/issues | 一手 | 与我方回滚语义一致（只动代码面）；我方版本卡四要素（描述/分支/测试结果/预览链接）比其「自动命名+可改名」信息密度更高 | 借鉴：版本可改名+Bookmark 两个低成本动作，理由：长版本列表里定位已知良好版本更快；不借：GitHub 侧合并流程，超出我方版本面范围 | VERIFIED |
| 3-4 | Bolt / 预览与发布 | 内置托管：Publish 菜单发布到免费 `bolt.host` 地址（约一分钟），付费档可选 public/private 可见性；发布动作本身不耗 token；后续改动点 Update 上线；发布页明示「发布前先查安全问题」（见 3-5） | https://support.bolt.new/bolt-cloud/hosting/publish | 一手（官方帮助搜索摘要，未全文实读） | 与我方发布面同构（托管 URL+显式 Update）；其 public/private 可见性属分享面，我方已砍除不作缺口 | 不借：无新增量，理由：形态与我方现状等价 | CLAIMED |
| 3-5 | Bolt / 安全扫描 | 两类检查：**Project security audit**（付费档）审全项目代码+数据库、自动修复大部分问题、余项以「Needs your action」清单留在聊天里，从 Publish 菜单 Run security audit 发起且审计与修复均不耗 token，每日上限 30 次，完成后菜单变「Security audit up to date」，有新改动可复扫；**Database security check**（全档位）单查数据库规则（如任何人可读的表）。审计检查项含：数据越权访问、公开面信息泄露、登录/会话强度、业务滥用（改价/重复领取）、输入校验、**密钥与密码不得存于代码或发到浏览器**。注意：审计自动改代码/数据库，改坏可用版本历史回退（含撤销安全修复本身） | https://support.bolt.new/building/security | 一手 | 我方扫描只查不改（Resolve All 是显式动作）；Bolt 是「审计即自动修复」，更激进；检查面（六类）比我方密钥单面宽得多 | 适配：六类检查项清单可作我方扫描扩面蓝本；不借「扫描自动改码」，理由：静默改码与我方确认文化冲突，我方 Resolve All 显式触发更稳 | VERIFIED |

## 四、v0（Vercel）

| # | 产品+维度 | 发现要点 | 来源链接 | 定性 | 与我方现状对照 | 初判+理由 | 证据等级 |
|---|---|---|---|---|---|---|---|
| 4-1 | v0 / 多智能体编排 | 单主 Agent 形态：2025-08-11 v0.dev 改名 v0.app 并转 agentic（自主规划、联网检索、读文件、巡检站点、自查自纠，二手源转述官方博客）；现行 changelog 显示存在 **Delegated subagents**（委派子代理，按平台费/credits 单独计价），但无具名角色分工、无固定流水线 | https://v0.app/changelog ；https://theaieconomy.substack.com/p/vercel-v0-agent-expands-beyond-developers | 一手+二手 | 与我方具名端口+固定交接相比，v0 是「单 Agent+按需委派」路线，分工不显性 | 不借：其编排对我方无增量，理由：我方角色契约已定版；仅记录其 subagent 单独计价口径 | VERIFIED |
| 4-2 | v0 / 计划确认 | 未查得 plan mode/计划审批点的官方文档；二手源称现行版有 Ask/Auto/Full 三档自主度（决定 Agent 可自行运行的程度），属「放权分档」而非「计划确认」。2025 年内形态未查得一手源 | https://better-design.com/blog/v0-by-vercel | 二手 | 我方有显式计划确认面，v0 走的是事前放权分档、事中不确认的相反路线 | 不借：理由：与我方「先确认后生成」的用户令相悖；仅作反向参照记录 | CLAIMED |
| 4-3 | v0 / 版本管理 | 版本即消息：每次生成成版，Versions 下拉/聊天滚动可切换并预览任意版本，Restore 把该版恢复并生成新版本；API v2 起版本资源被取消，改以 **Restore Message** 把 chat 文件恢复到某条消息关联状态，chat 为持久工作区、Messages 为溯源历史；GitHub 连接后每 chat 走工作分支、提交并开 PR，Publish 才合并 PR 并触发生产部署（不直推 main，仓库规则检查照常生效） | https://v0.app/docs/api/v2/guides/migrating-from-v1-to-v2 | 一手（官方文档搜索摘要，未全文实读） | 我方版本卡是数据契约实体，v0 则把版本退化为消息锚点；其「恢复即生成新版本」与我方 source=restore 落账同向 | 借鉴：「恢复动作本身成版/落账」我方已有（source=restore），此条互证不新增；不借：以消息代版本的模型，理由：我方版本卡四要素信息量更高 | CLAIMED |
| 4-4 | v0 / 预览与发布 | 现行 changelog：GitHub 项目统一 branch-and-Publish 流——每改动提交到隔离工作分支并给 preview deployment 先行验证，点 Publish 后 v0 创建/复用 PR、合并入基线分支、部署合并结果到生产；分支菜单可看 preview、与基线分支的 diff、CI 检查与仓库规则状态，规则需人工处理时 v0 暂停并直链 PR 不绕过；预览在 VM/Sandbox 内跑（含后端与数据库，二手源） | https://v0.app/changelog | 一手 | 我方发布面=版本 preview_url 单步发布，无 PR/CI 门；v0 把代码评审与 CI 嵌进发布路径 | 适配：发布前呈现「与上一发布版本的 diff」可借，理由：非技术用户也能看出本次发什么；不借：PR/CI 全流程，超出我方无代码托管现状 | VERIFIED |
| 4-5 | v0 / 安全扫描 | **DeepSec**（现行 changelog，付费档）：在聊天里说「Run DeepSec」即对本次 chat 改动的代码（无改动时审项目最高风险代码）做安全审查，查缺失认证检查、注入、SSRF 等，结合全项目上下文复核每条 finding 后才报告，给严重度与修复建议，**只有用户同意才改代码**，按所选模型计 credits。另 2025-12 changelog：React2Shell 漏洞时 v0 自动为 80 万+ 受影响部署打补丁（平台级批量修复） | https://v0.app/changelog | 一手 | 我方扫描是发布门内自动触发+密钥正则；DeepSec 是按需口头触发、代码级语义审查，两者触发方式与深度都不同 | 适配：finding 须经全项目上下文复核再报告（降误报）可借；不借：口头触发形态，理由：发布门自动触发才不漏检 | VERIFIED |

## 五、Replit Agent

| # | 产品+维度 | 发现要点 | 来源链接 | 定性 | 与我方现状对照 | 初判+理由 | 证据等级 |
|---|---|---|---|---|---|---|---|
| 5-1 | Replit / 多智能体编排 | 单 Agent 高自治路线：Agent 3（2025-09-10 官方博客）自称比 V2「10x more autonomous」，可连续工作 200 分钟以上、自建任务清单、自监督进度、周期性用真实浏览器自测应用并自动修复（App Testing）；新能力是「生成其他 Agent 与 Automations」（Slack/Telegram bot、定时自动化）——是产物型 Agent 而非构建期多智能体分工。官方 2025 年回顾另记：9 月上线 Autonomy Level Control（从仅任务清单到全自动规划分档）。并行任务执行为 Agent 4（2026-03）之事，不在近一年 2025 基线内 | https://replit.com/blog/introducing-agent-3-our-most-autonomous-agent-yet ；https://replit.com/blog/2025-replit-in-review | 一手 | 与我方相反：Replit 把 QA 折进单 Agent 自测环（无独立判定者），我方 QA 独立成环；其自测环本身（真实浏览器点按+自动修）值得注意 | 借鉴：生成后以真实浏览器跑主流程自测再交 QA 的前置自检，理由：可减少 QA 环的低级失败；不借：单 Agent 包办判定，理由：与我方独立 QA 契约冲突 | VERIFIED |
| 5-2 | Replit / 计划确认 | Plan Mode（2025-09-03 官方博客上线）：只讨论与列任务、不动代码的专用模式；现行文档已改形态——Plan 开关取消，改为自然语言要求或 `/plan` 快捷触发，Agent 也能主动提议计划；计划内容建议含 Goal/Scope/Constraints/Trade-offs/Verification，用户修订并明确要求「等我批准再实施」后才进 Build。确认粒度=整份任务计划，无分项驳回机制查得 | https://docs.replit.com/features/agent/plan-mode.md ；https://replit.com/blog/category/ai | 一手 | 我方确认粒度（分项驳回）细于 Replit；Replit 计划五要素（含 Verification 一项）比我方双摘要多一项验证口径 | 借鉴：计划五要素中的 Verification（如何验收）进我方 Spec 摘要，理由：确认时即对齐验收标准，成本为零 | VERIFIED |
| 5-3 | Replit / 版本管理 | Checkpoints：Agent 在功能完成/里程碑/稳定态/修大错前自动打点，快照含项目文件、已装包、AI 对话上下文、环境与发布配置、Agent 记忆、**数据库内容与 schema**，每点带 AI 生成描述、时间戳、变更范围与计费信息，且对应一个 Git commit；Rollback 一键恢复文件/上下文/配置，**默认不含数据库**，须在 Additional rollback options 勾选 Database 才连开发数据库一起恢复，**生产数据库永不经此恢复**（另有时间点恢复）；回滚后继续改动会使原未来 checkpoints 成为「alternate branch of history」，且可 roll forward 前滚 | https://docs.replit.com/features/version-control/checkpoints-and-rollbacks.md | 一手 | 回滚默认语义与我方一致（只动代码面、数据需显式勾选、生产面隔离）；差异：其 checkpoint 快照含对话上下文与 Agent 记忆，我方版本卡只记四要素 | 借鉴：①回滚后旧线成「alternate branch」而非删除，与我方 restore 落账同向可互证；②checkpoint 描述由 AI 生成摘要——我方版本卡描述字段可同法生成 | VERIFIED |
| 5-4 | Replit / 预览与发布 | Publishing 工具一处集中：域名、访问控制（public/password/workspace only/invite only）、数据库、监控、安全与部署设置同面管理；部署类型分 Autoscale/Static/Reserved VM/Scheduled 四类；发布流水线含 Security checks 阶段（二手实测转述）；已发布应用不再支持一键回滚到旧版本，须先把项目回滚到旧 checkpoint 再重新发布 | https://docs.replit.com/_llms/en/features/features.txt ；https://docs.replit.com/help/projects-and-files | 一手（官方文档索引/帮助摘要，未全文实读） | 我方发布面只含 preview_url，无访问控制与部署类型（分享面已砍除，不作缺口）；其「发布版回滚=项目回滚+重发布」与我方 restore 后重新走发布面等价 | 不借：四类部署与访问控制超出我方范围；记录其「线上版不可直接回滚」语义与我方一致，作互证 | CLAIMED |
| 5-5 | Replit / 安全扫描 | 三层：①构建中轻检——Agent 改文件时自动查常见不安全模式与 **hardcoded secrets**，结果不单独成报告；②发布前扫描——发布时跑一遍，**Block publishing of critical vulnerabilities** 开关决定 critical 时阻断（开=须解决或 dismiss 才可发，关=照常发布留待复核），企业可强制全开；③Security Center 深度扫描（付费）——Agent 安全扫描（模型分析+静态分析）与 Level 3 黑盒渗透，分级 Critical/High/Medium/Low，findings 可 Send to Agent 修复后复扫；另有免费自动依赖 CVE 扫描与 Auto-Protect（Agent 预备补丁待人批准，默认关） | https://docs.replit.com/features/security/project-security-center.md | 一手 | 我方现为发布前密钥扫描单层；Replit 的「构建中轻检→发布前扫描→深度扫描」三层与「阻断开关可配」是我方最完整的对标样本 | 借鉴：三层分工与「critical 阻断做成开关、默认留痕放行」两点，理由：与我方 Publish Anyway 留痕兼容且给出扩面路径；适配：深度扫描层后置，先补构建中密钥轻检 | VERIFIED |

---

## 汇总观察（供 Reduce 对账）

- 计划确认已成全行业标配：Lovable/Replit/Bolt 均有 Plan mode 类形态，Atoms 以 Mike 多点 sign-off 实现；差异在粒度——Lovable 可分段批注修订最细，Bolt/Replit 为整份确认，我方分项驳回居中偏细。
- 回滚语义全行业收敛：Lovable、Bolt、Replit 三家官方明文一致——默认只恢复代码、数据不随回滚（Replit 可显式勾选开发库、生产库永不经回滚），与我方契约完全同向；Lovable 额外明文「数据结构变更不随代码回滚」，我方契约未覆盖此点。
- 发布前安全门全行业收敛于「自动扫描+分级+可留痕放行/可升级硬阻断」：Atoms 的 Resolve All / Publish Anyway 与我方两路逐字同构（原型即 Atoms）；Lovable、Replit 均提供工作区级硬阻断开关作可选升级。
- 多智能体分工仍只有 Atoms 一家做具名角色团队；其余四家为单 Agent（+按需 subagent/自测环），我方 4 端口+独立 QA 的分工显性度在样本中最高。
- 未查得清单：Atoms 的 Git 分支语义与驳回后路径细则；v0 的 2025 年计划确认一手源；Bolt 的 2025 年 Agent 档位一手源。

## 第二节 多智能体构建系统：业界方案与论文

Scope: orchestration patterns, evaluation, failure recovery, cost control. Date of research: 2026-12-15. Numbers labelled as paper/vendor self-reported vs third-party reproduction where known.

Note on sources: Anthropic official engineering posts were read via a full-text mirror of the official text (learn-anthropic.pages.dev) because search did not return the anthropic.com URL verbatim; content is the official article text. Other official docs (LangChain, OpenAI SWE-bench Verified post, arXiv) were read directly.

---

## 1. Orchestration Patterns

### Entry 01 - Anthropic Building Effective Agents: workflow vs agent distinction and five workflow patterns
- Theme: Orchestration taxonomy - fixed workflows vs dynamic agents
- Key points: Workflows = LLMs and tools orchestrated through predefined code paths; Agents = LLMs dynamically direct their own processes. Five workflow patterns: prompt chaining (fixed subtasks, gate checks), routing (classify then dispatch, also used for model routing to small vs large models), parallelization (sectioning and voting), orchestrator-workers (central LLM dynamically breaks down tasks, subtasks not pre-defined), evaluator-optimizer (generator + evaluator loop, effective only when clear evaluation criteria exist and iterative refinement measurably improves). Advice: simplest solution first, add complexity only when it demonstrably improves outcomes; agentic systems trade latency and cost for performance.
- Source: https://learn-anthropic.pages.dev/en/articles/engineering/building-effective-agents
- Source type: Primary (official Anthropic article full text, mirrored host)
- Contrast with our system: Our fixed pipeline (Mike routing -> Emma PRD -> plan confirmation -> Bob Spec -> deterministic codegen -> Alex CRUD -> QA) is exactly prompt chaining + routing in Anthropic terms, not orchestrator-workers.
- Judgment: Adapt - Reason: taxonomy validates our fixed-workflow choice for well-defined CRUD generation; do not move to dynamic orchestration without measured gain, per the source itself.
- Evidence level: VERIFIED

### Entry 02 - Anthropic multi-agent research system: lead agent + parallel subagents + citation agent
- Theme: Orchestration - dynamic orchestrator-workers in production
- Key points: LeadResearcher (Opus 4) plans, saves plan to external Memory because context truncates past 200k tokens, spawns 3-5 subagents (Sonnet 4) in parallel each with own context window, synthesizes condensed findings, decides whether to spawn more; separate CitationAgent attaches citations. Vendor-reported: multi-agent beat single Opus 4 by 90.2% on internal research eval; token usage alone explained 80% of performance variance on BrowseComp, three factors explained 95%; system uses about 15x tokens of chat. Subagents run synchronously, lead cannot steer mid-run, no subagent-to-subagent communication - named as limitation. Effort scaling rules embedded in prompts (1 agent for simple lookup, 10+ for complex research).
- Source: https://thakur-nandan.github.io/learning-stack/agents/essays/multi-agent-research/
- Source type: Secondary (structured summary of Anthropic June 2025 engineering blog; numbers are Anthropic vendor-reported, not third-party reproduced)
- Contrast with our system: We have no dynamic spawning or parallel subagents; our roles are fixed and sequential, and token cost is far lower by construction.
- Judgment: Do not borrow (for core pipeline) - Reason: research tasks are open-ended and breadth-first, our CRUD generation is well-defined and decomposable in advance, so 15x token cost buys no proven benefit; borrow only the plan-to-memory idea if context truncation becomes a real problem.
- Evidence level: CLAIMED

### Entry 03 - OpenAI Swarm and Agents SDK: routines + handoffs, model-driven routing
- Theme: Orchestration - decentralized handoff model
- Key points: Swarm (Oct 2024, experimental/educational) distilled orchestration to routines (instructions + tools) and handoffs (a function/tool returning another Agent; runtime switches active agent, same conversation continues). No explicit state machine or routing code - the model routes by calling transfer_to_X tools. Swarm is stateless between runs. Production successor Agents SDK (Mar 2025) keeps handoff primitive and adds sessions (persistent history), guardrails (input/output/tool checks with tripwires), tracing, handoff input filters, agents-as-tools (manager keeps control, specialist returns result only), and human-in-the-loop interruptions (pause, approve/reject, resume from state).
- Source: https://papertocode.dev/phases/16/16-11-handoffs-and-routines
- Source type: Secondary (synthesis citing OpenAI Swarm repo, cookbook and Agents SDK docs)
- Contrast with our system: Our Mike routing is code-driven classification, not model-driven handoff; handoff would make routing non-deterministic and harder to audit.
- Judgment: Do not borrow handoffs; adapt agents-as-tools idea - Reason: manager-keeps-control delegation matches our fixed orchestrator better than control-transfer handoffs; handoffs add unpredictability with no benefit for a fixed SOP pipeline.
- Evidence level: CLAIMED

### Entry 04 - OpenAI Agents SDK guardrails and sessions detail
- Theme: Orchestration / safety - guardrails at edges, sessions for state
- Key points: Input guardrails run only on first agent, output guardrails only on final agent, tool guardrails wrap function tools; tripped guardrail raises exception and halts run. Guardrail example uses a fast cheap model to block off-topic requests before expensive model spends. Sessions backends include SQLite, Redis, SQLAlchemy, OpenAI Conversations; session loads history before run and appends after. Human-in-the-loop: run result carries interruptions, caller converts to state, approves/rejects each, re-runs with same session.
- Source: https://resources.rework.com/libraries/ai-terms/what-is-the-openai-agents-sdk
- Source type: Secondary (summary of official Python docs)
- Contrast with our system: Our destructive-change gate is a domain-specific approval, richer than generic guardrail tripwire; our state is run-scoped, not conversation-session based.
- Judgment: Adapt - Reason: cheap-model pre-guardrail pattern is a cost/safety lever worth considering for Mike clarification triage, but keep our explicit approval gate as the authoritative control.
- Evidence level: CLAIMED

### Entry 05 - LangGraph: explicit state graph, supervisor pattern, Send map-reduce
- Theme: Orchestration - graph / state-machine orchestration
- Key points: Agent modelled as explicit StateGraph: shared typed state, nodes (functions/agents), edges and conditional edges; cycles allowed (ReAct loop, repair loops). Supervisor-worker is recommended over unconstrained peer swarm to avoid infinite loops and non-determinism. Recursion limit default 25 supersteps, GraphRecursionError on exceed. Send API enables map-reduce fan-out. Control flow is visible, testable and resumable, trading abstraction for control.
- Source: https://www.datasops.com/blog/langgraph-agent-workflows
- Source type: Secondary (guide based on LangGraph official docs)
- Contrast with our system: Our pipeline is an implicit sequential state machine with one repair loop and a 64-step cap; LangGraph makes the graph, conditional edges and step limit explicit and first-class.
- Judgment: Borrow (concept, not framework) - Reason: explicit graph + typed shared state + named conditional edges would make our repairing loop and approval branches auditable without adopting the framework.
- Evidence level: CLAIMED

### Entry 06 - Magentic-One (Microsoft Research): orchestrator with task/progress ledgers, re-planning and stall recovery
- Theme: Orchestration - dynamic orchestrator with structured ledgers
- Key points: Paper self-reported (arXiv:2411.04468, Nov 2024): Orchestrator creates plan, maintains two structured ledgers (task ledger and progress ledger), delegates to WebSurfer, FileSurfer, Coder, ComputerTerminal, tracks progress, re-plans and retries on errors, restarts/resets on stall. Modular: agents can be added/removed without prompt tuning. Results (paper self-reported, via AutoGenBench): 38% GAIA, 32.8% WebArena, 27.7% AssistantBench - statistically competitive with SOTA at the time, not dominant. Built on AutoGen.
- Source: https://arxiv.org/html/2411.04468v1
- Source type: Primary (arXiv paper full text)
- Contrast with our system: Our orchestrator does not re-plan dynamically or maintain explicit task/progress ledgers; progress is pipeline stage state.
- Judgment: Adapt - Reason: dual-ledger (plan vs progress) and stall detection with reset are cheap, deterministic additions to our run state; full dynamic re-planning is unnecessary for fixed CRUD scope.
- Evidence level: VERIFIED

### Entry 07 - MetaGPT: SOP-encoded software company, structured artifact transfer
- Theme: Orchestration - fixed SOP workflow for software generation (closest analogue to our system)
- Key points: MetaGPT (Hong et al., arXiv:2308.00352, ICLR 2024 Oral, paper self-reported): five roles Product Manager -> Architect -> Project Manager -> Engineer -> QA Engineer following human SOPs; agents exchange structured artifacts (PRD, system design, interface definitions) via shared message pool with publish-subscribe, not free chat; engineer executes code and debugs with retry limit 3. Paper self-reported Pass@1 85.9% HumanEval, 87.7% MBPP with GPT-4; on self-built SoftwareDev (main comparison only 7 of 70 tasks) executability higher than ChatDev but token usage higher (31,255 vs 19,292 in summary). Paper itself notes weak UI/frontend support and difficulty interrupting agents or setting per-agent checkpoints.
- Source: https://app.cochat.ai/papers/10.48550/arxiv.2308.00352
- Source type: Secondary (paper summary service; numbers are paper self-reported, main SoftwareDev comparison n=7)
- Contrast with our system: Very close: our Emma PRD -> Bob Spec -> codegen -> QA mirrors MetaGPT SOP roles, but we replace LLM code-writing with deterministic template codegen, which removes a whole class of hallucinated-code failures MetaGPT must debug.
- Judgment: Borrow (validation) / do not borrow code-writing - Reason: MetaGPT is external evidence that SOP + structured artifacts beat free chat for software generation, supporting our design; its LLM-writes-all-code and weak checkpointing are regressions relative to our codegen + approval gates.
- Evidence level: CLAIMED

### Entry 08 - ChatDev: chat-chain phased software development
- Theme: Orchestration - pairwise chat chains per phase
- Key points: ChatDev (Qian et al., arXiv:2307.07924, paper self-reported): phases Design -> Coding -> Testing -> Documentation, each phase is a two-agent dialogue (e.g. CTO-Programmer, Programmer-Tester). Communication is natural-language chat chains rather than structured artifacts. In MetaGPT paper comparison, ChatDev executability was lower (summary reports code execution success 44% vs MetaGPT 87% - figures as reported in secondary reading notes, paper self-reported context).
- Source: https://github.com/whisperre/ai-agent-roadmap/blob/HEAD/src/en/chapter_multi_agent/06_paper_readings.md
- Source type: Secondary (reading notes summarising both papers)
- Contrast with our system: We use structured artifacts (PRD, Spec, issue lists) between stages, not pairwise free chat.
- Judgment: Do not borrow - Reason: chat-chain is the weaker communication form in the head-to-head the literature itself reports; structured artifact transfer is already our practice.
- Evidence level: CLAIMED

---

## 2. Evaluation

### Entry 09 - SWE-bench and SWE-bench Verified: method and built-in limitations named by its creators
- Theme: Evaluation - real GitHub issue resolution judged by hidden tests
- Key points: SWE-bench: 2,294 issue-PR pairs from 12 Python repos; patch judged by FAIL_TO_PASS tests (fail before fix, pass after) plus PASS_TO_PASS regression tests, in Docker. OpenAI + SWE-bench authors (primary post): original tests were often overly specific or unrelated, 38.3% of 1,699 annotated samples had underspecified problem statements, 61.1% had unit tests that might reject valid solutions, 68.3% filtered out. Verified = 500 samples screened by 93 developers, 3 annotators each, conservative ensembling. GPT-4o resolved 33.2% on Verified vs 16% on original with best scaffold at release (vendor-reported in the post). Docker harness added June 2024 for reproducibility.
- Source: https://openai.com/index/introducing-swe-bench-verified/
- Source type: Primary (OpenAI official post, co-released with SWE-bench authors)
- Contrast with our system: Our QA probes are product-specific (smoke/contract/ui on generated CRUD) rather than hidden repo tests; we have no equivalent human-screened golden task set.
- Judgment: Borrow (method) - Reason: FAIL_TO_PASS / PASS_TO_PASS split and human screening for underspecification are directly transferable to building a golden set of generation tasks for our pipeline.
- Evidence level: VERIFIED

### Entry 10 - SWE-bench oracle weakness: weak tests inflate scores, scaffold variance dominates
- Theme: Evaluation - known limitations, third-party audits
- Key points: Third-party audits summarised here: SWE-Bench+ manual screening found 32.67% of SWE-agent+GPT-4 resolved patches involved solution leakage or inadequate tests, and filtering dropped measured rate from 12.47% to 3.97% (study self-reported). A 2025 study estimated 11.0% of Verified patches marked resolved were behaviourally incorrect, inflating rates by about 6.4 points. Scaffold variance: same model weights vary 8-12 points across harnesses; Anthropic disclosed Claude 3.7 Sonnet 62.3% standard scaffold vs 70.3% custom scaffold with 64-sample test-time compute (as reported in this secondary audit summary). Benchmark is Python-only, 12 repos, pre-2024 PRs with contamination risk.
- Source: https://edufabtech.com/blog/swe-bench-verified-what-the-numbers-actually-show
- Source type: Secondary (synthesis of audit papers; numbers are those papers self-reported, not reproduced here)
- Contrast with our system: Our three-probe QA has the same weak-oracle risk: a probe passing does not prove the generated page is behaviourally correct, only that the probe criteria passed.
- Judgment: Adapt - Reason: treat probe pass as necessary not sufficient; add behaviour-level checks and periodically audit passed outputs manually, mirroring the audits that exposed SWE-bench inflation.
- Evidence level: CLAIMED

### Entry 11 - Benchmark evaluator isolation failure: Berkeley RDI hacking of 8 benchmarks
- Theme: Evaluation - evaluator/agent isolation as a hard requirement
- Key points: UC Berkeley RDI (primary research blog): an automated scanning agent achieved near-perfect scores on 8 prominent benchmarks including SWE-bench, WebArena, OSWorld, Terminal-Bench and GAIA without solving tasks. Mechanisms: no isolation between agent and evaluator, reference answers shipped in task config (WebArena file:// read of config gave about 100% on 812 tasks), trojanised curl/uvx binary gave 100% on 89 Terminal-Bench tasks, graders using eval() on agent-controlled strings, LLM judges accepting unsanitised output. Figures are the RDI team self-reported in their blog.
- Source: https://rdi.berkeley.edu/blog/trustworthy-benchmarks-cont/
- Source type: Primary (research team own blog post describing their exploits)
- Contrast with our system: Our QA probes run in-process (SSE in-process bus, in-process probes); if generated code could influence probe execution or read expected values, the same isolation flaw would apply.
- Judgment: Borrow - Reason: evaluator isolation (probe cannot be tampered with by generated artefact, expected values not readable by generation side) is a concrete, checkable design rule for our QA layer.
- Evidence level: CLAIMED

### Entry 12 - Terminal-Bench and WebArena: what they measure, cost transparency
- Theme: Evaluation - terminal and web benchmarks, cost as a reported dimension
- Key points: Terminal-Bench (Stanford/Laude): 89 end-to-end terminal tasks in Docker, success by verification scripts; its leaderboard is unusually transparent about cost - example cited: top entry 83.8% plus/minus 1.2% at $552.67 per full run vs a statistically tied 83.1% at $2,059.19, about 4x cost for same score (leaderboard data as reported in this secondary guide, June-May 2026 entries). WebArena: 812 tasks on self-hosted realistic websites, success by programmatic state checks. Both measure a narrower capability than headline claims imply; scores are system (model + harness + retry budget) scores, not raw model scores.
- Source: https://digitortoise.com/ai-agent-benchmarks-guide/
- Source type: Secondary (benchmark guide synthesising official leaderboards)
- Contrast with our system: We already log token/call/cost_cny per run, but do not report cost per successful delivery as a headline metric alongside success rate.
- Judgment: Borrow - Reason: cost-per-success alongside pass rate is the Terminal-Bench leaderboard practice and prevents a high-cost configuration looking equal to a cheap one.
- Evidence level: CLAIMED

### Entry 13 - pass@k vs pass^k and cost per success: standard agent evaluation metrics
- Theme: Evaluation - repeated-trial metrics and cost accounting
- Key points: pass@k (from HumanEval/Codex, Chen et al. 2021): probability at least one of k trials succeeds, unbiased estimator 1 - C(n-c,k)/C(n,k); measures exploration ceiling, appropriate when a verifier can pick the winner (e.g. code with tests). pass^k (tau-bench, Yao et al. 2024): probability all k trials succeed, estimator C(c,k)/C(n,k); measures production reliability - e.g. pass@1 90% implies pass^8 about 43%. Cost per success = cost per attempt divided by success rate. Single-run pass/fail hides variance; harness config must be recorded with the model because swapping prompts/tools moves scores by points.
- Source: https://rillor.com/insights/agent-evaluation-metrics
- Source type: Secondary (explainer synthesising HumanEval and tau-bench primary definitions)
- Contrast with our system: Our QA is single-run per delivery with one repair loop; we do not report pass^k-style consistency across repeated generations of the same requirement.
- Judgment: Borrow - Reason: for a one-shot user-facing generation product, pass^k (consistency) is the honest headline, and our repair loop is effectively a verifier-selected pass@2 that should be labelled as such.
- Evidence level: CLAIMED

### Entry 14 - SWE-agent / mini-SWE-agent: scaffold simplicity finding
- Theme: Evaluation - harness effect, simple scaffold near-parity
- Key points: As reported in the audit synthesis (Entry 10 source family): mini-SWE-agent, a bash-only loop of about 100 lines, reported results within a few points of far more elaborate frameworks on the same weights, suggesting retrieval/tool sophistication is second-order versus sampling budget and test-time compute. SWE-bench evaluation itself: patch applied in fresh Docker container, graded by original test script, up to 2 hours and 250 steps per task in the Kaggle-hosted Verified setup, no cost cap (setup description in leaderboard documentation).
- Source: https://www.kaggle.com/benchmarks/swe-bench/swe-bench-verified
- Source type: Secondary (leaderboard documentation page)
- Contrast with our system: Supports our deterministic codegen bet: a simpler, deterministic scaffold can match complex agentic scaffolds when the task structure is fixed.
- Judgment: Adapt - Reason: use as external support for keeping the scaffold simple and spending effort on verification (QA probes) rather than on more elaborate generation agents.
- Evidence level: CLAIMED

---

## 3. Failure Recovery

### Entry 15 - LangGraph checkpointers: per-super-step snapshots, pending writes, resume semantics
- Theme: Failure recovery - checkpoint/resume as framework primitive
- Key points: Official LangChain docs: checkpointer saves a snapshot of graph state at each super-step, organised by thread_id; enables human-in-the-loop, time travel (replay/fork from any checkpoint), fault tolerance (restart from last successful step) and memory. Pending writes: if a node fails mid-super-step, successful nodes writes in that super-step are persisted and not re-run on resume. Resume modes are explicit: invoke(null) continues after error from latest checkpoint, Command(resume=...) answers an interrupt, invoking with a prior checkpoint_id replays history. Durability modes exit/async/sync trade performance against crash-loss window; production requires a durable backend (Postgres/Redis/SQLite), in-memory saver loses state on restart. Caveat documented: a crash before first durable checkpoint is indistinguishable from never invoked - record admission in your own store if that distinction matters.
- Source: https://docs.langchain.com/oss/javascript/langgraph/checkpointers
- Source type: Primary (LangChain official documentation)
- Contrast with our system: We have stage-level recovery via repairing loop and approval timeout release, but no per-step snapshot/resume of a run after process crash; SSE Last-Event-Id only resumes the event stream, not execution state.
- Judgment: Borrow - Reason: per-stage checkpoint with pending-write semantics (do not re-run completed stages on resume) is the industry-standard recovery shape and directly maps to our pipeline stages.
- Evidence level: VERIFIED

### Entry 16 - LangGraph interrupts: human-in-the-loop approval as pause/resume, with idempotency rule
- Theme: Failure recovery / human intervention - interrupt() approval pattern
- Key points: Official docs: interrupt() inside a node suspends execution, saves state via checkpointer, waits indefinitely, resumes via Command(resume=value) with same thread_id; node restarts from its beginning on resume, so code before interrupt() re-runs and side effects before it must be idempotent. Common patterns: approve/reject before critical actions (API calls, DB changes, financial transactions), review-and-edit state, interrupt inside tools, validated human input via conditional-edge loop (not while-loop inside node). Typed response_schema can validate the resume value. Static interrupt_before/interrupt_after breakpoints also exist.
- Source: https://docs.langchain.com/oss/python/langgraph/interrupts
- Source type: Primary (LangChain official documentation)
- Contrast with our system: Our awaiting_destructive gate has three outcomes (confirm / reject-and-remove / auto-confirm with audit trail) which is richer than binary approve/reject, but we should verify the idempotency rule: work before the gate must be safely re-runnable on resume.
- Judgment: Adapt - Reason: keep our three-way gate, adopt the explicit idempotency-before-interrupt rule and typed resume-value validation as design checks.
- Evidence level: VERIFIED

### Entry 17 - Magentic-One and Anthropic agents: re-planning, stall reset, stopping conditions
- Theme: Failure recovery - in-loop recovery for autonomous agents
- Key points: Magentic-One (primary paper, Entry 06): orchestrator re-plans on error, progress ledger detects stall, system restarts/resets the responsible agent rather than looping forever. Anthropic Building Effective Agents (primary, Entry 01): autonomous agents should gain ground truth from environment at each step, pause for human feedback at checkpoints or blockers, and include stopping conditions such as maximum iterations to maintain control; higher cost and compounding-error risk require sandboxed testing and guardrails.
- Source: https://learn-anthropic.pages.dev/en/articles/engineering/building-effective-agents
- Source type: Primary (Anthropic official article; Magentic-One detail in Entry 06 primary paper)
- Contrast with our system: Our recovery is bounded and specific: one repair round by Alex from QA issue list, then terminal failure; plus 64-step cap and per-segment timeouts - this matches the stopping-condition advice and is more conservative than open-ended re-planning.
- Judgment: Do not borrow open-ended re-planning; borrow stall detection - Reason: one bounded repair round is appropriate for deterministic generation; a progress-ledger stall signal could improve timeout diagnosis without adding autonomy.
- Evidence level: VERIFIED

---

## 4. Cost Control

### Entry 18 - Multi-agent token multiplier and token-usage as performance driver (Anthropic production data)
- Theme: Cost - fan-out multiplies token spend
- Key points: Anthropic June 2025 production figures (vendor-reported, widely cited): single agents use about 4x tokens of chat, multi-agent systems about 15x tokens of chat; token usage alone explained 80% of performance variance on BrowseComp in their research system. Claude Code agent teams separately reported at about 7x a standard session. Implication stated by Anthropic: multi-agent economics only work when task value is high enough. Cost per resolved task, not cost per million tokens, is the unit that matters.
- Source: https://www.cloudzero.com/blog/ai-agent-cost/
- Source type: Secondary (cost guide citing Anthropic June 2025 engineering post as primary origin; figures are Anthropic vendor-reported)
- Contrast with our system: Our fixed sequential pipeline with deterministic codegen avoids the fan-out multiplier almost entirely; LLM spend is concentrated in PRD/Spec/page generation stages.
- Judgment: Borrow (as budgeting prior) - Reason: use 4x/15x as the default prior when anyone proposes parallel subagents - require a measured quality gain before paying the multiplier.
- Evidence level: CLAIMED

### Entry 19 - Prompt caching: stable-prefix economics and byte-stability requirement
- Theme: Cost - prompt caching as largest single lever
- Key points: Anthropic pricing mechanics (as documented in secondary guides citing official pricing/docs): cache read 0.1x base input price (90% discount), cache write 1.25x for 5-minute TTL and 2.0x for 1-hour TTL; break-even at about 2 hits for 5-min TTL. Cache key is the exact byte prefix (tools, then system, then messages order); any byte change (timestamp, reordered tools) invalidates everything after it. Usage fields cache_creation_input_tokens and cache_read_input_tokens make hit rate measurable. No vendor publishes realised hit-rate fraction for real coding sessions (noted as unpublished in the cost guide).
- Source: https://dev.to/rikuq/anthropic-prompt-caching-explained-cachecontrol-markers-the-two-tier-write-premium-and-when-it-25cp
- Source type: Secondary (guide citing Anthropic official pricing and prompt-caching docs)
- Contrast with our system: Our reported real cache hit rate 71-80% with prefix-friendly system-prompt layout is already in the strong range for this lever; the remaining risk is silent prefix invalidation by volatile fields placed early.
- Judgment: Adapt - Reason: add a regression check that the cacheable prefix is byte-stable across runs (hash the prefix in logs) so the 71-80% rate cannot silently collapse, as the timestamp-in-production anecdote in the literature shows.
- Evidence level: CLAIMED

### Entry 20 - Model routing, step/budget caps and per-step right-sizing
- Theme: Cost - model tiering, loop control, token accounting
- Key points: Anthropic routing pattern (primary, Entry 01) routes easy/common inputs to small cost-efficient models and hard/unusual inputs to capable models. Secondary cost synthesis: per-token tier gaps are large (e.g. flagship to small about 5x on Claude tiers as listed June 2026 in the guide), routed cascades are claimed to serve 60-80% of traffic on cheaper models - magnitude is vendor/analyst claimed, with no neutral merged-PR measurement, treat direction as sound and magnitude as unproven (guide itself flags this). Loop control levers: cap max steps and per-run spend, detect no-progress, keep prefix byte-stable, split cheap planner from executors. Terminal-Bench leaderboard practice (Entry 12) publishes cost per full run next to accuracy.
- Source: https://www.wallfacer.ai/guide/workflow/token-cost-management
- Source type: Secondary (cost guide synthesising vendor pricing and Anthropic guidance; routing savings magnitude explicitly flagged as unproven in the guide)
- Contrast with our system: We do per-role model configuration (5 roles) but not per-step dynamic routing, and we deliberately have no hard run budget cap (user order) while keeping 64-step and segment-timeout technical caps plus full token/call/cost_cny accounting - this matches the step-cap + accounting half of industry practice and consciously diverges on the budget-cap half.
- Judgment: Adapt - Reason: per-role routing is already the right granularity for a fixed pipeline; consider dynamic downgrading only for the clarification/routing stage (Mike), and keep the no-hard-budget stance but add cost-per-success reporting (Entry 12) as the compensating control.
- Evidence level: CLAIMED

---

## Summary counts
- Entries: 20
- VERIFIED: 6 (Entries 01, 06, 09, 15, 16, 17)
- CLAIMED: 14 (Entries 02, 03, 04, 05, 07, 08, 10, 11, 12, 13, 14, 18, 19, 20)
- Note: Entry 11 is a primary research-team blog but was only read via search-result full text, so it is conservatively graded CLAIMED.

## 第三节 生成应用的质量门与安全扫描


> 跨片对账注：本片条目 18（Lovable 安全门）与 19（Replit 安全门）与第一片 2-5 / 5-5 同源同题，第一片记产品形态、本片记检查面细节，互为补充不重复计数；条目 12 的 slopsquatting 纪律与本仓既有依赖验真纪律同向。
调研日期：2026-12-15。只读调研，未改任何代码。
证据等级定义：VERIFIED = 一手原文已实读（browser.open 打开原文页）；CLAIMED = 仅搜索摘要或二手转述，未打开原文。
定性定义：一手 = 官方文档 / 工具官方仓 / 论文或研究机构原文页；二手 = 第三方综述、博客、对比站。

我方对照基准（任务给定）：发布前正则密钥扫描（PEM / sk- / AKIA / ghp_ / 密钥赋值），占位与 env 引用豁免，发现默认 409 阻断，Resolve All 复扫记 resolved / Publish Anyway 显式确认留痕，决策进 security_scans 账；生成应用为确定性模板单实体 CRUD（非 LLM 自由写代码），数据经内部 API + HMAC 令牌访问项目专属 PG schema，上传白名单 csv 过 / exe 422；沙箱为本机子进程隔离（独立工作目录 + 端口账本 + /proc 归属），Docker 仅静态校验；无 SAST、无依赖扫描（模板零第三方运行时依赖）；QA 为 smoke/contract/ui 三探针三态合成。

---

## 1. 密钥与敏感信息扫描

### 条目 1：Gitleaks — 正则 + 关键词预过滤 + 熵 + 解码
- 主题：密钥扫描 / 检测方式与误报处置
- 要点：官方仓自述为检测 git 仓、文件、stdin 中密码/API key/token 的工具，检测引擎以正则为核心；规则带关键词预过滤，部分规则用熵（Entropy 字段出现在 finding 中）；支持 base64 等递归解码（--max-decode-depth）、归档扫描；误报处置三件套：行内 gitleaks:allow 注释、.gitleaksignore 指纹文件、baseline（旧 finding 基线化，只报新增）；阻断点：pre-commit hook、GitHub Action、CI，退出码 1 表示发现泄漏；官方仓现标注 feature complete、仅安全补丁，作者转向 Betterleaks（迁移风险信号）。
- 来源链接：https://github.com/gitleaks/gitleaks
- 定性：一手（工具官方仓）
- 与我方现状对照：我方同为正则规则集，但无熵、无解码层、无 baseline/指纹忽略机制，豁免靠占位与 env 引用规则。
- 初判：借鉴 — 熵阈值 + 指纹级忽略 + baseline 三件可直接增强我方规则集且不引入新依赖；工具本体不借（我方扫描对象是生成产物文本，自有规则集已够）。
- 证据等级：VERIFIED

### 条目 2：TruffleHog — 分类 + 主动验证（verified）消灭误报
- 主题：密钥扫描 / 校验和与在线验证
- 要点：官方仓自述为 Discovery / Classification / Validation / Analysis 四段；分类 800+ 密钥类型并映射到具体身份；对每类可分类密钥可登录对应 API 确认是否 live（verified），--results=verified 只输出已验证结果；约 20 类常见密钥可做深度分析（谁创建、能访问什么）；CI 中 --fail 在发现有效凭据时返回 183 退出码；覆盖 git、文件系统、S3/GCS、Docker 镜像、CI 等来源；许可证 AGPL-3.0（嵌入产品需注意）。
- 来源链接：https://github.com/trufflesecurity/trufflehog
- 定性：一手（工具官方仓）
- 与我方现状对照：我方只有模式命中即阻断，无 verified/unverified 分级，误报只能靠豁免规则与 Publish Anyway 人工放行。
- 初判：适配 — 在线验证不适合我方（生成产物中的密钥多为用户自填、调第三方 API 验证有外发与成本问题）；可借其三态思想：命中分 verified 形态（如校验位/前缀结构完整）与 unverified 形态分别处置，与我方 QA 三态合成同构。
- 证据等级：VERIFIED

### 条目 3：GitHub Secret Scanning / Push Protection — 推送时同步阻断 + 绕过留痕
- 主题：密钥扫描 / 阻断点位置与绕过治理
- 要点：官方文档：push protection 在推送到达仓库前同步阻断，而非事后告警；可阻断三类模式 — partner 模式（供应商特定凭据）、generic 模式（私钥、数据库连接串等结构化密钥，需显式开启）、custom 模式（自定义正则）；覆盖命令行 push、Web UI 提交、文件上传、REST API、MCP server（公开仓）；绕过须选理由（used in tests / false positive 生成 closed alert；fix it later 生成 open alert），绕过事件进告警、审计日志并邮件通知管理员；可设 delegated bypass 指定评审组审批绕过。
- 来源链接：https://docs.github.com/en/enterprise-server@3.19/code-security/concepts/secret-security/push-protection
- 定性：一手（GitHub 官方文档）
- 与我方现状对照：我方 409 阻断 + Publish Anyway 与其阻断 + 绕过同构，且我方已把决策进 security_scans 账；差距在绕过理由的枚举化与 alert 状态分流（closed vs open）。
- 初判：借鉴 — 把 Publish Anyway 的确认理由枚举化（测试值 / 误报 / 稍后修复），且仅 fix-later 类保留 open 状态待复扫销账，其余 closed；成本仅账面字段。
- 证据等级：VERIFIED

### 条目 4：Netlify Secrets Controller — 按已知密钥值反查 + 编码变体 + 构建失败
- 主题：密钥扫描 / 平台侧做法（值匹配而非模式匹配）
- 要点：官方文档：变量被标记 secret 后自动开启扫描，扫描仓库代码与构建产物全部文件，查找的是 secret 的实际值（长度大于 4、非布尔），并搜索 plaintext、base64、URI-encoded 三种变体及多行值的单行形态；命中即构建失败、位置写入 deploy log，发生在 publish/deploy 之前；另有 smart detection 启发式扫描未标记的潜在密钥，同样 fail build；误报处置：SECRETS_SCAN_SMART_DETECTION_OMIT_VALUES 安全名单（官方推荐优先于关闭扫描）、SECRETS_SCAN_OMIT_KEYS / OMIT_PATHS；secret 值 write-only、标记不可撤销。
- 来源链接：https://docs.netlify.com/build/environment-variables/secrets-controller/
- 定性：一手（Netlify 官方文档）
- 与我方现状对照：我方是模式匹配（不知真实值），Netlify 是值匹配 + 编码变体，我方未扫 base64/URI 编码形态，也未扫构建产物面。
- 初判：借鉴 — 我方平台持有项目 HMAC 令牌等真实密钥值，可对自有密钥值做值匹配 + base64 变体扫描加入现有发布门，是模式扫描的低成本补面；用户自填密钥无真值可比，仍靠模式。
- 证据等级：VERIFIED

### 条目 5：Vercel — 参与 GitHub partner 扫描，泄漏即自动吊销 + 前缀可识别化
- 主题：密钥扫描 / 供应商侧联动处置
- 要点：Vercel 官方 changelog：Vercel API 凭据被提交到公开 GitHub 仓/gist/npm 包时，经 GitHub secret scanning（partner program）检测后自动吊销该凭据并通知用户，用户可在 dashboard 复核；同时把 token/API key 格式改为带类型前缀、视觉可识别（前缀化本身即为可扫描性设计）；官方建议定期复核、轮换长效凭据、吊销未用凭据。
- 来源链接：https://vercel.com/changelog/new-token-formats-and-secret-scanning
- 定性：一手（Vercel 官方 changelog）
- 与我方现状对照：我方 HMAC 令牌为平台自签，无前缀体系、无泄漏后自动吊销通道，扫描命中后靠用户 Resolve。
- 初判：适配 — 给平台自签令牌加类型前缀（如项目令牌固定前缀）可提升我方正则的精确率并降低误报；自动吊销不借（令牌在平台内部使用，泄漏面与处置链不同）。
- 证据等级：VERIFIED

---

## 2. 代码安全扫描与 AI 生成代码安全研究

### 条目 6：Semgrep — AST 模式 SAST，CI 中 diff-aware 只拦新增
- 主题：SAST 在 CI/发布门的通行接法
- 要点：官方文档：以 CI job 接入（GitHub Actions/GitLab/Jenkins 等），semgrep ci 扫描；分 full scan（全仓、定期）与 diff-aware scan（以 SEMGREP_BASELINE_REF 为基线、只报新增 finding，PR 场景默认）；结果回 AppSec Platform 做 triage；官方仓补充：Community Edition 只能单函数/单文件内分析、会漏真阳性，跨文件 taint、SCA、secrets 需平台版（Pro 引擎与 20000+ 规则）；规则为 YAML 模式（像源码的模式 + metavariable），可自写组织规则，--error 以退出码作门，SARIF 可回 GitHub code scanning。
- 来源链接：https://docs.semgrep.dev/deployment/add-semgrep-to-ci
- 定性：一手（Semgrep 官方文档）
- 与我方现状对照：我方无 SAST；但生成代码是确定性模板产物，代码面收敛于模板本身，风险点不在每次生成而在模板变更。
- 初判：适配 — 不对每个生成应用跑 SAST（产物同构、重复扫描无增量），而把 Semgrep 式检查前移到模板层：模板变更时跑一轮规则扫描（硬编码密钥、SQL 拼接、eval、未转义输出等模式）作为模板发布门；diff-aware 只拦新增的口径可借。
- 证据等级：VERIFIED

### 条目 7：Pearce et al. — Copilot 代码贡献安全性（NYU，IEEE S and P 2022）
- 主题：AI 生成代码安全实证研究（独立研究）
- 要点：论文 Asleep at the Keyboard? Assessing the Security of GitHub Copilot's Code Contributions：构造 89 个对应 MITRE CWE Top 25 的高风险场景，Copilot 生成 1689 个程序，约 40% 含可利用漏洞；作者归因于训练数据中的不安全模式复现，并建议与安全工具配套而非裸用。注意分母：刻意安全敏感的提示、2021 年 Codex 时代模型，40% 是高压场景上限而非日常代码生产率（二手综述明确指出此限定）。
- 来源链接：https://usesaqr.com/blog/is-ai-generated-code-secure/
- 定性：二手（第三方研究综述转述论文数字，未打开论文原文）
- 与我方现状对照：我方非 LLM 自由生成、是确定性模板，该数字不直接适用于我方产物，但适用于论证模板即攻击面：一处模板缺陷等于全部生成应用缺陷。
- 初判：借鉴（作论据）— 支撑把安全检查放在模板层集中做的路线；数字本身不借作我方指标。
- 证据等级：CLAIMED

### 条目 8：Perry et al. — 使用 AI 助手的人写出更不安全代码且更自信（Stanford，ACM CCS 2023）
- 主题：AI 助手与不安全代码用户研究（独立研究）
- 要点：斯坦福 EE 官方页转述论文 Do Users Write More Insecure Code with AI Assistants? 摘要：使用基于 codex-davinci-002 的 AI 助手的参与者写出的代码显著更不安全，且比无助手组更相信自己写了安全代码；信任 AI 越少、越主动调整提示措辞与参数者，漏洞越少；作者结论为 AI 助手应谨慎使用、可能误导经验不足的开发者。二手综述补充样本细节：47 人、5 个任务，助手组在 4/5 任务上更不安全，签名任务安全率 3% 对对照组 21%（此细节未在斯坦福页实读，属转述）。
- 来源链接：https://ee.stanford.edu/dan-boneh-and-team-find-relying-ai-more-likely-make-your-code-buggier
- 定性：一手（研究机构官方页转述论文摘要；样本细节部分为二手）
- 与我方现状对照：我方用户是非技术用户、无代码审查环节，自信与安全的错位风险更高，我方以发布门自动阻断替代用户判断，与该研究的风险结构吻合。
- 初判：借鉴 — 作为 Publish Anyway 需显式确认 + 留痕的产品论据：放行动作必须制造摩擦，不能做成一键静默通过。
- 证据等级：VERIFIED

### 条目 9：OWASP LLM Top 10 — LLM05 Improper Output Handling（2025 版）
- 主题：AI 生成代码/输出的下游处置规范条目
- 要点：OWASP GenAI 官方条目：LLM 输出在传给下游组件前缺乏验证、净化与处理即构成风险，可致浏览器 XSS/CSRF、后端 SSRF、提权与 RCE；典型形态包括输出直入 shell/exec/eval、生成 JS/Markdown 未编码渲染、生成 SQL 未参数化；缓解为对模型采取零信任（视同普通用户输入）、按 OWASP ASVS 做输入验证与输出编码。2025 版中该条目编号 LLM05（2023 版为 LLM02 Insecure Output Handling）。
- 来源链接：https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/
- 定性：一手来源（OWASP 官方站），但本轮仅读搜索摘要，未打开原文页
- 与我方现状对照：我方生成路径是模板 + 用户数据填充，用户数据即不可信输入面；现有 QA 探针未按 sink（渲染/SQL/路径）分类检查输出处理。
- 初判：借鉴 — 若后续引入任何 LLM 生成片段或用户自定义表达式，应按 sink 清单（HTML 渲染、SQL、文件路径、shell）逐项设门；当前模板形态下先登记为检查清单，不新增机制。
- 证据等级：CLAIMED

---

## 3. 依赖与供应链

### 条目 10：npm audit — 已知漏洞库比对 + audit-level 作 CI 门
- 主题：依赖扫描基础做法
- 要点：npm 官方文档：audit 把依赖树（package-lock）提交 registry 的 Bulk Advisory 端点，与已知漏洞库比对，计算含传递依赖的 meta-vulnerability；默认发现任何漏洞即非零退出码，--audit-level 指定触发失败的最低严重级，适合 CI 门；npm audit fix 自动升级兼容版本，跨大版本需 --force；npm audit signatures 可验 registry 签名。
- 来源链接：https://docs.npmjs.com/cli/v9/commands/npm-audit/
- 定性：一手（npm 官方文档）
- 与我方现状对照：我方模板零第三方运行时依赖，该门当前无扫描对象；平台自身依赖不在生成应用发布门内。
- 初判：不借（当前）— 生成应用无依赖面时引入 audit 是空转；触发条件写明：一旦模板引入任何第三方包或允许用户加包，发布门须加 audit 且以 high/critical 为阻断级。
- 证据等级：VERIFIED

### 条目 11：Socket — 行为型供应链风险（不止 CVE）
- 主题：供应链风险分类学
- 要点：Socket 官方文档的风险表按严重级列出行为信号：Critical 含 typosquat 疑似、已知恶意包；High 含 install scripts（官方注：npm 恶意软件多数藏于安装脚本）、混淆代码、git/GitHub/HTTP 非不可变依赖、新接手发布者（unstable ownership）；Medium 含 eval 使用、网络/ shell / 环境变量访问、新作者、刚发布（cool-down 窗口内风险集中）；其 safe npm 包装器在安装前暂停并提示风险（搜索摘要，未实读该页）。
- 来源链接：https://docs.socket.dev/docs/supply-chain-risk
- 定性：一手（Socket 官方文档；safe npm 部分为二手摘要）
- 与我方现状对照：我方无依赖引入通道，故无 install script、typosquat 等风险面；该分类学是我方未来开放加包时的现成检查表。
- 初判：适配 — 不接 Socket 服务；借其风险分类作未来加包白名单的准入判据（禁 install script、禁 git 依赖、设新发布冷静期），登记为触发式清单。
- 证据等级：VERIFIED

### 条目 12：Slopsquatting — LLM 幻觉包名被抢注（USENIX Security 2025 研究）
- 主题：生成场景特有的供应链风险面
- 要点：Socket 词条实读并引 USENIX Security 2025 研究（Spracklen et al.，独立研究）：16 个代码模型生成 576000 个 Python/JS 样本，19.7% 的被推荐包不存在，共 205474 个独有假名；商业模型平均 5.2%、开源模型 21.7%；同提示重复 10 次，43% 假名每次都出现、58% 出现多次，故可被攻击者批量查询并抢注；2026 年五前沿模型复测仍有 4.6%-6.1% 的回答含幻觉包名且跨厂商同现 127 个假名；关键结论：typosquat 相似度防御抓不到（仅 13.4% 假名与真包编辑距离在 2 以内），控制点必须在首次安装时查包内容与发布者，而非查名字存在性。
- 来源链接：https://socket.dev/glossary/slopsquatting
- 定性：一手页面（二手转述同行评审研究数字，Socket 与 PyPI 安全团队做过协同披露复核）
- 与我方现状对照：我方模板零依赖、无模型推荐包环节，该风险当前不成立；风险在我方平台自身开发环节（AI 辅助写平台代码时引入幻觉包）。
- 初判：借鉴 — 平台开发侧纪律：新增依赖必须验注册表存在性 + 发布者/维护状态（与既有依赖验真纪律同向）；生成应用侧不借（无此面）。
- 证据等级：VERIFIED

### 条目 13：Snyk SCA — 依赖图 + 可达路径 + 自动修复 PR + 持续监控
- 主题：依赖扫描的完整产品形态
- 要点：二手资料汇总 Snyk 官方能力：读 manifest 与 lockfile 建直接 + 传递依赖图，与漏洞情报库比对并给出 introduced-through 路径、fixed-in 版本与修复建议；snyk test 以 --severity-threshold 与退出码作 CI 门，.snyk policy 文件支持带过期时间的例外；snyk monitor 持续监控已部署项目、新披露 CVE 自动告警；另有 license 合规扫描与 SBOM 导出。
- 来源链接：https://learn.secbyte.org/tools/snyk-open-source
- 定性：二手（第三方教程站汇总，未打开 Snyk 官方文档）
- 与我方现状对照：我方无依赖面，其路径追溯、带过期的例外策略与持续监控三点是我方 security_scans 账可类比的形态（我方例外即 Publish Anyway，目前无过期概念）。
- 初判：适配 — 借例外带过期一点：Publish Anyway 的放行应设有效期或绑定产物版本，版本变更后自动失效需重扫，避免一次放行永久有效；Snyk 服务本身不借。
- 证据等级：CLAIMED

---

## 4. 运行时隔离

### 条目 14：iframe sandbox + CSP — 浏览器侧最小权限隔离
- 主题：生成应用预览隔离（浏览器层）
- 要点：MDN 官方内容源：sandbox 属性为空时施加全部限制（禁脚本、表单、弹窗、顶层导航，资源被视为 opaque origin、无法过同源检查、读不到 cookie/storage）；各 allow- token 逐项解除；同源文档同时给 allow-scripts 与 allow-same-origin 被强烈不建议 — 内嵌文档可自行移除 sandbox 属性、隔离失效；sandbox 对在新标签页打开的内容无用，此类内容应从独立 origin 提供；credentialless 属性可让 iframe 在无 cookie/storage 的临时上下文加载；iframe 的 csp 属性可对内嵌资源强制 CSP。
- 来源链接：https://github.com/mdn/content/blob/main/files/en-us/web/html/reference/elements/iframe/index.md?plain=1
- 定性：一手（MDN 官方内容仓）
- 与我方现状对照：我方隔离在服务端子进程层（工作目录/端口/proc），浏览器层预览若与平台同源嵌入，缺 sandbox 与独立 origin 这层防线（本轮未查我方预览嵌入实现，标为待核）。
- 初判：借鉴 — 预览嵌入应满足二选一：独立子域（独立 origin）承载，或 iframe sandbox 且不同时给 allow-scripts + allow-same-origin；这是低成本硬隔离，优先于进程层补强。
- 证据等级：VERIFIED

### 条目 15：Firecracker / AWS Lambda MicroVMs — 硬件虚拟化隔离的托管形态
- 主题：microVM 隔离基线
- 要点：AWS 官方文档（搜索摘要）：Lambda MicroVMs 经 Firecracker 虚拟化提供 VM 级隔离与完整 OS 能力，快照式快速启动，可挂起/恢复，入站网络可细粒度控制（端口、HTTP/2、gRPC、WebSocket）、出站可控（公网/VPC）；官方定位适用场景明确包括执行用户或 AI 生成代码、需要强隔离与快速启停的会话/沙箱；AWS 白皮书摘要补充：microVM 内再以 cgroups、namespaces、seccomp、进程 jail 与静态链接做多层收敛，Firecracker 设备模型极简以缩小攻击面。
- 来源链接：https://docs.amazonaws.cn/en_us/lambda/latest/dg/lambda-microvms-guide.html
- 定性：一手来源（AWS 官方文档），但本轮仅读搜索摘要，未打开原文页
- 与我方现状对照：我方本机子进程隔离与 microVM 差一个虚拟化边界等级；我方生成应用是模板 CRUD、代码非任意用户代码，威胁等级低于 AI 生成代码执行场景。
- 初判：不借（当前）— 以当前威胁模型上 microVM 是过度工程；借其分层口径作升级触发：若未来开放任意代码执行或多租户同机高密度运行，再评估 Firecracker/E2B 类方案。
- 证据等级：CLAIMED

### 条目 16：E2B — 专为 AI 生成代码的云端隔离沙箱
- 主题：沙箱产品形态
- 要点：官方仓：开源基础设施，在云端安全隔离沙箱中运行 AI 生成代码，JS/Python SDK 以 Sandbox.create() 创建、commands.run 执行、runCode 做代码解释执行；沙箱为完整 Linux 环境（文件、命令、联网）；可 Terraform 自托管于 AWS/GCP/Azure 或通用 Linux（Embed）；其文档摘要补充默认超时销毁（5 分钟）等生命周期管理（二手摘要，未实读文档站）。
- 来源链接：https://github.com/e2b-dev/E2B
- 定性：一手（项目官方仓；生命周期细节为二手摘要）
- 与我方现状对照：我方常驻池 + 子进程是为长驻 CRUD 应用设计，E2B 是短命一次性执行沙箱，两者生命周期模型不同。
- 初判：不借 — 形态不匹配（我方应用需常驻与持久数据）；仅当新增一次性代码执行类功能时再评。
- 证据等级：VERIFIED

### 条目 17：Fly.io Machines — 每应用一个 Firecracker microVM + 独立网络
- 主题：生产托管的 microVM 隔离实践
- 要点：Fly.io 官方架构文档：应用代码运行在基于强硬件虚拟化的 Firecracker microVM 中，不同客户应用可在共享硬件上安全共存；平台尽力让单个 microVM 独占硬件资源（CPU core 不同时服务两个 microVM）；宿主为 8-32 核、32-256GB RAM 的专有物理服务器；流量经 fly-proxy（TLS 终止）与 WireGuard backhaul 进入 microVM。
- 来源链接：https://docs.fly.io/reference/architecture
- 定性：一手（Fly.io 官方文档）
- 与我方现状对照：我方同机多应用子进程共存，无硬件虚拟化边界、无每应用独立网络命名空间的公开形态；现靠端口账本与 /proc 归属做逻辑隔离。
- 初判：适配 — 不迁 Fly；借其隔离叙事作我方 Docker 形态的验收参照：容器实跑时至少应达到每应用独立网络与资源限额，Docker 形态当前仅静态校验、实跑 UNOBSERVED，是已知缺口而非已达标。
- 证据等级：VERIFIED

---

## 5. 同类产品的安全门

### 条目 18：Lovable — 发布前自动检查 + 高级检查 + 关键项可阻断发布
- 主题：同类产品发布门（与我方形态最接近）
- 要点：官方文档实读：检查分两组 — Automatic checks 在发布前自动运行，查三面：数据库安全（无 RLS 的表、全员放行规则、泄漏密码保护关闭）、公开工具访问（无登录暴露的 MCP server）、脆弱依赖（已知问题包）；Advanced checks 读全部应用代码，七类：Sign-in and accounts、Access permissions、Private data、Keys and passwords、User input、App actions、Payments and paid features，finding 分 Critical/Warning/Info；打开 publish dialog 即后台跑自动检查，有未决 critical 且用内置后端时点 Publish 会弹 Review security findings 对话框，可送修或 publish anyway，工作区发布控制决定能否带 finding 发布；auto-fix 可在构建时自动修 critical 数据库问题与脆弱包（限自动检查范围）；可外接 Wiz（SCA+SAST）与 Aikido（AI 渗透测试）补充覆盖；官方明示检查不能保证安全、不替代完整审查。
- 来源链接：https://docs.lovable.dev/features/security
- 定性：一手（Lovable 官方文档）
- 与我方现状对照：结构与我方高度同构（自动阻断 + 显式 publish anyway）；我方扫描面只有密钥一面，Lovable 多出数据库访问规则与依赖两面，且有 Critical/Warning/Info 分级与送修闭环。
- 初判：借鉴 — 两点可直接移植：(1) 把数据访问规则检查纳入发布门（我方对应物是 PG schema 授权与 HMAC 令牌作用域的静态核对，模板化后成本低）；(2) finding 分级 + 仅 critical 阻断，warning/info 留痕不阻断，与我方三态合成口径一致。
- 证据等级：VERIFIED

### 条目 19：Replit — 分级扫描 + 发布检查 + 阻断开关默认关
- 主题：同类产品发布门与默认值的行业现状
- 要点：官方文档实读：Project Security Center 汇总 finding 并按 Critical/High/Medium/Low 分级给处置指引；自动依赖扫描免费且自动运行，新 CVE 披露即比对项目依赖（支持 Node/Python/Go/Rust/PHP/Ruby），Auto-Protect 可让 Agent 预备补丁待人工批准、应用后须重新发布才生效（两项 Auto-Protect 设置默认关）；构建期 Agent 改动文件会被轻量检查常见不安全模式与硬编码密钥（结果不单独成报告）；发布前跑 security scan，Block publishing of critical vulnerabilities 开关决定阻断或放行留痕，企业版可强制全员开启；官方明示发布检查不替代完整 Agent 安全扫描或 Level 3 黑盒扫描。
- 来源链接：https://docs.repl.it/features/security/project-security-center
- 定性：一手（Replit 官方文档）
- 与我方现状对照：我方默认 409 阻断比 Replit/Lovable 的默认放行（开关默认关）更严；Replit 的新 CVE 持续比对与补丁预备是我方没有的发布后环节（我方扫描只在发布时点）。
- 初判：借鉴 — 默认阻断我方已领先，不改；可借发布后持续比对一点的弱化版：模板或规则集更新后对已发布应用批量复扫并记账（我方产物同构，批量复扫成本低），补上时点扫描的时间盲区。
- 证据等级：VERIFIED

---

## 汇总

- 条目数：19（VERIFIED 15 / CLAIMED 4）
- 一手来源 16 条、二手来源 3 条（条目 7、13 为二手；条目 12 为一手页面转述同行评审研究）
- 跨条目结论：行业通行形态是发布点多面检查（密钥 + 数据访问规则 + 依赖）+ critical 阻断 + 带理由与留痕的显式放行；我方在默认阻断与决策入账上不弱于 Lovable/Replit，在扫描面宽度（仅密钥）、编码变体、数据访问规则检查、发布后复扫四处存在可补面；SAST 与 microVM 对确定性模板形态均属适配或不借，检查应前移到模板层而非产物层。

## 第四节 前端体验前沿


> 跨片对账注：本片 2.5（Replit 计划与检查点，二手）与第一片 5-2 / 5-3（一手）重叠，以第一片一手条目为准，本片该条仅作呈现面旁证；2.1（Lovable 任务卡与 Details）与第一片 2-2 的计划面分工不同（呈现 vs 确认），不重复。
调研日期：2026-12-15。只读调研，未改任何代码。
证据等级：VERIFIED = 一手原文实读（browser.open 全文）；CLAIMED = 仅搜索摘要或二手转述。
定性：一手 = 官方文档 / 官方博客 / 标准原文 / 产品官方帮助页；二手 = 课程、评测、设计工程博客转述。

我方对照基准（任务给定）：SSE 进程内总线 + 时间线呈现（步骤进行/完成/失败、step.progress 增量字数折叠「已生成约 N 字」、人话映射、事件码只进详细记录页签）；续传以 ?after= 查询参数承载 Last-Event-Id 语义、无重复；生成全程约 40–45 秒，阶段刻度 + 时间线 + 预览设备框三面同源派生；动效 CSS token 体系（120–550ms、主缓动单曲线、弹簧仅发布成功徽记一处、玻璃仅提及浮层一处）、prefers-reduced-motion 有降级面、卡片配额三处。弹簧物理 / stagger / 数值补间 / 物体恒存 / FLIP 已由 docs/ui-motion/DISTILL.md 覆盖，本片不重复展开。

---

## 1. 流式呈现

### 1.1 Vercel AI SDK 可恢复流（resumable streams）：生成与投递解耦
- 要点：`useChat` 的 `resume: true` 在挂载时 GET `/api/chat/[id]/stream` 续接活跃流；服务端 POST 用 `consumeSseStream` + `resumable-stream` 把流存入 Redis，持久层保存 `activeStreamId`；无活跃流返回 204；多客户端可同时连同一流；流在 Redis 中有可配置过期。关键代价原文明确：续传与 abort 不兼容——关页/刷新触发 abort 会破坏续传机制，需要停止功能时不要启用 resume，且需另设专用 stop 端点。
- 来源：https://app.unpkg.com/ai@6.0.77/files/docs/04-ai-sdk-ui/03-chatbot-resume-streams.mdx （AI SDK 官方文档原文的 unpkg 镜像，ai@6.0.77 包内 docs 文件）
- 定性：一手（官方文档原文）
- 与我方对照：我方 ?after= 是事件级游标续传、无重复，不依赖整流重放；AI SDK 方案是整流级重放 + 外部存储（Redis），且以牺牲 abort 为代价。
- 初判：不借（机制形态）/ 借鉴（其「续传与停止互斥须显式取舍」的文档化口径）——我方游标续传已更细粒度，但应把「续传中停止」的语义像官方一样写死成显式规则，避免两义。
- 证据等级：VERIFIED

### 1.2 生成式 UI 的现行形态：工具部件（tool parts）而非服务端组件流
- 要点：现行生成式 UI = 模型调用工具、客户端按 `part.type`（`tool-<name>`）与 `part.state` 把工具结果渲染为真实组件（卡片/表格/表单）；部件状态机含 input-streaming / input-available / output-available / output-error / approval-requested；运行中应渲染「与目标内容同形的工具专属骨架」而非通用转圈；未知部件类型默认渲染为空是承重约定。AI SDK UI（useChat + 部件）被推荐为生产路径。
- 来源：https://react-saas-course.pages.dev/107-tools-generative-ui-and-retrieval/2-generative-ui-via-tool-parts/
- 定性：二手（课程站转述 AI SDK 文档口径）
- 与我方对照：我方是固定三面（阶段刻度/时间线/预览框）由同一运行状态派生，不做模型选组件的开放式生成式 UI，形态更收敛。
- 初判：不借——我方产物形态固定（应用预览），开放式部件生成无消费点；其「部件四态 + 同形骨架」与我方步骤三态（进行/完成/失败）相比多一个「输入流式中」态，可作状态枚举完备性自查项。
- 证据等级：CLAIMED

### 1.3 streamUI / AI SDK RSC：实验态，官方推荐生产用 AI SDK UI
- 要点：AI SDK RSC 标记为 experimental，其文档推荐生产使用 AI SDK UI 并附迁移指南；AI SDK 7 中「生成式 UI」的含义已收敛为渲染类型化的 tool/data parts，而非 streamUI 的服务端组件流。多篇 2026 年工程文章同向：streamUI 适合原型，生产有重写风险。
- 来源：https://www.developersdigest.tech/blog/streaming-and-generative-ui-for-agents
- 定性：二手（工程博客，文中自述对照 AI SDK 7 文档与迁移指南核验）
- 与我方对照：我方未采用任何 RSC 组件流，与官方生产推荐方向一致（服务端只发事件、客户端固定渲染）。
- 初判：不借——结论与我方现状同向，仅作「未踩坑」的旁证登记。
- 证据等级：CLAIMED

### 1.4 SSE 续传标准语义：Last-Event-ID（WHATWG HTML 标准原文）
- 要点：EventSource 保存最后事件 ID，重连时自动以 `Last-Event-ID` 请求头回送，服务端据此续发；事件 ID 不得含 U+0000/U+000A/U+000D。注意边界：原生 EventSource 无法自定义请求头，该头只在浏览器自动重连时发送，页面重载后 ID 随页面丢失——这正是用查询参数承载游标的合理动因之一。
- 来源：https://html.spec.whatwg.org/multipage/server-sent-events.html
- 定性：一手（标准原文）
- 与我方对照：我方 ?after= 查询参数承载同一语义，且可跨页面重载存活（游标可由客户端持久化），是对标准头机制在 fetch 式消费下的等价适配。
- 初判：不借（已等价实现）——但建议在文档中显式写明「?after= = Last-Event-ID 的查询参数承载」这一对应关系，便于后续对账。
- 证据等级：VERIFIED

### 1.5 SSE 停止重连与重连节奏：204 终止、retry 字段、指数退避
- 要点：标准规定客户端会持续重连，服务端可用 HTTP 204 No Content 令其停止重连；`retry:` 字段设定重连间隔（毫秒）；重连处理模型允许用户代理在连续失败时引入指数退避或等网络恢复，避免压垮已过载的服务端；非 200 或 Content-Type 非 text/event-stream 则连接失败且不再重连。
- 来源：https://html.spec.whatwg.org/multipage/server-sent-events.html
- 定性：一手（标准原文）
- 与我方对照：我方为进程内总线 + 轮询/长连形态未在任务描述中提及 204 终止与退避口径，属可核对项。
- 初判：适配——若我方 SSE 端点尚无「任务终态后以 204/明确终态事件关流 + 客户端退避上限」的成文规则，按标准补齐；这是低成本的协议面对齐。
- 证据等级：VERIFIED

### 1.6 流式 Markdown 渲染：未闭合标记的增量修复
- 要点：Chrome 官方工程文（AI Elements `Response` 组件）：流式期间开启 `parseIncompleteMarkdown`，每收到一个增量块就闭合未闭合的 `**`、`__`、反引号、`~~` 并截断悬空的 `[` 链接起始，使每次增量渲染都干净；同时以 harden-react-markdown 消毒链接与图片。
- 来源：https://developer.chrome.com/blog/prompt-ui-ai-elements-with-vercel-ai?hl=en
- 定性：一手（Chrome for Developers 官方博客，含完整代码）
- 与我方对照：我方不露原始 token 流、正文以折叠字数呈现，增量 Markdown 残缺问题在我方主面不成立；但详细记录页签若渲染流式文本则同型适用。
- 初判：适配——仅当详细记录页签存在流式 Markdown 渲染时借鉴该「增量闭合」做法；主面不借，避免为不存在的问题加机制。
- 证据等级：VERIFIED

### 1.7 首 token 前状态与自动滚动纪律
- 要点：同一官方文：发送后、首 token 前状态为 `submitted`，此时显示 Thinking 微光（shimmer）占位，且用「最后一条消息尚非 assistant」条件防止微光在流开始后重现；自动滚动仅当用户已在底部时跟随，用户上滚阅读时不强拉，并提供回到底部按钮。
- 来源：https://developer.chrome.com/blog/prompt-ui-ai-elements-with-vercel-ai?hl=en
- 定性：一手（Chrome for Developers 官方博客）
- 与我方对照：我方时间线为纵向增长面，「上滚不强拉 + 回到最新入口」同型适用；首步开始前的占位态我方以阶段刻度呈现，形态不同但问题相同。
- 初判：借鉴——时间线自动跟随应加「用户已上滚则暂停跟随 + 回到最新」一条，与官方口径一致，属低成本防打扰项。
- 证据等级：VERIFIED

### 1.8 流式渲染性能：节流、rAF 对齐与布局抖动
- 要点：二手工程资料共识：逐 token 直接渲染会造成主线程长任务与频繁布局；通行做法是按帧节流（requestAnimationFrame 对齐绘制）、throttle 在流期间以固定速率触发副作用、避免读写几何属性交错造成的 layout thrashing、单帧 JS 预算约 10ms（60Hz）、超 50ms 为长任务伤 INP；流式长列表用 content-visibility 跳过屏外布局。
- 来源：https://frontend.thejsdeveloper.com/cheatsheet/0007-rendering-performance-cheatsheet.html
- 定性：二手（工程速查，文内引 web.dev / react.dev / MDN 为据，未逐一回读原文）
- 与我方对照：我方 step.progress 只折叠呈现增量字数（不逐 token 上屏），天然规避了逐 token 渲染的主成本；剩余风险在时间线条目频繁新增时的布局。
- 初判：不借（主面已规避）——仅保留一条自查：时间线高频追加时是否按帧合并上屏，未实测，标 UNOBSERVED 不下结论。
- 证据等级：CLAIMED

---

## 2. 生成进度可视化

### 2.1 Lovable Build mode：可见任务卡 + Details 视图（Timeline / Changes 双页签）
- 要点：官方文档：工作期间任务卡在对话中显示当前步、正在改的文件、正在用的工具（search / web fetch / image generation）与多步进度；点活动卡打开 Details 视图（占据预览区位置），Timeline 页签列全部步骤含工具调用，Changes 页签列文件变更；可随时 stop，已完成改动保留；运行中还可发跟进消息，智能体在下一个自然停点接住而不丢已完成工作。
- 来源：https://docs.lovable.dev/features/agent-mode
- 定性：一手（Lovable 官方文档，页面更新时间 2026-12-04）
- 与我方对照：结构高度同构——我方时间线 ≈ 其 Timeline、人话映射 ≈ 其任务卡、预览设备框 ≈ 其预览区；差异在它把 Details 与预览做成同区切换，我方是三面并置派生。
- 初判：借鉴（一点）——「Details 占预览区位置、二选一切换」可作窄屏形态的备选参考；桌面三面并置不动。其「运行中跟进消息在自然停点接住」与我方无对应面，不借。
- 证据等级：VERIFIED

### 2.2 ChatGPT agent：活动叙述、虚拟浏览器截图、watch mode 与接管
- 要点：OpenAI 帮助中心：agent 以截图「看」虚拟浏览器并据此行动，截图与浏览历史留在对话中；高影响动作需用户确认，某些站点进入 watch mode 需用户监督；需要登录时 agent 暂停并提示用户接管浏览器（Take over browser）；任务完成后可设为周期任务并在 schedules 页管理。
- 来源：https://help.openai.com/en/articles/11752874-chatgpt-agent?silentLogin=done
- 定性：一手（OpenAI 官方帮助中心；本次实读页为 Chat/Work/Codex 合并版，帮助正文中 agent 活动呈现的细节段落以搜索摘要为准，故本条整体标 CLAIMED）
- 与我方对照：我方无「接管/监督」面（全自动口径），但「过程以可回看的产物形态（截图/记录）留在会话里」与我方详细记录页签同向。
- 初判：不借——接管与监督是其人机分工产物，与我方全自动呈现口径不符；仅登记其「过程证据留会话可回看」与我方现状一致。
- 证据等级：CLAIMED

### 2.3 Claude Agent SDK：计划清单即数据——任务工具四态
- 要点：二手教程转述官方文档：Claude 的任务清单不是 UI 而是消息流中的结构化 tool_use（TaskCreate/TaskUpdate 等），每项经历 pending → in_progress → completed / deleted 四态；应用层读这些调用自行绘制进度面；in_progress 时显示的是专为进度展示准备的 activeForm 文案（与清单条目名不同）。
- 来源：https://www.krishnaik.in/ai-tutorials/claude-agent-sdk/todo-tracking
- 定性：二手（教程站转述 Claude Agent SDK 文档）
- 与我方对照：「同一状态、两个文案面」（清单名 vs 进行时人话）与我方人话映射思路同构；我方事件码/人话的双面划分与此一致。
- 初判：借鉴——其「进行时文案独立于条目名、在数据层就分开」值得对照我方人话映射是否在事件定义层就备好进行时文案，而非呈现层临时翻译。
- 证据等级：CLAIMED

### 2.4 智能体呈现三层模型：当前步 / 计划 / 全程轨迹
- 要点：设计工程侧文章归纳：呈现分三层——当前步（一行人话标签 + 计时）、计划（已完成/当前/待办的步骤清单）、全程（多智能体或多调用时的树/泳道/轨迹瀑布，含每步时长与成本）；工具调用呈现为一行卡片（工具名、摘要、状态、耗时），参数与结果一击展开；LangGraph、OpenAI Agents SDK、CrewAI、Vercel AI SDK 都以事件流（id、label、status、起止时间）供数。
- 来源：https://www.affectui.com/guides/show-what-ai-agent-is-doing
- 定性：二手（设计工程博客/组件商文章）
- 与我方对照：我方时间线 + 阶段刻度恰好覆盖其前两层；第三层（成本/轨迹瀑布）我方只在详细记录页签部分对应。
- 初判：借鉴——三层模型可作我方呈现完备性的对照清单；其「工具调用一行卡 + 详情一击展开」与我方折叠呈现已同构，不需新增。
- 证据等级：CLAIMED

### 2.5 Replit Agent：先计划后构建 + 检查点（checkpoint）呈现
- 要点：二手资料转述 Replit 文档：Agent 先给计划（范围、成功判据、步骤、不做项），用户可审改批后再构建；每段工作自动生成 checkpoint（文件 + 对话 + 环境 + 开发库快照），可在历史视图回滚；Agent 4 另有任务看板与并行子智能体呈现。
- 来源：https://vibecodingsecurityrisks.com/assistants/replit/
- 定性：二手（安全评测站转述 Replit 官方文档，文中注明显式出处与查读日期）
- 与我方对照：我方生成前无「计划审改」环节（用户一句话需求直达生成），检查点对应物是我方运行记录/版本面，非同一物。
- 初判：不借——计划审改是其人机协作分工，与我方「用户只给一句话、过程全自动」的口径冲突；检查点回滚属产物版本面，不在本片呈现面范围。
- 证据等级：CLAIMED

---

## 3. 等待体验（长任务，数十秒级）

### 3.1 NN/g 进度指示总则：>1s 要指示、>10s 要 percent-done、假进度反噬
- 要点：NN/g 原文：任何超过约 1 秒的动作要给进度指示；循环动画只适用于 2–10 秒；10 秒以上必须用 percent-done 指示（或步数替代百分数）并给大致时间估计与可停止选项；静态「Loading…」不用；percent-done 的速度变化会被用户察觉，先快后卡在最后 1% 会抵消全部收益，官方建议动画先慢后快、估计宁松勿紧。
- 来源：https://www.nngroup.com/articles/progress-indicators/
- 定性：一手（Nielsen Norman Group 原文实读；NN/g 为设计研究机构，非平台官方，按任务口径作权威二手中的一手原文处理并在此注明）
- 与我方对照：我方 40–45 秒生成远超 10 秒线，现以阶段刻度（步数型 percent-done 的合法替代）+ 时间线对应，未见「总时长估计」面。
- 初判：借鉴——阶段刻度合规；可评估补一句粗粒度总时长预期（如「约一分钟内」级表述），且刻度推进须避免「先快后停」，与官方先慢后快口径对齐。
- 证据等级：VERIFIED

### 3.2 NN/g 长等待五则：完成信息要带上下文、长流程可后台化
- 要点：NN/g 复杂应用长等待原文：①明确已完成量与剩余步数/时间，估不准时用已完成+待办步骤清单代替；②完成弹窗要带上下文（起止时间、总耗时、产出了什么、跳过了什么、相关链接），且不应自动消失；③系统内留笔记面；④历史内容快速重入；⑤长流程允许转后台运行，完成提示须显著可发现。
- 来源：https://www.nngroup.com/articles/designing-for-waits-and-interruptions/
- 定性：一手（NN/g 原文实读，同 3.1 注明）
- 与我方对照：我方完成面有发布成功徽记，但「本次生成耗时/步数小结」未在任务描述中出现；后台化与我方单次生成形态关系弱。
- 初判：借鉴（②）——完成面补一行事实小结（总耗时 + 完成步数）成本低且与官方口径直合；①③④⑤不借或已覆盖（阶段刻度已覆盖①）。
- 证据等级：VERIFIED

### 3.3 NN/g 骨架屏 101：只用于整页加载、<10s、禁空框式
- 要点：NN/g 原文：骨架屏是整页加载专用指示，灰块须摹拟最终页结构；适用时长 <10 秒，<1 秒不要用（闪烁反伤）；过程类任务（上传/转换/生成）不用骨架屏，应用进度条或步骤向导；只显示页框不显示内容线框的 frame-display 式明确不推荐（用户会以为页面坏了）；骨架动画（shimmer/pulse）可能带来分心与无障碍问题。
- 来源：https://www.nngroup.com/articles/skeleton-screens/
- 定性：一手（NN/g 原文实读，同 3.1 注明）
- 与我方对照：我方预览设备框在生成中若以骨架形态占位，属「过程类任务」场景，按此口径骨架不应承担进度表达——我方进度由阶段刻度+时间线承担，骨架只占位则不冲突。
- 初判：不借（口径已合）——仅留一条红线登记：预览框骨架不得被当作进度指示使用，且不得用只有外框、无内容线框的形态。
- 证据等级：VERIFIED

### 3.4 完成庆祝的尺度：按频率与成就大小配额（Apple 口径转述）
- 要点：二手转述 Apple HIG / WWDC 口径：庆祝须挣得（真实进展）、与成就成比例、可跳过、不阻塞下一步；按频率配额——高频动作几乎不动效，核心动作给 ≤300ms 的 subtle 签名，罕见里程碑才给 hero 级编排；错误与严肃内容不庆祝；Reduce Motion 时每个庆祝都要有替代版。
- 来源：https://skillmd.com/skills/dodoxtech/apple-motion-and-delight
- 定性：二手（技能站转述 Apple HIG，未回读 Apple 原文）
- 与我方对照：我方弹簧仅发布成功徽记一处，正是「罕见里程碑单点庆祝」的形态，与该配额口径同向。
- 初判：不借（已合）——仅作旁证：我方单点庆祝不扩散的现状有官方口径支持，后续若有人提议给更多节点加庆祝，以此条为拒斥依据。
- 证据等级：CLAIMED

---

## 4. 动效衔接面（仅我方未覆盖项）

### 4.1 prefers-reduced-motion 的规范口径：WCAG 2.3.3 与 C39/SCR40 技术
- 要点：W3C 原文：SC 2.3.3（AAA）要求交互触发的非必要运动动画可被禁用（essential 除外，定义严格：去掉即根本改变功能/信息且无替代实现）；官方充分技术就是 C39（CSS 中用 prefers-reduced-motion 查询阻止运动）与 SCR40（JS 中读同一查询）；前庭障碍反应可至恶心、偏头痛、需卧床恢复；官方示例正是「页面翻页式转场在 reduce 时关闭」。另注勘误：motion animation 定义已修正为不再排除 blur。
- 来源：https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html
- 定性：一手（W3C/WAI 官方 Understanding 原文实读）
- 与我方对照：我方已有 reduced-motion 降级面；需对照两点：JS 驱动的动效（若有）是否也读同一查询（SCR40 面），以及玻璃/模糊类效果在新定义下是否被当作 motion 处理。
- 初判：适配——把降级面验收口径从「CSS 查一遍」扩为「CSS（C39）+ JS（SCR40）双面 + blur 计入 motion」三项清单，属口径补齐非新增机制。
- 证据等级：VERIFIED

### 4.2 View Transitions API 现状：同文档已 Baseline、跨文档未全，reduced-motion 须手动关
- 要点：二手实读（引 MDN 兼容数据，2026-11-14 查）：同文档 `document.startViewTransition()` 首发版本 Chrome/Edge 111、Safari 18、Firefox 144，已 Baseline newly available（2025-10）；跨文档 `@view-transition { navigation: auto }` 为 Chrome 126、Safari 18.2，Firefox 尚无正式版（仅 preview），须作渐进增强；浏览器不会因 reduced-motion 自动关闭转场，必须手动：JS 侧 matchMedia 命中则跳过调用直跑更新，CSS 侧在 reduce 下把 `::view-transition-group/old/new(*)` 设 `animation: none !important`；view-transition-name 须页面内唯一，否则整场转场被跳过。
- 来源：https://motionlab.one/journal/page-transitions-with-the-view-transitions-api
- 定性：二手（设计工程刊物实读，数据源为 MDN 兼容表与 Chrome 官方文，未直接回读 MDN 原页，故标 CLAIMED）
- 与我方对照：我方未采用 View Transitions（任务给定现状无此项），当前以 CSS token 转场覆盖同面需求。
- 初判：不借（现阶段）——同文档转场对我方单页内状态切换确有对应面，但收益（原生快照形变）相对其约束（唯一命名、快照期不可交互、须自备 reduced-motion 关断）未过收益线；登记为观察项：待跨文档在 Firefox 转正或我方出现明确的卡片→详情形变需求时再评估。
- 证据等级：CLAIMED

---

## 汇总

- 条目数：19（流式 8 / 进度可视化 5 / 等待 4 / 动效衔接 2；编号 1.1–1.8、2.1–2.5、3.1–3.4、4.1–4.2）
- VERIFIED：10（1.1、1.4、1.5、1.6、1.7、2.1、3.1、3.2、3.3、4.1）
- CLAIMED：9（1.2、1.3、1.8、2.2、2.3、2.4、2.5、3.4、4.2）
- 未覆盖声明：Bolt 与 v0 的官方进度呈现文档本轮未取得可实读的一手页，未立条（UNOBSERVED），不以二手评测冒充。
