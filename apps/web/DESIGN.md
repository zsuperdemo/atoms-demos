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
  tertiary: "#E8930C"
  on-tertiary: "#2A1703"
  accent-text-light: "#9A5200"
  accent-text-dark: "#F5B04C"
  neutral: "#F6F2EA"
  surface: "#FBF9F4"
  surface-raised: "#FFFFFF"
  surface-sunken: "#EFEAE0"
  outline: "#C9C2B2"
  outline-variant: "#E3DDCF"
  inverse-surface: "#0D3532"
  on-inverse: "#EAF3F0"
  on-surface: "#1C2422"
  on-surface-muted: "#5C665F"
  error: "#A62B1F"
  on-error: "#FFFFFF"
color-area:
  neutral: 0.34
  surface: 0.30
  surface-raised: 0.14
  inverse-surface: 0.11
  surface-sunken: 0.04
  primary: 0.03
  tertiary: 0.02
  primary-container: 0.015
  error: 0.005
typography:
  h1:
    fontFamily: "IBM Plex Sans, Noto Sans SC, system-ui, sans-serif"
    fontSize: 2rem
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
  raised: "0 1px 2px rgba(19, 60, 55, 0.07), 0 6px 18px rgba(19, 60, 55, 0.08)"
  overlay: "0 12px 32px rgba(19, 60, 55, 0.16)"
  modal: "0 24px 56px rgba(13, 53, 50, 0.28)"
glass-model: none
states:
  hover: "8%"
  focus: "10%"
  pressed: "10%"
motion:
  duration-fast: 120ms
  duration-base: 200ms
  duration-slow: 300ms
  easing-standard: "cubic-bezier(0.2, 0, 0, 1)"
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
---

## Overview

