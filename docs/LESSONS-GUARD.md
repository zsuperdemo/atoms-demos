# Atoms-Demo 开发防错清单 (历史经验蒸馏, 每批开发开工前必读)

来源: 本项目三路审查 + 过往项目实证教训 (MovieTV / FastCode / harness 等)。
用法: 每批开工先逐条对照本批涉及的条目; 交付时逐条给出消费证据 (grep/测试/实测), 无消费证据的条目不许报已守。

## A. 状态与判定类
A1 状态机终态枚举: 凡状态机/合取门, 先枚举全部状态类 (含 reject/超时/弃权/部分完成), 逐类证明至少一条可达终态路径; 审批必须有超时释放, reject 必须有转移, 禁止靠人工重置代偿。(anyone 审查实证: v3 审批死锁)
A2 判定三态: pass/fail/abstain 三态, abstain 逐级原样传播, 禁止在融合/汇总/记账层把 abstain 压成 fail; 阈值分母必须写明 abstain 的计入方式。(Dao 17)
A3 弃权编码在输入侧: 结构化字段填 null/枚举表达弃权, evidence 写原因; 禁止靠关键词词表识别自然语言弃权 (方言漂移必然漏检)。
A4 提交类操作三结局: 成功/失败/结果未知; 未知时禁止清理与重试式删除, 先登记期望台账再对账。(purge 直删即此病)

## B. 契约与数据类
B1 契约形状变更连带复核: 改任一枚举/字段/信封/名单, 同批 grep 全部下游消费点逐项复核; 共享解析层只认一种形状时, 非主流形状必须有真实形状夹具测试。
B2 同一事实单点真源: 配置/名单/枚举只许一处定义 + 派生; 两处落点必须有对账测试钉住一致。
B3 事件只写不消费 = 未落地: 每个新事件类型同批交付消费点 (前端渲染或后端订阅) 与行为改变证据。
B4 跨变换校验用规范形: 值经合法变换 (尾缀/规范化) 后, 期望值同源派生再比对, 禁止拿变换前原串逐字判定。
B5 配置五件套: 定义/解析/校验/运行时真被消费/可观测, 缺一不算落地; 配置只走类型化 Settings, 业务代码禁止直读 process.env。

## C. 测试与验收类
C1 禁孤立测试冒充验收: 改动过四层 (局部/影响节点/全链路架构/端到端管线), 效果验收走生产入口, 不走旁路脚本。
C2 基线对照分类: 全量测试红集先与 pristine 基线同集对照, 差集才是本批致红; 禁止笼统归因时序/环境。
C3 夹具按真实形态造: 涉及历史数据/外部形状的测试, 夹具按真实样本字段集手写, 禁止用被测代码 round-trip 自造自证。
C4 变异分数门: 核心模块变异分数 >=70%; 在所有函数返回空时仍通过的测试直接删除。
C5 校验器适用性三问: 新校验上线前查 适用对象同类? 种群前提仍成立? 存量基线非零已分类? 无证据标 UNOBSERVED。
C6 取证面双面交叉: 关键结论点名取证面并与第二证据面交叉 (收据对日志/真实 HTTP 对进程存活/端到端请求对 is-active), 不一致以结论面为准。

## D. 运行时与基础设施类
D1 安全组件 fail-closed: 代理/脱敏/限额/授权组件缺失或读取失败 = 拒绝, 禁止静默降级直连或不设防; 未知与无同等对待。
D2 共享验证面单写者: 构建产物/沙箱/校验仓按任务隔离命名; 启动前验被验对象指纹, 不一致即停; 合并/构建/全量测试全局单飞。
D3 沙箱与容器: 端口分配走账本登记防撞; 容器清理先查归属与状态, 结果未知不删; 非本线亲手启动的进程禁止处置。
D4 embedded-postgres 在 root 身份下提权交接会失效 (本机实证): initdb 秒退时改手工以 postgres 用户建集群 + 注入 DATABASE_URL 复用, 不在原路反复重试。
D5 CDN/大文件下载: 禁止 urllib/单连接直下, 用 curl 断点续传 + 完整性校验后才标成功; job_id/URL 必须持久化以便免费重下。
D6 SSE/长连接: 重连契约 (Last-Event-Id + 续传) 必须有契约测试; 心跳与真实数据分开计数, 禁止拿心跳冒充数据在流。

