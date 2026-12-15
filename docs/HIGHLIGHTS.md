# 亮点与难点

> 评测口径标注（2026-12-15 全链路梳理 B14）：本文与回归账中的
> 「全绿 / 通过」指单次运行通过（pass@1 口径下的一次判定 + 失败时
> 一轮修复回路，合计带验证器的 pass@2）；多次运行一致性（pass^k）
> 与单位成功成本（cost per success）未在本项目度量，对外引用时按
> 此口径表述，不以单次全绿推断稳定性。

## 亮点

### 1. 多智能体三态契约与弃权传播
五个智能体（Mike 路由 / Emma PRD / Bob Spec / Alex 编码 / QA 判定）之间只以
结构化契约协作：PRD、Spec、QA 报告均为 Zod schema 校验的产物，校验失败走
重试与终局处置，不把不合格产物带入下一阶段。全部判定点三态化
（pass / fail / abstain）：Mike 路由有 abstain 出口（需求过短不硬猜类别），
QA 合成时 abstain 逐级原样传播、单列计数、不计入 pass 分母、不被压成 fail；
有 abstain 无 fail 时 run 以 succeeded_with_issues 终态交付并在版本卡标明
unknown 数。证据：packages/shared/src/agents.ts 契约定义；
apps/server/tests/qa.synth.ts（6 项）；状态机文档 docs/state-machine.md。

### 2. 确定性 codegen
同一份 Spec 两次生成的全部文件字节一致，以内容哈希钉住快照：生成结果可
复现、可 diff、可回滚，不依赖模型当次发挥。迭代时增量 DDL 同样确定性派生
（只补新增列），并对 PostgreSQL 保留字表名/列名统一双引号转义。证据：
`apps/server/tests/codegen.snapshot.ts`（11 项）。

### 3. 审批超时名额释放
PRD/Spec 审批点带截止时间，超时自动释放项目单活跃名额：项目不被一单未决
审批锁死，用户可提交新需求；迟到的 approve 会先复查名额，被占用则以
SLOT_LOST 关闭旧 run，不出现双活跃。reject 有明确转移（run 以 cancelled
收口并记录原因，项目回可提交态）。证据：apps/server/tests/e2e.ts 中
超时/停止/驳回专项检查；docs/state-machine.md 的 G1 一节。

### 4. 预览与发布地址：恒定地址，按需进程
生成应用跑在平台的子进程沙箱里，监听本机回环端口。早期形态把这个
回环地址直接交给浏览器当预览与发布链接——离开开发机即不可达，平台
一重启全部失效。现形态由平台反代统一出口：对外地址是同源路径
`/p/<项目id>-<访问键>/`（访问键由主密钥对项目 id 做 HMAC 派生，
无状态可复算），不随端口、版本、平台重启变化；沙箱进程按需存在——
不在线时访问即就地唤醒（并发访问合并为一次启动），久无访问自动回收，
平台重启后对账并在下次访问时恢复。同源带来的隔离问题在响应头上
解决：反代响应一律带 `Content-Security-Policy: sandbox`（不含
allow-same-origin），生成应用无论在 iframe 里还是被单独打开都落在
不透明源，读不到平台会话、调不动平台接口；生成页沿用根绝对地址
（`fetch("/api/items")`）的写法由注入的桥接脚本改写到本项目前缀，
既有项目无需重新生成。
证据：apps/server/tests/preview.unit.ts（85 项：访问键、桥接改写、
反代隔离头、陈旧账本唤醒、单飞、闲置回收、界面托管）；
apps/server/tests/sandbox.pool.ts（端口让位、回收与重启并发、启动对账）；
apps/server/tests/e2e.ts 五样例均经反代地址读写并含沙箱重启后数据仍在检查；
apps/server/tests/preview.browser.ts（15 项，真实 Chrome：发布地址直开、
不透明源、读不到平台会话、越权读写被拦、平台强杀重启后同一地址就地恢复）。

### 5. 安全扫描门两路放行留痕
发布前对生成应用全量文件做确定性扫描（私钥块、sk-/AKIA/ghp_ 形态、密钥
赋值、高熵串；占位值与 env 引用豁免）。发现分级，只有 critical 级默认
409 拦截（high 及以下随发布留痕、不阻断），给出两条出路：Resolve All
（清除问题后复扫通过）与 Publish Anyway（必须选理由：稍后修 / 误报 /
紧急；被放行的发现入待复扫清单或误报 baseline，修复后复扫自动销账）；
clean / warnings / blocked / resolved / publish_anyway 全部决策写入
security_scans 账可查；当扫描存在 `incomplete` 覆盖缺口时严守 fail-closed，
禁止自动销账 `open` 发现，并补齐模板层 SAST 预检门。证据：
`apps/server/tests/scan.unit.ts`（33 项）；
`apps/server/tests/e2e-p2.ts` 场景 B（81 项中的发布与治理段）。