氛围定调: 安静的工作台, 仪器感的精确与纸面的暖意并存。它不是开发者控制台 (不出现事件码、日志腔、英文缩略词), 不是营销落地页 (无大标题排印秀、无装饰渐变), 不是聊天软件 (进程叙述有结构、有阶段刻度)。
三参数登记: 视觉方向 = calm-workbench 精修版 (深青 #13524E 为锚、暖纸面背景、细刻度线与等宽数字的仪器感细节); 密度档 = 高密度工作台 (工作区三栏紧凑排布, 项目页留白); 动效强度档 = 低至中 (状态过渡与流式增量, 无装饰性动画)。
唯一主张 (Operate 面以核心功能点清单形式登记, 逐项列全): 一句话描述生成应用; 示例卡零输入发起; 澄清问答; 产品计划与搭建方案两道确认; 多位智能体协作进程的人话叙述; 生成应用的实时预览与真实交互; 对话迭代与版本回退; 检查结论呈现; 发布前安全检查与发布。
最高裁决: 全部界面文案与交互以「五岁小孩能用」为上限标准 — 不出现技术概念, 每屏一个主动作, 主要可点元素高度不低于 40px, 图标与文字双标注。审美目标与产品化目标冲突时, 产品化优先。
签名场景: 首页入口区的大输入框与光晕带、工作区完成态的设备框点亮、发布成功面 — 三处签名时刻登记如下:
1. 首页入口区: 暖纸面上的大输入框 (圆角 24px、多层阴影、顶部 1px 高光边), 输入框上方一道深青到琥珀的低饱和光晕带 (面积克制、只在入口区出现), 下方三张示例卡以 raised 阴影悬浮, hover 上浮 2px。用户第一眼应记住: 一个大输入框和一句话「说一句话, 做出一个应用」。
2. 生成完成态: 右栏预览进入设备框 (圆角 18px、深色描边、多层阴影、顶部听筒刻线), 版本卡以琥珀点亮边与「最新」徽记标记, 阶段刻度全段填充完成。用户第一眼应记住: 应用已经做好, 出现在像真设备的框里。
3. 发布成功态: 发布区转为成功面 (深青底、琥珀对勾徽记、应用地址以等宽字呈现并可点开)。
高光时刻登记 (四项):
  效果词引用: soft glow (Web 实现面) — 入口区光晕带; 点亮 (light-up, Web 实现面) — 完成态版本卡琥珀边。
  构造法: SM-E2 空态即首屏 (入口区) + SM-I2 单点微交互签名 (完成态点亮、刻度填充)。
  载体: 项目页入口区大输入框与示例卡; 工作区右栏设备框预览与版本卡。
  预期感知效果: 第一眼记住「说一句话就能做出应用」与「做好的应用在设备框里亮起来」。
  对标顶级参照: Lovable 官网首屏输入区 (kage.design 组件拆解 lovable-hero, 2026-12-14 查证); Vercel Dashboard 项目卡状态呈现 (withfudge.com vercel.com 设计拆解, 2026-12-14 查证)。
方向契约存放位置: 本文件即定调真源, 不另存契约文本。

## 风格作用域偏离登记

| 偏离项 | 作用域 (整页或组件名) | 退出条件 |
| --- | --- | --- |
| 左栏深色面 (inverse-surface 整栏) 与主区浅色面并置, 偏离单一底色基线 | 工作区左栏 rail 组件 | 工作区改版废止三栏结构时退出 |
| 琥珀渐变光晕带仅出现在项目页入口区, 其余页面禁用渐变 | 项目页 hero 区 | 入口区改版时退出 |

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
- tertiary: 暖琥珀填充 — 全站唯一主动作按钮、完成点亮边、成功徽记底。填充值。出处: 位于 Notion 警告橙 #D9730D (H 55.7° / L 0.659) 与 Raycast 黄 #FFBC33 (H 80.1° / L 0.836) 之间的暖琥珀带中段 (本值 H 68.6° / L 0.733), 取「需要注意、请行动」的语义带, 不取两家品牌值本身。
- on-tertiary: tertiary 填充上的深棕文字 (亮琥珀配深字, 实测对比 7.04:1)。出处: 对照 Raycast 强调填充的配字口径反面 — 其 #FF6363 配白字仅约 3:1, 本项目改深字保对比。
- accent-text-light: 浅底上的琥珀文字值 — 「最新」徽记文字、主按钮 hover 底。出处: H 58.2° 与 Notion 警告橙同带 (差 2.5°), L 0.515 落入状态带 (见语义色组)。
- accent-text-dark: 深底上的琥珀文字值 — 深青栏面上的强调字与呼吸光点。出处: H 73.3° 近 Raycast 黄带, L 0.805 保证深底对比 (对 inverse-surface 实测约 7:1)。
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
语义色组 (五态; 独立成组, 与主色拉开色相距离且同明度带; 状态一律配图标与文字, 不只靠颜色 — better-accessibility):
| 状态 | 值 | OKLCH H | OKLCH L | 呈现 |
| --- | --- | --- | --- | --- |
| 成功 | #2E7D46 | 150.5° | 0.527 | 对勾图标 + 「已完成 / 检查通过」文字 |
| 进行中 | #13524E (= primary) | 188.7° | 0.399 | 转环图标 + 进行时句 |
| 警告 / 待确认 | #9A5200 (= accent-text-light) | 58.2° | 0.515 | 感叹图标 + 「请你确认」文字 |
| 失败 | #A62B1F (= error) | 29.7° | 0.482 | 叉号图标 + 「出了问题」文字 |
| 中性 | #5C665F (= on-surface-muted) | 155.2° (C 0.016, 近无彩) | 0.499 | 圆点 + 状态词 |
色相间距核验: 成功↔进行中 38.2°, 进行中↔警告 130.5°, 警告↔失败 28.5°, 均 ≥15° (better-colors 同色判定阈); 实心状态标记明度带 L 0.40–0.53。琥珀与警告同带是有意登记: 琥珀在本系统只有一个含义 — 「需要你行动」, 主动作按钮与待确认状态同义, 不构成一色二义。
智能体身份色 (分类色, 非语义色): Mike #2E6DA4 (H 248.0°)、Emma #7A4E9E (H 307.8°)、Bob #13524E (H 188.7°)、Alex #3E7A3A (H 142.5°)、检查员 #A85B12 (H 56.6°); 五色明度齐落 L 0.51–0.55 同带, 色相两两间距 ≥44°, 只用于头像徽记区分身份, 不承担状态语义。
强调色三值制分工: 填充值 tertiary (按钮与徽记底); 浅底文字值 accent-text-light; 深底文字值 accent-text-dark。
中性派生路线: 微染 — 纸面与沉降面带暖黄微染; 染色档登记为微染。
主色出处一句话: primary 与 tertiary 均为品牌自选登记, 但已按上表与参照色板做同色相带 / 同明度带校准, 非孤立自选。

## Typography

字体: IBM Plex Sans + Noto Sans SC 命名栈 (本轮不引外部字体文件, 离线可渲染; 栈内缺失时回落系统无衬线)。数字与时间用 IBM Plex Mono 等宽栈并开 tabular-nums。
字阶: 标题两档 (h1 32px / h2 22px), 正文两档 (body-md 15px / body-sm 13px), 标签一档 (label-caps 12px); 正文下限 13px, 辅助下限 12px, 字重下限 400。层级由字重与颜色承担, 不靠字号堆叠。
中文行高: 正文 1.65, 标题 1.3–1.35; 中文标题字距为正值小量 (0.01em 起), 与拉丁紧缩方向相反。

## Layout

栅格: 4px 基准间距阶梯 (4/8/12/16/24/48)。组间间距至少为组内两倍。
工作区: 三栏 — 左栏 300px 深青面 (对话与输入), 中栏自适应 (进程叙述), 右栏 400px (预览与版本); 栏间以 1px outline-variant 分隔, 左栏深色面与主区浅色面形成明暗分区。
项目页: 内容最大宽 1080px 居中; 入口区居中排布 (标题、输入框、示例卡), 项目区为卡片网格 (最小列宽 300px)。
主对齐登记: 项目页居中 (入口仪式感), 工作区左对齐 (进程阅读)。两面分开登记, 不混用。

## Elevation & Depth

深度口径: 纵深靠多层阴影承担, 结构分隔保留 1px 边框; 边界三级 — 面板外缘最明确 (outline), 面板内区块次之, 列表行以 outline-variant 逐行可辨。
elevation 三档用途: raised — 卡片、示例卡、版本卡 (带顶部 1px 高光内阴影); overlay — 浮层、@ 指定菜单、设备框; modal — 确认类大卡片与对话框。
设备框: 圆角 18px、2px 深青描边、overlay 阴影、顶部居中听筒刻线, 构成「一台真设备」的质感。

## Components

状态清单口径: 每个组件具备默认 / hover / active / disabled / loading 五态; hover 规则包在 @media (hover: hover) 内; 焦点环 2px 深青 + 2px offset。
- button-primary: 琥珀填充, 每屏至多一个; 高度不低于 44px; hover 转深琥珀底白字; active 缩放 0.98; disabled 降饱和并禁点。
- button-secondary: 白底深青字描边, 次级动作; 低频动作 (驳回、回退、停止) 再降一级为纯文字按钮。
- card: 项目卡与版本卡; hover 时边框加深并上浮 2px; 版本卡当前版带琥珀点亮边与「最新」徽记。
- input: 大输入框 (hero-input) 高不低于 96px, 内含提交按钮; 普通输入框高不低于 40px。
- rail: 深青左栏; 其内文字用 on-inverse, 强调字用 accent-text-dark, 智能体徽记用各自专属色圆形底。
- 智能体徽记: 圆形 28px, 专属色底 + 白色首字母 — Mike 青蓝 #2E6DA4、Emma 紫 #7A4E9E、Bob 深青 #13524E、Alex 墨绿 #3E7A3A、检查员 赭石 #A85B12; 色彩只用于区分身份, 不承担状态语义。
- 阶段刻度: 六段 (理解需求 / 写计划 / 定方案 / 动手搭建 / 检查 / 完成), 已完成段深青填充, 进行中段琥珀呼吸光点, 未到段为底槽色; 填充带 300ms 过渡。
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
