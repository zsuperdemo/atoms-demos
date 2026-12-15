---
version: alpha
name: atoms-demo-platform
description: "一句话生成应用的工作台界面: 左栏深青导航面、中栏人话进程、右栏设备框预览; 服务对象为不具备技术背景的普通用户。"
colors:
  primary: "#13524E"
  on-primary: "#FFFFFF"
  primary-container: "#DCEBE8"
  on-primary-container: "#0E3B37"
  secondary: "#47635D"
  tertiary: "#E6891D"
  on-tertiary: "#2A1703"
  accent-text-light: "#9B5A0E"
  accent-text-dark: "#FFB340"
  neutral: "#F6F2EA"
  surface: "#FBF9F4"
  surface-raised: "#FFFFFF"
  surface-sunken: "#EFEADE"
  outline: "#C9C2B2"
  outline-variant: "#E3DDCF"
  inverse-surface: "#0D3532"
  inverse-raised: "#14423E"
  on-inverse: "#EAF3F0"
  on-inverse-muted: "#A9C4BD"
  on-surface: "#1C2422"
  on-surface-2: "#43514D"
  on-surface-muted: "#5C665F"
  error: "#A62B1F"
  on-error: "#FFFFFF"
  error-container: "#F9E8E4"
  error-on-inverse: "#F0A49C"
  warning-container: "#FBF0DC"
color-area:
  neutral: 0.335
  surface: 0.30
  surface-raised: 0.14
  inverse-surface: 0.11
  surface-sunken: 0.04
  primary: 0.03
  tertiary: 0.02
  primary-container: 0.015
  warning-container: 0.005
  error: 0.005
typography:
  h1:
    fontFamily: "IBM Plex Sans, Noto Sans SC, system-ui, sans-serif"
    fontSize: 2.25rem
    fontWeight: 650
    lineHeight: 1.3
    letterSpacing: 0.01em
  h2:
    fontFamily: "IBM Plex Sans, Noto Sans SC, system-ui, sans-serif"
    fontSize: 1.375rem
    fontWeight: 650
    lineHeight: 1.35
  body-md:
    fontFamily: "IBM Plex Sans, Noto Sans SC, system-ui, sans-serif"
    fontSize: 0.9375rem
    fontWeight: 400
    lineHeight: 1.65
  body-sm:
    fontFamily: "IBM Plex Sans, Noto Sans SC, system-ui, sans-serif"
    fontSize: 0.8125rem
    fontWeight: 400
    lineHeight: 1.6
  label-caps:
    fontFamily: "IBM Plex Sans, Noto Sans SC, system-ui, sans-serif"
    fontSize: 0.75rem
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: 0.06em
rounded:
  none: 0px
  sm: 6px
  md: 10px
  md-lg: 14px
  lg: 18px
  xl: 24px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  section: 48px
elevation:
  flat: "none"
  card-rest: "inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 1px 2px rgba(19, 60, 55, 0.05)"
  tray-recess: "inset 0 1px 2px rgba(19, 60, 55, 0.08), inset 0 -1px 0 rgba(255, 255, 255, 0.7)"
  hero-rest: "inset 0 1px 0 rgba(255, 255, 255, 0.88), 0 4px 14px rgba(19, 60, 55, 0.08), 0 1px 2px rgba(19, 60, 55, 0.06)"
  btn-primary-rest: "inset 0 1px 0 rgba(255, 255, 255, 0.42), 0 1px 2px rgba(42, 23, 3, 0.14), 0 4px 12px rgba(155, 90, 14, 0.16)"
  btn-primary-press: "inset 0 1px 2px rgba(42, 23, 3, 0.22)"
  raised: "0 1px 2px rgba(19, 60, 55, 0.07), 0 6px 18px rgba(19, 60, 55, 0.08)"
  overlay: "0 12px 32px rgba(19, 60, 55, 0.16)"
  float: "0 8px 24px rgba(19, 60, 55, 0.14), 0 2px 6px rgba(19, 60, 55, 0.08)"
  modal: "0 24px 56px rgba(13, 53, 50, 0.28)"
  ring: "0 0 0 1px #E3DDCF"
glass-model: overlay-only
states:
  hover: "8%"
  focus: "10%"
  pressed: "10%"
motion:
  duration-fast: 120ms
  duration-exit: 150ms
  duration-base: 200ms
  duration-slow: 300ms
  duration-celebrate: 550ms
  easing-standard: "cubic-bezier(0.2, 0, 0, 1)"
  easing-celebrate: "linear(0.000, 0.054 5%, 0.179 10%, 0.335 15%, 0.494 20%, 0.639 25%, 0.762 30%, 0.858 35%, 0.930 40%, 0.980 45%, 1.012 50%, 1.029 55%, 1.037 60%, 1.038 65%, 1.035 70%, 1.030 75%, 1.023 80%, 1.017 85%, 1.012 90%, 1.008 95%, 1.004 100%)"
  stagger-step: 45ms
deprecated: {}
components:
  button-primary:
    backgroundColor: "{colors.tertiary}"
    textColor: "{colors.on-tertiary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md-lg}"
    padding: 12px
  button-primary-hover:
    backgroundColor: "{colors.accent-text-light}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.md-lg}"
    padding: 12px
  button-secondary:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.primary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md-lg}"
    padding: 12px
  card:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.lg}"
    padding: 20px
  input:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.md}"
    padding: 12px
  hero-input:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.xl}"
    padding: 20px
  rail:
    backgroundColor: "{colors.inverse-surface}"
    textColor: "{colors.on-inverse}"
    rounded: "{rounded.none}"
    padding: 16px
  # pair: text=colors.on-surface-muted on bg=colors.neutral
  caption-on-neutral:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.none}"
    padding: 8px
  publish-live:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-inverse}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.lg}"
    padding: 16px
  warning-banner:
    backgroundColor: "{colors.warning-container}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md-lg}"
    padding: 16px
---

## Overview

