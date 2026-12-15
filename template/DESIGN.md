---
version: alpha
name: atoms-generated-app-template
description: "生成应用模板设计真源: 暖纸面底与白色圆角卡片, 支持项目级种子主色与自动 AA 对比度守护, 零外部字体与零阻塞弹窗。"
colors:
  primary: "#13524E"
  on-primary: "#FFFFFF"
  primary-container: "#E6F2EF"
  on-primary-container: "#0E3B37"
  secondary: "#4A4F45"
  tertiary: "#6C4610"
  on-tertiary: "#FFFFFF"
  accent-text-light: "#13524E"
  accent-text-dark: "#9CD4CE"
  neutral: "#F7F4EE"
  surface: "#FBFAF6"
  surface-raised: "#FFFFFF"
  surface-sunken: "#FAF7F0"
  outline: "#D9D2C2"
  outline-variant: "#E7E1D2"
  on-surface: "#232720"
  on-surface-2: "#4A4F45"
  on-surface-muted: "#5A6158"
  error: "#A62B1F"
  on-error: "#FFFFFF"
  error-container: "#F9E8E4"
  warning-container: "#FBF6E8"
color-area:
  neutral: 0.43
  surface-raised: 0.36
  surface: 0.10
  surface-sunken: 0.04
  primary: 0.035
  primary-container: 0.01
  tertiary: 0.005
  error: 0.005
  error-container: 0.01
  warning-container: 0.005
typography:
  h1:
    fontFamily: "system-ui, -apple-system, PingFang SC, Microsoft YaHei, sans-serif"
    fontSize: 1.3125rem
    fontWeight: 650
    lineHeight: 1.35
  body-md:
    fontFamily: "system-ui, -apple-system, PingFang SC, Microsoft YaHei, sans-serif"
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.6
  body-sm:
    fontFamily: "system-ui, -apple-system, PingFang SC, Microsoft YaHei, sans-serif"
    fontSize: 0.8125rem
    fontWeight: 400
    lineHeight: 1.5
  label-caps:
    fontFamily: "system-ui, -apple-system, PingFang SC, Microsoft YaHei, sans-serif"
    fontSize: 0.75rem
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: 0.05em
rounded:
  none: 0px
  sm: 6px
  md: 8px
  lg: 14px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 14px
  lg: 16px
  xl: 24px
elevation:
  flat: "none"
  raised: "0 1px 2px rgba(35, 39, 32, 0.05), 0 8px 22px rgba(35, 39, 32, 0.06)"
  ring: "0 0 0 1px #E7E1D2"
states:
  hover: "8%"
  focus: "10%"
  pressed: "10%"
motion:
  duration-fast: 120ms
  duration-base: 200ms
  easing-standard: "cubic-bezier(0.2, 0, 0, 1)"
deprecated: {}
components:
  header-band:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.h1}"
    rounded: "{rounded.none}"
    padding: 24px
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: 12px
  button-secondary:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 8px
  card:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.lg}"
    padding: 20px
  table-header:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.label-caps}"
    rounded: "{rounded.none}"
    padding: 10px
  feedback-banner:
    backgroundColor: "{colors.primary-container}"
    textColor: "{colors.on-primary-container}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: 12px
  error-banner:
    backgroundColor: "{colors.error-container}"
    textColor: "{colors.error}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: 12px
  truncation-banner:
    backgroundColor: "{colors.warning-container}"
    textColor: "{colors.tertiary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.none}"
    padding: 12px
---

# 生成应用模板 DESIGN.md (受保护文件, 定案 5.4 M1)

## Overview
- 氛围定调: 清晰、克制的数据应用单页工作台模板 (对齐 Notion / Airtable 式轻量表单、实时统计条与数据表观感), 暖纸面与白色顶光倒角圆角卡片构成分区, 不引外部字体与装饰特效。
- 唯一主张: 让普通用户打开即可完成数据的新增、搜索筛选、实时聚合统计、编辑、删除与 CSV 导出, 且每次操作都有即时、无阻塞的内联反馈。
- 签名场景: 顶部项目主色标题带配暖纸底三段工作台 (实时 KPI 统计条 + 录入表单卡 + 含搜索/筛选胶囊/排序/CSV 导出的斑马纹数据表卡), 布尔徽记支持行内一键切换, 编辑时表单一键回填并在同操作条切出「保存修改 / 取消编辑」。
- 高光时刻: 无高光 — 本模板属于纯操作面 (Operate) 数据应用, 刻意省去装饰性动效与光晕以保持高频录入时的视觉稳定与零干扰。