### 6. 按角色分模型
LLM 模型按智能体角色配置（LLM_MODEL_MIKE/EMMA/BOB/ALEX/QA，缺省回落
LLM_MODEL），FastCodeProvider 按方法把调用路由到对应角色模型，
modelForRole 可观测；业务代码不出现模型名字面量，工作区持续透明展示演示模式
或当前引擎标识。专用 key 在 default 分组，一把 key 可用全部模型。证据：
`apps/server/tests/provider.contract.ts`（30 项，含角色路由与前缀缓存断言）。

### 7. 实时协作可视、人话验收、一键重拟与发布前版本差异（`publishDiff`）
团队芯片实时反映五位智能体 `working / done / idle` 协作态；合并计划确认卡与
归档卡呈现包含功能与经人话转换的验收标准（零 `WHEN/SHALL` 泄露），驳回可附
具体修改意见直接入账，更提供「按修改意见重拟」一键取消旧轮并携带修改意见
自动拉起新轮，消除手工复制粘贴重提；时间线具备「自动跟随 + 上滚暂停不抢滚 +
回到最新」纪律与完成态事实小结（总耗时 + 完成步数）；已有线上版本再生成新版时，
发布前呈现相对线上版本的结构化差异（`publishDiff`：新增/移除记录项、检查结论对比与
更新版数），弥补子进程形态无法同时运行旧版预览的短板。证据：`ui-fullchain2`
104/104（含 `M02b/M04b/M04c/M15/M16/R16/L02`）与 `wave2.regressions`（25 项）。

### 8. 跨平台一键启动与 macOS ExFAT 自动迁库
`pnpm start`（`scripts/start-local.mjs`）收敛本机 PostgreSQL 发现、初始化与启停
于单一模块 `scripts/lib/pg-local.mjs`，零外部依赖即可单端口跑通界面、API 与预览；
在 macOS 检测到工作区位于 ExFAT/FAT 卷时，自动把 PGDATA 迁至本机 APFS
（`~/Library/Application Support/atoms-demo/pg-<hash>`）避开 AppleDouble `._*`
与 PG `initdb` 冲突，同时将主密钥与项目文件保留在 `.atoms-local/`，跨重启持久化
已在 Windows 11 与 macOS 实机双验。

### 9. 16 领域 + CSV 表头语义合成引擎与可交互生成应用工作台
内置演示提供方不再退化为「4 个固定样例」，而由纯函数 `fake-domains.ts` + `fake-page.ts`
构成确定性语义合成引擎：在 100% 兼容 5 套基准模板的同时，扩展覆盖 16 套常见业务领域
（CRM/预约/课程/设备工单/订单/招聘/项目里程碑/报销/房源/活动/会议/习惯打卡/菜谱/宠物/旅行/学习笔记），
支持直接解析上传 CSV 的表头与样本行推断强类型字段，并支持中英文自由描述子句与修订子句合成专属 Schema；
生成的全栈单页应用内置实时 KPI 统计带（`#kpiStrip`）、关键字搜索与布尔筛选工具栏（`#toolbar`）、
枚举 `datalist`、行内布尔切换与一键 CSV 导出，开箱即达可真实使用的数据工作台形态。
证据：`apps/server/tests/page.render.ts`（22 项）、`wave2.regressions.ts`（25 项）、
`ui-fullchain2`（`A12`）与 macOS `start-local.mjs` 自定义 6 字段 CRM 线索系统实测。

### 10. 任意版本只读源码检视器与光学触感 / $C^1$ Hermite 动力学工作台
每张版本卡提供「查看源码」直达只读源码检视器（`GET /api/projects/:id/versions/:ver/files`），
按 git commit 隔离呈现任意历史或当前版本的全部生成文件（`app.json`、`db/schema.sql`、
`web/api.d.ts`、`web/index.html`、`server.mjs`）并支持一键复制源码；
平台前端以光学顶光材质体系（半透明 `--tray-wash` Tray-in-Card 输入托盘、琥珀微光边界与深色精密设备框）
配合 $C^1$ 速度连续三次 Hermite 补间动力学（`createHermite1D`，中途重定目标速度连续零过冲），
通过全部 `uispecs` 五工具门（`render_check` EXIT 0 / 0 FAIL / 0 WARN）且 8 维视觉审评全部 **≥ 9.1/10**。
证据：`ui-fullchain2`（`R17` / `V05`，104/104）、`wave2.regressions.ts`（25 项）。