氛围定调: 安静的工作台, 仪器感的精确与纸面的暖意并存。它不是开发者控制台 (不出现事件码、日志腔、英文缩略词), 不是营销落地页 (无大标题排印秀、无装饰渐变), 不是聊天软件 (进程叙述有结构、有阶段刻度)。
三参数登记: 视觉方向 = 简约大气 (`calm-workbench` 收敛版) — 深青 #13524E 为锚、暖纸面背景、细刻度线与等宽数字的仪器感细节; 简约优先于装饰: 惊艳来自比例、留白、材质与色彩关系, 不来自效果堆叠; 大气构成 = 大留白、大字阶落差、宽松行高、少量大面积色块分区, 禁止小碎元素密集铺满。密度档 = 高密度工作台 (仅工作区, 靠结构不靠碎件); 动效强度档 = 低 (仅状态过渡与流式增量, 无装饰性动画、无呼吸发光)。
唯一主张 (Operate 面以核心功能点清单形式登记, 逐项列全): 一句话描述生成应用; 示例卡零输入发起; 澄清问答; 产品计划与搭建方案两道确认; 多位智能体协作进程的人话叙述; 生成应用的实时预览与真实交互; 对话迭代与版本回退; 检查结论呈现; 发布前安全检查与发布。
最高裁决: 全部界面文案与交互以「五岁小孩能用」为上限标准 — 不出现技术概念, 每屏一个主动作, 主要可点元素高度不低于 40px, 图标与文字双标注。审美目标与产品化目标冲突时, 产品化优先。
签名场景: 首页入口区的大输入框与光晕带、工作区完成态的设备框点亮、发布成功面 — 三处签名时刻登记如下:
1. 首页入口区: 暖纸面上的大输入框 (圆角 24px、多层阴影、顶部 1px 高光边), 输入框上方只留一层同色相 (琥珀) 的淡晕, 由深至浅一档过渡 (禁多色渐变), 下方示例以无框条目排布, hover 才浮起阴影。用户第一眼应记住: 一个大输入框和一句话「说一句话, 做出一个应用」。
2. 生成完成态: 右栏预览进入设备框 (圆角 18px、深色描边、多层阴影、顶部听筒刻线), 最新版本以「最新」徽记与一段琥珀竖线标记 (不成卡), 阶段刻度全段填充完成。用户第一眼应记住: 应用已经做好, 出现在像真设备的框里。
3. 发布成功态: 发布区转为成功面 (深青底、琥珀对勾徽记、应用地址以等宽字呈现并可点开)。
高光时刻登记 (四项):
  效果词引用: soft glow (Web 实现面) — 入口区光晕带; 点亮 (light-up, Web 实现面) — 完成态版本卡琥珀边。
  构造法: SM-E2 空态即首屏 (入口区) + SM-I2 单点微交互签名 (完成态点亮、刻度填充)。
  载体: 项目页入口区大输入框与示例卡; 工作区右栏设备框预览与版本卡。
  预期感知效果: 第一眼记住「说一句话就能做出应用」与「做好的应用在设备框里亮起来」。
  对标顶级参照: Lovable 官网首屏输入区 (kage.design 组件拆解 lovable-hero, 2026-12-14 查证); Vercel Dashboard 项目卡状态呈现 (withfudge.com vercel.com 设计拆解, 2026-12-14 查证)。
方向契约存放位置: 本文件即定调真源, 不另存契约文本。

## anyone 梳理 (本批施工的分析真源, 2026-12-14)

### 矛盾分析
主要矛盾: 技术化呈现 (事件码、术语、浏览器默认控件) 与产品化目标 (普通人一眼会用) 的矛盾 — 全部施工优先级按此排序: 先消灭技术化呈现 (事件人话映射、文案去技术化、控件样式层), 再做质感与惊艳。
次要矛盾与处置路线:
| 矛盾 | 处置路线 |
| --- | --- |
| 信息密度 vs 易读 | 工作区保持高密度, 但密度只给结构 (栏位、刻度、时间线), 文字一律完整句与大字阶; 项目页降密度换第一眼焦点 |
| 惊艳 vs 克制 | 惊艳只投三处签名时刻 (入口、完成、发布), 其余面执行减法; 强调色面积上限 5.5% 不为惊艳突破 |
| 长内容 vs 版面 | 版面让位于内容: 容器不固定高、文本自然换行撑高 (文字完整性硬门), 版面滚动承接长内容, 不裁切 |
| 参照顶级感 vs 本项目定调 | 借参照的布局规律与组件形态, 色值回技能库色板与本文件 token; 冲突时产品化口径最高 |

### 分类归类 (四类问题与验收)
| 类 | 本批具体问题 | 处置 | 验收方式 |
| --- | --- | --- | --- |
| 结构类 | 三栏无层次、列表页大面积空白、预览无设备框 | 深青左栏与浅主区明暗分区、卡片网格、设备框、确认大卡片 | render_check 双视口截图逐条对照 |
| 色彩类 | 全屏一种淡青灰、无强调、无状态色 | 60-30-10 构成、Amber Glow 强调 ramp、语义五态组 | validate_design --strict-contrast + 色板对照表 |
| 文案类 | 事件码直出、PRD/Spec/QA 等术语、状态英文词 | humanize 呈现层映射、术语表替换、状态全中文词 | 无技术词扫描 (主要视图 DOM 文本 grep 清单) |
| 交互类 | 主动作不明、示例要点两步、反馈缺失 | 每屏一个琥珀主按钮、示例卡点即生成、状态图标与动效反馈 | 浏览器终检全程走查 + 5 秒可懂自查 |

### 判据先行 (逐面可查, 与四工具门并列)
- 视觉焦点唯一性: 每屏截图中琥珀填充元素至多 1 个主按钮 (徽记与点亮边不计), 多出即未过。
- 色彩层次: 每屏可数出至少 3 层明度 (纸面 / 卡面 / 深青面或沉降面), 数不出即未过。
- token 覆盖率: 平台 CSS 中裸色值 (十六进制/rgb) 只许出现在 tokens.css 与生成应用模板的种子色注入点, 其余文件 grep 命中即未过。
- 参照对应: 每块界面在「参照出处」表有对应行, 终检截图逐块一句话说明对应关系, 缺行即未过。
- 第一眼 5 秒可懂: 每张终检截图自查 — 普通人能否在 5 秒内说出这屏能做什么、该点哪里; 说不出即未过。
- 文字完整性 (零容忍硬门): 主要视图全部可见文本节点无溢出 (scrollWidth>clientWidth 或 scrollHeight>clientHeight 的节点清单为空), 双视口各跑一遍; 长文本用例 (30+ 字项目名、超长需求句、长解说、长字段名与长数据值) 逐例截图验不溢出不挤压; 生成应用模板同门 (单元格换行, 不撑破布局)。

## 风格作用域偏离登记

| 偏离项 | 作用域 (整页或组件名) | 退出条件 |
| --- | --- | --- |
| 左栏深色面 (inverse-surface 整栏) 与主区浅色面并置, 偏离单一底色基线 | 工作区左栏 rail 组件 | 工作区改版废止三栏结构时退出 |
| 琥珀同色相淡晕仅出现在项目页入口区, 其余页面禁用渐变 | 项目页 hero 区 | 入口区改版时退出 |