## E. LLM 与生成管线类
E1 供应商契约测试: 每个 Provider 的参数格式/值域/必填项有契约测试; 模型名/分辨率等禁止硬编码进代码, 走配置与注册表 (MovieTV 实证: 参数错位与硬编码是无测试的直接后果)。
E2 前置门先于花钱: 调用付费生成前先过输入侧校验/评审 (preflight), 后置检查只兜底; 能前置解决的不留后置。
E3 幂等键: 每片生成/提交带幂等键 (项目+分片+输入版本), 重试前先查外部效果是否已生效, 防重复扣费与重复生成。
E4 结论跨面迁移: 实验面 (原型/embedded/脚本客户端) 的结论迁到生产面前, 用同配方在目标面跑最小样本对照, 不成立记面特有伪影, 不立生产修复。

## F. 协作与落盘类
F1 增量落盘: 长任务边做边分段写入约定文件, 落盘进度即恢复点; 禁止把产物攒在上下文里一次性交付。
F2 共享工作树纪律: 子代理禁止 git stash/reset/checkout/clean; 提交前看 staged 清单防卷入他人文件; 每片验完立即提交。
F3 文件写入坑 (本机实证): muse.write 遇全角方括号等字符会吞字符并剥缩进; 新建代码文件优先 exec + heredoc, 写完必跑语法/import 校验; heredoc 内联脚本禁止再读 stdin (会读到 EOF 空串且不报错), 需喂数据的脚本先落盘再直传。
F4 写域独占: 同一文件同一时刻只许一路写; 跨域要写的东西上交归约方统一落。

## G. 本项目专属 (三路审查已定案)
G1 审批点: PRD/Spec 审批 reject 有转移、超时自动释放项目活跃名额 (runs 单活跃约束不得锁死项目)。
G2 QA 报告: score 分母排除 abstain 并单列计数; P0 级 fail 一票否决不被平均冲过; contract/ui 结果用三态不用 boolean。
G3 生成应用视觉: 模板 DESIGN.md 列受保护文件; token 漂移机检先 warning; Alex 禁止自由发挥默认脸 (CONVENTIONS 设计节 + 封闭词表)。
G4 事件通道: 进程内总线为已实测选型 (实验面 VERIFIED); 上生产后必须在生产面复测吞吐与零丢失, 实验结论不直接迁移。
G5 线面规范形 (P2 实测): node-pg 对 bigint/numeric 列以十进制字符串回读, 平台数据 API 原样透传; 契约/类型校验的期望形必须按该传输规范形派生 (整数 = number 或整数字符串, 小数 = number 或十进制字符串), 按 JS number 臆测会把合法读回误判为契约失败 (P2 QA 探针首跑误杀记账/库存两例, 校准后 96 项全绿)。
- F5 FastCode 网关客户端指纹（2026-12-14 实测）：本机以 Python urllib 默认指纹请求 fastcode.world 全部返回 Cloudflare 403（error 1010），同 key 同分钟 curl 即 200。供应商冒烟/接线遇 403 先换客户端指纹或核对 UA 再定性，禁止误判为 key 或分组权限问题。
G6 浏览器面验收不可由 API 测试替代 (P3 实测): 写操作的 Origin 同源校验以请求 Host 为默认基准, 经 vite dev/compose 反代时浏览器 Origin 与请求 Host 天然不一致, PUBLIC_ORIGIN 未配置即全量拒绝浏览器写操作 — 而 API 直调不带 Origin 头, 全套 E2E 绿也测不出。凡涉及 Origin/CSRF/Cookie 的交付, 必须有真实浏览器走查证据 (本项目以 chrome-headless-shell + CDP 走完建项目→生成→版本→发布); compose 与 .env.example 必须给出 PUBLIC_ORIGIN 的可用默认值与注记, 不留空让使用者踩。

