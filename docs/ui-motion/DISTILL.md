# UI 动效库深读蒸馏 (14 库) — Atoms-Demo 界面优化输入

来源: X 帖 @nikosolenne「静态界面已死」所列 14 个仓库, 2026-12-15 逐库实读 README 与核心文档 (GitHub 及官方文档面)。
方法: anyone 蒸馏口径 — 每库按 WHY / WHAT / WHEN / HOW 提炼, 再按本产品约束裁决处置。
本产品约束 (裁决依据, 真源 apps/web/DESIGN.md): DOM 工作台形态 (React 18 + CSS, 无动效库在装); 服务对象为非技术用户, 进程叙述全人话; 动效强度档 = 低 (总帽 300ms, 只动 transform/opacity); 卡片配额三处; 复杂度须由真实问题挣得 (Gall) — CSS 与原生能力可实现的不引库。

## 逐库蒸馏与处置

### 1. affectui (flohoeller/affectui) — 适配 (借工艺, 不引库)
- WHY: AI 产品的界面难点不在聊天框, 而在智能体工作的呈现 — 谁派了谁、每步花了多久与多少钱、哪些决定在等人批准; 这些状态若静态罗列, 用户无法跟随。
- WHAT: React 组件库, 每组件一个 .tsx 文件自带样式, 无需 CSS 框架与动效库; 动效工艺含交错入场 (staggered reveals)、数字滚动 (rolling numbers)、形态渐变 (morphs)、状态平滑切换; 全库一条主缓动 `--aui-ease: cubic-bezier(0.22, 1, 0.36, 1)` (库内 101 处使用); 动效尊重 prefers-reduced-motion。
- WHEN: 构建智能体运行、审批、轨迹类呈现面时。
- HOW: 组件即源码交付 (shadcn CLI 拷入自有), 数据与权限由应用侧供给, 组件只管呈现与回调。
- 不引库理由: ①要求 React 19, 本项目为 React 18.3.1; ②其签名组件 (Agent Tree、Trace Waterfall) 为 Pro 付费件, 不在开源仓内; ③其呈现面是给技术用户看的智能体运维面 (trace、cost 原文), 与本产品「普通视图零技术词」口径冲突; ④组件内嵌样式与本项目 token 单点真源冲突。
- 借鉴落点: 交错入场用于时间线与示例条目; 数字滚动用于用量金额与流式字数; 一条主缓动的纪律与本项目既有 `--ease` 同族互证 (better-motion springs.md 已登记其值为 ease-standard 同族旁证)。

### 2. motion (motiondivision/motion) — 适配 (借模型, 不引库)
- WHY: 界面状态变化若靠瞬时跳变, 用户丢失「东西从哪来、到哪去」的空间线索; 布局变化 (重排、 resize、跨容器移动) 手写补间不可维护。
- WHAT: 声明式动效库: 物理属性默认走弹簧 (duration + bounce 参数化, bounce 即阻尼比 ζ 的换装), 视觉属性走补间; layout/layoutId 以 FLIP 测量 + transform 投影实现布局动画与共享元素变形; AnimatePresence 管理退场; MotionValue 把逐帧值放在 React 渲染之外; LazyMotion 按需加载特性集 (domAnimation / domMax)。
- WHEN: React 应用内出现布局动画、手势、共享元素转场需求时。
- HOW: `motion.*` 组件声明目标态, 引擎决定手段; 弹簧参数按感知时长钉, 不拿感知时长做时序编排。
- 不引库理由: 本项目动效面小 (两页、状态过渡为主), CSS transition 已覆盖全部已登记动效; 布局动画与手势无真实需求面。重议触发器: 出现 CSS 无法实现的共享元素变形或拖拽面时再评。
- 借鉴落点: 弹簧参数化 (duration + ζ) 作为 DESIGN.md 动效 token 的语义层; 共享元素/物体恒存思想落到页签指示器旅行、设备框尺寸过渡; 退场短于入场、退场距离固定小量; LazyMotion 的「只装用到的特性」对应 CSS 侧「只写用到的过渡」。

