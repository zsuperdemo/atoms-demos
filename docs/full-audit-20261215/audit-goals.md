# Atoms-Demo 全部事项与目标完备性对账（分片 A）

- 日期：2026-12-15
- 性质：只读对账，只报事实与出处，不做新裁决。
- 真源：飞书需求要点（经 v4 定案稿第一节转录）、`~/workspace/goals/atoms-demo/files/Atoms-Demo-v4-定案稿.md`、`~/workspace/goals/atoms-demo/files/Atoms-原型对齐附录.md`、`~/workspace/goals/atoms-demo/GOAL.md` 决策链、`~/workspace/atoms-demo/docs/STATUS.md`、`~/workspace/atoms-demo/docs/SUBMISSION.md`，及各轮报告（GAP-INVENTORY、FINDINGS、IMPLEMENTATION、ui-fullchain2 REPORT、entropy PROGRESS）。
- 状态取值：已完成且已验证 / 已完成未验证 / 未完成 / 已裁决不做。

## 一、飞书硬性要求（三条）与加分项

| # | 事项 | 状态 | 证据出处 | 缺口说明 |
|---|---|---|---|---|
| R3 | 真实交互（非纯静态） | 已完成且已验证 | SUBMISSION.md 硬性要求 1；tests/e2e.ts 五样例预览 POST/GET 检查（96 项）；ui-fullchain2 78/78 浏览器行为驱动 | 无 |
| R4 | 数据持久化（不限方案） | 已完成且已验证 | SUBMISSION.md 硬性要求 2；e2e 每例「沙箱重启后仍在 + PG 直查行在」双验；e2e-p2 迭代/回滚数据面检查 | 无 |
| R5 | 至少一个 AI Agent 驱动核心功能（建议多 Agent） | 已完成且已验证 | 五智能体管线（Mike/Emma/Bob/Alex/QA）；tests/e2e.fastcode.ts 真实模式 2 例全程走完；provider.contract 17 项 | 无 |
| 加分 | 实时流式输出 | 已完成且已验证 | SSE 落库后推送 + `?after=` 续传检查（e2e）；B4 流式透传（IMPLEMENTATION.md） | 无 |
| 加分 | 优秀 UI/UX | 已完成且已验证 | 界面重做轮（DESIGN.md 真源、四工具验收记录在 ui-check/ui-motion）；ui-shots 14 张实拍；ui-fullchain2 78 点 | 无（审美结论属评审面，本表只记交付与机检事实） |
| 加分 | Atoms 官方 SDK | 已裁决不做 | 附录 A33/2.8：飞书所给链接实测 404、帮助中心无 SDK 文档，R9 关闭销项（N18 已回写） | 公开面无可执行路径；官方渠道获得文档后以新 ADR 重开（附录 2.8 边界） |
| R10 | 自定产品方向与创新 | 已完成且已验证 | 定案取复刻一路 + 机制创新点（确定性 codegen、QA 三态、发布扫描门）见 HIGHLIGHTS.md 六项亮点 | 六维无权重无合格线（飞书原文未给），达标与否由评审定，本表不下结论 |

## 二、提交物四项

| # | 提交物 | 状态 | 证据出处 | 缺口说明 |
|---|---|---|---|---|
| S1 | 项目链接 | 未完成 | GAP-INVENTORY G-20(a)；GOAL.md 完成记录 | 仅有本机地址，评审方无法打开；部署机器/域名待用户点选（已三次呈报，用户未回复该点选）。仓库自创建起无 remote 配置，无远端托管面 |
| S2 | 亮点与难点说明 | 已完成且已验证 | 仓库 docs/HIGHLIGHTS.md（亮点六项 + 难点七项，只记实测发生过的）；提交副本素材在 goals 侧 files/HIGHLIGHTS.md | 无 |
| S3 | 约 3 分钟自我介绍视频 | 未完成 | SUBMISSION.md 未做项；GAP-INVENTORY G-20(b) | 须用户本人录制，不在仓库交付范围；脚本已备于 ~/workspace/proactivity/atoms-demo-submission/自我介绍视频脚本与提交清单.md（姓名与背景两处待替换） |
| S4 | 辅助信息 | 已完成且已验证 | docs/SUBMISSION.md（硬性要求逐条对照 + 未做项清单）、README、docs/STATUS.md | 一处时效注记见第七节（SUBMISSION.md 两处表述已被后续轮次 supersede） |