## Colors

配比依据 (60-30-10 构成, 面积真源在 front matter 的 color-area 段, 本段只登记构成与理由):
| 构成 | 目标 | 本项目登记值 | 承担 token |
| --- | --- | --- | --- |
| 主导面 | 60% | 64% | neutral 暖纸面 + surface 分区底 |
| 辅助面 | 30% | 30.5% | surface-raised 卡面 + inverse-surface 深青栏面 + surface-sunken + primary-container |
| 强调面 | 10% | 5.5% | primary 填充 3% + tertiary 琥珀 2% + error 0.5% |
强调面低于 10% 是有意登记: Operate 面执行「填充色每屏只标一个主动作」(better-colors), 且有 Raycast 先例 (其界面约 98% 无彩色, 强调色只作标点); 不许为凑 10% 扩大琥珀面积。
冷暖平衡: 暖侧 = 纸面中性 (OKLCH 色相 84–89°) 与琥珀 (58–73°); 冷侧 = 深青主色 (188°) 与深青暗面; 暖底冷锚的对比构成全站色彩关系, 中性面不偏蓝灰 (与 Linear 2024 改版「向暖灰移」的方向一致)。
明度阶梯 (中性 ramp, OKLCH L 实测; 每步有角色, 浅端步距细于中段 — better-colors 阶梯口径; 结构对照 Vercel Geist 灰阶的「每步一角色」: 100 默认底 / 200 悬停底 / 400 默认边 / 900 次级字 / 1000 主字, vercel.com/geist/colors 官方页 2026-12-14 查证):
| 台阶 | 值 | OKLCH L | 角色 |
| --- | --- | --- | --- |
| surface-raised | #FFFFFF | 1.000 | 卡面、输入面 (最高台阶) |
| surface | #FBF9F4 | 0.982 | 分区底 |
| neutral | #F6F2EA | 0.962 | 页底 |
| surface-sunken | #EFEADE | 0.938 | 沉降面、详细记录底 |
| outline-variant | #E3DDCF | 0.897 | 弱分隔线 |
| outline | #C9C2B2 | 0.815 | 结构描边 |
| on-surface-muted | #5C665F | 0.499 | 次级文字 |
| on-surface | #1C2422 | 0.252 | 正文 |
| inverse-surface | #0D3532 | 0.300 | 深青暗面 (独立暗台阶, 不与浅阶梯混排) |
逐 token 用途与出处 (出处为公开设计系统取值或公开拆解记录, 查证于 2026-12-14):
- primary: 深青品牌锚 — 栏面标题、激活态、链接、阶段已完成段。出处: 与 Notion 语义 teal #0F7B6C (OKLCH H 180.0°) 同色相带 (本值 H 188.7°, 差 8.7°), 明度压低一档至 L 0.399 以承载白字 (实测对比 8.96:1); 角色结构对照 Geist teal 阶梯的实心填充步。
- on-primary: primary 填充上的文字。出处: Geist「实心高对比填充配白字」的通用口径。
- primary-container: 深青浅容器 — 选中态底、用户消息气泡、刻度底槽。出处: 由 primary 同色相同源派生 (微染路线)。
- on-primary-container: primary-container 上的文字。出处: 同上派生。
- secondary: 次级深青灰 — 次要标题与图标, 不单独成面。出处: primary 色相带内的降饱和步。
- tertiary: 暖琥珀填充 — 全站唯一主动作按钮、完成点亮边、成功徽记底。填充值。出处 (库内定版): better-colors 技能库 palak-pastels.md 的 Amber Glow 阶梯 700 步 #E6891D (H 62.3° / L 0.714), 按该库步角色口径 (500–600 实心填充、700–900 深步文字) 落位填充角色; 外部校准为辅: 与 Notion 警告橙 #D9730D (H 55.7°) 同语义带。
- on-tertiary: tertiary 填充上的深棕文字 (亮琥珀配深字, 实测对比 7.04:1)。出处: 对照 Raycast 强调填充的配字口径反面 — 其 #FF6363 配白字仅约 3:1, 本项目改深字保对比。
- accent-text-light: 浅底上的琥珀文字值 — 「最新」徽记文字、主按钮 hover 底。出处 (库内定版): Amber Glow 阶梯 900 步 #9B5A0E (H 62.1° / L 0.531), 按该库步角色口径落位深步文字角色, 对 surface 实测 5.17:1。
- accent-text-dark: 深底上的琥珀文字值 — 深青栏面上的强调字与呼吸光点。出处 (库内定版): Amber Glow 阶梯 500 步 #FFB340 (H 73.2° / L 0.820), 对 inverse-surface 实测 7.49:1。
- neutral: 暖纸面页底。出处: 与 Notion 暖中性同族 — 其页底 #F7F6F3 / 块底 #F1F1EF (L 0.958) 同为暖灰 (H 约 90°), 本值 H 84.6° / L 0.962, 暖度略增以配深青。
- surface: 卡片下层与分区底。出处: 同 Notion 暖中性族, 位于其白面与页底之间的一步。
- surface-raised: 抬升面 — 卡片、输入框、设备框内页。出处: 各参照面共同的最高台阶 (纯白)。
- surface-sunken: 沉降面 — 详细记录区底。出处: 对照 Notion 块底 #F1F1EF 的角色, 明度再降一步与页底拉开。
- outline: 结构描边 (三级边界中最明确一级)。出处: 角色对照 Geist gray 400「默认边」步。
- outline-variant: 弱分隔线 — 列表行间、卡内分区。出处: 对照 Notion 边框 #E3E2E0 的角色与明度带 (L 约 0.90)。
- inverse-surface: 深青暗面 — 工作区左栏整栏、设备框描边。出处: primary 同色相 (H 188.0°) 的暗步; 「侧栏比主区暗一档」为 Linear 2024 改版的公开口径 (doc-hub ui-research 记录), 本项目放大为整栏暗面以满足明暗分区令。
- on-inverse: inverse-surface 上的文字。出处: 与 on-primary 同为深底白字口径。
- on-surface: 正文主文字。出处: 对照 Notion 正文 #37352F (L 0.329, 暖黑) 与 Geist gray 1000「主字」步; 本值 L 0.252 更深一档, 保长文对比 (实测 15.85:1)。
- on-surface-muted: 次级文字 — 时间、说明、占位提示。出处: 对照 Notion 次级字 #787774 (L 0.569) 与 Geist gray 900「次级字」步; 本值 L 0.499, 对 surface 实测 5.34:1。
- error: 失败状态 — 失败徽记、被拦截提示。出处: 与 Notion 错误红 #E03E3E (H 25.4°) 同色相带 (本值 H 29.7°), 明度压入状态带 L 0.482。
- on-error: error 填充上的文字。出处: 深红配白字的通用口径 (实测约 6:1)。
- inverse-raised: 深青暗面上的抬升步 — 左栏滚动条、栏内浮起元素底。出处: inverse-surface 同色相的抬升一步 (2026-12-15 全链路梳理 F-UI-17 补登记, 此前实现已用、登记缺位)。
- on-inverse-muted: 深青暗面上的次级文字 — 文件输入提示、栏内弱信息。出处: on-inverse 的降明度步 (同 F-UI-17 补登记)。
- on-surface-2: 正文与次级之间的中间文字步 — 弱标题、表单标签。出处: on-surface 与 on-surface-muted 之间的插值步 (同 F-UI-17 补登记)。
- error-container: 错误提示的浅底容器 — 发布拦截面底。出处: error 的浅染派生 (同 F-UI-17 补登记)。
- error-on-inverse: 深青暗面上的错误文字 — 左栏错误提示专用 (浅底 error 在深面对比不足)。出处: error 色相带的浅步 (同 F-UI-17 补登记)。
- warning-container: 琥珀浅底警示容器 — 发布提醒清单、待复扫清单与部分未查清状态提示带底色 (#1C2422 正文实测 13.7:1, #9B5A0E 警示字实测 4.78:1, 均过 AA 4.5:1)。出处: tertiary 琥珀色相带的极浅微染步 (UI-01 补登记)。
语义色组 (五态; 独立成组, 与主色拉开色相距离且同明度带; 状态一律配图标与文字, 不只靠颜色 — better-accessibility):
| 状态 | 值 | OKLCH H | OKLCH L | 呈现 |
| --- | --- | --- | --- | --- |
| 成功 | #2E7D46 | 150.5° | 0.527 | 对勾图标 + 「已完成 / 检查通过」文字 |
| 进行中 | #13524E (= primary) | 188.7° | 0.399 | 转环图标 + 进行时句 |
| 警告 / 待确认 | #9B5A0E (= accent-text-light) | 62.1° | 0.531 | 感叹图标 + 「请你确认」文字 |
| 失败 | #A62B1F (= error) | 29.7° | 0.482 | 叉号图标 + 「出了问题」文字 |
| 中性 | #5C665F (= on-surface-muted) | 155.2° (C 0.016, 近无彩) | 0.499 | 圆点 + 状态词 |
色相间距核验: 成功↔进行中 38.2°, 进行中↔警告 126.6°, 警告↔失败 32.4°, 均 ≥15° (better-colors 同色判定阈); 实心状态标记明度带 L 0.40–0.53。琥珀与警告同带是有意登记: 琥珀在本系统只有一个含义 — 「需要你行动」, 主动作按钮与待确认状态同义, 不构成一色二义。
智能体身份色 (分类色, 非语义色): Mike #2E6DA4 (H 248.0°)、Emma #7A4E9E (H 307.8°)、Bob #13524E (H 188.7°)、Alex #3E7A3A (H 142.5°)、检查员 #A85B12 (H 56.6°); 五色明度齐落 L 0.51–0.55 同带, 色相两两间距 ≥44°, 只用于头像徽记区分身份, 不承担状态语义。
强调色三值制分工: 填充值 tertiary (按钮与徽记底); 浅底文字值 accent-text-light; 深底文字值 accent-text-dark。
中性派生路线: 微染 — 纸面与沉降面带暖黄微染; 染色档登记为微染。
选色来源与候选筛选 (技能库优先, 2026-12-14 盘点): 候选全部来自 ui-aesthetic 与 better-colors 技能库自带素材, 外部产品色板只作校准参照, 不作取值来源。
| 候选 | 出处文件 | 主色构成 | 筛选结论 |
| --- | --- | --- | --- |
| Amber Glow 琥珀阶梯 | better-colors/palak-pastels.md (10/10) | 琥珀十步 (H 62–79°), 300 代表步 L 0.875 / C 0.066 | 选为强调 ramp: 暖、步角色齐全 (浅步作光晕、中步填充、深步文字) |
| 暖纸智识工作台 / Notion 暖白协作 / Claude 暖陶纸感 | ui-aesthetic/references/styles-registry.md (工作台型 / 产品站型) | 暖白纸底 + 低饱和点缀 | 选为底色气质来源: 暖中性打底与本项目纸面 ramp 同族 (H 84–89°, 与库内代表步同彩度带 C 约 0.06) |
| Sage Green / Sage Meadow 绿阶梯 | better-colors/palak-pastels.md (01/10, 07/10) | 绿十步 (H 约 149°) | 备选色板 (见下), 本轮未选 |
| Baby Blue 蓝阶梯 | better-colors/palak-pastels.md (02/10) | 蓝十步 (H 236°) | 排除: 过冷, 科技蓝灰气质与亲和定位冲突 |
| Lavender Mist / Haze / Indigo Dusk 紫阶梯 | better-colors/palak-pastels.md (03/08/09) | 紫十步 (H 294–310°) | 排除: 紫色带模板化联想, 且三族彼此在 15° 同色阈内, 区分度差 |
| Mint Breeze 薄荷阶梯 | better-colors/palak-pastels.md (05/10) | 高彩度亮绿 (500 步 #4DE880) | 排除: 过艳, 长时间盯看不适 |
| Rose Blush 粉阶梯 | better-colors/palak-pastels.md (06/10) | 粉十步 (H 348°) | 排除: 偏甜, 与工作台的信任感不合 |
| Linear 极光暗夜 / Raycast 绯红效率 / 极简暗色研发工作台 | ui-aesthetic/references/styles-registry.md | 深暗底 + 单点强强调 | 排除: 过暗, 长时间使用疲劳, 与暖纸定调冲突 |
| Palak 渐变库 11 套 | better-colors/palak-gradients.md | 四步渐变 (含 Coral Velvet / Terracotta Dusk 暖系) | 不采用: 暖系两套含珊瑚与梅子色, 超出本项目色板; 入口光晕改用 Amber Glow 浅步 (100/200) 单色相淡出, 不构成多色渐变 |
筛选判据逐项: 低饱和中明度舒适带 (强调 ramp 代表步 C 0.066 / L 0.875, 落位后填充步 C 0.156 例外登记为短时注视的主动作面); 暖中性打底 (纸面 H 84–89°); 主色沉稳 (见下); 强调温暖 (琥珀带 58–79°)。
深青 #13524E 的库内位置依据: 库内无 teal 阶梯; 本值 H 188.7° 位于 Sage Green (149°) 与 Baby Blue (236°) 之间未被占用的 teal 位, 彩度 C 0.062 与库内各 ramp 代表步 C 0.066 同带 (低饱和沉稳), 明度 L 0.399 低于代表步 — 按 palak 步角色口径, 这是该色相的「深步」位 (700–900 步角色: 承载文字与大面积沉稳面), 与本值的用途 (栏面、标题、白字填充) 一致。据此保留 #13524E 为主色锚, 不替换。
备选色板 (登记未选): Sage Green 主色方案 — 主色取 Sage Green 700 #3F7A3D (H 143.2° / L 0.524, 白字实测 5.17:1), 强调仍用 Amber Glow, 纸面不变。未选原因: 其色相与语义色组的成功绿 (H 150.5°) 仅差 7.3°, 落入 15° 同色阈, 主色与「成功」状态同色, 违反一色一义; 且绿色带行业联想偏窄。启用条件: 语义成功色改带 (如改用 teal 表成功) 后可重议。
主色出处一句话: primary 与 tertiary 均为品牌自选登记, 但已按上表与参照色板做同色相带 / 同明度带校准, 非孤立自选。

## Typography

字体: IBM Plex Sans + Noto Sans SC 命名栈 (本轮不引外部字体文件, 离线可渲染; 栈内缺失时回落系统无衬线)。数字与时间用 IBM Plex Mono 等宽栈并开 tabular-nums。
字阶: 标题两档 (h1 36px / h2 22px), 正文两档 (body-md 15px / body-sm 13px), 标签一档 (label-caps 12px); 正文下限 13px, 辅助下限 12px, 字重下限 400。层级由字重与颜色承担, 不靠字号堆叠。
中文行高: 正文 1.65, 标题 1.3–1.35; 中文标题字距为正值小量 (0.01em 起), 与拉丁紧缩方向相反。

## Layout

版面总口径 (一张画布, 2026-12-14 融合校准): 全屏共用一个连续底面 — 底色、光感统一; 分区不靠盒子边框, 靠明度差、留白与柔和光影过渡。相邻区块色块不硬碰: 明度/色温从左到右连续过渡 (深青栏面 → 纸面主区 → 略沉的右栏)。
分隔去实体化: 三栏之间与区块之间不用硬边框线切断 — 接缝方式逐处登记: 左栏与主区之间 = 明度差 (深青对纸面, 无线); 主区与右栏之间 = 右栏内侧柔和投影 (光影过渡); 区块之间 = 留白 (组间至少 24px) 或低透明发丝线 (仅时间线行间与页签下沿)。滚动区与固定区同面同色, 接缝只以阴影深度区分。
卡片配额: 成卡只许三处功能主体 — 计划确认卡、预览设备框、发布结果面; 其余信息 (对话、时间线、阶段、计划摘要、版本列表、项目列表) 一律无框落在画布上, 以排版、明度差与色彩组织。表单控件与浮层 (输入框、菜单) 的描边不计入卡片配额, 它们是器物不是盒子。
栅格: 4px 基准间距阶梯 (4/8/12/16/24/48)。组间间距至少为组内两倍。
工作区: 三栏 — 左栏 308px 深青面 (对话与输入), 中栏自适应 (进程叙述), 右栏随屏宽伸展 clamp(408px, 36vw, 720px) (预览与版本 — 产出物所在, 宽屏上不让生成应用挤在窄框里); 左栏深色面与主区浅色面形成明暗分区。
项目页: 内容最大宽 1080px 居中; 入口区居中排布 (标题、输入框、示例条目), 项目区为无框网格 (静置无边无影, hover 浮起)。
主对齐登记: 项目页居中 (入口仪式感), 工作区左对齐 (进程阅读)。两面分开登记, 不混用。

## Elevation & Depth

深度口径: 统一正上方顶光向量 L=(0, -1, 0.6) (x=0, 180° 垂直入射), 全部阴影向下投射、全部表面高光落在顶部 1px 倒角边。纵深靠多层阴影承担, 结构分隔保留 1px 边框; 边界三级 — 面板外缘最明确 (outline), 面板内区块次之, 列表行以 outline-variant 逐行可辨。
elevation 档位用途:
- tray-recess: 首页入口大输入框外侧沉降托盘 (Tray-in-Card), 5px 内边距同心圆角托起主输入面。
- hero-rest: 沉降托盘内的主输入卡面, 顶部 1px 白色高光 + 双层向下微影。
- card-rest: Clean Precision 静置表面 (示例卡、项目卡), 保障非悬停触摸屏与静置视图的可辨物理质感, hover 时升至 float 档。
- btn-primary-rest / btn-primary-press: 琥珀主按钮的顶光倒角静置与按下阻尼内陷态。
- raised: 抬升徽记与已发布结果面 (带顶部 1px 高光内阴影)。
- float: 浮动菜单 (提及浮层) 与卡片悬停抬升态。
- overlay: 设备框与重要浮层。
- modal: 确认类大卡片与对话框。
设备框: 圆角 18px、2px 深青描边、overlay 阴影、顶部居中听筒刻线与只读浏览器地址状态条, 构成「一台真设备」的质感。

## 动效与光影体系 (2026-12-15 增补, 来源: docs/ui-motion/DISTILL.md 14 库蒸馏)

总律六条 (出处见 DISTILL.md): ①空间变化走物理 (弹簧), 色与透明度走曲线永不走弹簧 (motion); ②可被中途改目标的动效必须可重定向且速度连续, 关键帧动画只许单次序列 (ola / motion); ③缓动是命名系统, 全站一条主缓动, 逐属性可分曲线 (shifty / TweenJS / affectui); ④交错只为传达层级, 非均匀步进、总量封顶、只投低频入场 (anime / affectui); ⑤物体恒存, 状态间变形与旅行优先于消失重现 (manim Transform / motion layoutId); ⑥呈现是状态的确定函数, 同一进程的多面由同一状态派生、同步变化, 循环动效逐个登记停驻条件 (motion-canvas / TweenJS / lottie 播放语义)。强度档维持「低」: 常规上限 300ms, 唯一越帽例外为下方登记的庆祝时刻 (550ms, 仅发布成功一处)。

### 动效 token 体系

时长阶梯 (front matter motion 段为真源): micro 级颜色变化 120ms (duration-fast) / 退场 150ms (duration-exit, 退场短于入场) / 状态变化 200ms (duration-base) / 面板与尺寸变化 300ms (duration-slow) / 庆祝时刻 550ms (duration-celebrate, 登记例外)。
曲线角色: easing-standard cubic-bezier(0.2, 0, 0, 1) 是全站唯一常规曲线 — 入场、退场、状态变化共用, 退场靠更短时长区分而非换曲线 (affectui 一条主缓动的纪律; 与其 --aui-ease 同族)。逐属性分曲线只许一处: 浮层入场时 transform 走 standard、opacity 走 linear (shifty 逐属性缓动)。
弹簧的 CSS 等价: CSS 无真弹簧。常规面用 cubic-bezier(0.2, 0, 0, 1) 作 ζ=1 (临界阻尼、无过冲) 的替身 (better-motion 口径)。唯一过冲面为发布成功徽记的弹出: ζ=0.72 (bounce 0.28, 在 Apple 一次性庆祝上限 0.3 内; 理论过冲 3.8%), 以 linear() 采样点列近似 (token easing-celebrate, 采样近似而非弹簧本体, 550ms 落定), 只许用于发布成功徽记一处签名时刻 (2026-12-15 全链路梳理 F-UI-22 收口: 完成态版本标记未用弹簧, 许可面随实现收为一处)。
交错: 步进 token stagger-step 45ms, 非均匀取 45/90 交替, 只投三处低频入场 — 时间线初始批量回放 (上限 6 条, 总偏移上限 270ms)、示例条目、项目条目; 实时单条到达不交错 (anime stagger 分布设计 + affectui 交错入场)。

### 状态过渡规范

- 面板切换 (页签内容面): 新面 200ms 淡入 + 上移 4px 落定; 旧面不做退场动画 (内容替换面以新面入场承担连续性); 新面在切换指令后立即开始, 不等待 (anime 编排重叠量口径的 CSS 简化形)。
- 页签指示器旅行: 下划指示器为独立元素, 以 transform 平移 + 宽度过渡在页签间旅行 (300ms, easing-standard), 不逐页签各自显隐 (物体恒存, manim / motion layout 思想)。
- 阶段刻度步进: 刻度点与连接线的状态色变化带 200ms 过渡; 连接线的完成填充以高度过渡生长 (上→下), 不瞬间换色 (manim Create 的生长序)。
- 时间线入场: 单条到达 = 200ms 淡入 + 上移 6px (现行 tl-in); 初始批量回放按交错规范错峰; 条目内容 (文字、数值) 到达即终态, 不做逐字动画。
- 流式呈现: 「已生成约 N 字」的数字以数值补间平滑跟随目标值 — 300ms 三次 Hermite 补间, 中途目标更新时以当前速度为新段初速、到达速度为 0 (ola 速度连续律), rAF 惰性求值、无后台循环; 进度类呈现 (阶段刻度、字数、用量) 全部由运行状态派生, 禁独立时钟动画 (总律⑥)。
- 数字平滑: 用量金额在数值变化时以同一补间钩子平滑过渡 (300ms), 不滚动数位、不逐位翻牌 (affectui rolling numbers 的克制形: 平滑跟随而非表演)。
- 设备框尺寸切换: 现行 300ms max-width 过渡保留, 为物体恒存的既有实例 (同一台设备变形到新尺寸)。

### 光影体系

单一光源: 全站光源为正上方偏左; 阴影一律向下投, 表面高光一律落在顶边; 任何组件不得自拟光向 (lume 光源一等对象的形式化迁移)。
阴影分层 (front matter elevation 段为真源): raised — 静置卡面 (含顶部 1px 高光内阴影); float — 浮动菜单与弹出层 (新增档, 介于 raised 与 overlay 之间); overlay — 设备框与重要浮层; modal — 确认类大卡片。层级只升不跳: 同一元素同一时刻只取一档。
表面高光: 浅色 raised 面带 inset 0 1px 0 白 65% 顶高光 (现行 token); 深青面上的元素以 inset 0 1px 0 白 8% 为顶高光上限, 不发光、不外晕。
浮层玻璃面 (glass-model: overlay-only 的适用面): 只许提及浮层 (@ 指定菜单) 一处 — 它是功能浮层且压在深青栏面上, 玻璃化后与栏面融合为一幅画; 四参数齐备: 填充 = surface-raised 86% 不透明 + backdrop blur 14px + saturate 1.35; 亮边 = 1px 内侧白 55%; 阴影取 float 档; 底色兜底 = backdrop-filter 不可用时回落纯色 surface-raised。内容层、卡片、导航禁用玻璃。退出条件: 若浮层内文字对比在渲染验收中不达标, 回落纯色并把 glass-model 改回 none。

### 微交互目录 (触发 / 规则 / 反馈 / 循环与停驻)

| 元素 | 触发 | 规则 | 反馈 | 循环与停驻 |
| --- | --- | --- | --- | --- |
| 按钮 | 按下 | 全局 active 规范 (项目既定 0.98) | 缩放 0.98, 120ms | 单次, 无循环 |
| 页签 | 点击切换 | 指示器旅行 300ms; 内容面淡入 | 指示器平移 + 新面淡入上移 | 单次 |
| 阶段刻度 | 运行状态推进 | 色变 200ms 过渡; 连接线高度生长 | 当前阶段实心点, 已完成段成功绿点、连接线浅深青填充 | 随状态, 无独立循环 |
| 时间线条目 | 事件到达 | 单条淡入上移; 批量交错 45/90 | 新条目浮现落定 | 单次; 流式期间 spinner 为唯一持续动效 (0.9s 线性旋转, 进程结束即停) |
| 流式字数 | 进度事件 | ola 速度连续补间 300ms | 数字平滑跟随 | 随事件, 运行结束停在终值 |
| 提及浮层 | 输入 @ | 入场 200ms: transform standard 曲线 + opacity linear, transform-origin 在浮层底边 (从输入框长出) | 浮层浮现 + float 阴影 + 玻璃面 | 关闭即消失, 无退场动画 (移除不承载信息) |
| 计划确认卡 | 计划就绪 | 入场 250ms: 淡入 + 上移 8px + 缩放 0.98→1 (大面入场缩放下限) | 卡片落定 + modal 阴影 | 单次 |
| 发布成功 | 发布完成 | 徽记以 easing-celebrate 弹出 (550ms); 对勾描边生长 300ms 后填充落定 (描边→填充序) | 徽记弹出 + 对勾画成 + 结果面淡入 | 一次性庆祝, 不循环、不呼吸 |
| 破坏性确认面 | 破坏性变更检出 | 与计划卡同入场规范 | 卡片落定 | 单次 |

### prefers-reduced-motion 降级面

全局门现行有效 (animation / transition 归零)。降级面共三面, 缺一不算完整降级: CSS 动画与过渡、JS 驱动的补间与交错、backdrop blur (降级时浮层回落纯色底, 见浮层玻璃面节)。逐项替代登记: 指示器旅行 → 直接定位 (无平移); 弹簧弹出 → 150ms 淡入; 对勾描边 → 直接全形呈现; 数字补间 → 直接终值; 交错 → 全部同时淡入; spinner → 静态环承担等待语义 (动画归零后保留环形轮廓与边框色, 不旋转)。

## Components

状态清单口径: 每个组件具备默认 / hover / active / disabled / loading 五态; hover 规则包在 @media (hover: hover) 内; 焦点环 2px 深青 + 2px offset。
- button-primary: 琥珀填充, 每屏至多一个; 高度不低于 44px; hover 转深琥珀底白字; active 缩放 0.98; disabled 降饱和并禁点。
- button-secondary: 白底深青字描边, 次级动作; 低频动作 (驳回、回退、停止) 再降一级为纯文字按钮。
- card: 只限三处功能主体 (见 Layout 卡片配额); 项目与版本以无框条目呈现, hover 才浮起阴影; 最新版本以「最新」徽记与琥珀竖线标记。
- input: 大输入框 (hero-input) 高不低于 96px, 内含提交按钮; 普通输入框高不低于 40px。
- rail: 深青左栏; 其内文字用 on-inverse, 强调字用 accent-text-dark, 智能体徽记用各自专属色圆形底。
- 智能体徽记: 圆形 28px, 专属色底 + 白色首字母 — Mike 青蓝 #2E6DA4、Emma 紫 #7A4E9E、Bob 深青 #13524E、Alex 墨绿 #3E7A3A、检查员 赭石 #A85B12; 色彩只用于区分身份, 不承担状态语义。
- 阶段刻度: 六段 (理解需求 / 写计划 / 定方案 / 动手搭建 / 检查 / 完成), 已完成段成功绿点、连接线浅深青填充, 进行中段琥珀实心点 (无呼吸发光), 未到段为底槽色; 填充带 300ms 过渡。
- 时间线条目: 头像徽记 + 完整人话句 + 相对时间; 新条目淡入上浮 200ms; 状态图标 (进行中转环 / 完成对勾 / 失败叉号) 与文字双标注。

## Do's and Don'ts

Do:
- 每屏只设一个琥珀主按钮, 文案为动词开头的人话 (如「确认, 开始搭建」「发布应用」)。
- 时间线与对话只呈现人话句; 事件码、字段名、英文缩略词只许出现在「详细记录」页签内。
- 示例卡点击即发起生成, 不要求先输入文字。
- 数字、时间、版本号用等宽数字呈现。
Don't:
- 禁全屏单一淡色 — 左栏深色面与主区浅色面必须并置; 命中即回改布局。
- 禁渐变文字、禁紫蓝渐变; 光晕带只许入口区一处且低饱和; 命中即删除该处渐变。
- 禁原生裸控件观感 (原生 select/checkbox/date 必须有样式层包裹); 命中即补样式层。
- 禁纯图标按钮; 命中即补文字标注。
- 禁卡中卡; 命中即拆平。

## Responsive

断点按内容阈值: 宽度低于 900px 时工作区三栏改为单列纵排 (顺序: 当前状态与主动作 → 预览 → 进程 → 对话), 项目页网格转单列。
触摸: 主要可点元素高度不低于 40px, 主按钮 44px; hover 才出现的操作在触摸面改为常驻次级文字按钮。
移动端预览设备框保留圆角与描边, 宽度随容器收缩。

## Pages Overrides 约定 (R9-3 N4, Master + Overrides 文件形态) — 单点真源 (R-15)

本文件是 Master (全局真源)。多页项目在同目录建 `pages/<page>.md`:
每页文件只写偏离 Master 的部分, 无偏离的节逐节明写「无覆盖, 用 Master」,
不许留空猜测; 页级不出 token (防双真源, token 只在 Master 级)。
检索顺序: 建页先读 Master → 查 pages/<page>.md →
有偏离则覆盖、无则全用 Master; 页级与 Master 冲突时点名登记,
不许静默以页级盖全局。本项目当前无页级覆盖文件。

## 方向契约旁注 (R10-1 T-4, 试行)

方向契约不写进本文件; 本项目未另存方向契约, 定调以 Overview 登记为准。

## Agent Guidance

先读本文件再动手; token 只许引用 front matter, 禁止在代码里新造色值/字号; 缺 token 时先在本文件登记再使用; 改 token 先跑 validate_design.py 再交付。
Read Order:
1. 先读 front matter token 层 (数值真源), 再读 Overview 定调与三参数登记。
2. 再读 Colors / Typography 理由层, 核强调色三值与覆盖率登记。
3. 再读 Components 与 Do's and Don'ts, 最后读 Responsive 与本段。
Design Highlights (最易漏的决定):
- 琥珀只许出现在主动作、点亮与成功三处, 其余位置出现即违规。
- 普通视图零技术词; 事件码只进「详细记录」。
- 每屏一个主动作; 驳回、回退、停止一律次级文字按钮。
- 左栏深色面与主区浅色面的明暗分区不许抹平。
- 主要可点元素高度不低于 40px, 主按钮 44px。
封闭词表: 生成代码只许引用本文件 front matter 已定义的 token; 缺角色时先回本文件增补 token。

## 参照出处

逐块查证于 2026-12-14, 来源为公开设计拆解与产品文档; 借鉴边界: 借布局规律、组件形态、间距与色彩关系, 不借品牌色与商标元素; 与定调冲突时以「五岁小孩能用」口径为最高裁决。

| 界面块 | 参照产品 | 参照的具体面 | 借鉴点 | 不借点 | 查证来源 |
| --- | --- | --- | --- | --- | --- |
| 项目页入口区 (大输入框 + 示例卡) | Lovable | 官网首屏: 居中单列、约 720px 内容宽、大圆角输入面板 (约 600×100px、白面、细边、克制阴影)、占位文案在框内左上 | 大输入框即主动作的构图; 输入框下放可点示例; 暖米色底 | 蓝紫粉渐变光场与其品牌色; 40px 以上营销标题排印 | kage.design/component/lovable-hero (组件拆解含尺寸与色值); opendesignmd.com/designs/lovable-dev (底色 #f7f4ed 记录) |
| 项目页入口区 (示例的形态) | Bolt | 官网首屏: 输入卡即行动点, 下方一排「从示例开始」的入口块 | 示例以小卡横排、点一下即开始 | 深色近黑底与电蓝光晕 (与暖纸面定调冲突) | kage.design/designs/bolt-new-landing-page (结构拆解); blog.logrocket.com Bolt 使用指南 (首页元素清单) |
| 工作区三栏与进程叙述 | Atoms 原型本体 | 三栏布局 (左对话 / 中进程 / 右预览) 与六阶段推进 | 栏位分工与阶段推进结构 (本项目原型对齐附录已定案) | 原型的裸事件码呈现 (本轮以人话句替代) | 本仓库 docs 与 goals/atoms-demo/files/Atoms-原型对齐附录.md |
| 工作区密度与侧栏处理 | Linear | 侧栏比主区暗一档; 约 32px 行高、13px 紧凑字; 单一强调色只点主动作与激活态; 层级靠 1px 半透明边与亮度差, 不靠重阴影 | 左栏压暗让主区优先; 行节奏与等宽数字; 强调色克制 | 深色全屏主题; 键盘优先交互 (本产品面向鼠标与触摸用户) | uigrammer.com/teardowns/linear (结构与数值拆解); github.com/CasualOffice/doc-hub ui-research (32px 行 / 13px 字 / 侧栏压暗记录) |
| 计划确认面 | v0 (Plan Mode) | 先出计划、经批准才动手的确认门: 计划含做法、步骤与待确认问题, 批准后才执行 | 确认卡呈现计划要点 + 唯一批准主按钮 + 修改意见回路 | 其开发者语汇 (文件清单、技术栈罗列) — 本项目确认卡只呈现用户可判断的内容 (做什么、有哪些页面、记录哪些信息) | community.vercel.com「From Prompt to Plan」(Plan Mode 流程); mowgli.ai PRD 工具评测 (Plan Mode 批准门记录) |
| 生成应用模板 (表单/表格/按钮) | Notion / Airtable | 数据应用观感: 白面、充足留白、细分隔线、状态以彩色小徽记呈现、表格行悬停高亮、表单字段带标签纵排 | 标题带 + 卡片表单 + 成体系表格 (行分隔、悬停、状态徽记) | 两者的品牌色与专有图标; 复杂视图切换器 | super.so/blog/notion-vs-airtable (视图与表单对比); professionalstoolkit.com Airtable Interfaces (元素清单: 列表、记录详情、表单、按钮) |
| 项目卡片网格与状态呈现 | Vercel Dashboard | 卡片网格: 状态以小圆点 + 一词呈现而非整卡染色; 每屏一个实心主按钮、其余幽灵按钮; 卡片 6px 圆角、1px 发丝边、无默认阴影、hover 边加深 | 状态点 + 人话状态词; 主按钮唯一性; 卡片边与 hover 口径 (本项目圆角按自身 token 放大) | 近黑底色与蓝色强调 (品牌色不借) | withfudge.com/share/vercel.com-design (色板与卡片记录); designmotionhq 设计拆解 (状态点、一屏一主按钮五条决定) |

## 回写校准留痕 (2026-12-01 时序裁决)

| 日期 | 偏离项 | 定调原值 → 成品值 | 理由 | 裁决者 |
| --- | --- | --- | --- | --- |
| 2026-12-14 | 初版定调 | 无 → 本文件初版 | 平台此前无 DESIGN.md, 本轮按三参数与三条追加口径新建 | 定调人 (本轮施工) |
| 2026-12-14 | 简约大气与版面融合校准回改 | 多色光晕 → 单色相淡晕; 呼吸光点 → 实心点; 项目卡/版本卡/计划摘要去框; 栏间接缝去硬线 | 按 23:50 与 23:51 两条最终校准回改已施工部分, 清单见 anyone 梳理节判据与交接包 | 定调人 (本轮施工) |
| 2026-12-14 | 琥珀三值换库内定版 | tertiary #E8930C → #E6891D; accent-text-light #9A5200 → #9B5A0E; accent-text-dark #F5B04C → #FFB340 | 按选色来源口径改取技能库 palak-pastels.md Amber Glow 阶梯 700/900/500 步, 对比实测 6.51 / 5.17 / 7.49 均不低于原值口径 | 定调人 (本轮施工) |
| 2026-12-15 | 动效与光影体系增补 | 无动效体系成文 → 新增「动效与光影体系」节 + motion/elevation token 增补 (duration-exit/celebrate、easing-spring-celebrate、stagger-step、float 档) + glass-model none → overlay-only (仅提及浮层一处) | X 帖 14 库深读蒸馏 (docs/ui-motion/DISTILL.md) 的落地设计面; 零新增依赖, 强度档维持低, 庆祝时刻为唯一越帽登记例外 | 定调人 (本轮施工) |
| 2026-12-15 | 全链路梳理回写 (F-UI-17/18/22/24、B23) | colors 补登记 inverse-raised / on-inverse-muted / on-surface-2 / error-container / error-on-inverse 五键 + elevation 补 ring 档; 阶段刻度完成态登记「深青填充」→「成功绿点 + 连接线浅深青填充」; 弹簧许可「两处」→「一处 (发布成功徽记)」; spinner 降级登记「静态省略号文案」→「静态环」; 降级面补三面清单 (CSS / JS / blur) | 五项均为登记与实现分叉: 实现已经用户截图验收且形态自洽, 分叉在登记侧, 按实证回写登记侧并留痕; token 补登记使 check-tokens 双向差集可全覆盖 | 定调人 (全链路梳理施工) |
| 2026-12-15 | 光学触感与对称栅格升级 | 新增 elevation 光学五档 (card-rest / tray-recess / hero-rest / btn-primary-rest / btn-primary-press); 入口区采用沉降托盘嵌卡 (Tray-in-Card); 示例区改 4 列/2 列对称 CSS Grid; 示例卡与项目卡改 Clean Precision 静置底边与顶光微影; 粗指针设备主要控件统一 44px 触控高度 | 统一顶光向量 L=(0,-1,0.6) 与双材质质感, 消除窄屏 2+1+1 不对称折行并补齐触摸屏静置示能 | 定调人 (Stage 2 web-craft) |