## Colors
- 主导与表面色: `neutral` (#F7F4EE) 作页面暖纸底; `surface-raised` (#FFFFFF) 作表单与表格白卡及输入框底; `surface` (#FBFAF6) 作表头浅底; `surface-sunken` (#FAF7F0) 作表格偶数行斑马纹底。
- 边框与文字色: `outline` (#D9D2C2) 作输入框与次按钮边框; `outline-variant` (#E7E1D2) 作卡片细边框; `on-surface` (#232720) 作正文与单元格主字; `on-surface-2` (#4A4F45) 作表单字段标签字; `on-surface-muted` (#5A6158) 作表头与空态提示字。
- 主色与强调三值: `primary` (#13524E, 运行时由 `Spec.design.primaryColor` 种子派生) 用于标题带、主提交按钮与「是」布尔徽记; `on-primary` (#FFFFFF, 若种子主色与白字对比度 < 4.5:1 则自动切换深字 `#1C2422`) 保证 AA 对比度; `accent-text-light` (#13524E) 与 `accent-text-dark` (#9CD4CE) 分别承担浅底与深底的强调文字; `secondary` (#4A4F45) 用于次级操作与弱徽记。
- 容器与状态色: `primary-container` (#E6F2EF) 配 `on-primary-container` (#0E3B37) 呈现成功内联反馈; `error-container` (#F9E8E4) 配 `error` (#A62B1F) 呈现错误内联提示 (`on-error` #FFFFFF 供危险填充态); `warning-container` (#FBF6E8) 配 `tertiary` (#6C4610, `on-tertiary` #FFFFFF) 呈现 200 条记录截断提示条。

## Typography
- 字体栈: 仅使用系统字体 (`system-ui, -apple-system, PingFang SC, Microsoft YaHei, sans-serif`), 零出网、零 FOIT。
- 字阶与数字: 标题带 `h1` 21px (1.3125rem / 650), 正文与表格 `body-md` 14px (0.875rem), 标签与按钮 `body-sm` 13px (0.8125rem), 表头 `label-caps` 12px (0.75rem / 600)。
- 数值与日期: 整数/小数列启用 `font-variant-numeric: tabular-nums`; 日期字段在表格中统一渲染为「YYYY年M月D日」(如 `2026年1月5日`), 编辑回填输入框时转回 `YYYY-MM-DD`。
- 文字完整性: 标题、标签与单元格一律 `overflow-wrap: anywhere`, 长内容自然换行撑高, 禁止截断或撑破布局。

## Layout
- 居中限宽 `880px`, 页面内边距 `20px 16px 36px`, 模块间距 `16px` (8 的倍数)。
- 表单采用自适应网格 `repeat(auto-fill, minmax(200px, 1fr))` 与 `14px` 间距; 布尔字段 `.check-field` 横排居中 (`min-height: 40px`) 对齐相邻输入框; `.form-actions` 占满整行 (`grid-column: 1 / -1`)。
- 密度支持 `comfortable` (默认) 与 `compact` 两档, 由 `Spec.design.density` 选择。

## Elevation & Depth
- 页面底与表头保持 `flat` 无阴影; 表单卡与表格卡使用两层柔和 `raised` 阴影配 1px `ring` 边框 `#E7E1D2` 形成清晰纸面层级。

## Components
- `header-band`: 顶部主色整幅标题带, 内含应用名与单行使用提示, 自动校验前景色对比度 >= 4.5:1。
- `card` / 表单控件: 白卡圆角 `14px`, 输入框高 `40px` 圆角 `8px`, 焦点环 `2px solid primary`。
- `button-primary` / `button-secondary`: 提交按钮高 `42px` 与取消编辑按钮并排置于 `.form-actions`; 表格行操作 `.ops` 弹性排布 (`gap: 8px`), 按钮最小高度 `36px` (移动端 `40px`), 删除按钮悬停切换危险色 `#A62B1F`; 提交与删除期间禁用按钮防连点。
- `feedback-banner` / `error-banner` / `truncation-banner`: 零 `alert()` 阻塞弹窗; 成功反馈 `role="status"` 3 秒淡出, 错误提示 `role="alert"` 展示服务端 `error.message`; 表格首屏展示「正在加载…」; 达到 200 条上限或 `truncated: true` 时在表底显示截断提示条。

## Do's and Don'ts
- Do: 始终对用户派生的应用名与字段标签做 HTML 转义, 并用 `form.elements.namedItem(name)` 读取表单控件。
- Do: 在主色明度偏高时自动切换深色前景字, 保持标题带、主按钮与布尔徽记满足 WCAG AA 4.5:1。
- Don't: 严禁使用阻塞式 `alert()` / `confirm()`, 严禁引入外部字体/CDN, 严禁静默截断超过 200 条记录而不提示。

## Responsive
- 桌面端表单按 `minmax(200px, 1fr)` 自动多列排布, 表格外层容器允许 `overflow-x: auto` 横向滚动兜底。
- 窄屏 (`<= 640px`) 下表单自动收敛单列, 表格行内次按钮最小触控高度抬升至 `40px`, 操作列自动换行不拥挤。

## Agent Guidance
- 生成 Agent (Alex) 不可修改本文件与模板 token; 页面样式只许引用本文件登记的色值、字阶、圆角与组件结构。
- 主色唯一动态入口为 `Spec.core.design.primaryColor`; 严禁自造未登记的强调色、渐变或玻璃拟态背景。
