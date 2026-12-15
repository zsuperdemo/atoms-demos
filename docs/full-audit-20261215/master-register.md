# Atoms-Demo 全链路梳理总册 (Reduce 归约, 2026-12-15)

- 输入: audit-goals.md / audit-ui.md (F-UI-01..24) / audit-code.md (A-01..08 + 存疑 6 + 驳回 3) / research-industry.md (B1-B24)。
- 分级口径: 甲类 = 方向由定案/不变量唯一确定, 本轮直接修; 乙类 = 需用户裁决, 只登记不动;
  丙类 = 不修并留理由 (含「驳回」与「定性不修」两型, 逐项注明); 存疑 = 维持 fable 轮存疑登记, 证据已更新。
- 处置状态随修复批次回写本册; 乙类清单单独成节 (第六节) 供呈用户。

## 一、目标与提交物对账项 (源: audit-goals)

| 编号 | 事项 | 级别 | 处置 |
|---|---|---|---|
| G-R3/R4/R5 | 飞书硬性三条 (真实交互/持久化/多 Agent) | — | 已完成且已验证, 无缺口, 不立项 |
| G-T1 | 简单核判据 5/5 | — | 已验证, 不立项 |
| G-N01..N18 | 原型对齐净调整 | — | 全部落实或已裁决不做; 其中 N02/N03/N05/N09/N17 的呈现面分叉转 F-UI-01/03/04/05/06/07 |
| G-S1 | 提交物 S1 项目链接 (部署) | 乙 | 见第六节 E-01 |
| G-S3 | 提交物 S3 自我介绍视频 | 乙 | 见第六节 E-02 |
| G-DOCKER | Docker compose 本机实跑 | 乙 | 见第六节 E-03 (沿治理 D-EG-1) |
| G-DOC-1 | SUBMISSION.md「修复回路未实现」表述已被 G-03 事实取代 | 甲 | 本轮回改 |
| G-DOC-2 | SUBMISSION.md 回归表为 196 项旧口径, 现行 464 | 甲 | 本轮更新至现行口径 |
| G-DOC-3 | GOAL.md 22:24 完成记录「接口保留代码」已被 03:47 裁决 + EG-06 取代 | 甲 | 本轮回改并注明取代出处 |
| G-DOC-4 | STATUS.md 逐轮追加体例, 早期节与文末并存易误读 | 甲 | 本轮在文件头加「以后出轮次为准」索引注记 |

## 二、代码与机制项 (源: audit-code)

| 编号 | 事项 | 级别 | 处置 |
|---|---|---|---|
| A-01 | SSE 补发单次 500 上限, 长项目事件静默丢失 (坐实, 中) | 甲 | 补发改分页循环 + >500 事件重连契约测试 |
| A-02 | 终态集合 TS 层四处内联字面副本 (E11 型风险) | 甲 | runner.service 四处 + web TERMINAL 改引 RUN_TERMINAL_STATUSES; SQL 谓词保留字面 (必然落点) |
| A-03 | 错误目录三码从未抛出 (RATE_LIMITED/QUOTA_EXCEEDED/DB_UNAVAILABLE) | 甲 | DB_UNAVAILABLE 接 onError 真实翻译 (PG 连接类错误 -> 503); 预留两码摘除 (与 22:31 不限额口径一致, 无消费) |
| A-04 | runs.budget_cny 只写不读 | 丙 (定性不修) | 与 22:31 裁决一致的记账快照列, STATUS 已登记; 非缺陷, 保留 |
| A-05 | 沙箱项目锁 Map 条目不回收 | 甲 | withProjectLock 链尾自删 (防删后来者链) |
| A-06 | 发布扫描对符号链接静默跳过, 与 fail-closed 口径不符 | 甲 | walk 对符号链接显式记 incomplete |
| A-07 | DESIGN 弹簧第二使用点未实现 (已登记缺口) | 甲 | 与 F-UI-22 合并处置 (改 DESIGN 措辞收为一处, 按成本选) |
| A-08 | 未跟踪产物悬置 (docs/ui-shots/ 与 points-dump.txt) | 甲 | ui-shots 正式入仓; points-dump.txt 为测试线中间转储, 删除 |
| C-存疑-1 | F1b-11 KnownEvent 收窄失效 | **已关闭** | `packages/shared/src/events.ts`（`946b0a4`）以 `Exclude<EventType, ...>` 替代宽泛兜底分支，类型收窄恢复（见第十节） |
| C-存疑-2 | F2-3 listRows 200 上限无分页/无截断信号 | **已关闭** | 升级为 P1 缺陷并修复（`da9b2eb`）：补 `?limit`/`?offset`/`?order` + `{ items, total, truncated }` + 单行 `GET /data/:rowId` + 模板透传 `url.search` + 前端 200 行截断提示，解决 >200 行后 QA 必败问题（见第十节） |
| C-存疑-3 | F2-6 updateState 整 jsonb 覆盖写 | 存疑 | 维持登记 (单写者形态, 已加 `decide`/超时竞态锁防重叠) |
| C-存疑-4 | F2-12 成本按创建日归集 (+DB 时区边界观察) | 存疑 | 维持登记 (呈现口径裁决; 另已于 `da9b2eb` 修复多模型混价 3× 偏差) |
| C-存疑-5 | F4-10(b) 访客配额可重置 | 存疑 | 维持登记 (当前无配额强制面, 前提不成立; 与 A-03 同批口径) |
| C-存疑-6 | F6-12 app-token 无过期/版本/吊销 | 存疑 | 维持登记 (产品安全决策, 关联 B5 令牌契约残余) |
| C-残余-1 | F3-12 账本残余分叉 | **已关闭** | 升级修复（`da9b2eb`）：修复 `/__bind` 失败时 `portOwners` 永久端口泄漏、`stopLocked` `child.on("exit")` 状态竞态覆盖、`portFree` 定时器泄漏及 `markAllStopped` 启动状态对账（见第十节） |
| C-残余-2 | F2-4(b) 软删后 clientId 复用 | 存疑 | 维持登记 (仓内无写 deleted_at 路径, 前提未出现) |
| C-驳回-1 | F1b-8 gitCommitAll 重试 | 丙 (驳回) | 驳回维持 (前提在交付路径不可达) |
| C-驳回-2 | F1b-9 空检查集合成 pass | 丙 (驳回) | 驳回维持 (schema min(1) 在 parse 处抛错) |
| C-驳回-3 | F5-14 回滚标记指向 | 丙 (驳回) | 驳回维持 (指针恒等最新行) |
| C-偏离-1 | codespecs D-1 错误代数 Result 偏离 | 登记维持 | 退出条件未触发, ADR 继续有效 |
| C-偏离-2 | codespecs D-2 formatter 未进构建偏离 | 登记维持 | 退出条件未触发, ADR 继续有效 |

