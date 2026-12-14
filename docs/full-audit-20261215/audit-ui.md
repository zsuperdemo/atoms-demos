# Atoms-Demo 界面全面审计 (分片 A, 2026-12-15)

- 性质: 只读审计, 本片不改代码。每条给证据面 (文件:行 / 截图编号) + 定性 + 严重度 + 修复方向; 无问题面逐项登记。
- 基准: apps/web/DESIGN.md (含动效与光影体系节)、Atoms-原型对齐附录 (34 对齐点, ~/workspace/goals/atoms-demo/files/Atoms-原型对齐附录.md)、docs/ui-shots 与 docs/ui-motion/shots 截图 (同机位两套)。
- 审计对象: apps/web/src 全部 (main.tsx、pages/ProjectListPage.tsx、pages/WorkspacePage.tsx、lib/humanize.ts、lib/api.ts、lib/useTweenedNumber.ts、styles/tokens.css、styles/app.css), packages/shared/src/types.ts (呈现相关契约)。
- 证据分级: 代码面逐行实查 = VERIFIED; 截图面沿两套既有采集 (父线已目检) = VERIFIED (采集面); 运行时行为 (键盘实走、读屏) 本片未实测 = UNOBSERVED, 相关条目按代码面定性并注明。
- 严重度口径: 高 = 核心链路不可用或定案硬口径被破坏; 中 = 定案/附录明确要求未达或判据面未达; 中低 = 数据已备而呈现缺项、模式不完整; 低 = 瑕疵、冗余、陈旧登记。

## 汇总

- 34 对齐点: 与定案一致 26 (含定案不做且界面确无此面 9 点)、漂移 6、缺失 2。
- 审计发现 24 条 (F-UI-01..24): 中 4、中低 2、低 18; 高 0。
- 动效落稿 7 项: 7 项全部在代码面落地并逐项对账通过; 落稿许可的第二处弹簧 (完成态版本标记) 未落, 登记 F-UI-22。

---

## 一、34 对齐点逐项现状核对

