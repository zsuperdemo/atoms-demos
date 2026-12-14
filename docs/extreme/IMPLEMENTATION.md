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
| B2 | QA 探针并行 + 事件落库收敛 | 待施工 | - |
| B3 | 沙箱常驻池 | 待施工 | - |
| B4 | LLM 流式透传 | 待施工 | - |
| B5 | 前缀缓存结构 + 按段模型口径 | 待施工 | - |
| B6 | 代码收敛中档包 | 待施工 | - |
| B7 | runner 拆分 | 待施工 | - |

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