## 三、界面项 (源: audit-ui, F-UI-01..24)

| 编号 | 事项 | 级别 | 处置 |
|---|---|---|---|
| F-UI-01 | 计划确认面未按 N02 合并 (两次顺序审批) | 甲 | 双摘要同屏一次确认; 一次点击依次提交两项审批 (PRD 先行、Spec 就绪后按同一授权提交), 分项驳回保留, 服务端判定面不减 |
| F-UI-02 | 模型档位选择入口缺失 (N08) | 乙 | 见第六节 E-04 |
| F-UI-03 | 版本卡缺 Git 分支呈现 (契约有值未消费) | 甲 | 版本卡次级行补 branch 呈现 |
| F-UI-04 | 版本呈现位置与附录不符 (附录定左栏, 实现在右栏页签) | 甲 (文档) | 回写附录 N03/2.3 为右栏版本页签 |
| F-UI-05 | 检查员单列头像与附录 2.1/N09 不符 | 甲 (文档) | 回写附录 2.1/2.6/N09 承认五名呈现 (与判定独立性同向, 测试已按五名验收) |
| F-UI-06 | Console 页签未独立 (详细记录合并呈现) | 甲 (文档) | 实现已有「原始事件/运行输出」两段分流; 回写附录 N05 为分段呈现口径 |
| F-UI-07 | 发布进行中取消入口缺失 (N17) | 甲 (文档) | 发布为本地同步短动作; 回写附录 N17 为「不设取消边」并注明理由 |
| F-UI-08 | zip 导出入口缺失 (A28) | 乙 | 见第六节 E-05 |
| F-UI-09 | 上传 accept 未覆盖 .jpeg (服务端白名单同缺) | 甲 | 前端 accept 与服务端 ALLOWED_EXTS 同批补 jpeg, 两面逐项对账 |
| F-UI-10 | 移动端纵排顺序与 DESIGN 登记不符 (预览排最后) | 甲 | 按 DESIGN 登记序重排 (状态与主动作 -> 预览 -> 进程 -> 对话) |
| F-UI-11 | 键盘模式不完整 (页签漫游/@ 浮层 Esc 与方向键) | 甲 | 页签补方向键漫游 + aria 配对; 浮层补 Esc/方向键/Enter 选择; 功能点矩阵补键盘条目 |
| F-UI-12 | 设备切换按钮 36px 低于 40px 下限 | 甲 | .seg min-height 改 40px |
| F-UI-13 | 工作区加载态与真空态不可分; 应用级错误视图无重试 | 甲 | detail 未回时渲染加载占位; main 错误视图加重新加载按钮 |
| F-UI-14 | 预览 iframe 无 sandbox 属性 (观察) | 丙 (定性不修) | 预览由独立沙箱进程在独立端口提供, 与平台页跨 origin, DOM 隔离成立; 与 B10 合并. 残余: 跨 origin iframe 的顶层导航未受限, 本机形态下登记为已知限制 |
| F-UI-15 | 状态句同屏双面重复呈现 | 甲 | 左栏状态句改呈现最近动静时间 (不同信息), 状态句只在中栏大字一处 |
| F-UI-16 | app.css 裸色值多处, 判据无机器消费点 | 甲 | 裸色值全量 token 化; check-tokens 扩检查面 (app.css 裸色值即红, 反例实证) |
| F-UI-17 | tokens.css 五个 token 未在 DESIGN front matter 登记 | 甲 | 四色补登记 front matter + --raised-ring 登记 elevation; check-tokens 补双向差集检查 |
| F-UI-18 | 阶段刻度完成色与 DESIGN 登记不符 | 甲 (改 DESIGN) | 实证: 完成绿与进行中琥珀/深青需可区分, 现行呈现已经用户截图验收; 回写 DESIGN 登记完成态为成功绿 + 连接线浅深青, 留痕 |
| F-UI-19 | 左栏项目名长串溢出风险 | 甲 | .rail-title 与 .project-card-name 补 overflow-wrap: anywhere |
| F-UI-20 | 发布拦截清单在普通视图直出路径与代码片段 | 甲 | 普通视图只呈规则人话 + 文件名定位; 路径与片段收进折叠技术细节 |
| F-UI-21 | @ 浮层文案统一用「他」 | 甲 | 改中性表述「这位」 |
| F-UI-22 | 弹簧第二使用点 (完成态版本标记) 未落 | 甲 (改 DESIGN) | 与 A-07 合并: 按成本选改 DESIGN 措辞收为一处 (发布徽记), tokens.css 注释同步 |
| F-UI-23 | main.tsx 注释与 EG-06 终局不符 | 甲 | 注释回改为无账号体系口径 |
| F-UI-24 | spinner 降级登记与实现形态差 (省略号文案 vs 静态环) | 甲 (改 DESIGN) | 回写 DESIGN 降级登记为静态环 |