| # | 对齐点 | 现状 | 证据面 | 定性 |
|---|---|---|---|---|
| A1 | 产品定位与阶段叙事 | 六阶段刻度与简单核链齐备; Grow 职能无入口 | humanize.ts:35-42 (STAGES); WorkspacePage.tsx:533-546 | 一致 (Grow 不做按定案) |
| A2 | 入口形态 (含示例卡) | 首页大输入框 + 四示例卡点即生成; 工作区左栏另有四示例 chip | ProjectListPage.tsx:130-177; WorkspacePage.tsx:605-610 | 一致 |
| A3 | 需求澄清回合 | clarify-box 独立呈现, 回答/跳过两路, 空回答前端拦截 | WorkspacePage.tsx:558-572, 377-396 | 一致 |
| A4 | 计划产物内容 | 计划卡呈现标题/摘要与实体字段; 技术栈与验收标准按去技术化定案不呈现 | WorkspacePage.tsx:588-637, 640-667 | 一致 (定案口径内) |
| A5 | 计划审批点 (N02 合并确认面) | 仍为 PRD、Spec 两次顺序审批, 非双摘要同屏一次确认 | F-UI-01 | 漂移 |
| A6 | 智能体名单 | 五名 (含检查员), Grow 四名无任何呈现 | humanize.ts:16-24 | 一致 |
| A7 | QA 归属呈现 | 独立 QA 判定保留 (定案); 但呈现层单列检查员头像, 与附录 2.1「不单列 QA 头像」不符 | F-UI-05 | 漂移 (呈现层) |
| A8 | 智能体呈现与指定 | 头像组、@ 指定、带头标记齐备; 检查员单列一项与 N09 不符 | WorkspacePage.tsx:520-531, 540-566; F-UI-05 | 漂移 (部分) |
| A9 | 构建执行形态 | SSE 流式 + 进度折叠 + 流式字数呈现 | WorkspacePage.tsx:238-290, 462-476 | 一致 |
| A10 | 运行中停止 (N06) | 「停下来」入口与 cancelled 终态人话齐备 | WorkspacePage.tsx:398-410, 602-604; humanize.ts:66 | 一致 |
| A11 | 版本卡四要素 (N03/N12) | 描述/测试结果/预览链接三项在; Git 分支未呈现 (契约已有值); 呈现位置为右栏页签而非附录所定左栏 | F-UI-03, F-UI-04 | 漂移 |
| A12 | 预览设备切换 (N04) | 电脑/平板/手机三档, 只改呈现宽度 | WorkspacePage.tsx:686-716 | 一致 |
| A13 | Design 模式点选改元素 | 无此入口 | 全仓 grep 无对应面 | 一致 (定案不做) |
| A14 | Console/Terminal 页签 (N05) | 无独立 Console 页签; 详细记录页签合并原始事件与运行输出, 未按 source 分流呈现 | F-UI-06 | 漂移 |
| A15 | 测试链接与截图反馈 | 预览链接随版本卡落地; 截图反馈无入口 | WorkspacePage.tsx:803 | 一致 (截图反馈定案不做) |
| A16 | 发布形态与地址 | 发布状态与地址呈现齐备; 发布进行中取消边缺失 | F-UI-07 | 漂移 (细项) |
| A17 | 发布安全扫描门 (N16) | 拦截面、清单、重新检查与仍然发布 (绑定被拦版本) 两路齐备 | WorkspacePage.tsx:436-456, 752-777 | 一致 |
| A18 | 发布后视图 | 只做发布状态与地址; Control Center 无 | WorkspacePage.tsx:725-751 | 一致 (定案口径) |
| A19 | 参考文件上传 (N07) | 上传入口、文件列表、时间线事件齐备; accept 未含 .jpeg | F-UI-09 | 一致 (含低瑕疵) |
| A20 | 模型选择 (N08) | 界面无模型档位选择入口 | F-UI-02 | 缺失 |
| A21 | Race Mode | 无入口 | 全仓 grep 无对应面 | 一致 (定案不做) |
| A22 | 生成输出类型 | 只做 Web 应用一路 | 模板与呈现面 | 一致 |
| A23 | Cloud 数据库 | 每项目 Postgres 持久化, 界面侧版本/数据呈现与之无矛盾 | 非界面面 | 一致 |
| A24 | 生成应用认证 (N14) | 平台界面无此面 | — | 一致 (用户 22:28 裁决 N14 不做) |
| A25 | Cloud 支付 | 无支付面 | 全仓 grep 无对应面 | 一致 (定案不做) |
| A26 | 生成应用文件存储 (N13) | 平台界面无此面 | — | 一致 (用户 22:28 裁决 N13 不做) |
| A27 | 应用内 AI 调用 | 未触发, 无入口 | — | 一致 (P3 候选未触发) |
| A28 | 导出自托管 | 界面无 zip 下载/导出入口 | F-UI-08 | 缺失 |
| A29 | 资源限制 (N10) | Settings 化在服务端; 界面无呈现要求 | 非界面面 | 一致 |
| A30 | 定价与 credits | 无计费复刻; 用量以人民币金额人话呈现 | ProjectListPage.tsx:122-127 | 一致 (定案不做) |
| A31 | Dashboard 信息架构 | 项目列表含名称/状态点/版本号/最后编辑时间; 缩略图无 | ProjectListPage.tsx:179-191; F-UI 注 (N15 已裁决不做) | 一致 |
| A32 | 平台登录形态 | 打开即用、静默访客会话, 无登录/注册任何呈现; 旧接口 404 已经全链路二轮 N05 实证 | main.tsx:40-63 | 一致 (注释陈旧见 F-UI-23) |
| A33 | 官方 SDK | 非界面面 | — | 一致 |
| A34 | 增长阶段职能 | 四名增长智能体无呈现 | humanize.ts:16-24 | 一致 (定案不做) |

---

## 二、交互完整性

### 发现

**F-UI-01 (中) 计划确认面未按 N02 合并: 两次顺序审批而非双摘要同屏一次确认**
- 证据: WorkspacePage.tsx:172 (pendingApproval 只取第一个未决审批)、588-637 (确认卡每次只渲染当前 kind 一份)、351-364 (decide 按 kind 分项提交)。用户实际路径: 确认产品计划 -> 再确认搭建方案, 两道卡先后出现。
- 定性: 与附录 2.2/N02 定案 (双摘要同屏、一次确认放行、分项驳回) 漂移; 判定面未减 (两次结构化审批都在), 漂移在呈现形态。计划摘要同屏呈现只在无待决审批时出现 (640-667 plan-card), 不能替代确认时刻的同屏。
- 修复方向: 待决时确认卡同屏渲染 PRD 与 Spec 双摘要 (Spec 未就绪时明示「方案还在写」), 一次确认依次提交两项审批; 分项驳回保留。