## 三、期限与简单核判据

| # | 事项 | 状态 | 证据出处 | 缺口说明 |
|---|---|---|---|---|
| T-期限 | 2026-12-15 12:00 前完成全部需求方案开发落地 | 已完成且已验证（核心面口径） | GOAL.md 完成记录：2026-12-14 23:11 核心面全部实现并交付，HEAD f8e9ea0，196 项回归全绿；cron atoms-demo-advance-hourly 同日禁用、跟踪项关闭 | 「全部需求」按 22:28 范围令的核心面口径；S1/S3 两件用户侧事项不在该口径内，单列于第二节 |
| T1 | 简单核跑通判据：5 样例 ≥4 全程走完 + 持久化双验 | 已完成且已验证（5/5，超判据） | STATUS.md P1 节：5 样例逐例全程走完，每例含沙箱重启后仍在 + PG 直查 | 无 |

## 四、原型对齐净调整 N01–N18 落实

| 项 | 状态 | 证据出处 |
|---|---|---|
| N01 澄清回合 | 已完成且已验证 | STATUS P1 节（留言样例含澄清回合）；e2e |
| N02 计划确认面（双摘要同屏、一次确认、分项驳回） | 已完成且已验证 | STATUS P1 节核心链形态 |
| N03 版本卡四要素数据契约 | 已完成且已验证 | e2e 每例含版本卡四要素检查；ui-shots 06 |
| N04 预览设备切换 | 已完成且已验证 | ui-fullchain 系列点位（预览设备框） |
| N05 Console 页签（按 source 分流） | 已完成且已验证 | 工作区页签面（详细记录页签）+ ui-fullchain 点位 |
| N06 cancelled 终态与 Stop 入口 | 已完成且已验证 | e2e「stop→cancelled 后可再建」检查 |
| N07 参考文件上传（白名单） | 已完成且已验证 | e2e「csv 过 / exe 422」检查 |
| N08 模型档位选择入口 | 已完成且已验证 | STATUS 形态差异登记（只暴露已实现档位） |
| N09 团队头像组呈现 | 已完成且已验证 | ui-check 20 项终检；ui-shots |
| N10 资源限额 Settings 化 | 已完成且已验证（按形态分工） | STATUS：上传上限边界强制；沙箱 CPU/内存登记值已随 G-12 摘除（子进程形态无真实限制手段，登记在案） |
| N11 @ 指定智能体 | 已完成且已验证 | STATUS P3 节；e2e-p3 14 项（@Bob/缺省/字段指定/qa 422 边界） |
| N12 回滚 + 恢复对话锚点 | 已完成且已验证 | STATUS P2 节（source=restore 新行 + 系统消息锚点）；e2e-p2 |
| N13 模板文件存储 | 已裁决不做 | 22:28 范围令；GAP-INVENTORY G-19（用户已裁决不做，需点名才立项） |
| N14 生成应用邮箱+会话认证 | 已裁决不做 | 同上 G-19 |
| N15 项目缩略图 | 已裁决不做 | 同上 G-19 |
| N16 发布安全扫描门 | 已完成且已验证 | STATUS P2 节（409 blocked / Resolve All 复扫 resolved / Publish Anyway 留痕三路）；scan.unit |
| N17 发布取消动作 | 已裁决不做 | STATUS P3 后未决节：发布子系统细项属 22:28 范围令砍除面 |
| N18 v4 正文回写（R9 关闭、§7 第 4 项销项） | 已完成且已验证 | STATUS 规格变更登记；定案稿 R9 行现为「关闭」 |