## 四、业界调研候选 (源: research-industry, B1-B24)

| 编号 | 候选 | 级别 | 处置 |
|---|---|---|---|
| B1 | 发布门扩面: 数据访问规则检查 | 乙 | E-06 (门扩面) |
| B2 | finding 分级: 仅 critical 阻断 | 乙 | E-07 (门语义变更) |
| B3 | 密钥扫描补面: 平台密钥值匹配 + 编码变体 | 乙 | E-06 (门扩面) |
| B4 | 密钥扫描补面: 熵阈值/指纹忽略/baseline | 乙 | E-06 (门扩面) |
| B5 | 平台自签令牌加类型前缀 | 乙 | E-06 (门扩面同族 + 令牌契约变更) |
| B6 | Publish Anyway 治理: 理由枚举化 + 待复扫销账 | 乙 | E-08 (放行治理) |
| B7 | Publish Anyway 放行有效期/版本绑定失效 | 乙 | E-08 (放行治理) |
| B8 | 发布后复扫记账 | 乙 | E-08 (放行治理) |
| B9 | 模板层安全门前移 | 乙 | E-09 (门语义变更) |
| B10 | 预览隔离待核 | 丙 (核查后不修) | 与 F-UI-14 合并: 独立 origin 已满足候选要求 |
| B11 | 版本契约补明: 数据结构变更不随回滚撤销 | 甲 | 版本卡回滚说明文案补明 (文案面) |
| B12 | 计划面分段批注 + 批准后计划归档 | 乙 | E-10 (计划面交互变更) |
| B13 | Spec 摘要补 Verification 要素 | 乙 | E-10 (计划面内容变更) |
| B14 | 评测口径成文: pass^k / cost per success, 现行标注带验证器 pass@2 | 甲 (文档) | HIGHLIGHTS 补评测口径标注 |
| B15 | QA 探针评估器隔离自查 | 甲 (核查) | 本轮核查: 探针为平台侧代码, 期望源自 Spec 契约, 生成产物不可见探针实现亦不可篡改其执行; 结论登记闭合 |
| B16 | 黄金任务集方法 (FAIL_TO_PASS/PASS_TO_PASS) | 乙 | E-11 (评测设施, 22:28 范围令外) |
| B17 | 恢复语义: 阶段级 checkpoint | 乙 | E-12 (架构增强) |
| B18 | 确认门纪律成文 (门前工作幂等重跑/恢复值类型校验) | 甲 (文档) | state-machine.md 增补确认门纪律节 |
| B19 | 缓存前缀字节稳定性回归 (哈希入日志) | 丙 (不修) | 同一不变量已由 provider.contract 字节级逐字断言守门; 哈希入日志无消费点, 不新增只写不消费面 |
| B20 | 完成面事实小结 (总耗时+完成步数/预期时长) | 乙 | E-13 (呈现新增元素) |
| B21 | 时间线跟随纪律 (上滚暂停跟随+回最新入口) | 乙 | E-13 (交互行为变更) |
| B22 | SSE 协议面成文 (终态关流/退避上限/续传中停止语义) | 甲 (文档) | state-machine.md 增补 SSE 协议口径节 |
| B23 | reduced-motion 验收清单扩三项 (CSS+JS+blur) | 甲 (文档) | DESIGN 动效节增补三面清单口径 |
| B24 | 发布前呈现与上一发布版本 diff | 乙 | E-14 (新呈现面) |

## 五、计数