**F-UI-02 (中) A20/N08 模型档位选择入口缺失**
- 证据: apps/web/src 全量 grep「模型|model」在 pages 与 api.ts 零命中; 输入区只有需求框、@ 指定、自动确认开关、示例与文件上传 (WorkspacePage.tsx:536-619; ProjectListPage.tsx:130-177)。
- 定性: 附录 N08 (P1) 要求输入区提供模型档位选择、只暴露已实现档位; 服务端按角色分模型已实现 (配置面), 界面入口未落。
- 修复方向: 输入区加档位选择 (映射服务端已实现档位), 未实现档位不出现; 或经用户裁决撤销 N08 并回写附录。二选一须留痕, 不许静默缺失。

**F-UI-03 (中低) A11 版本卡缺 Git 分支呈现: 契约有值、界面未消费**
- 证据: packages/shared/src/types.ts:112-124 (VersionDTO.branch 已在契约); WorkspacePage.tsx:786-815 版本卡只渲染 summary、versionCheckWord、relativeTime、previewUrl 与回滚, 无 branch。
- 定性: 四要素数据契约只落三项呈现; 属「只写不消费」在呈现面的同型问题。
- 修复方向: 版本卡加一行分支呈现 (分支名属详细记录级信息时可放版本卡次级行并注明, 或经裁决把四要素契约修订为三要素并回写附录)。

**F-UI-04 (低) A11 版本呈现位置与附录不符**
- 证据: 附录 2.3/N03 定「左栏呈现」; 实现在右栏「版本」页签 (WorkspacePage.tsx:663, 719-817)。三栏定案中右栏承担预览与版本, 功能无损。
- 修复方向: 回写附录把呈现位置改为右栏版本页签, 消解文档与实现分叉; 不建议为对齐旧文挪动布局。

**F-UI-05 (低) A7/A8 检查员单列头像与呈现, 与附录 2.1/N09 不符**
- 证据: humanize.ts:16-24 (AGENTS 五名含检查员); WorkspacePage.tsx:520-531 (agent-group 渲染五 chips); 时间线与对话中检查员以独立头像与姓名出现 (WorkspacePage.tsx:480-501, 697-713)。
- 定性: 附录定案为头像组四名、QA 以验证阶段呈现。现实现为五名呈现, 且全链路测试二轮已按五名口径验收 (L02 口径变更), 属实现与测试已变更、附录未回写的分叉; 非功能缺陷。
- 修复方向: 二选一留痕: 回写附录 2.1/N09 承认五名呈现 (检查员独立呈现与三态判定独立性同向), 或呈现改回四名 + 验证阶段口径。

**F-UI-06 (低) A14/N05 Console 页签未独立: 详细记录合并呈现**
- 证据: WorkspacePage.tsx:658-668 (页签只有 预览/版本/详细记录); 819-840 (详细记录内含原始事件列表与运行输出 pre, 两者同页签顺序排布, 无 source 分流页签)。
- 定性: N05 要求按 source 分出 Console 页签; 现形态为合并页签, 信息可达但未按定案分流。
- 修复方向: 详细记录内加二级分流 (事件 / 运行输出 两段锚点或子页签) 即达 N05 呈现意图, 或回写附录承认合并形态。

**F-UI-07 (低) A16/N17 发布进行中取消入口缺失**
- 证据: WorkspacePage.tsx:436-456 (publish 为单次请求, 无取消动作); 发布为本地快速动作, 实际暴露窗口小。
- 修复方向: 评估发布耗时后二选一: 补取消按钮与取消转移呈现, 或回写附录将 N17 降为「发布为同步短动作, 不设取消边」并注明理由。

**F-UI-08 (低) A28 zip 导出入口缺失**
- 证据: apps/web/src 全量 grep「下载|download|导出」零命中; 附录 A28 定 zip 下载为交付辅助、P3 随发布批落地, 发布批已完成而导出未落。
- 修复方向: 发布面加「下载这一版」入口 (服务端导出能力另片核对), 或经裁决撤销并回写附录。

**F-UI-09 (低) A19 上传 accept 未覆盖 .jpeg**
- 证据: WorkspacePage.tsx:571-583 accept=".png,.jpg,.md,.txt,.csv"; 附录 N07 白名单为 png/jpg 图与文本类, .jpeg 与 .jpg 同族, 选文件时 .jpeg 文件不可见。
- 修复方向: accept 增 .jpeg (并与服务端白名单逐项对账)。