### 3. anime (juliangarnier/anime) — 适配 (借编排语法, 不引库)
- WHY: 多元素编排 (序列、并行、交错) 手写 delay 计算易错且不可读。
- WHAT: 轻量动效引擎: animate / createTimeline / stagger 三件套; stagger 支持 from (first/last/center/随机)、grid 空间交错、jitter 抖动与以缓动分配交错分布; 30+ 命名缓动与弹簧缓动; Scope 提供媒体查询作用域 (含 reduced-motion 时长归零的官方范式)。
- WHEN: 需要编排一组元素的时间关系时。
- HOW: 时间线以 add() 组合, 位置参数支持绝对值与 `+=` / `-=` 相对偏移 (重叠编排)。
- 不引库理由: 同 motion — 引擎与 CSS transition/WAAPI 在本项目规模下重复。
- 借鉴落点: stagger 的分布设计 (起点选择 + 非均匀步进) 写入微交互目录; 时间线编排的「重叠量」概念用于面板切换编排 (新面在旧面退场完成前提前 60–100ms 入场)。

### 4. remotion-dev/skills — 归档 (非 UI 库)
- 定性: 该仓不是界面库, 是给编码智能体的技能包, 教其按 Remotion 的帧驱动模型写视频: 一切动效必须是帧号的确定函数 (useCurrentFrame + interpolate), 明文禁止 CSS transition/animation (其在视频渲染时钟下不可复现)。
- 与本产品的关系: 本产品是交互式 DOM, 状态驱动的 CSS transition 正是正确工具, 与其禁令的作用域相反, 不构成冲突也不构成输入。
- 唯一留存的元纪律: 动效应是状态的函数而非游离时钟的函数 — 本项目时间线呈现由事件状态派生, 与此同向, 已在现行实现中成立, 不新增动作。

### 5. lottie-web (airbnb/lottie-web) — 归档 (库); 适配其播放语义纪律
- WHY/WHAT: 把 After Effects 经 Bodymovin 导出的关键帧 JSON 在 Web 原生渲染; 播放面含 playSegments (分段播放)、setSpeed、goToAndStop 等段控。
- 归档理由: 本项目无 AE 设计管线、无设计师产出的动效资产, 为零资产引入播放器属未挣得的复杂度。
- 借鉴落点: 预制资产的播放语义四件 (触发时机 / 是否循环 / 次数 / 停驻帧) 已是本项目技能口径 (better-motion 台账 T-19), 本轮在 DESIGN.md 微交互目录中对每个循环动效逐项登记停驻条件; 其「分段」思想对应成功对勾的绘制分段 (描边生长 → 填充落定), 以 CSS stroke-dashoffset 实现, 不需资产。

### 6. manim (ManimCommunity/manim) — 归档 (工具); 适配两条思想
- WHY/WHAT: Python 数学讲解视频引擎: Scene 编排、Mobject 对象、Animation 时变; 渲染确定性 (同代码同帧)。
- 归档理由: 视频生产面, 与 DOM 工作台无交集。
- 借鉴落点: ①Transform — 对象在状态间变形而非消失重现 (物体恒存), 与 motion 的 layoutId 同源, 落到阶段刻度与页签指示器; ②Create / DrawBorderThenFill — 描边先生长、填充后落的绘制序, 落到发布成功对勾与阶段刻度连接线的生长动画。

### 7. motion-canvas (motion-canvas/motion-canvas) — 归档 (工具); 适配一条思想
- WHY/WHAT: TypeScript 讲解视频库 + 实时编辑器: 生成器函数即时间线 (yield* 串行/并行编排), signals 为响应式值原语 (一个信号驱动全部派生呈现), 流控原语 all / chain / delay。
- 归档理由: 视频演示面, 且其 JSX 运行时与 React 无关。
- 借鉴落点: 单信号驱动多派生面 — 本项目的运行进程即一条信号: 阶段刻度填充、时间线、已生成字数、用量四面必须由同一运行状态派生且同步变化, 禁止各面以独立时钟或独立动画呈现同一进程 (一致性判据写入 DESIGN.md 状态过渡规范)。