- 甲类: 38 项 (目标文档 4 + A 组 7 + F-UI 21 (含与 A-07 合并的 F-UI-22) + B 组 6), 其中实现修复与文档回写混合, 逐项状态见各批回写。
- 乙类: 14 个呈报条目 (E-01..E-14, 覆盖 21 个原编号)。
- 丙类: 7 项 (A-04、F-UI-14、B10、B19、C-驳回-1..3)。
- 存疑维持: 8 项 (C-存疑-1..6 + C-残余-1..2)。偏离登记维持: 2 项 (D-1/D-2)。

## 六、乙类清单 (只登记, 供呈用户裁决)

| 编号 | 一句话 | 影响 |
|---|---|---|
| E-01 (G-S1) | 项目部署到哪台机器/域名未定, 提交链接未形成 | 提交物四项唯一未形成项; 定后即可部署并公网复验 |
| E-02 (G-S3) | 自我介绍视频 | **非飞书现行必含项**（2026-12-15 飞书原件逐字核验未要求视频；仓内已有 2m58s 产品演示视频 `docs/submission-video/atoms-demo-intro.mp4` 作为可选加分素材） |
| E-03 (G-DOCKER) | Docker/compose 形态是否在本机外实跑验证 | 现为静态校验通过、实跑 UNOBSERVED（本机无 Docker daemon）；单端口形态已由 `pnpm start` 在 Windows 11 与 macOS 实测 |
| E-04 (F-UI-02) | 模型档位/引擎透明度入口 (N08) | **已闭环**（`946b0a4`/`da9b2eb`/`cd5ca87`）：`MeDTO.platform.engineLabel` 由服务端下发，工作区持续可见演示模式或真实配置引擎，首页同步呈现今日用量与每日限额（`H15`/`L15` 通过；不虚构未配置档位） |
| E-05 (F-UI-08) | zip 导出入口 (A28) | **已实施并入仓**（`commit 2ef1f72`，`e2e-p2` 与 `ui-fullchain2` R15 实测通过；契合飞书「至少一个延展能力」与 Atoms 导出能力，保留） |
| E-06 (B1/B3/B4/B5) | 发布门与密钥扫描扩面 (数据访问规则/编码变体/熵阈值与 baseline/令牌前缀) | **已实施并加固**（`7fbb2c3` + `f6a2a3e` + `da9b2eb` 修复编码预算饥饿/base64url/全平台表规则；B5 平台自签令牌加前缀契约变更仍记残余） |
| E-07 (B2) | finding 分级: 仅 critical 阻断, warning/info 留痕不阻断 | **已实施** (2026-12-15 用户点选, commit 9427124; 门语义变更见第九节点名) |
| E-08 (B6/B7/B8) | Publish Anyway 治理三项: 理由枚举+待复扫销账、放行有效期、发布后复扫 | **已实施并加固**（`2ee2dba` + `da9b2eb` 修复 `incomplete.length > 0` fail-open 销账缺陷与 `liveAlert` 一致性） |
| E-09 (B9) | 模板层安全门前移 (模板变更时 SAST) | **已闭环**（`da9b2eb`）：`scan.unit` 新增模板层 SAST 预检门，直接扫描 `template/app/server.mjs` 并对任何 `critical`/`high` 发现阻断回归（`scan.unit` 28 → 33 项） |
| E-10 (B12/B13) | 计划面增强: 验收标准呈现、归档卡与驳回意见 | **已闭环**（`cd5ca87`）：合并确认卡与归档卡呈现包含功能及人话验收标准（零 `WHEN/SHALL` 泄露，`M02b`），驳回支持填写修改意见并透传落库（`M04b`） |
| E-11 (B16) | 黄金任务集评测设施立项 | 22:28 范围令已砍评测/压测设施，保持不立项 |
| E-12 (B17) | 阶段级 checkpoint 恢复语义 | 维持延后（架构增强项，当前 `recoverInterrupted` 已在启动前 `await` 并保留全部停泊态） |
| E-13 (B20/B21) | 完成面事实小结与时间线跟随纪律 | **已闭环**（`cd5ca87`/`e28ceab`）：完成态呈现总耗时与完成步数（`M16`），时间线支持自动跟随、上滚暂停不抢滚与「回到最新」（`M15`，同步滚底消除 smooth 竞态） |
| E-14 (B24) | 发布前与上一发布版本 diff 呈现 | **已闭环**（`946b0a4`/`da9b2eb`/`cd5ca87`）：后端 `computePublishDiff` + `GET /versions/diff` 与 `ProjectDetailDTO.publishDiff`，前端在有新版待发布时呈结构化人话差异并在发布后收起（`R16`、`wave2.regressions` 通过） |

## 七、甲类修复执行记录 (逐批回写)

(随批次更新)

### 服务器批 (commit d0f8312)
- A-01 已修: SSE 补发改分页循环 (runs.routes.ts), integration 新增契约
  测试 4 项 (620 条事件直插 → after=0 重连收满 620、无重复、达尾 seq),
  实测全过。F-UI-09 服务端同批: ALLOWED_EXTS 补 jpeg; 落库面发现第三
  落点 — files.ext 的 DB CHECK 约束未含 jpeg 致 500, 新增迁移
  0007_files_ext_jpeg.sql 同步, integration 补上传两面测试 (jpeg 201 /
  exe 422)。