**F-UI-10 (中) 移动端纵排顺序与 DESIGN 登记不符: 预览被排到最后**
- 证据: DESIGN.md Responsive 定序「当前状态与主动作 -> 预览 -> 进程 -> 对话」; app.css:452-457 (@media 900px 仅改单列, 无 order 调整); WorkspacePage.tsx DOM 序为 左栏 (对话/输入/状态) -> 中栏 (进程) -> 右栏 (预览/版本), 单列后预览落在页面末尾。截图 14-mobile-workspace-done 为完成态对照面 (首屏为左栏内容, 预览不在首屏)。
- 定性: 移动端主链可用 (全链路二轮 V01-V03 通过), 但定案阅读顺序未实现: 移动用户看完成态须滚过整栏对话与进程才到预览。
- 修复方向: 900px 断点内以 grid order 或 flex order 重排: 状态与主动作 (左栏头部+输入区) -> 右栏预览 -> 中栏进程 -> 左栏对话列表; 或经裁决修订 DESIGN 的移动序登记。

**F-UI-11 (中低) 键盘操作模式不完整: 页签无方向键漫游、@ 浮层无 Esc/方向键**
- 证据: WorkspacePage.tsx:658-668 (role=tablist/tab 但无 aria-controls、tabindex 管理与方向键处理, 三页签均可 Tab 到达); 548-566 (@ 浮层为按钮列表, 可 Tab 逐项到达, 但无 Escape 关闭、无方向键选择、输入框内按 Enter 为提交表单而非选中浮层项); docs/ui-fullchain2/FEATURE-MATRIX.md grep「键盘|焦点」零命中 (两轮功能点均未含键盘条目)。
- 定性: 原生 Tab 序基线成立 (全部动作键盘可达), 但 DESIGN Components 的焦点环口径之外, 复合控件的键盘模式未实现且未被测试覆盖; 运行时键盘实走为 UNOBSERVED (本片代码面定性)。
- 修复方向: 页签补方向键漫游 + aria-controls/aria-labelledby 配对; 浮层补 Escape 关闭与上下键+Enter 选择; 功能点矩阵补键盘类条目后再验收。

**F-UI-12 (低) 设备切换按钮高度 36px, 低于 DESIGN 主要可点元素 40px 下限**
- 证据: app.css .seg min-height: 36px; DESIGN.md Components/最高裁决定主要可点元素不低于 40px。页签为 44px (app.css .tab)、主按钮 48px、文字按钮 40px, 均达标, 仅 seg 一处低。
- 修复方向: .seg min-height 改 40px。

**F-UI-13 (低) 工作区首屏加载态与真空态不可分; 应用级错误视图无重试动作**
- 证据: WorkspacePage.tsx:172 (detail 为 null 时 status 派生为 null)、676-680 与 533-546 (数据未回时即渲染「还没有开始」、空阶段刻度与 plan-empty 文案); main.tsx:56 (error 视图只有提示文字, 无重试按钮, 须手动刷新)。
- 修复方向: detail 未回时渲染加载占位 (与空态文案区分); main.tsx 错误视图加「重新加载」按钮调 boot。

**F-UI-14 (低, 观察项) 预览 iframe 无 sandbox 属性**
- 证据: WorkspacePage.tsx:706-708 (iframe 只有 title 与 src)。生成应用预览为独立沙箱进程面, 风险由服务端隔离承担, 本项只登记呈现面事实。
- 修复方向: 与服务端预览隔离口径对账后决定是否加 sandbox 取值; 不在本片定性为缺陷。

**F-UI-15 (低) 状态句同屏双面重复呈现**
- 证据: WorkspacePage.tsx:518 (左栏 rail-status) 与 671 (中栏 status-headline) 渲染同一 statusSentence(status); 同屏两处同句, 与「一幅画」的信息减法口径有出入。
- 修复方向: 左栏只留项目名与阶段刻度, 状态句只在中栏大字呈现; 或左栏改呈现相对时间等不同信息。

### 无问题面登记 (交互)