附：附录「明确不做 7 类」（Race Mode、Design 模式、Stripe 真实接入、Discover/Templates 与多工作区、Control Center、视频/幻灯片输出、增长类智能体与计费复刻）——全部保持未实现，与登记一致，无反悔面残留（代码面由历次全仓盘点与 G-19 登记互证；其中 N13/N14/N15 的零实现未逐项 grep 复核，G-19 自标 CLAIMED 级）。

## 五、用户历次裁决落实核查

| 时间 | 裁决 | 落实状态 | 证据出处 | 残留/说明 |
|---|---|---|---|---|
| 12-14 22:24 | 取消登录/注册，打开即用，静默匿名会话；P0 邮箱密码接口保留代码不接界面 | 已落实，后经 03:47 裁决升级（见下行） | STATUS 规格变更登记；P3 终检「无登录页残留」 | GOAL.md 完成记录仍保留「接口保留代码」旧表述，属文档时效问题，见第七节 |
| 12-15 03:47 | 不需要登录注册（终局口径） | 已完成且已验证 | 治理 EG-06（commit c79413e）：register/login 路由、AuthService 方法、密码哈希库与 argon2 依赖、shared 契约、前端方法、专属错误码全删；迁移 0006 删 password_hash 列；ADR-EG-3 划界（匿名会话/应用令牌/沙箱口令/扫描词表未误删）；合并轮全量对账 + ui-fullchain2 N05 反面断言（全站无登录注册文案、两旧接口 404） | 无代码面残留（合并轮 grep 零命中为据） |
| 12-14 22:28 | 范围收紧：核心面外一律不做 | 已完成且已验证 | 核心面九环全部实现（STATUS P1–P3）；砍除清单（自定义域名/分享链接/数据库浏览/多供应商实现/Race Mode/增长类智能体/支付/评测压测设施）在 SUBMISSION.md 未做项与 STATUS 登记一致 | 无越界实现记录 |
| 12-14 22:31 | LLM 暂用自建 FastCode 中转 | 已完成且已验证 | FastCodeProvider 实现 + 契约测试 + 真实冒烟 + e2e.fastcode 多轮复跑（最近一轮 22/22，ui-fullchain2 第四层） | 无 |
| 12-14 22:31 | 额度暂时不限制（key 不设上限、应用内预算硬上限关闭、只记账） | 已完成且已验证 | 专用 key id=200（quota/限速为 0）；STATUS 额度登记：runs.budget_cny 只作记账，记账失败不拦截；仅保留单 run 步数上限与分段超时两个技术上限（B1 标定） | 无 |
| 12-14 22:37 | 专用 key 用 default 分组 | 已完成且已验证 | key group_id=1；GET /v1/models 57 模型、双模型实调 200（立项时验证）；按角色分模型已落地（P2 第 5 项） | 无 |
| 12-15（多轮） | N13/N14/N15 保持不做 | 已落实 | GAP-INVENTORY G-19 | 需用户点名才立项，至今未点名 |
| 12-15（多轮） | Docker 形态后置 | 已落实（静态面） | GAP-INVENTORY G-13：compose/Dockerfile 五面一致静态校验通过；本机无 Docker，实跑 UNOBSERVED | 与「后置」口径一致，不冒充已实跑 |

## 六、期限后各轮事项（用户逐轮下令，均已收尾）

