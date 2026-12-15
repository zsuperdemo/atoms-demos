# 极致化可落地子集 B1–B7 施工记录 (2026-12-15)

口径: 用户 2026-12-15 02:37 点选批准 B1–B7 逐批施工。每批: 独立 commit +
定向测试 + 受影响分段基准复跑 + 全量回归 (基线 276 项) 保绿, 三者齐全才
进下一批。倍率分层宣称: 本地段 (Fake 口径) 与端到端 (FastCode 真实口径)
分开报, 不混。基线真源: PERF-BASELINE.md (Fake 全链路 779–831ms/轮;
沙箱重启就绪 p50 445ms; FastCode 真实轮 LLM 段占 98%+)。

## 批次状态总表

| 批 | 内容 | 状态 | commit |
|---|---|---|---|
| B1 | LLM 超时按段标定 + 失败步错误摘要 | 完成 | 7a839ad |
| B2 | QA 探针并行 + 事件落库收敛 | 完成 (量级未达预期, 见下) | 见 git log |
| B3 | 沙箱常驻池 | 完成 | 见 git log |
| B4 | LLM 流式透传 | 完成 | 见 git log |
| B5 | 前缀缓存结构 + 按段模型口径 | 完成 | 见 git log |
| B6 | 代码收敛中档包 | 完成 (量级未达, 已分类) | 见 git log |
| B7 | runner 拆分 | 完成 | 见 git log |

## B1 正确性: 超时按段标定 + 失败步错误摘要 — 完成 (7a839ad)

- 机制: Settings.llm.timeouts 四段 (prd/spec/build/iteration, env
  LLM_TIMEOUT_<SEG>_MS, 默认 120s/180s/300s/120s 按 PERF-BASELINE 实测
  标定); FastCodeProvider.chat(segment) 按段消费; 旧全局键
  LLM_REQUEST_TIMEOUT_MS 与 requestTimeoutMs 字段删除 (仓库 .env 无该键,
  无部署兼容面)。配置五件套: 定义/解析/校验 (settings.unit +3) /运行时
  消费 (provider.contract 按段撞顶实证 +2) /可观测 (.env.example 四键注记)。
- step.failed 落 errorSummary (<=500 字): 同落 run_steps.output 与事件
  data, 前端「详细记录」原始事件行呈现; runner.gaps +3 断言钉住。
- 验收 (目标层): e2e.fastcode 删除 240s 覆盖、默认配置直跑 2 例全绿 —
  待办 78.6s / 记账 60.2s, 均 succeeded, QA 三探针全 pass, usage 落账
  (calls=3, prompt 19981/19928)。全量回归 14 套件全绿 (含新增 8 项,
  总检查数 276 -> 284)。
- 环境插曲: 施工中 VM 重建丢失 atomspg 用户与 /opt/atoms-pg 工具链,
  已按 embedded-postgres 包内二进制恢复 (用户重建 + native 复制 +
  pg-symlinks 补链 + 权限修复), 恢复后全绿; 与代码变更无关。

## B2 QA 并行 + 事件落库 — 完成, 预期量级未达 (如实分类)

- 机制: EventsRepo.append 单语句 CTE 化; step() 记步与事件并发;
  verifyStage 中 contract ∥ ui 并行 (smoke 先行, judge 合成不变)。
- 实测: 事件落库微基准 0.85 -> 0.42 ms/条 (2.0x, /tmp/event-bench.mjs
  同集对照 200 条); QA 段墙钟约 67 -> 约 59ms (探针步时长因并行重叠,
  按 smoke + max(contract, ui) + judge 口径)。整轮 Fake 墙钟 777–817ms
  vs 施工前 778–796ms, 差异在环境噪声内 (±40ms)。
- 未达分类: REDESIGN 对 B2 的预期 (-60–100ms/轮) 高估 — 其假设单条
  事件落库约 2–3ms, 实测旧实现仅 0.85ms; 本批实际节省约 20–30ms/轮
  (事件约 13ms + QA 并行约 8ms + step 并发数 ms)。剩余段间开销由
  recordStep/appendMessage/setStatus 等逐条小写构成, 单条均 <1ms,
  继续收敛收益递减且风险递增, 本批到此为止, 不凑数。
- 回归: 14 套件全绿 (分开单跑; 链式连跑时两度被同机其他负载 OOM
  杀进程, 单跑复验全绿 — 环境面, 非回归)。

## B3 沙箱常驻池 — 完成

- 机制: 模板运行时改可变绑定 + 池控制面 (/__bind、/__unbind, 进程级
  secret, fail-closed 403; 未绑定态数据面 503); 驱动新增常驻池
  (SANDBOX_POOL_SIZE 默认 2, 0 关闭): 预启空白进程, start 绑定复用,
  stop 解绑回池 (账本 releaseClaim 同步让出端口唯一占用), 同项目优先
  复用上次条目保端口稳定; 绑定/账本失败回滚解绑, 池回填失败只记日志
  并走冷启兜底。运行时不缓存应用数据 (数据经平台 API 按 token 隔离,
  页面逐请求现读), 解绑即无残留 — sandbox.pool.ts 13 项钉住 (同 pid
  复用/页面与数据零串扰/池关闭冷启语义/控制面鉴权)。