- A-02 已修: runner.service 四处内联终态数组与 web TERMINAL 均改引
  shared RUN_TERMINAL_STATUSES 单点 (SQL 谓词字面为查询面, 不属集合
  消费, 保留)。
- A-03 已处置: DB_UNAVAILABLE 接真实路径 — app.ts onError 以
  isDbUnavailableError (SQLSTATE 08xxx/53300/57P01 + 连接 errno +
  连接终止文案) 翻译为 503; RATE_LIMITED/QUOTA_EXCEEDED 两码无产生
  面, 自 shared 错误码目录摘除并留目录纪律注释。review.fable 补 4 项
  识别检查。
- A-05 已修: withProjectLock 在链尾自清表条目; sandbox.pool 补锁表
  回收检查 1 项。
- A-06 已修: collectAppFiles 对符号链接显式记 incomplete (发布转
  scan-incomplete 拦截); review.fable 补符号链接检查 1 项。
- 环境注记: 本轮开工时测试 PG 环境缺失 (atomspg 用户与 /opt/atoms-pg
  不存在, 疑 VM 重建未恢复), 按 LESSONS-GUARD D4 自 embedded-postgres
  包重建 /opt/atoms-pg/native (bin/lib/share 全树 + .so 符号链接) 与
  atomspg 系统用户后套件恢复。

### Web 批 (commit 8475568)
- F-UI-01 已修: 计划卡双摘要同屏 (方案未就绪明示还在写 + 一次确认
  语义), 确认计划后置链式授权, 方案审批出现时按同一授权自动提交
  一次; 授权只存页面内存, 离开重进后方案面照常呈现可分项驳回;
  服务端两道顺序门与判定面未动。ui-fullchain2 点位口径已更新
  (M02/M03/M05a/M05/M06/M07), FEATURE-MATRIX 同步。
- F-UI-03 已修: 版本卡补分支行 (branch 非空时呈等宽小字)。
- F-UI-09 前端已修: accept 补 .jpeg (与服务端、DB 约束三面同集)。
- F-UI-10 已修: 900px 以下左栏 display:contents 展平, 子项按 DESIGN
  登记序以 order 归组 (状态与主动作 → 预览 → 进程 → 对话)。
- F-UI-11 已修: 页签方向键漫游 + Home/End + aria-controls/labelledby
  配对 + tabIndex 漫游; @ 浮层 Escape 关闭、上下键活动项、Enter 选中。
  FEATURE-MATRIX 增补 K01/K02 两点 (浏览器实测归后续轮次, 本轮以
  代码与类型检查为据)。
- F-UI-12 已修: .seg min-height 36px → 40px。
- F-UI-13 已修: detail 未加载时工作区呈加载占位 (与真空态可分);
  main.tsx 错误视图补「重新加载」按钮。
- F-UI-15 已修: 左栏状态句改呈最近动静时间, 状态句只留中栏一处。
- F-UI-16 已修: app.css 裸色值 22 处清零 — #fff 按语境归 on-primary /
  surface-raised, on-inverse alpha 四档与光晕/玻璃亮边/接缝阴影登记
  为派生 token 组, #f0a49c 登记 --error-on-inverse。
- F-UI-17 已修: DESIGN colors 补登记五键 (inverse-raised /
  on-inverse-muted / on-surface-2 / error-container / error-on-inverse)
  + elevation 补 ring 档; check-tokens 新增检查 5 (登记双向差集) 与
  检查 6 (消费面裸色值扫描), 两项均以反例注入实证会红, 恢复后全绿;
  validate_design 0 error, 五键用途已补进 Colors 节。
- F-UI-18 已回写: DESIGN 阶段刻度完成态登记改「成功绿点 + 连接线浅
  深青填充」两处, 回写留痕已入 DESIGN 留痕表。
- F-UI-19 已修: .rail-title 与 .project-card-name 补 overflow-wrap:
  anywhere。
- F-UI-20 已修: 发布拦截清单普通视图只呈人话规则 + 文件名, 全路径
  与代码片段收入「技术细节」折叠。
- F-UI-21 已修: 「（这一轮由他带头）」→「（这一轮由这位带头）」。
- F-UI-22 已收口: 弹簧许可由两处收为一处 (发布成功徽记), DESIGN 与
  tokens.css 注释两处文本同步, 回写留痕已入表。
- F-UI-23 已修: main.tsx 文件头注释回改为无账号体系口径。
- F-UI-24 已回写: DESIGN spinner 降级登记改「静态环」, 留痕已入表。
- B11 已修: 版本卡回滚说明补明数据结构变更的呈现口径 (多出的信息
  项在旧版本不可见)。
- B23 已成文: DESIGN 降级面补三面清单 (CSS 动画过渡 / JS 补间交错
  / backdrop blur 回落纯色)。

## 八、终局验收回写（2026-12-15）

### 验收结果

| 面 | 结果 |
|---|---|
| `pnpm test:all`（scripts/test-all.mjs） | 21 个门/套件、476 项检查全绿，exit 0（基线 464，新增 12 项逐项见下） |
| ui-fullchain2 全量 | 80/80 点全过（main 全场景 + mobile + sim-flaky + sim-broken 三相实跑；78 原点位 + 新增 M05a、V04） |
| e2e.fastcode（独立入口） | 2 例全过，FASTCODE E2E ALL GREEN |

