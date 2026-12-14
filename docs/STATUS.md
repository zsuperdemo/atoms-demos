# Atoms-Demo 状态账 (P1 简单核, 2026-12-14)

## 核心链形态 (已落地并 E2E 全绿)

游客静默会话 (无登录页, 22:24 令) → 建项目 → 一句话需求 → Mike 路由 (含澄清回合 N01)
→ Emma PRD → 计划确认面 (N02: PRD/Spec 双摘要同屏、一次确认、可分项驳回)
→ Bob Spec → 确定性 codegen → Alex 生成单实体 CRUD → 子进程沙箱运行
→ 工作区三栏 (对话/时间线 SSE/预览 iframe) → 数据进项目专属 PG schema
→ 刷新/沙箱重启后仍在 → git 成版本 (版本卡四要素 N03)。

## 验收证据

- E2E (apps/server/tests/e2e.ts, 真实 PG 手工集群 + 真实 HTTP + 真实子进程沙箱, FakeProvider):
  96 项检查 ALL GREEN。5 样例逐例全程走完 (待办/记账/图书/留言含澄清回合/库存含自动确认),
  每例含: 双审批点、预览 POST/GET 交互、沙箱重启后数据仍在、PG 直查行在、版本卡四要素。
  附加: SSE Last-Event-Id 续传无重复、审批超时释放名额、stop→cancelled 后可再建、
  reject→cancelled、文件上传白名单 (csv 过 / exe 422)。
- P0 集成测试: ALL INTEGRATION CHECKS PASSED (无回归)。
- codegen 快照: ALL CODEGEN CHECKS PASSED (同一 Spec 两次字节一致, 哈希钉住)。
- Provider 契约 (tests/provider.contract.ts, 本地 stub): 11 项 ALL GREEN。
- FastCode 真实冒烟 (2026-12-14, 一次最小调用): 经 FastCodeProvider.draftPrd 直调
  https://fastcode.world/v1/chat/completions, 模型 claude-haiku-4-5 (LLM_MODEL 默认值),
  客户端为 Node fetch (undici, 默认 UA; 未遇 Cloudflare 指纹 403, 该问题为 Python urllib
  指纹特有, 见 LESSONS-GUARD F5)。结果: PRD 经 prdSchema 校验通过 (title=待办事项管理应用,
  entity=todo_item, 12 字段), usage 落账 prompt=4421 / completion=2693 tokens。

## 形态差异登记 (本批形态 vs 生产形态, 不伪造)

- 沙箱: 本机子进程隔离 (独立工作目录 + 端口账本 + /proc 归属登记) — 生产形态为
  Docker 沙箱 (v3 第八章), P2 落地; 本批不伪造 Docker。
- 生成应用数据面: 子进程零依赖运行时经平台内部 API (/internal/apps/:id/data,
  HMAC 令牌) 访问项目专属 PG schema; Docker 形态改为应用直连项目库。
- LLM 默认: DeterministicFakeProvider 为测试替身 (明确标注, 不冒充真实智能);
  FastCodeProvider 已实现并经契约测试 + 一次真实冒烟, 经 LLM_PROVIDER=fastcode 切换。
- 限额 (N10): 上传单文件上限在边界强制校验; 沙箱 CPU/内存为 Settings 登记值,
  子进程形态不强制执行, Docker 形态 (P2) 按登记值执行。
- 额度 (22:31 令): 不设 run 预算硬上限; runs.budget_cny 只作记账口径;
  用量 (token/调用数) 记 run.state.usage, 记账失败不拦截生成;
  防失控只保留技术上限: 单 run 步数上限 (PIPELINE_MAX_STEPS_PER_RUN, 默认 64)
  与单次请求超时 (LLM_REQUEST_TIMEOUT_MS, 默认 60s)。
- 模型档位 (N08): 界面只暴露已实现档位; 供应商与模型由服务端配置决定
  (LLM_PROVIDER / LLM_MODEL)。专用 key 已切 default 分组 (57 模型可用),
  按 Agent 角色分模型为 P2 配置扩展 (端口与注册表已支持, 业务代码不硬编码模型名)。
- QA: 本批为冒烟门 (qa.smoke: 首页可达 + CRUD 读回), QA 三态评判与校准为 P2;
  版本卡测试结果中未跑项记 not_run, 不以 boolean 冒充 (G2)。

## 已知缺口 (登记, 不静默)

- awaiting_destructive / repairing 状态: 转移表留位 (docs/state-machine.md), 本批不实现
  (简单核无破坏性迁移与修复回路)。
- 审批超时只释放名额不终结 run; 迟到 approve 抢名额失败以 SLOT_LOST 关旧 run。
- SSE 续传: HTTP 层以 ?after= 查询参数承载 Last-Event-Id 同等语义 (浏览器 EventSource
  不能自设请求头); 契约测试按该形态验证 seq 无重复续传。
- 预览 URL 为本机 127.0.0.1 直连端口 (子进程形态); 生产形态经平台反代, P2 随 Docker 沙箱落地。

## 规格变更登记

- 22:24 无登录令: Web 已移除登录/注册界面与路由守卫, 打开即用 (静默 guest 会话);
  P0 邮箱密码接口代码保留在服务端, 不接入界面、不作任何 API 前提。
- 22:28 范围收紧令: 非核心项一律不做 (见交接包未决清单「用户令砍除」组), 不再顺延。
- 对齐附录 N01-N10: 全部落地 (N10 限额执行面按形态分工, 见上)。N18 文档回写已完成
  (定案稿 R9 行关闭、第七节第 4 项销项)。