- 顺带修复 (本批引入的回归, 基准对照抓获): stop() 内存归属判定下
  exitCode 迟滞使冷进程 SIGTERM 后白等满 2 秒 (僵尸态实测), 存活判定
  改以 /proc 状态面为准。
- 实测: build 步池命中 16–64ms vs 冷启约 230ms; 驱动级池绑定 restart
  3–8ms、冷 restart 约 215ms; 基准沙箱重启聚合 p50 332ms (池/冷混合
  路径, 同环境施工前 p50 248ms 为纯冷路径 — 聚合口径不可直接比, 分层
  数字以驱动级为准)。Fake 全链路墙钟未见显著变化 (池只覆盖前段项目,
  后段项目预览保持绑定属预期语义)。
- 泄漏防线: 运行时加父进程消失自清 (ppid 变化即退出); 测试套件退出
  前按路径认领池进程清理 (实测教训: 池进程按设计在 stop 后存活,
  测试/复现脚本退出会留孤儿占满端口区间)。
- 回归: 15 套件全绿 (新增 sandbox.pool)。

## B4 LLM 流式透传 — 完成

- 机制: 端口加 DraftProgress 回调 (只报累计字数不报原文);
  FastCodeProvider 传回调时走 stream + include_usage, SSE 分片拼装,
  usage 取流末尾分片; 上游忽略 stream 返回 JSON 时兜底解析; 超时
  覆盖读流全程。Fake 供应商同形状四分位回调。runner progressSink
  节流 (>=400 字或 >=800ms) 转 step.progress 事件 (新事件类型,
  shared 协议 + SSE 订阅 + 人话时间线同批交付消费点: 「正在写产品
  计划 · 已生成约 N 字」, 同步折叠只留最新一条, 终态让位)。
- 实测前置探针: 网关流式实测可用 (SSE 200, usage 末尾分片齐全,
  另带 prompt_tokens_details.cached_tokens — B5 观测面现成)。
- 验收: provider.contract 新增流式拼装/usage/进度单调 + JSON 兜底
  5 项; e2e.fastcode 默认配置 2 例全绿 (流式下 usage 落账完整:
  calls=3, promptTokens 20056)。全量回归 15 套件全绿。
- 边界: 流式不改变总生成时长 (LLM 段墙钟由上游决定), 收益在可观测
  性 — 长步不再是黑盒等待; 端到端倍率不宣称。

## B5 按段选模型 + 前缀缓存 — 完成

- 机制: 按段 (角色) 选模型为既有能力 (LLM_MODEL_<ROLE> + resolveRoleModel
  单点), 本批补三件: ①提示词前缀纪律成文并钉死 — 四段系统提示词为
  字节级稳定常量 (稳定前缀段), 可变内容只进 user 消息; 契约测试断言
  同段两次调用 system 逐字一致、user 互不相同。②cachedTokens 观测面:
  UsageInfo 加 cachedTokens, 两条路径 (JSON/流式) 均从
  prompt_tokens_details.cached_tokens 解析, runner 同点累加落
  state.usage (只记账, 不改单价折算口径)。③按段推荐值进 .env.example
  配置面 (EMMA 快省档 / BOB 中档 / ALEX 质量档, 建议口径, 运行时默认
  回落不变)。
- 实测 (真实 2 例, 与 B4 同口径): 待办 prompt 19979 / cached 14249
  (71%), 记账 prompt 19930 / cached 15985 (80%) — 前缀缓存命中
  VERIFIED; 总耗时 69.4s / 51.4s, 与既往轮次 (51–79s) 差异在轮间
  方差内, 延迟收益在 n=2 下不可分离, 只标 CLAIMED 不宣称倍率。
- 回归: 15 套件全绿; 契约新增 3 项。

## B6 代码收敛中档包 — 完成, 量级未达已分类

逐项对账 (基线: 本批开工时生产 7171 行 / 测试 4013 行):

