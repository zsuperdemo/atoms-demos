# 性能基线实测 (2026-12-15, 极致化轮)

环境: 本机 VM (Linux, Node v24.22.1), PG 为 /opt/atoms-pg 手工集群 (独立数据目录),
平台服务 tsx 直跑源码。基准脚本: `apps/server/tests/perf.bench.ts` (可复跑,
BENCH_MODE=fake|fastcode)、`docs/extreme/scripts/web.bench.mjs`。
原始数据: `docs/extreme/raw/perf-fake.json`、`perf-fastcode.json`、`perf-web.json`。
取证面: run_steps.started_at/ended_at (服务端 DB 时钟, 毫秒级) + HTTP 往返
(客户端时钟) + events.ts + CDP 导航计时。所有数字为本轮实测, 非引述。

## 1. Fake 供应商全链路一轮 run 分段 (n=5, autoApprove, 待办样例)

单轮总墙钟: 779–831ms (5 例: 831/781/780/779/787)。

| 段 | 含义 | 5 例实测 (ms) | 占比 (以 787ms 例计) |
|---|---|---|---|
| mike.route | 路由判定 (Fake 即时) | 6/3/3/2/6 | ~0.5% |
| emma.prd.0 | PRD 生成 (Fake 确定性) | 5/2/2/1/3 | ~0.4% |
| bob.spec.0 | Spec 生成 (Fake 确定性) | 3/2/2/1/2 | ~0.3% |
| alex.build | codegen + 写文件 + 沙箱子进程启动 | 245/226/226/226/240 | ~30% |
| qa.smoke/contract/ui/judge | QA 三探针 + 合成 | 50+14+7+3 / 47+12+5+2 / 47+11+3+2 / 44+13+3+2 / 57+12+4+1 | ~9% |
| alex.deliver | git 提交成版本 | 233/263/221/312/257 | ~33% |
| 段间余量 | 状态转移/事件落库/审批自动确认等未分段开销 | 约 150–200/轮 | ~25% |

结论: 本地段总耗时不足 1 秒; 其中沙箱启动 (build 内) 与 git 交付
(deliver) 合计约 63%, 是本地段的两个大头。

## 2. FastCode 真实一轮分段 (n=2, claude-sonnet-5 系默认档, 超时口径 240s 与 e2e.fastcode 一致)

本轮实测 (raw/perf-fastcode.json, 逐段 DB 时钟):

| 例 | route | prd | spec | build | 总墙钟 | 结局 |
|---|---|---|---|---|---|---|
| 1 | 3ms | 14,433ms | 26,159ms | 54,696ms 后失败 | 95,523ms | failed (build 段) |
| 2 | 3ms | 13,676ms | 15,815ms | 94,775ms 后失败 | 124,331ms | failed (build 段) |

三段 LLM 调用合计占总墙钟 99%+ (本地段同口径仅约 0.6s)。
build 段失败的错误类为 INTERNAL, 但错误原文未落入任何可读工件
(step.failed 事件只带 stepKey, run_steps.output 为空, 服务日志未
留存) — **失败根因 UNOBSERVED**, 候选为网关上游对长输出请求的
中断或响应解析失败; 同一代码路径在数小时前 G-15 实跑 succeeded
(42.3s), 形态为时变外部面。该取证缺口本身已登记进 VERDICT
探查面 (失败步不带错误原文 = 可观测性缺陷)。

历史对照 (STATUS 登记, 2026-12-15 缺口轮 G-15 实跑): 待办 42.3s / 记账 45.2s
全程 succeeded。以 Fake 本地段 0.79s 计, 真实轮次中 LLM 调用 + 网关网络
约占总时长的 98% 以上 — 端到端耗时的下限由外部 LLM 延迟锁定, 与本地
代码无关。本轮首跑另有一个实测发现: 以默认 LLM_REQUEST_TIMEOUT_MS=60s
运行时, 两例均在 alex.build (整页 HTML 生成, 输出最长) 撞 60s 超时失败
(prd 段 11.9–18.1s, spec 段 18.2–47.7s, build 段 60.0s 截断), 与
e2e.fastcode 显式设 240s 的口径差异是失败根因; 该发现已登记进 VERDICT
的 Bug 探查面 (默认超时与真实生成时长不匹配, 属配置面潜在缺陷)。

## 3. API 主要端点延迟 (每端点 30 采样, 本地回环)

| 端点 | p50 | p95 | max | 备注 |
|---|---|---|---|---|
| GET /api/projects (列表) | 4.3ms | 46.5ms | — | p95 抬升与 GC/事件循环抖动相关, 原始分布在 raw |
| GET /api/projects/:id/detail | 7.0ms | 62.0ms | — | 同上 |
| GET /api/projects/:id/runs/:id | 6.9ms | 64.1ms | — | 同上 |
| GET /api/auth/me | 3.3ms | 61.8ms | — | 同上 |

原始逐采样值在 perf-fake.json 的 api.*.samplesMs。p50 已在个位数毫秒;
p95 的 45–65ms 尖峰在四端点同步出现, 形态指向进程级停顿 (GC 或同机
其他负载), 非单端点逻辑问题 — 归 VERDICT 探查面, 不在本轮定性。

## 4. 沙箱启动耗时 (重启面近似冷启动, n=12)

口径: POST /sandbox/restart (杀旧子进程 + 新子进程启动) 到预览首页
返回 200 的就绪延迟, 50ms 轮询粒度。

| 指标 | httpMs (接口返回) | readyMs (可服务) |
|---|---|---|
| min | 232 | 237 |
| p50 | 440 | 445 |
| p95 | 547 | 555 |
| max | 547 | 555 |
| mean | 388 | 400 |

逐采样在 perf-fake.json 的 sandboxRestarts.samples。现行形态为 Node
子进程直启; 对照业界 (见 VERDICT 调研): Firecracker 快照恢复 28–179ms、
E2B 约 150ms、V8 isolate 0–5ms — 本地段优化空间集中在此处与 git 交付。

## 5. 前端加载 (chrome-headless-shell + CDP, 1440x900, 禁缓存, 每页 5 采样)

| 页面 | DOMContentLoaded p50 | FCP p50 | load p50 | 内容就绪 p50 |
|---|---|---|---|---|
| 项目列表 / | 39ms | 52ms | 39ms | 117ms (100ms 轮询粒度, 含粒度误差) |
| 工作区 /projects/:id | 28ms | 56ms | 28ms | 115ms (同上) |

bundle: JS 180.6KB (gzip 58.2KB) + CSS 20.6KB (gzip 4.7KB), 单文件无分包。
原始逐行在 perf-web.json。本地回环口径, 不代表公网; 公网面 UNOBSERVED
(部署未定, G-20)。