### 8. konva (konvajs/konva) — 归档; 适配分层一条
- WHY/WHAT: Canvas 2D 场景图框架 (Stage/Layer/Group/Shape), 每层双画布 (场景层 + 命中层), 静态子树缓存 (cache) 是其性能核心。
- 归档理由: 本产品与生成应用均为 DOM CRUD 形态; 改 canvas 渲染将破坏无障碍与文字完整性硬规则, 无收益面。
- 借鉴落点: 静/动分层 — 不变的面保持静止, 只让变化的层动; 对应 CSS 纪律: 过渡只声明在真正变化的属性上, 静态面不挂 will-change、不挂无职务动画。

### 9. two.js (jonobr1/two.js) — 归档
- WHY/WHAT: 渲染器无关的 2D 绘图 API, 同一场景描述可输出 SVG / Canvas2D / WebGL。
- 归档理由: 本产品只有一个渲染面 (DOM), 渲染器可替换性无消费点; 其自带动画循环亦无落点。

### 10. gifenc (mattdesl/gifenc) — 归档
- WHY/WHAT: 纯 JS GIF 编码器 (量化、调色板、逐帧流式写出)。
- 归档理由: 媒体编码面, 产品无 GIF 导出或生成需求, 与界面呈现无关系。

### 11. shifty (jeremyckahn/shifty) — 适配 (借曲线分类学, 不引库)
- WHY: 补间需要一套可命名、可复用的缓动词汇, 而非每处手写函数。
- WHAT: 补间引擎: Penner 缓动方程全集 33 个 (quad/cubic/quart/quint/sine/expo/circ/back/elastic/bounce 分族), 支持逐属性独立缓动 (同一补间的不同数值可走不同曲线) 与字符串内数值插值; 其自我定位即「被更高层工具封装的底层件」。
- WHEN: 需要在 JS 侧驱动数值补间时。
- 不引库理由: DOM 侧的封装者就是 CSS transition, 本项目无需 JS 补间引擎。
- 借鉴落点: 缓动按族命名的分类学作为 DESIGN.md 曲线 token 的命名参照 (按角色命名而非按函数名); 逐属性分曲线落到浮层入场 (transform 走弹簧等价曲线、opacity 走线性偏快的曲线)。

### 12. lume (lume/lume) — 归档; 适配光建模一条
- WHY/WHAT: 以 HTML 自定义元素写 2D/3D 场景的工具包, CSS3D 与 WebGL 双渲染, 光源是一等对象 (点光源的位置、强度、颜色显式建模, physically-correct-lights 开关)。
- 归档理由: 产品无 3D 面; ui-aesthetic 口径中 3D 只许投签名时刻, 本产品未登记 3D 签名; 且其版本仍为 0.3.0-alpha, 成熟度不足。
- 借鉴落点: 光有来源与方向 — 本项目光影体系据此形式化: 全站单一光源方向 (左上), 阴影偏移、高光位置、浮层亮边均由此派生, 禁止各组件自拟光向。

### 13. TweenJS (CreateJS/TweenJS) — 适配 (借确定性一条, 不引库)
- WHY/WHAT: 链式补间: 步骤 (steps, 有时长, 位置确定 — 任意设定时间点得到同一属性集) 与动作 (actions, 无时长, 步骤间执行) 二分; Timeline 同步多条补间; Ease 类提供单参数缓动集。
- 不引库理由: 其 README 自述为 alpha 状态; canvas 时代的 Ticker 模型与本项目无关。
- 借鉴落点: 确定性 — 呈现是状态位置的函数, 可复现可 scrub; 对应本项目时间线由事件回放派生 (已成立), 以及验收方式: 动效验收以关键帧截图 (起 / 中 / 落定) 复核, 与其「任意位置同结果」同口径。