### 11. 传递分层架构治理（Villa 5D Grade S+ 100/100）与混沌/变异验证防线
根目录引入 `.codespecs.json`（`enforce_transitive: true`）并入 `arch.fitness` 第 12 条规则
与 `docs/entropy/ADR-LOG.md` 权衡文法，全仓 104 个代码文件在 `code_design_lint.py` 达成
**0 HARD、0 SCORED**，`codespecs.py audit` 获 **Villa 5D Grade S+ 100/100**（五维全满 100）；
新增 `apps/server/tests/extreme.chaos.ts`（48 项），对并发竞态、并发 AppData CRUD、沙箱 `SIGKILL`
故障注入与单飞恢复、长尾/对抗输入模糊、SSE 慢消费者背压以及 `codegen`/`scan` 12/12 程序化变异检验
实施自动化实测，全量非付费回归达 **27 门/套件、823 项检查单次全绿**。
证据：`arch.fitness.ts`（12 项）、`extreme.chaos.ts`（48 项）、`docs/full-audit-20261215/testall-macos-v2-20261215.log`。

## 架构取舍对照：Atoms-Demo vs 同类前沿产品

| 维度 | Atoms-Demo（本项目） | Atoms (`atoms.dev`) | Lovable / Bolt / v0 / Replit |
|---|---|---|---|
| **多智能体分工与透明性** | 5 角色具名分工（Mike/Emma/Bob/Alex + 独立 QA），支持 `@` 指定主导、芯片实时协作态、流式字数 | 8 角色（含增长 4 位）+ Team/Engineer 模式切换 + 折叠活动卡 | 多为单 Agent 对话流（Replit 偏单 Agent + 计划清单） |
| **需求澄清与计划确认** | 短需求澄清 + PRD/Spec 双摘要同屏一次确认（含人话验收标准、附意见分项驳回与一键「按修改意见重拟」）+ 破坏性迁移确认门 | Build/Plan 模式切换 + 多选澄清卡 + 4 类决策点签字 | v0/Lovable 偏直接生成或轻计划；少见结构化破坏性迁移门 |
| **代码生成与持久化可靠性** | **16 领域 + CSV 语义合成 + 确定性 codegen（字节快照）+ 实时 KPI/搜索/CSV 生成应用工作台**，专属 PG schema + 增量 DDL | 全栈生成 + 内置云端数据库/Auth | 偏 LLM 直写全栈代码 + 外部 Supabase/SQLite |
| **质量验证机制** | **独立三态 QA（pass/fail/abstain 传播）+ 携带失败证据的 1 轮自动修复 + `extreme.chaos` 并发/SIGKILL/变异防线 + Villa 5D S+ 100/100** | 构建错误自动修，无显性独立三态检查员 | 偏编译/运行报错自修，无独立三态契约/UI 探针 |
| **发布安全扫描与放行治理** | **五类四级扫描 + 仅 critical 阻断 + 必选理由 Publish Anyway + 待复扫账本自动销账 + 误报 baseline + 模板 SAST** | 内置 Security scan + Resolve All / Publish Anyway + 线上多态 | Lovable/v0 侧重静态检查与部署前 diff，少见放行账本销账 |
| **预览与版本治理** | 同源反代 `/p/<id>-<hmac>/` + CSP sandbox 不透明源 + 16–64ms 常驻空白沙箱池 + 发布前 `publishDiff` + 任意版只读源码检视器与 zip 导出 | 托管域名预览 + 旧版 `Load preview` + Restore + 分享/Remix | 托管沙箱预览 + 历史回滚 + 发布前 diff（v0） |
| **诚实边界（范围裁决）** | 免注册打开即用（契合飞书原文）；子进程沙箱（非容器）；聚焦核心闭环，不做增长 4 Agent / Race Mode / 支付 / 公开社区 | 完整商业云平台（含账号、计费、容器、增长团队） | 完整商业 SaaS 平台（含账号、计费、云容器托管） |

## 难点（均为开发中实测发生，逐项记现象、根因、解法）

### 难点 1：沙箱重启后预览数据读取失败
- 现象：P1 端到端首跑，待办样例在沙箱重启后数据读取失败，其余样例正常，
  现象与真实数据丢失同形。
- 根因：重启时以 bind 试探端口可用性，TIME_WAIT 状态的端口被误判为不可用
  而漂移换口，预览进程实际未在预期端口就绪；另有探测瞬时状态抖动叠加。