新增检查 12 项构成：integration +6（A-01 SSE 长补发契约 4 项：
620 事件分页补发齐全、无重复、序达尾、终态后关闭；F-UI-09 上传
两面：jpeg 放行 201、exe 拒绝 422）、sandbox.pool +1（A-05 锁表
条目回收）、review.fable +5（A-06 符号链接扫描缺口、A-03 数据库
不可用识别 4 项）。check-tokens 新增两项检查（登记双向差集、
消费面裸色值扫描）以门形式计入 test:all 的 gate 行，不计入 476
的套件检查数。

### 关键 UI 截图留证

- 计划确认合并面（F-UI-01）：`docs/ui-fullchain2/shots/B-approval-prd.png`
  （双摘要同屏 + 方案未就绪明示）、`B-approval-merged.png`（M03
  一次确认直达完成）、`B-approval-spec.png`（M05a 重进后方案面）。
- 移动端纵排新序（F-UI-10）：`docs/ui-fullchain2/shots/K-mobile-order.png`
  （390px 顶部：左栏头 → 阶段刻度 → 需求表单序），V04 以四组纵向
  位置实测排序断言。

### 终局验收中发现并处置的两项

1. **ui-fullchain2 启动参数静默假绿（工装缺陷，已修）**：无
   `--only` 参数时旧解析取 argv[0]（node 路径）作场景过滤集，
   场景循环零执行却照常打印 DONE 全过。本轮首跑三相即此形态，
   经结果文件时间戳与日志无场景输出识破；已改为缺省跑全量
   ORDER 并留注释。此缺陷意味着「不带参数的默认全量跑法」在旧
   口径下不可信；本轮全部结论均来自修复后的实跑日志。
2. **sim 相 PG 端口冲突（环境面，已处置）**：假绿轮次泄漏的
   postmaster 与 TIME-WAIT 套接字占用 127.0.0.1:55444，使后续
   sim 相 postmaster 只能绑定 IPv6、admin 连接被拒。清理泄漏
   进程与等待 TIME-WAIT 过期后两相实跑通过（SIM1/SIM2）。
   泄漏点在套件前置段（admin 连接异常路径未走 finally 关停），
   本轮未改该结构，登记为工装已知项，后续轮次起跑前先查
   55444 端口占用。

### 甲类逐项处置状态（回写）

- 目标文档 4 项（G-DOC-1..4）：已修（文档批）。
- A 组 7 项（A-01/02/03/05/06/07/08）：已修（服务器批、Web 批、
  A-08 入仓批）；A-04 丙类不修。
- F-UI 21 项：已修（Web 批）；F-UI-02/08 归乙类、F-UI-14 丙类。
- B 组 6 项（B11/14/15/18/22/23）：已修（文案、文档口径、成文
  与核查登记）；其余 B 项按乙/丙分级登记，未动实现与门语义。

### 计数总账

- 甲类 38 项：全部处置完成并有复测证据。
- 乙类 14 个呈报条目（E-01..E-14，覆盖 21 个原编号）：未动，
  待用户裁决，清单见第六节。
- 丙类 7 项：不修，理由见总册丙类节。
- 存疑维持 8 项、偏离登记维持 2 项：状态不变。

## 九、乙类点选实施记录 (2026-12-15, 用户点选 E-06+E-07+E-08)

### E-06 扫描扩面 (commit 7fbb2c3, 熵校准修正 f6a2a3e)
- 数据访问规则 (B1): 跨项目数据区引用 app_<他项目> = critical/cross-schema-access; 平台内部表直引 = high/platform-table-access; 直连驱动引用 (pg/mysql2/mongodb 等导入与连接构造) = high/direct-db-driver; 无口令连接地址 = medium/db-connection-string (带口令形态由 critical 的 connection-string-password 单记, 跨度去重)。
- 密钥补面 (B3): 平台自有凭据值匹配 — 当前项目的应用令牌 (HMAC 派生) 与数据库口令 (密文解密, 仅内存比对) 出现在应用文件即 critical/own-secret-value, snippet 只记标签不带值; base64 与 URI 编码变体解码后以同一字面量判据复扫, 命中记 encoded-secret (内层 critical 或自有凭据时 critical, 否则 high)。
- 熵与指纹 (B4): 高熵串检测 high/high-entropy-string, 阈值进配置 SCAN_ENTROPY_THRESHOLD (默认 4.5, 范围 3.5–6.0); 良性形状 (URL/十六进制哈希/UUID/路径) 与占位值豁免; 每条发现带 sha256 指纹 (rule|file|sha256(命中值)), baseline 与销账按指纹对账 (消费点在 E-08 账本)。校准修正 (f6a2a3e): 含 ${} 插值的模板串是代码而非字面量值 — 平台模板 server.mjs 的 data 面 URL 模板表观熵 4.6 必误报, 熵面跳过含插值的 token, e2e-p2 与 scan.unit 双面钉住。
- 令牌前缀 (B5): 常见前缀识别已实施 — xox[baprs]-/AIza/sk_live_/rk_live_/JWT 三段式记 high/token-prefix-literal, 既有 sk-/gh[pousr]_/AKIA 字面量规则为 critical。**残余**: B5 原文「平台自签令牌加类型前缀」属令牌契约变更 (appTokenFor 派生形态变更, 影响存量沙箱令牌比对), 本包按点选口径只做识别侧, 契约变更未实施, 待用户裁决是否另立。
- 证据: scan.unit 4 → 28 项全绿 (分级逐条钉住/自有凭据命中与未命中/双编码命中/熵真假样本与阈值消费/数据访问五规则/指纹稳定性); settings.unit 增熵阈值四项。