### 14. ola (franciscop/ola) — 适配 (借核心律, 不引库)
- WHY: 实时数据驱动的数值 (位置、计数、金额) 在目标值更新时若重启补间, 曲线出现折角 (harsh corners), 读数跳动感强。
- WHAT: 实时数值平滑插值: 三次多项式由边界条件 (当前位移 + 当前速度 + 时长) 唯一确定; set() 在过渡中途调用时先快照当前速度作为新段初速, 速度连续、无折角; 惰性求值 — 无后台循环, 读时才算。
- WHEN: 数值在过渡未完成时被再次更新 (流式计数、高频遥测)。
- 不引库理由: 本项目需平滑的数值只有两处 (流式已生成字数、用量金额), 以 rAF 小钩子按同一数学实现即可, 不值一个依赖; CSS transition 对样式属性本身即具备中途重定向能力。
- 借鉴落点: 「中途改目标时速度连续」立为流式呈现的硬规范; 数值补间钩子按其三次 Hermite 形式实现 (初速取上一段当前速度, 到达速度为 0)。

## 处置汇总

| 库 | 处置 | 一句话理由 |
| --- | --- | --- |
| affectui | 适配 | 工艺富矿 (交错/滚动数/形态变); React 19 与 Pro 件与运维面定位三重不合 |
| motion | 适配 | 弹簧与布局动画模型为行业基准; 本项目动效面小, CSS 已覆盖 |
| anime | 适配 | stagger 分布与时间线编排语法可借; 引擎与原生重复 |
| remotion-dev/skills | 归档 | 非 UI 库, 帧驱动视频技能包, 作用域相反 |
| lottie-web | 归档 (借播放语义) | 无 AE 资产管线, 零资产不引播放器 |
| manim | 归档 (借 Transform 与 Create) | 数学视频引擎, 仅思想可迁移 |
| motion-canvas | 归档 (借单信号驱动) | 讲解视频工具, 仅响应式思想可迁移 |
| konva | 归档 (借静/动分层) | Canvas 场景图与 DOM 形态及无障碍硬规则冲突 |
| two.js | 归档 | 单渲染面产品无渲染器可替换需求 |
| gifenc | 归档 | 媒体编码, 与界面无关 |
| shifty | 适配 | Penner 分类学与逐属性分曲线可借; 引擎被 CSS 封装层替代 |
| lume | 归档 (借光建模) | 无 3D 面且成熟度为 alpha; 仅光源形式化可迁移 |
| TweenJS | 适配 | 确定性呈现一条可借; 库自述 alpha 且模型过时 |
| ola | 适配 | 速度连续重定向是流式数值的核心律; 两处落点以小钩子实现 |

零新增依赖: 本轮全部落点以 CSS 自定义属性、原生 transition/animation 与一支 rAF 数值补间钩子实现。

## 跨库收敛的六条设计律 (喂阶段二)

1. 空间变化走物理 (弹簧, ζ=1 为默认, 过冲只许登记的一次性庆祝时刻), 色与透明度走曲线永不走弹簧 (motion + 技能口径互证)。
2. 凡可被中途打断或改目标的动效必须可重定向且速度连续; 关键帧动画只许用于单次序列 (ola + motion)。
3. 缓动是命名系统: 按角色命名 (标准/入场/退场/弹簧等价), 全站一条主缓动, 逐属性可分曲线 (shifty + TweenJS + affectui)。
4. 交错只为传达层级: 非均匀步进、总量封顶、只投低频入场 (anime + affectui + 技能口径)。
5. 物体恒存: 状态间变形与旅行优先于消失重现 (manim Transform + motion layoutId)。
6. 呈现是状态的确定函数: 同一进程的多个呈现面由同一状态派生、同步变化; 循环动效逐个登记停驻条件 (motion-canvas + TweenJS + lottie 播放语义)。