- 全部主动作可达且有禁用态: 开始生成/示例点即生成/确认与驳回/回答与跳过/停下来/回滚/发布与仍然发布/重新检查/重新打开预览/上传, 均有 disabled 与 busy 守卫 (WorkspacePage.tsx 各 handler; ProjectListPage.tsx:56-107)。
- 空态齐备: 项目列表空态 (ProjectListPage.tsx:166-171)、对话空态 (WorkspacePage.tsx:556)、时间线空态 (716)、版本空态 (814)、预览空位 (708)、记录空态 (836)。
- 错态齐备: 两页 error state 均 role="alert" 人话呈现 (ProjectListPage.tsx:160; WorkspacePage.tsx:619; main.tsx:56)。
- 加载态: 项目列表有「正在加载…」(ProjectListPage.tsx:165); 工作区侧见 F-UI-13。
- 防重复与失败保留输入: 意图 clientId 幂等、生成失败保留需求文本、发布绑定被拦版本 (WorkspacePage.tsx:326-456; ProjectListPage.tsx:44-80), 均为审查修复后形态, 呈现层无回退。
- 触摸面: hover 才出现的操作无关键动作依赖 (回滚/打开这一版为常驻文字按钮, WorkspacePage.tsx:803-810), 与 DESIGN 触摸口径一致。

---

## 三、视觉一致性

### 发现

**F-UI-16 (中) token 消费面判据未达: app.css 存在多处未 token 化裸色值**
- 证据: DESIGN.md 判据先行定「平台 CSS 中裸色值只许出现在 tokens.css 与生成应用模板种子色注入点, 其余文件 grep 命中即未过」。app.css 命中: #fff 多处 (61, 181, 214-215, 275, 285, 338, 375, 385)、rgba(234, 243, 240, *) 至少 8 处 (176, 196, 208, 239, 250 系, 270, 284-286)、深色面错误色 #f0a49c (288, DESIGN 与 tokens 均无此值)、hero 光晕 rgba(255, 209, 138, .5)/rgba(255, 241, 214, 0) (97)、设备框听筒 rgba (384)。check-tokens 只对账 DESIGN 与 tokens.css 两文件, 不覆盖 app.css 消费面, 故该判据长期无机器消费点。
- 定性: 视觉结果未见异常 (取值与 on-inverse 同色, 属 alpha 变体未登记), 但判据面未达且无门守, 后续改色易漏改消费面。
- 修复方向: 把 on-inverse 的 alpha 变体与 #fff、光晕色登记为 token (或在 DESIGN 登记 app.css 允许的派生写法清单), 并把裸色值 grep 扩展进 check-tokens 的检查面。

**F-UI-17 (低) tokens.css 含 DESIGN front matter 未登记的 token**
- 证据: tokens.css:23 (--inverse-raised)、25 (--on-inverse-muted)、29 (--ink-2)、40 (--error-container)、68 (--raised-ring) 在 DESIGN.md front matter 无对应项; DESIGN Agent Guidance 定「token 只许引用 front matter, 缺 token 先在本文件登记」。
- 定性: 真源方向反向漂移 (实现先行、真源未登记)。值本身与定调不冲突。
- 修复方向: 把五项补登记进 DESIGN front matter (含用途), 或收敛删除; 登记后 check-tokens 应对双向差集报警。

**F-UI-18 (低) 阶段刻度完成态颜色与 DESIGN 登记不符**
- 证据: DESIGN.md Components 定「已完成段深青填充, 进行中段琥珀实心点」; app.css:214 完成点用 --status-success 绿, 201 连接线完成填充用 --primary-container 浅色; 进行中琥珀点 (216) 与登记一致。
- 定性: 完成态取语义成功绿属合理呈现, 但与 DESIGN 字面登记分叉, 未回写。
- 修复方向: 二选一留痕: 改回深青填充, 或回写 DESIGN 把完成态登记为成功绿 + 连接线为深青浅容器色。

**F-UI-19 (低) 左栏项目名长串溢出风险**
- 证据: app.css .rail-title (约 168 行) 无 overflow-wrap; 对话正文 (msg p) 与 findings 有 anywhere 兜底, 项目名由需求截断 16 字生成 (ProjectListPage.tsx:137) 时风险低, 但「新建空项目」可输入任意长拉丁串, 在 308px 栏内可能溢出。
- 修复方向: .rail-title 与 .project-card-name 补 overflow-wrap: anywhere, 与既有兜底面齐平。

### 无问题面登记 (视觉)

