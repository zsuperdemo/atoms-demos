# 变异测试记录 (G-16, 2026-12-15)

方法: 有界手工变异 — 逐条向核心小面注入一处语义变异, 跑对应套件,
被抓 (killed) 后以反向编辑还原 (全程未用 git checkout/stash)。
变异面: QA 三态合成 synthesizeQa、状态→相位投影 phaseOf、
破坏性变更检测/剔除 (G-04 新代码)、git 提交重试上限 (G-17 新代码)。

前置补强: 变异前先补两处基线断言 (此前无断言面变异必然存活) —
phaseOf 全投影断言与 commitWithRetry 默认上限断言, 均落
tests/runner.gaps.ts, 基线全绿后才开始注入。

| 编号 | 变异点 | 变异内容 | 验证套件 | 结果 |
|---|---|---|---|---|
| M1 | qa.ts synthesizeQa | fail 判定 failCount > 0 改为 > 1 | qa.synth | killed (2 项失败) |
| M2 | qa.ts synthesizeQa | abstain 与 pass 两分支互换 | qa.synth | killed (2 项失败) |
| M3 | qa.ts synthesizeQa | unknownCount 改数 pass 而非 abstain | qa.synth | killed (2 项失败) |
| M4 | qa.ts synthesizeQa | failCount 改数 pass 而非 fail | qa.synth | killed (4 项失败) |
| M5 | runner phaseOf | queued 相位 starting 改为 running | runner.gaps | killed (1 项失败) |
| M6 | runner phaseOf | failed 相位 failed 改为 stopped | runner.gaps | killed (1 项失败) |
| M7 | runner phaseOf | default 相位 running 改为 stopped | runner.gaps | killed (4 项失败) |
| M8 | codegen 破坏性检测 | 改型检测分支禁用 (恒 false) | e2e-p2 场景 C | killed (改型确认门不开, 场景抛错) |
| M9 | codegen 破坏性检测 | 删字段检测附加恒假条件 | e2e-p2 场景 C | killed (删字段确认门不开, 场景抛错) |
| M10 | codegen stripDestructiveChanges | 改型回退被绕过 (直接用新类型) | e2e-p2 场景 C | killed (拒绝路径 run failed) |
| M11 | runner commitWithRetry | 默认 attempts 3 改为 1 | runner.gaps | killed (默认上限断言抛错, 套件非零退出) |

结果: 11 条注入, 11 条被抓, 存活 0 条, 变异分数 11/11 = 100%
(有界手工变异口径, 变异集为上述枚举, 不外推为全代码面分数)。
还原后 git diff 于全部源码文件为空, 仅测试基线补强保留。
