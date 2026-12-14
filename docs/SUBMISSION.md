# 提交说明（对照笔试要求）

项目：Atoms-Demo —— 一句话需求经多智能体协作生成可运行全栈应用的平台。
需求来源：DeepWisdom ROOT 全栈岗位笔试（飞书文档，公开可读）。

## 硬性要求逐条对照

### 1. 真实交互
生成应用不是静态展示页：预览中可对实体做新增、查看、编辑、删除，
请求经生成应用运行时打到平台内部数据 API 并落库；平台工作区本身
（对话、审批确认、澄清回答、停止、回滚、发布）全部为真实接口交互。
证据：
- apps/server/tests/e2e.ts：五样例逐例含预览 POST 写入与 GET 读回检查
  （96 项全绿）；
- docs/ui-check/03-workspace-done.png：浏览器实拍，右侧预览中待办应用
  可交互（表单与列表渲染自真实数据面）；
- apps/server/tests/e2e.fastcode.ts：真实模型模式下同样完成预览交互。

### 2. 数据持久化（不限方案，本项目用 Postgres）
平台数据（用户、会话、项目、run、事件、版本、部署、扫描账）与生成
应用数据（项目专属 PG schema）全部落 Postgres；页面刷新与沙箱重启
后数据仍在，端到端逐例双验，并以 PG 直查作为第二取证面。
证据：
- apps/server/tests/e2e.ts：每例含「沙箱重启后数据仍在」与「PG 直查
  行在」检查；
- apps/server/tests/e2e-p2.ts：迭代加字段后旧数据行原样保留、回滚后
  数据行不动（45 项全绿）；
- docs/STATUS.md：持久化口径与形态差异登记。

### 3. 至少一个 AI Agent 驱动的核心功能（本项目为多 Agent 全链）
核心链本身就是多智能体管线：Mike 路由（含澄清回合与弃权出口）、
Emma 生成 PRD、Bob 生成 Spec、Alex 编码生成、QA 独立三态判定，
智能体之间以结构化契约（Zod schema）传递产物。供应商经端口抽象：
确定性替身用于可复现测试，自建 FastCode 中转用于真实智能
（按角色可分模型）。
证据：
- packages/shared/src/agents.ts：PRD/Spec/QA 报告契约定义；
- apps/server/tests/e2e.fastcode.ts：真实模式 2 例全程走完（模型
  claude-sonnet-5，PRD/Spec 经 schema 校验，QA 三项全 pass，用量落账）；
- apps/server/tests/provider.contract.ts：供应商契约与角色路由（28 项）。

## 加分项对照

- 流式输出：平台事件落库后经 SSE 推送，工作区时间线实时呈现每个
  阶段与智能体动作；断线以 Last-Event-Id（?after= 同等语义）按 seq
  续传不重复。证据：apps/server/tests/e2e.ts 的 SSE 续传检查；
  docs/ui-check/03-workspace-done.txt 的时间线实录。
- 优秀 UI/UX：工作区按 calm-workbench 定调施工（主色 #13524E、
  IBM Plex 字体、高密度、阶段刻度），生成应用有模板 DESIGN.md
  约束与主色 token 机检。交付前以真实浏览器走查终检：项目列表、
  工作区、@ 指定浮层、版本卡、发布门共 20 项检查全绿，证据在
  docs/ui-check/（截图 + DOM 文本）。
- 多 Agent 协作：见硬性要求 3；另支持 @ 指定本轮主导智能体
  （@Mike/@Emma/@Bob/@Alex，被指定者担任路由与解说）。
  证据：apps/server/tests/e2e-p3.ts（14 项全绿）。
- 用 Atoms 官方 SDK：飞书给出的 atoms.dev/docs/sdk 链接实测 404，
  帮助中心无 SDK 公开文档，故未采用；结论与销项记录见原型对齐
  附录（目标工作区 goals/atoms-demo/files/Atoms-原型对齐附录.md）。

## 未做项（如实列明）

- Docker 沙箱形态差异：当前沙箱为本机子进程隔离（独立工作目录、
  端口账本、进程归属登记），生产形态的 Docker 沙箱未落地；生成
  应用数据面相应经平台内部 API 访问（Docker 形态为应用直连项目
  库）。差异登记于 docs/STATUS.md，不以子进程形态冒充 Docker。
- docker compose 形态未在本机实跑：本开发机无 Docker；开发模式
  全链路已经真实浏览器验证，compose 文件已按终检结论补齐
  PUBLIC_ORIGIN 默认值。
- 修复回路已实现（2026-12-15 梳理 G-03 落地）：QA 判 fail 时 run 进
  repairing 状态回修复环节，修复后重新构建与复检，轮次有上限，耗尽
  才终局；合成失败注入实证见 docs/STATUS.md 的 SIM1/SIM2 记录。
- 范围外不做（定案与用户令）：自定义域名、分享链接、数据库浏览、
  多供应商实现、Race Mode、增长类智能体（Iris/Sarah/Adrian/David）、
  支付接入、GitHub OAuth、登录/注册界面（打开即用，静默访客会话）。
- 自我介绍视频：须由提交人本人录制，不在本仓库交付范围内。

## 全量回归（2026-12-15 全链路梳理轮实测）

统一入口 `pnpm test:all`（scripts/test-all.mjs）：21 个门/套件、
476 项检查全绿（exit 0）。逐套件检查数：

| 套件 | 检查数 |
|---|---|
| 架构适应度 arch.fitness | 11 |
| 设置单元 settings.unit | 18 |
| QA 合成 qa.synth | 6 |
| 扫描单元 scan.unit | 4 |
| 生成应用渲染 page.render | 10 |
| codegen 快照 | 8 |
| Provider 契约 provider.contract | 28 |
| 池单元 pool.unit | 2 |
| 沙箱池 sandbox.pool | 15 |
| P0 集成 integration（含 SSE 长补发与上传白名单契约） | 19 |
| Runner 缺口 runner.gaps | 38 |
| P1 E2E e2e | 96 |
| P2 E2E e2e-p2 | 45 |
| P3 E2E e2e-p3 | 14 |
| UI 全链路（第一轮）ui-fullchain | 69 |
| fable 审查回归 review.fable | 93 |
| 门：shared/server/web 类型检查 + check-tokens | 全过 |

另：FastCode 真实 E2E（独立入口 `pnpm test:fastcode`）2 例全过；
UI 全链路第二轮（ui-fullchain2）80 点全过（78 点原口径 + F-UI-01
新增 M05a + F-UI-10 新增 V04），逐点结果在
docs/ui-fullchain2/results.json。

机制落地与目标达标分层口径见 docs/STATUS.md；已知缺口均在该文件
登记，不静默。
