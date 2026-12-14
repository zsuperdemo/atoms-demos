# 架构地图 (entropy 治理轮维护)

基线: 主仓 HEAD 8276c91 (B5 已落地, B6/B7 在主树施工中), 2026-12-15。
本图以基线时点代码面实测为准 (import grep + arch.fitness R1-R8), 非文档自述。

## 模块关系与依赖图

    packages/shared  (契约层: types/events/api/errors/agents Zod 契约; 只依赖 zod)
        ^               ^
        |               |
    apps/web         apps/server
    (只依赖 shared    分层 (组合根 index.ts 单点装配):
     + react)          config   配置真源 Settings (无兄弟层依赖)
                       lib      crypto/log/password/app-token (只依赖 node)
                       codegen  -> shared
                       agents   -> shared + config(类型)
                       db/repos -> shared + db/pool
                       events   -> shared(类型)          [InProcEventBus]
                       sandbox  -> config(类型)
                       security -> 本地 (scan)
                       services -> repos/agents/sandbox/security/events/config/shared
                       http     -> services/shared
                       index.ts -> 全部 (组合根)

已登记的横向边 (arch.fitness 显式放行): appdata.repo -> codegen.appSchemaName
(纯命名函数, 无环; CODESPECS-REVIEW CS-A5)。

生成应用运行时 template/app/server.mjs 为独立进程, 不依赖平台包,
经 HTTP + x-app-token 与平台交互 — 其令牌校验在运行时内自带实现,
属部署隔离下的正当重复 (跨进程不可共享代码), 不列治理对象。

## 状态所有权地图

| 状态 | 权威所有者 | 形态 | 备注 |
|---|---|---|---|
| run 状态与阶段 | DB runs 表 (status + state JSONB) | 持久真源 | 终态集 shared/DB CHECK/索引三面一致 |
| run 执行协调 | RunnerService 内存面 (executing/stopRequested/usageByRun/stepCounts) | 进程内, 重启丢失 | 靠 runs.repo 超时清扫恢复; B7 拆分面 |
| 事件 | DB events 表 (持久) + InProcEventBus (SSE 扇出) | 双面: 落库为据, 总线为 ephemeral 通道 | humanize 在 web 呈现层消费 |
| 沙箱与端口 | DB sandboxes 表 (端口账本) + SandboxService 进程池 | 账本持久, 池进程内 | B3 常驻池在本轮基线已落地 |
| 会话与 CSRF | DB sessions 表; CSRF 由 auth.service 经 lib/crypto HMAC 派生 | 持久 + 派生 | 仅匿名会话; register/login 已按 2026-12-15 令终局摘除 (ADR-EG-3) |
| 项目与应用数据 | DB projects 表 + 每项目独立 PG schema (appdata.repo) | 持久 | 项目库密码经 lib/crypto.encryptSecret 落库 |
| 文件 | DB files 表 + PROJECTS_DIR 文件系统 | 双面 | sha256 在 files 表 |
| 前端状态 | 无全局 store: 页内 React state + SSE 订阅; csrf token 在 api.ts 模块级变量 | 进程内 | 刷新回列表页为已登记产品形态 |
| 设计 token | apps/web/DESIGN.md front matter (声明真源) -> tokens.css (消费面) | 手工同步 | EG-01 治理: 已发现漂移, 本轮收敛并加机器对账 |
| 配置 | server config/settings.ts loadSettings 单点 | env -> 类型化对象 | 业务代码禁直读 process.env (fitness R7) |

## 数据流 (主链)

一句话需求 -> POST /runs -> RunnerService 阶段链 (routing -> PRD ->
审批 -> Spec -> building(codegen+沙箱) -> verifying(QA 三探针+三态合成)
-> delivering(git 版本)) -> 每步事件落 events 表并经总线推 SSE ->
web humanize 映射为人话时间线 -> 预览 (沙箱进程) -> 发布 (security
扫描门 -> PublishDTO 状态面)。

## 十二面扫描落点

逐面结论见 TASK-POOL.md; 已有真源 (CODESPECS-REVIEW / GAP-INVENTORY /
extreme CODE-AUDIT) 的结论在本图不复述, 只在任务池以衔接行登记。