- 卡片配额成立: 成卡只有计划确认卡 (app.css:294-300 modal 阴影)、设备框 (376-382 overlay 阴影)、发布结果面三处功能主体; 版本卡为无框行 + 发丝分隔 + 最新琥珀竖线 (429-433), 计划摘要无框 (311-314), 项目卡无框静置、hover 浮起 (137-148), 与 Layout 登记逐项相符。
- 一幅画整体观在动效落地后仍成立: 左栏深青与主区纸面以明度差接缝、右栏以 inset 柔和投影接缝 (app.css:157-161), 无硬边框切断; 截图 05/11/14 (ui-motion 套) 对照: 玻璃浮层压深青栏面融合、完成态设备框点亮、移动单列底面连续, 未见积木拼凑回潮。
- 文字完整性: 代码面 overflow-wrap 兜底覆盖对话、时间线、findings、原始事件 (app.css msg p、findings、raw-events); 既有 render_check RC25 四视口 PASS 为父线证据; 本片未发现新的固定高裁切面 (唯一固定高为 iframe 500px 与 console-box max-height 420px, 均为滚动承接, 非裁切)。
- 色彩构成: 每屏至少三层明度在截图 01/03/05 可数 (纸面/卡面/深青面); 琥珀填充每屏至多一个主按钮在截图 01/03/08/12 成立 (徽记与竖线不计, 与判据口径一致)。
- 焦点环: 全局 focus-visible 2px 深青 + 深色面改琥珀亮 (app.css:54-58), 与 DESIGN Components 登记一致; hover 规则全部包在 @media (hover: hover) 内 (grep 全量核对)。
- 智能体身份色: humanize.ts 经 var(--agent-*) 消费 tokens.css:44-48 五色, 与 DESIGN 登记值逐项一致。

---

## 四、文案去技术化复查

### 发现

**F-UI-20 (低) 发布拦截清单在普通视图直出文件路径与代码片段**
- 证据: WorkspacePage.tsx:762-772 (findings 渲染 f.file 原始路径与 f.snippet 原始代码片段, mono 呈现); 规则名已人话化 (scanRuleWord, humanize.ts:249-260)。
- 定性: 版本页签属普通视图; 文件路径与代码片段属 DESIGN「事件码、字段名、英文缩略词只许出现在详细记录页签」的同类面。拦截处置所需信息 (哪一处、什么问题) 中, 路径对普通用户无判断价值。
- 修复方向: 普通视图只呈现人话规则名与所在页面/条目的人话定位, 路径与片段移入详细记录或折叠区。

**F-UI-21 (低) @ 浮层文案性别指代统一用「他」**
- 证据: WorkspacePage.tsx:559 「（这一轮由他带头）」对 Emma 等全部成员同文。
- 修复方向: 改中性表述「（这一轮由这位带头）」或按成员分别呈现。

**F-UI-23 (低) main.tsx 注释与 EG-06 终局不符 (代码注释面)**
- 证据: main.tsx:8-11 注释仍写「P0 邮箱密码接口保留在服务端代码中但不接入界面」; EG-06 已删除注册/登录接口与密码面 (治理二轮), 注释陈旧。
- 修复方向: 注释改写为「平台无账号体系, 会话由静默访客机制建立」。

### 无问题面登记 (文案)

- 事件人话映射覆盖全部进普通视图的事件类型, 未映射类型返回 null 不进普通视图 (humanize.ts:190-247); step 句表、检查词表、状态句表均为完整人话句。
- 对话原文经 humanizeMessage 转换: PRD/Spec/QA/abstain 等术语有句式级与兜底两层替换 (humanize.ts:263-295)。
- 审批与破坏性确认面全人话: 字段类型走 fieldTypeWord、变更影响以「之前填的内容就看不到了」表述 (WorkspacePage.tsx:588-637)。
- 详细记录页签为唯一技术面且有明示「这里是给懂技术的人看的原始记录, 平时不用看」(WorkspacePage.tsx:821), 与 DESIGN 口径一致。
- 用量呈现为人话金额 (ProjectListPage.tsx:122-127); 版本卡检查结果为人话词 (versionCheckWord, humanize.ts:298-306)。
- 残留英文仅智能体名 (Mike/Emma/Bob/Alex, 身份名, 定案保留) 与品牌名, 无英文状态词直出。

---

## 五、动效落稿 7 项逐项对账