- 解法：改为对既有端口做 connect 探测加有界重试，确认真实可达才复用；
  修复后五样例全部含「重启后数据仍在」检查并全绿。纪律沉淀：
  docs/LESSONS-GUARD.md D3 与状态账 P1 一节。后续结构升维：对外地址
  改为平台反代路径（亮点 4），端口是否漂移已不影响任何对外链接。

### 难点 2：QA 契约探针误杀合法数据
- 现象：P2 QA 三态首跑，记账本与库存两例被契约探针判 fail，但应用本身
  读写正常。
- 根因：node-pg 对 bigint/numeric 列以十进制字符串回读，平台数据 API
  原样透传；探针按 JS number 臆测期望类型，把合法读回误判为契约失败——
  校验方拿错了规范形，不是被验方出错。
- 解法：探针期望形按线面传输规范形派生（整数 = number 或整数字符串，
  小数 = number 或十进制字符串），校准后 P1 E2E 当轮 96 项全绿（现已扩至 132 项）。
  纪律沉淀：docs/LESSONS-GUARD.md G5。

### 难点 3：浏览器写操作被 Origin 校验全量拒绝
- 现象：P3 界面终检首跑，真实浏览器中新建项目即报「Origin 校验失败」；
  而全部 API 端到端测试此前一直全绿。
- 根因：写操作的 Origin 同源校验默认以请求 Host 为基准；经 vite dev /
  compose 反代时，浏览器 Origin（:5173 / :4173）与服务端看到的请求
  Host（:8080）天然不一致，PUBLIC_ORIGIN 未配置即 fail-closed 拒绝。
  API 直调不带 Origin 头，绕过了这一面，测试全绿掩盖了问题。
- 解法：PUBLIC_ORIGIN 配置为浏览器公开原点（本批终检以
  PUBLIC_ORIGIN=http://localhost:5173 复验 20 项全绿）；compose 给出
  默认值 http://localhost:4173，.env.example 增加注记。
  纪律沉淀：docs/LESSONS-GUARD.md G6——涉及 Origin/CSRF/Cookie 的
  交付必须有真实浏览器走查证据，不以 API 测试替代。

### 难点 4：FastCode 网关 403 误判风险
- 现象：以 Python urllib 默认指纹请求 fastcode.world 全部返回
  Cloudflare 403（error 1010），同 key 同分钟 curl 请求即 200。
- 根因：网关前 Cloudflare 按客户端指纹拦截，与 key 权限、分组无关；
  若先入为主会误判为 key 或分组问题而走错修复方向。
- 解法：供应商冒烟先换客户端指纹或核对 UA 再定性；服务端客户端为
  Node fetch，未复现该问题，真实冒烟与真实 E2E 均通过。
  纪律沉淀：docs/LESSONS-GUARD.md F5。

### 难点 5：embedded-postgres 在 root 身份下失效
- 现象：本机（root 身份 VM）embedded-postgres 的 initdb 秒退，集成测试
  无法按默认路线供给数据库。
- 根因：embedded-postgres 在 root 下的提权交接路径失效；以 postgres
  系统用户手工执行同一 initdb 二进制完全正常，问题在交接不在 PG 本体。
- 解法：测试 harness 统一改走手工集群路线（atomspg 用户 initdb +
  pg_ctl 起集群 + DATABASE_URL 注入复用），全部 E2E 按此供给并可复现。
  纪律沉淀：docs/LESSONS-GUARD.md D4。

### 难点 6：文件落盘被运行时脱敏替换
- 现象：P3 编写 E2E 测试时，heredoc 内容中一行 cookie 请求头赋值在
  落盘时被运行时替换为占位标记，文件产生语法错误，首跑编译失败。
- 根因：工具链对疑似凭据形态的文本做自动脱敏，与代码内容本身无关；
  若不做写后校验，会以语法错误形态在后续环节才暴露。
- 解法：该行改用分步赋值写法避开触发形态；新文件落盘后一律先跑
  语法/类型校验再继续。纪律沉淀：docs/LESSONS-GUARD.md F3。

### 难点 7：审批状态机死锁（设计审查阶段发现）
- 现象：v3 原方案的状态机中，审批 reject 无转移、审批无超时，且 runs
  单活跃唯一索引会把项目永久锁死在一条未决 run 上。
- 根因：终态枚举不完整——设计时只画了正常路径，没有逐状态类证明
  可达终态（拒绝类、超时类、弃权类均无出口）。
- 解法：v4 定案时按状态类枚举重做转移表：reject 有转移、审批带超时
  与名额释放、弃权有 answering 收口；转移表与可达性证明落
  docs/state-machine.md 并由 E2E 逐类验证。纪律沉淀：
  docs/LESSONS-GUARD.md A1、G1。