### E-07 发现分级 (commit 9427124)
- **门语义变化 (单独点名)**: 旧口径 = 任一 finding 阻断发布 (409); 新口径 = 仅 critical 阻断, high 及以下提示后直接发布, decision 记 warnings 且发现随发布记录留痕。scan-incomplete (取证缺口) 定级 critical/scan-coverage 且仍不可放行 (F4-3 fail-closed 口径不变)。
- 契约: ScanFindingDTO 增 severity/category/hash (shared 单点); 既有规则逐条定级钉在 scan.unit (真凭据形态 = critical, 赋值字面量/前缀/熵 = high, 无口令连接地址 = medium; low 级保留轴, 当前规则集无 low 项)。
- 前端: 被拦面与发布成功面按级别人话呈现 (严重问题/需要注意/提醒/小提醒, 词表 humanize 单点), warnings 成功面附提醒清单。
- 证据: e2e-p2 场景 B 增 warnings 链 (live/warnings + 账含 warnings); ui-fullchain2 新增 warnings 场景与矩阵 R14 实测通过; 迁移 0008 扩 decision 枚举。

### E-08 放行治理 (commit 2ee2dba)
- 理由枚举 (B6): Publish Anyway 必选 fix-later / false-positive / urgent, 自由文本仅补充 (≤500 字); 无理由服务端拒绝 (VALIDATION_FAILED 422, 不落记录), 枚举外值路由边界拒绝; 前端未选理由时确认按钮禁用, scan-incomplete 时隐藏放行控件。
- 待复扫清单与销账 (B6): 新表 scan_finding_ledger (迁移 0009), 放行记录绑 scanId 与版本 (security_scans.anyway_reason/anyway_note + 账本 version_no/scan_id); 只记被放行的 critical — fix-later/urgent 记 open, 项目 detail 与发布结果呈清单, 发布前先呈 (版本页签常驻); 每次扫描后对账, open 项不在原始发现中即销账删除。
- 误报 baseline (B4/B6): false-positive 记 baselined, 后续扫描按指纹过滤不再报 (含同值复现验证)。
- 放行版本绑定 (B7): 放行只对被拦的那一版与那次扫描生效 (沿 F5-3 版本绑定 + 本次 scanId 入账), 不跨版本复用 — 新版本/新扫描必须重新走门。
- 发布后复扫 (B8): detail.scanAlert 取 live 版本最近一次扫描 — 为 blocked 且含未被清单跟踪的 critical 时呈待处理提示, 不自动下线; 入待复扫清单后不再双面重复提示 (口径经 e2e 实测修正: 历史被拦扫描描述旧代码面, 不据此长期挂提示)。
- 证据: e2e-p2 新增 25 项断言 (场景 B 增 6: 分级 warnings 链 3 + urgent 留痕 2 + 销账 1; 治理场景 B2 共 14: 无理由/枚举外被拒、fix-later 留痕与账本行 open/理由/版本、未修保持、修复销账、baseline 不再报; 发布后复扫段 5: 新 critical 被拦、scanAlert 呈提示、入清单后消提示、双清), e2e-p2 45 → 70 项全绿 (增量以 git diff check() 计数核对); ui-fullchain2 anyway 场景改两步放行, 新增 R13 (待复扫清单呈现) 实测通过, R11 口径更新。

### 验收总账 (本包)
- test-all: 首轮实跑 484 项 (基线 476, +8 为运行时计数口径净增; 逐套件: scan.unit 4→28、settings.unit +4、e2e-p2 55→70、review.fable 等其余无回归), 其中 e2e-p3 与 review.fable 两套件在串行全跑时因 /tmp (512M tmpfs) 被多套件 PG 数据目录与他线 scratch 累积耗尽而失败 (initdb No space left), 两套件单独复跑均 ALL GREEN (e2e-p3 14 项、review.fable 全绿), 定性为环境容量问题非代码回归; 后续两轮全跑同因中断, 未取得单次全绿凭据, 以逐套件证据合计为准 (诚实边界)。
- ui-fullchain2 发布面子集 (含前置链 main/iterate): R08/R09/R10/R11/R12/R13/R14 全过, 该轮汇总 82/82。截图留证: shots/E-blocked.png (被拦面分级呈现)、shots/F-anyway.png (理由单选面)、shots/F-open-list.png (待复扫清单)、shots/H-warnings.png (warnings 直发提醒面)。
- e2e.fastcode (付费面): 本包未触及其链路 (扫描/发布面变更与其正交), 按 test-all 口径未跑, 标 UNOBSERVED。