| # | 落稿项 | 实现证据 | 呈现证据 | 定性 |
|---|---|---|---|---|
| 1 | tokens 五组增补 (exit/celebrate/spring 采样/stagger/float) | tokens.css:84-97 与 DESIGN front matter motion/elevation 逐值一致; spring 采样串两处逐字相同 | check-tokens 检查 4 (父线证据) | 已实现 |
| 2 | 阶段刻度过渡 + 连接线高度生长 | app.css:199-216 (::after height 300ms 生长、刻度点 300ms 色过渡) | K2-stage-mid 命中中间高度帧 | 已实现 (颜色登记分叉见 F-UI-18) |
| 3 | 页签指示器 transform 旅行 | WorkspacePage.tsx:100-113 (实测位置 + resize 重测); app.css:363-368 (transform/width 300ms) | 06/07 页签落位帧 | 已实现 |
| 4 | 计划卡入场 + 初始批量交错 | app.css:294-302 (card-in 250ms); humanize.ts:171-176 (staggerDelayMs 45/90、上限 6 条/270ms); 投放三处: 时间线批量 (WorkspacePage.tsx:470-476)、示例卡与项目卡 (ProjectListPage.tsx:152, 183) | K1-plan-card-mid 中帧 | 已实现 |
| 5 | 提及浮层玻璃化 (overlay-only 唯一面) | app.css:243-266 (86% 填充 + blur 14px + saturate 1.35 + 亮边 + float 阴影 + @supports 兜底 + 双动画分曲线入场) | 11-mention-popup 深青栏面上可读 | 已实现 |
| 6 | 发布成功反馈序 (弹簧徽记 + 对勾描边序 + 一次性门控) | WorkspacePage.tsx:22-35 (PublishBadge)、146-161 (publishGate 基线/只庆祝一次); app.css:406-421 (badge-pop 550ms spring、check-draw 120ms 延时、420ms 填充落定) | K4 中帧/K5 落定帧 | 已实现 |
| 7 | ola 律数值补间 (流式字数 + 用量金额) | useTweenedNumber.ts:5-8, 43, 78-80 (300ms Hermite、速度快照、rAF 惰性、reduced-motion 直达终值); 接入 ProgressText (WorkspacePage.tsx:38-41) 与首页用量 (ProjectListPage.tsx:20) | K3-streaming; 01 用量落定值 | 已实现 |

**F-UI-22 (低) 落稿许可的第二处弹簧 (完成态版本标记) 未实现**
- 证据: DESIGN.md 动效节定 easing-spring-celebrate「只许用于发布成功徽记与完成态版本标记两处」; 实现只有发布徽记一处消费 (app.css:407); 最新版本标记为静态琥珀竖线 + 徽记文字 (app.css:433, 436-440), 无弹出动效。
- 定性: 落稿两处许可面只落一处; 属未落项, 非违规使用。
- 修复方向: 给「最新」徽记补同曲线弹出 (版本首次成为最新时触发, 门控仿 publishGate), 或回写 DESIGN 把许可面收为一处。

### 降级面核对 (prefers-reduced-motion)

- 全局门 animation/transition 归零在位 (app.css:459-461); 指示器直达定位、交错同时出现由该门自然达成。
- 发布徽记在降级面为全形: .badge-check-stroke 静态 opacity 0、fill opacity 1 (app.css:409-410), 动画归零后呈实心对勾全形, 与 DESIGN 登记「直接全形呈现」一致。
- 数字补间在降级面直达终值 (useTweenedNumber.ts:43)。
- 一处登记与实现形态差: DESIGN 登记 spinner 降级为「静态省略号文案承担等待语义」, 实现为动画归零后的静态圆环 (app.css:350-352 + 459-461), 无省略号文案。影响低 (静态环仍可辨为等待), 登记为 F-UI-22 之后的同级小项: 修复方向为回写 DESIGN 登记为「静态环」或补文案承担, 二选一留痕。(本条编号 F-UI-24)

---

## 六、修复优先级建议 (供父代理归约)

1. 中: F-UI-01 (确认面合并)、F-UI-02 (模型入口或撤销留痕)、F-UI-10 (移动序)、F-UI-16 (token 消费面 + 门扩展)。
2. 中低: F-UI-03 (版本卡分支)、F-UI-11 (键盘模式 + 矩阵补条目)。
3. 低: 其余 18 条, 多数可走「回写附录/DESIGN 消解分叉」与「小步呈现补齐」两路批量处置。
