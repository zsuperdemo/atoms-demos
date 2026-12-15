# 提交说明（对照笔试要求）

项目：Atoms-Demo —— 一句话需求经多智能体协作生成可运行全栈应用的平台。
需求来源：DeepWisdom ROOT 全栈岗位笔试（飞书文档；2026-12-14 复核时该
链接已需登录才能阅读，本文逐条对照以仓库内此前转录的要求为准，
评估维度的原文措辞未能再次核对）。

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

- 沙箱隔离强度：生成应用以平台的子进程运行（独立工作目录、端口
  账本、进程归属登记、只监听本机回环），不是容器级隔离；生成应用
  数据面经平台内部 API 访问（按项目 HMAC 令牌），不直连数据库。
  浏览器一侧的隔离已做实：应用经平台反代对外，响应带 CSP sandbox，
  页面落在不透明源，读不到平台会话、调不动平台接口（真实浏览器
  套件 apps/server/tests/preview.browser.ts 逐项验）。每应用一个容器
  的形态未落地，如实登记，不以子进程形态冒充。
- 线上项目链接尚未形成：需要一台公网主机与域名，属提交人决策。
  部署形态已备好——仓库根 Dockerfile 为单镜像（界面 + API + 生成应用
  预览同一端口），`docker compose up --build` 即起；预览与发布地址已
  改为平台同源反代路径，不再依赖本机回环端口，部署后可直接对外访问。
- Docker 镜像与 compose 未在本机实跑：本开发机无 Docker。与镜像
  同一套单端口形态已由 `pnpm start`（内置数据库的一键启动）在
  Windows 11 上实测，含真实浏览器全流程；镜像构建本身（依赖安装、
  alpine 下的原生依赖）未经验证，首次构建如有问题以构建日志为准。
- 修复回路已实现（2026-12-15 梳理 G-03 落地）：QA 判 fail 时 run 进
  repairing 状态回修复环节，修复后重新构建与复检，轮次有上限，耗尽
  才终局；合成失败注入实证见 docs/STATUS.md 的 SIM1/SIM2 记录。
- 范围外不做（定案与用户令）：自定义域名、分享链接、数据库浏览、
  多供应商实现、Race Mode、增长类智能体（Iris/Sarah/Adrian/David）、
  支付接入、GitHub OAuth、登录/注册界面（打开即用，静默访客会话）。
- 介绍视频：仓库内已有产品介绍视频
  docs/submission-video/atoms-demo-intro.mp4（2 分 58 秒，画面为真实
  界面录屏，旁白为合成语音，旁白稿与数字出处见同目录 README.md）。
  若要求提交人本人出镜或本人讲解，需提交人自行录制替换。

## 全量回归（2026-12-15 预览反代轮实测，Windows 11）

统一入口 `pnpm test:all`（scripts/test-all.mjs）：25 个门/套件、
711 项检查全绿（exit 0），汇总输出存
docs/full-audit-20261215/testall-preview-proxy-round.txt。逐套件检查数：

| 套件 | 检查数 |
|---|---|
| 架构适应度 arch.fitness | 11 |
| 设置单元 settings.unit | 22 |
| QA 合成 qa.synth | 6 |
| 扫描单元 scan.unit | 28 |
| 生成应用渲染 page.render | 10 |
| codegen 快照 | 8 |
| Provider 契约 provider.contract | 28 |
| 池单元 pool.unit | 2 |
| 预览反代 preview.unit | 85 |
| 沙箱池 sandbox.pool | 29 |
| P0 集成 integration（含 SSE 长补发与上传白名单契约） | 20 |
| Runner 缺口 runner.gaps | 39 |
| P1 E2E e2e | 132 |
| P2 E2E e2e-p2（含代码导出） | 81 |
| P3 E2E e2e-p3 | 14 |
| 预览隔离·真实浏览器 preview.browser | 15 |
| UI 全链路 ui-fullchain2（主面 86 + 两路修复仿真各 1） | 88 |
| fable 审查回归 review.fable | 93 |
| 门：shared 构建 + shared/server/web 类型检查 + check-tokens | 全过 |

UI 全链路 88 点逐点结果在 docs/ui-fullchain2/results.json，点位清单在
同目录 FEATURE-MATRIX.md。第一轮界面套件（ui-fullchain，69 点）已退役：
其编号全部并入第二轮套件，docs/ui-fullchain/ 留作历史。
FastCode 真实 E2E（独立入口 `pnpm test:fastcode`，付费）本轮未跑，
上一次实跑为 2 例全过。

机制落地与目标达标分层口径见 docs/STATUS.md；已知缺口均在该文件
登记，不静默。