| 轮次 | 状态 | 证据出处 |
|---|---|---|
| 界面重做（uispecs，六条口径） | 已完成且已验证 | DESIGN.md 真源；ui-check 9 截图 + DOM 终检；四工具退出码记录（render_check 余 4 类 FAIL 已分类为工具近似面） |
| UI 全链路行为测试（69 点） | 已完成且已验证 | docs/ui-fullchain/REPORT.md 69/69；同轮修 4 个真实缺陷（A04/A09/M12/X03） |
| 全代码盘点 20 项 + 缺口修复 | 已完成且已验证 | GAP-INVENTORY 逐项处置；回归扩至 256 项；G-13/G-17(d)/G-15 截图面三处保持 UNOBSERVED（登记在案） |
| codespecs 架构梳理打磨 | 已完成且已验证 | CODESPECS-REVIEW（HARD 5/SCORED 8/ADVISORY 8）；回归 276 项；偏离 D-1/D-2 以 ADR 登记退出条件 |
| 极致化五诉求实测裁决 | 已完成且已验证 | docs/extreme/VERDICT.md：性能 1000 倍与代码砍 90% 均实测证伪并给可达量级；Bug 全找不承诺，实证 2 个新缺陷（后经 B1 修复） |
| B1–B7 逐批施工 | 已完成且已验证 | IMPLEMENTATION.md 逐批对照；B2/B6 量级未达如实登记；回归约 310 项、16 套件全绿 |
| 架构降熵治理三轮（EG-01..06） | 已完成且已验证 | docs/entropy/（MAP/TASK-POOL/ADR-LOG/PROGRESS）；合并轮全量对账 16 套件全绿；统一入口 test:all 落地后基线 376 项 |
| 全面测试第二轮（78 点） | 已完成且已验证 | ui-fullchain2/REPORT.md：四层全绿、78/78、fastcode 22/22、产品缺陷 0；3 起失败全分类为工装面 |
| fable-5.2 代码审查与修复 | 已完成且已验证 | code-review-fable/FINDINGS.md：发现 89→唯一 85，坐实 76 全修复、驳回 3、存疑 6（逐条留理由）；新增 review.fable 套件；全量回归 464 项全绿 |
| 动效与光影优化（14 库蒸馏） | 已完成且已验证（1 项登记未落） | ui-motion/DISTILL.md（适配 6/归档 8、零新增依赖）+ 阶段三 7 项实现逐项对账；未落项 1：DESIGN 允许的第二处弹簧「完成态版本标记」不在该轮清单内，未实现，已登记 |

## 七、文档一致性注记（只报事实）

1. docs/SUBMISSION.md「未做项」仍写「修复回路未实现」，与后续事实不符：repairing 已于缺口修复轮实现（G-03，STATUS 缺口修复轮节、SIM1/SIM2 仿真两路实证）。SUBMISSION.md 未随后续轮次更新。
2. docs/SUBMISSION.md 全量回归表为 2026-12-14 口径（196 项体系），现行基线为 test:all 464 项（治理三轮后 376 + fable 审查新增套件等）；STATUS.md 各轮记录为现行口径，SUBMISSION.md 未同步。
3. GOAL.md 完成记录（12-14 23:11）写「P0 邮箱密码接口保留代码」，该状态已于 12-15 03:47 裁决后由 EG-06 全删 supersede；GOAL.md 文本未回改。
4. STATUS.md 为逐轮追加体例，早期节（如 P1 节「awaiting_destructive/repairing 本批不实现」、P2 节「repairing 仍未实现」）与文末缺口修复轮记录并存，阅读须以后出轮次为准；文件内已在 P3 节对扫描单元计数做过一次同类订正，口径自洽方式为「后出为准」。

## 八、对账结论（事实汇总）

- 飞书硬性要求三条：全部已完成且已验证。
- 提交物四项：2 项已完成且已验证（亮点难点、辅助信息）；2 项未完成且均在用户侧（项目链接待部署点选、视频待用户本人录制）。
- 用户历次裁决：全部落实，无代码面反悔残留；文档面有 3 处时效性表述未回改（第七节），不影响代码与行为事实。
- 全部开发与治理轮次均已收尾并有回归证据；现行基线 test:all 464 项全绿（fable 轮终局实跑）。
- 保持 UNOBSERVED 的登记项共 3 处：Docker compose 本机实跑、G-17(d) 沙箱启动失败错误原文落账路径、真实供应商下浏览器流式呈现与页眉非零金额的浏览器面直验（ui-fullchain2 UNOBSERVED 节）。