## H. 跨平台、安全与 UI 实机验收蒸馏 (anyone Step 4, 2026-12-15, e28ceab)

H1 ExFAT AppleDouble 侧车文件 (`._*`) 与 PG `initdb` 冲突: macOS 在外置 ExFAT/FAT 卷写入任意文件时自动生成二进制 `._*` 侧车文件。一方面会污染全仓 `readdir`（迁移 SQL 报错、发布扫描误报或 `scan-incomplete`、生成应用 git 打包入 zip、`check-tokens`/`arch.fitness` 误读二进制），另一方面会与 PostgreSQL `initdb` 内部的 `file_copy` 目录复制冲突导致初始化直接崩溃。防线三件套: ① 全部目录遍历器强制跳过 `._*` 与 `.DS_Store`（含 `.gitignore` / `.dockerignore` / 生成项目 `.gitignore`）；② `scripts/start-local.mjs` 在 macOS 探测到 ExFAT/FAT 卷时自动将 PGDATA 迁至本机 APFS（`~/Library/Application Support/atoms-demo/pg-<hash>`），同时把密钥与项目留在 `.atoms-local/`；③ 文件复制/提交前执行 `COPYFILE_DISABLE=1` 与 `dot_clean -m`。
H2 macOS `/var` → `/private/var` 符号链接 `realpath` 规范化: macOS 的 `os.tmpdir()` 与部分系统路径以 `/var/...` 呈现，但 `git rev-parse --show-toplevel` 与 `mount` 输出均为规范化后的 `/private/var/...`（或真实挂载点）。凡比较两个目录是否相等或包含（如 `git.ts` 校验仓库顶层目录防误操作父仓、`start-local.mjs` 匹配挂载卷文件系统），必须双边先做 `realpath`/`realpathSync` 再比对，不可直接比较 `path.resolve` 字符串。
H3 `pnpm.onlyBuiltDependencies` 静默拦截平台原生包 postinstall: pnpm v10 默认拦截未登记依赖的构建脚本；`@embedded-postgres/darwin-*` / `linux-*` / `windows-*` 依赖 postinstall（`hydrate-symlinks.js`）还原 `native/lib` 动态库符号链接，一旦被拦截就会在新机 `pnpm install` 后静默缺失 `.dylib`/`.so` 链接，直到运行 `initdb` 才崩溃。凡依赖原生二进制/postinstall 补链的包，必须在根 `package.json` 的 `pnpm.onlyBuiltDependencies` 显式列出全平台包名与 `esbuild`。
H4 CSS `display: contents` + `button.btn-text { background: none }` 移动端对比度陷阱: 在 900px 以下将深青左栏 `.ws-rail` 设为 `display: contents` 展平重排时，`.ws-rail > * { background: var(--inverse-surface) }`（权重 0,1,0）会被全局 `button.btn-text { background: none }`（权重 0,1,1）盖掉，导致深青底上的浅色文字按钮（`#EAF3F0`）透明露出底层暖纸色 `#F6F2EA`，对比度跌至近乎不可读。凡对 `display: contents` 展平容器内的 `<button>`/`<a>` 赋予容器级背景，必须用更高权重选择器（如 `.ws-rail > button.rail-back`）显式锁定背景与铺满宽度，并纳入移动视口截图与对比度核验。
H5 自动跟随时间线的 `smooth` 滚动 `onScroll` 竞态: 编程调用 `el.scrollTo({ behavior: "smooth" })` 在动画中间帧会持续触发 `onScroll`，此时 `scrollHeight - scrollTop - clientHeight > 48`，回调会把它误判为「用户手动上滚」而立即关闭 `autoFollow` 并误弹「回到最新」。自动跟随触底跳转应改为同步落位（`el.scrollTop = el.scrollHeight`）配合短窗 `jumpingRef` 保护，且仅在检测到真实向下→向上位移（`top < lastScrollTop - 4`）或非跳转期离底时才暂停跟随。
H6 扫描存在覆盖缺口（`incomplete.length > 0`）时的 fail-open 账本销账陷阱: 发布前安全扫描在每次扫描后会把「本次原始发现中不再出现」的 `open` 历史发现自动销账删除；但若因目录不可读、超大文件、超文件数或符号链接导致 `incomplete.length > 0`，未扫描文件中的未解 `critical` 发现同样不会出现在本次原始发现里，无条件销账会把高危未决项静默抹除（违反 D1 fail-closed）。账本自动销账必须严格守卫在 `incomplete.length === 0` 条件之内。