| 项 | 审计估算 | 实测 | 处置 |
|---|---|---|---|
| 死代码摘除 | −120~220 | −14 行 + 5 处 export 降格 | decryptSecret/hmacHex 零引用坐实删除; AGENT_ROLES/PROVIDER_REGISTRY/extractJson/codegen 三函数降为文件内符号; 类型候选多为签名在用或裁决面预留, 不删 |
| D1 settings 表驱动 | −90~110 | 不实施 | 原型计数为净增约 +12 行: 现行解析已单行/键 (B1 重构后形态), 表驱动只增间接层, 收益上限不足 (E14) |
| D2 生成页规范单落点 | −60~90 | 不实施 | 字段→输入类型映射全仓仅 Fake 一处字面落点; 提示词面是自然语言表达, 无真实第二消费点, 抽共享数据即只写不消费 |
| D3 路由声明式 | −120~180 | 不实施 | 路由实测 390 行/3 文件 (审计估约 700 与现行不符), 每端点已是 3–6 行薄处理器; 声明式框架固定成本超过可削样板 |
| D4 repo 样板收敛 | −80~120 | −14 (部分) | runs.repo 消息/工件 5 处内联映射收敛为 toMessageDTO/toArtifactDTO 两单点; 其余 repo 已是 mapper 单点形态, 剩余为单行惯用法 |
| D5 事件清单单点 | −40~60 | 实施 (行数 −3/+4) | shared 新增 EVENT_TYPES 常量, EventType 由其派生; 前端 SSE 订阅改直用常量, 手抄 20 项清单消除 — 价值在防漂移 |
| D7 测试助手去重 | −300~400 (测试面) | 净 −119 | 三套件毛去重 −340 (check/guest/api/waitRunStatus/readSse/PG 引导), 新增 tests/harness.ts +218; ui-fullchain 形态不同未并入 |
| D8 CSS 合并 | −20~40 | 不实施 | 界面轮已 token 化, 剩余为组件样式本体, 合并只有视觉回归风险 |

合计: 生产 7171 → 7158 (−13, −0.2%); 测试 4013 → 3894 (−119)。
未达分类: 中档目标 (−550~750) 的估算基于打磨前形态; codespecs 打磨轮
已先行收敛样板面 (repo mapper 化、路由薄处理器、settings 单行/键),
剩余生产代码以审计自认的业务语义本体为主。继续强削只能靠增加间接层
换行数, 与简单核原则冲突, 故按实测收口。检查项数量不变, 15 套件全绿。

## B7 runner 拆分 — 完成

- 结构: RunnerService 1028 → 644 行; 阶段函数迁至 services/runner/:
  prd.stage.ts (43) / spec.stage.ts (52) / build.stage.ts (179, 含
  verify/repair) / gates.ts (81, approvalGate + destructiveGate) /
  git.ts (59); stage-context.ts (65) 定义 StageContext 与 RunnerDeps
  单点, 类内状态 (executing/stopRequested/stepCounts/usageByRun) 仍由
  RunnerService 持有, 阶段函数经 ctx 回调编排原语。
- 契约不变: 公开 API 与导出面 (RunnerService/RunnerDeps/phaseOf/
  parseLeadMention/git 四助手) 原样保留 (git 助手经 re-export);
  适应度测试以目录扫描覆盖新文件, 全绿即同步验证。
- 回归: 15 套件全绿 (含 runner.gaps 对拆分后编排面的直接覆盖)。
- 行数: 合计 1028 → 1123 (+95 为接口与模块头, 与审计预估 +5% 同量级);
  本批目标为可维护性而非削减, 不计入 B6 口径。

## 收尾总复跑 (2026-12-15)

| 面 | 基线 (PERF-BASELINE) | 收尾实测 | 判读 |
|---|---|---|---|
| Fake 全链路墙钟 | 779–831 ms/轮 | 稳态 785–814 ms/轮 (首轮 1098 含池预热) | 持平 (本地段大头在 deliver 的 git/落账, 非本轮优化面) |
| alex.build 段 | 约 230 ms | 池命中 13–18 ms / 未命中约 230 ms | 池覆盖段约 13× (本地段口径) |
| QA 段 (四步合计) | 约 70 ms | 约 65–90 ms | 持平 (B2 并行收益被探针 HTTP 往返下限抵消) |
| 沙箱重启就绪 | p50 445 ms | p50 330 ms (池/冷混合口径); 驱动级池绑定 3–8 ms | 聚合改善, 分层数字为准 |
| API p50 | 4.3–7.0 ms | me 1.7 / list 2.8 / runDetail 3.0 / detail 4.9 ms | 不劣于基线 |
| 前端 bundle JS | 180.6 kB | 181.2 kB | 持平 (D5 值导入曾涨至 237 kB, 已以 shared 子路径导出修正) |
| e2e.fastcode (真实) | 42–45 s/轮 (旧轮次) | 60.9 s / 48.2 s, 终态 succeeded | 全绿; 墙钟由上游生成时长决定, 轮间方差大, 不作倍率宣称 |
| 全量回归 | 276 项 / 14 套件 | 约 310 项 / 16 套件全绿 | 检查项净增约 34 (B1 +8 / B3 +18 / B4 +5 / B5 +3), B6/B7 不增不减 |

端到端判读: 本地段优化 (事件落库 2.0×、池命中 build 段约 13×、沙箱
聚合 p50 改善) 均为本地段口径; 真实轮端到端时长由 LLM 生成主导
(98%+), 与裁决 VERDICT 一致 — 端到端倍率不宣称。
