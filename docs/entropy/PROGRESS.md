# 治理进度 (entropy 治理轮)

## 轮次记录

### 第一轮 (2026-12-15): 建图 + 清单 + 首批

- 基线: 主仓 HEAD 8276c91 (B5 落地时点; B6/B7 在主树施工中, 其文件
  域 runner/sandbox/qa/providers/settings 本轮实施批次全部避开)。
- 执行面: git worktree ~/workspace/atoms-demo-entropy, 分支 entropy-gov。
  worktree 的 node_modules 以符号链接借主仓各包 (pnpm 二进制缺失的
  环境绕行, 见 LESSONS-GUARD 既有口径); @atoms/shared 经主仓 dist
  解析 — 本轮批次不改 shared 源码, 该绕行不影响结论面。
- 基线行为证据 (改动前, worktree 内复跑): arch.fitness 全绿;
  轻量套件组 settings.unit / qa.synth / scan.unit / page.render /
  codegen.snapshot / provider.contract / pool.unit 逐套 ALL GREEN。
  需 PG 集群的套件 (integration/e2e 系/runner.gaps/ui-fullchain)
  未在 worktree 复跑: 其集群与端口属 B 线共享验证面, 按单写者纪律
  不另起; 本轮批次的验证面以类型检查 + 静态适应度 + 等价性脚本 +
  轻量套件组承担, 该边界如实登记。
- 产出: MAP.md (架构地图/状态所有权/数据流)、TASK-POOL.md (新发现
  EG-01..EG-05 + 衔接行 X-01..X-13 + 待确认 D-EG-1..3)、ADR-LOG.md
  (ADR-EG-1/2)。
- 首批: EG-01 + EG-02 (见下节逐批记录)。

## 逐批记录

(每批: 基线 -> 迁移 -> 删旧 -> 复审 -> 验证 -> 防回归约束, 逐批回写)

### EG-01 设计 token SSOT 收敛
- 状态: 实施中。

### EG-02 app-token HMAC 单点收敛
- 状态: 实施中。