## I. 结构升维与视觉/E2E 零毛刺蒸馏 (anyone Step 4, 2026-12-15, 1470461)

H7 RC14 嵌套卡门禁 vs 光学 Tray-in-Card（半透明托盘解耦法则）: `render_check` RC14 将「有不透明背景 + 边框的容器包裹另一个不透明背景 + 边框的卡片/徽章」判为 `nested-cards` 视觉噪音（如 `.hero-tray` 包裹 `form.hero-input` 再包裹 `span.kbd-hint`）。光学托盘层级不靠堆叠双层实心边框实现，而应让外层托盘采用半透明洗底色（如 `--tray-wash`，alpha ≤ 0.6）承载微光边界、内层快捷键提示采用 `background: transparent` 仅留细框，既保住 Tray-in-Card 立体质感又一次通过桌面与移动双视口 RC14 门禁（同时慢启动壳 `main.app-boot > h1` 改用受控尺寸 `.app-boot-title` 避免触发 RC6 `text-overflow`）。
H8 多产物 run 前端投影 `.find()` 幻觉（前后端同源 `.at(-1)` 纪律）: 同一 run 经历破坏性迁移驳回（产出第 2 份剔除版 `spec`）或 QA 自动修复（产出第 2 份复检 `qa_report`）后，`artifacts` 数组按时间序存在多条同 `kind` 记录。后端已改用 `.filter(...).at(-1)` 取最新生效产物，但前端若仍用 `artifacts.find((a) => a.kind === ...)`，计划归档卡与 QA 结论就会继续展示已被驳回/首检失败的陈旧产物。前后端所有按 `kind` 投影 run 产物的代码（含 `WorkspacePage.tsx` `latestArtifact`）必须统一取 `.filter(...).at(-1)`，禁止 `.find()`。
H9 E2E 断言 `waitText` 早命中 SSE 时间线文案导致 DOM 未挂载竞态: 浏览器全链路测试里，点击「发布应用」后后端先推 SSE 事件 `publish.succeeded`（时间线立即渲染「第 N 版已经发布成功」），随后 `api.publish()` 响应回来触发 `refresh()` 才挂载版本页签的 `.publish-live`（含「打开应用」链接）。若测试用全局 `waitText("已经发布成功")` 充当发布面就绪判据，会在 `.publish-live` 尚未挂载前就提前放行，引发紧随其后的链接断言（`R08`）与对比度采样（`T-A11Y-02`）偶发失败；同理 `setField` 后 React 尚未 flush 按钮 `disabled` 解锁时，单次 `clickText("开始生成")` 会静默空点。浏览器 E2E 等目标区块就绪必须锚定具体 DOM 节点与可见几何（如 `waitPublishLive` 校验 `.publish-live` `getClientRects().length > 0` 且含「打开应用」），关键提交按钮统一使用带重试的 `clickTextRetry`。
