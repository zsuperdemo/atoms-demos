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
签名场景 — 签名时刻登记 (三处, 做足):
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

配比依据: 中性与纸面约占九成 (neutral + surface 家族), 深青主色约 3% (栏面、标题、激活态), 琥珀强调不超过 2% (主动作按钮、点亮状态、成功徽记), 错误色只在失败徽记出现。面积真源在 front matter 的 color-area 段。
逐 token 用途:
- primary: 深青品牌锚 — 栏面标题、激活态、链接、阶段刻度已完成段。
- on-primary: primary 填充上的文字 (深青按钮与徽记)。
- primary-container: 深青浅容器 — 选中态底、智能体分组底、刻度底槽。
- on-primary-container: primary-container 上的文字。
- secondary: 次级深青灰 — 次要标题与图标, 不单独成面。
- tertiary: 暖琥珀填充 — 全站唯一主动作按钮、完成点亮边、成功徽记底。填充值。
- on-tertiary: tertiary 填充上的深棕文字 (亮琥珀配深字, 保证对比)。
- accent-text-light: 浅底上的琥珀文字值 — 链接级强调、「最新」徽记文字、主按钮 hover 底色。
- accent-text-dark: 深底上的琥珀文字值 — 深青栏面上的强调字与光点。
- neutral: 暖纸面页底 — 项目页与工作区主区背景。
- surface: 卡片下层与分区底 — 对话区、时间线区背景。
- surface-raised: 抬升面 — 卡片、输入框、设备框内页。
- surface-sunken: 沉降面 — 详细记录区、代码与原始记录底。
- outline: 结构描边 — 卡片外缘、输入框边 (三级边界中最明确一级)。
- outline-variant: 弱分隔线 — 列表行间、卡内分区。
- inverse-surface: 深青暗面 — 工作区左栏整栏、设备框描边。
- on-inverse: inverse-surface 上的文字。
- on-surface: 正文主文字。
- on-surface-muted: 次级文字 — 时间、说明、占位提示。
- error: 失败与危险状态 — 失败徽记、被拦截提示。
- on-error: error 填充上的文字。
强调色三值制分工: 填充值 tertiary (按钮与徽记底); 浅底文字值 accent-text-light; 深底文字值 accent-text-dark。
中性派生路线: 微染 — 纸面与沉降面带暖黄微染, 与深青主色同源于品牌自选; 染色档登记为微染。
主色出处: primary 深青为品牌自选登记 (承接既有版本主色 #13524E, 本轮精修保留); tertiary 琥珀为品牌自选登记 (与深青构成互补的暖强调, 只服务主动作与点亮)。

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