### 补跑凭据 (2026-12-15, 用户点选补跑)
- 结果: `pnpm test:all` 单次全跑 **ALL GREEN, 退出码 0, 21 个门/套件, 529 项检查** (test-all 运行时 PASS 计数口径; 逐套件: arch.fitness 11、settings.unit 22、qa.synth 6、scan.unit 28、page.render 10、codegen.snapshot 8、provider.contract 28、pool.unit 2、sandbox.pool 15、integration 19、runner.gaps 38、e2e 96、e2e-p2 70、e2e-p3 14、ui-fullchain 69、review.fable 93, 静态门 5 个全过)。完整输出: docs/full-audit-20261215/testall-rerun-20261215.log (末行 TEST_ALL_EXIT=0)。**上文「单次全绿凭据未取得」的诚实边界至此关闭, 改记已取得。**
- 根因处置 (非凑绿): 上轮失败为 /tmp (512M tmpfs) 容量问题。本轮先盘点: /tmp 大头为他线 ai-proxy 的 baseline/fix2a 工作副本 (约 299M, 该线在飞, 未动); 本线可清残留仅 atoms-review-* 临时目录 12 个与 atoms-pg-*.log 5 个 (已删, 合计 <1M)。PG 数据目录在套件源码中为写死常量、不读环境变量, TMPDIR 迁不动 — 按 ui-fullchain 既有先例把 integration/e2e/e2e-p2/e2e-p3/review.fable 五个套件的 dataDir/projectsDir 常量迁至盘面 /opt/atoms-test-scratch/ (pgLogFile 仍留 /tmp, 量级 KB), 并以 TMPDIR=/opt/atoms-test-scratch/tmp 跑全量 (os.tmpdir() 消费方一并离 tmpfs)。integration 单套件先行验证: 数据落盘面 48M、/tmp 用量零增长、全过后才全跑。全跑期间 /tmp 用量 664K, 不再与他线争 tmpfs。
- 环境事件 (如实登记, 非套件失败): ①首次启动因非登录 shell PATH 缺 pnpm 以 127 退出, 未运行任何套件; ②第二次全跑进行至 provider.contract 时运行环境重启 (VM 重建), 进程中断、日志截断, 且 atomspg 用户与 /opt/atoms-pg、/opt/atoms-test-scratch 被清 — 按 LESSONS-GUARD D4 自 embedded-postgres 包重建 native 全树 (含 pg-symlinks 14 条与 ldconfig 注册) 与 atomspg 用户、重建 scratch 目录, integration 冒烟全过后第三次全跑取得上述凭据。

## 十、anyone × 飞书 × atoms.dev 深度对齐轮闭环回写 (2026-12-15, e28ceab)

本轮在 `2ef1f72` 基线上通过三路独立审计（规格对齐 / 后端与 `codespecs` / UI 与 `uispecs`）、并行施工与独立只读验收闭环了以下登记项，完整四盒对账与飞书更新文案见 `docs/full-audit-20261215/anyone-feishu-atoms-alignment.md`：

- **乙类新增闭环（6 项）**：`E-04`（工作区引擎/演示标识 + 首页限额）、`E-05`（已于 `2ef1f72` 正式入仓并保留）、`E-09`（模板层 SAST 预检门）、`E-10`（确认卡/归档卡功能与人话验收标准 + 驳回修改意见）、`E-13`（完成态事实小结 + 时间线智能跟随防抢滚）、`E-14`（`publishDiff` 发布前版本差异对比）。
- **存疑与残余升级关闭（3 项）**：`C-存疑-1`（`KnownEvent` 类型收窄修复）、`C-存疑-2`（`listRows` 分页/截断信号 + 单行查询 + 模板透传 query，消除 >200 行后 QA 必败缺陷）、`C-残余-1`（沙箱 `/__bind` 端口泄漏、`stopLocked` 退出竞态、`portFree` 定时器泄漏与启动状态对账）。
- **单次全量实测凭据**：macOS `e28ceab` 单次运行 `pnpm test:all` **26 个门/套件、759 项检查全绿（exit 0）**，日志存档于 `docs/full-audit-20261215/testall-macos-20261215.log`；`ui-fullchain2` 扩至 **100/100 PASS**；`codespecs` `code_design_lint` **0 HARD**；`uispecs` 五工具门 PASS、8 维视觉审评全部 **≥ 8.5**；`scripts/start-local.mjs` 在 macOS ExFAT 卷自动迁库 APFS 并通过跨重启持久化验证。
- **剩余开放项（仅 4 项，诚实登记）**：① `E-01` 公网部署链接与飞书副本回收通道填写（需提交人操作）；② `E-03` Docker 镜像实跑（本机无 Docker daemon）；③ `E-12` 阶段级 checkpoint 恢复（延后架构增强）；④ `B5` 平台自签令牌加前缀契约变更（延后安全契约演进）。`E-11` 按 22:28 范围令不做，`E-02` 经飞书原件核验非必含项。

