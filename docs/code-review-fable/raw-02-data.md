# 数据面 (面号 2) 缺陷审查

审查依据为提示内联的 15 个文件。`docs/code-audit/GAP-INVENTORY.md`、`docs/LESSONS-GUARD.md`、`codegen.ts` 与各 repo 的调用方未内联,本轮未读;依赖调用方行为的条目标 CLAIMED。

## 主要矛盾

仓储层全部方法直接持有 `pg.Pool`,没有任何方法接收事务句柄。跨语句的写操作因此只能逐条自动提交,原子性只能靠单语句或唯一索引兜底。下列发现多数由此而来。

## 不变量清单

- I1 标识符 (schema/表/列) 只经白名单拼接,值全部参数化。
- I2 多步写操作原子,半写状态对读者不可见。
- I3 bigint/numeric 以字符串回读后显式转换。
- I4 appdata 更新只改调用方提交的列,并发写同一行不丢更新。
- I5 迁移可重复执行,中途失败可重跑,并发启动安全。
- I6 连接池错误不使进程退出,连接必归还,查询有时限。
- I7 幂等键与唯一约束在并发下返回既有记录,不向上抛裸 23505。
- I8 事件 seq 单调、无重复,提交顺序与 seq 一致。
- I9 run 状态机:终态不可被覆盖;"活跃"口径在各查询与索引间一致。
- I10 列表查询截断时保留最新数据。

## 发现

### F2-1 updateRow 把未提交字段全部写成 NULL
- 位置: apps/server/src/db/repositories/appdata.repo.ts:239 (配合 :208)
- 触发条件: 调用方传入的 `data` 只含部分字段。典型场景是迭代加列后旧表单未带新列,或两个会话各改同一行的不同字段。
- 后果: 第 239 行为每个 Spec 字段都构造了键,缺失字段的值为 `undefined`。第 208 行的 `in` 判断因此恒为真,全部列进入 SET。非必填列被 `coerce` 写成 NULL;必填列缺失时抛 422,部分更新无法执行。两个并发写者后提交者覆盖全部列,更新语句无版本或 `updated_at` 条件。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const { cols, vals } = this.presentFields(entity, { ...Object.fromEntries(entity.fields.map((f) => [f.name, data[f.name]])) });
// presentFields:
if (!(f.name in data) && !f.required) continue;
vals.push(coerce(f, data[f.name]));
```

### F2-2 publishVersion 两条语句无事务
- 位置: apps/server/src/db/repositories/appdata.repo.ts:153-163
- 触发条件: (a) 第一条 UPDATE 成功后第二条 INSERT 失败 (连接中断、外键失败);(b) 两个发布请求并发。
- 后果: (a) 原 live 记录已改为 superseded 且无回滚,项目没有 live 部署,`latestLiveDeployment` 返回 null。(b) 两个请求都完成 UPDATE 后,第二个 INSERT 撞 `deployments_one_live`,裸 23505 上抛。两条语句之间的窗口内,读者也会读到"无 live"。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
await this.db.query(
  "update deployments set status = 'superseded' where project_id = $1 and status = 'live'", [projectId]);
await this.db.query(
  `insert into deployments (project_id, version_no, status, url, live_at)
   values ($1, $2, 'live', $3, now())`, [projectId, versionNo, url]);
```

### F2-3 listMessages 与 listRows 截断时丢弃最新数据
- 位置: apps/server/src/db/repositories/runs.repo.ts:186-190;apps/server/src/db/repositories/appdata.repo.ts:215-218
- 触发条件: 项目消息数超过 200 (调用方未传更大的 limit),或生成应用的表超过 200 行。
- 后果: 两处都按升序取前 200 条。超过后,新对话消息与新插入的业务行不再出现在列表里,而写入返回成功。`listMessages` 仅按 `created_at` 排序,主键是随机 UUID,同一时间戳的消息顺序不稳定。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
"select * from messages where project_id = $1 order by created_at asc limit $2"
`select * from ${this.tableOf(projectId, entity)} order by id asc limit 200`
```

### F2-4 项目创建幂等为先查后写,create 不处理唯一冲突
- 位置: apps/server/src/db/repositories/projects.repo.ts:25-48;apps/server/migrations/0001_init.sql:52
- 触发条件: (a) 同一 `clientId` 的两次创建并发到达 (客户端重试、双击);(b) 项目被软删后以同一 `clientId` 再建。
- 后果: (a) 两个请求的 `findByClientId` 都返回 null,第二个 INSERT 撞 `(owner_id, client_id)` 唯一索引。`create` 没有 `runs.create` 那样的 23505 分支,请求得到 500。(b) 查询带 `deleted_at is null` 条件,唯一索引不带该条件,该 `clientId` 此后每次创建都失败。内联代码中没有写 `deleted_at` 的路径,(b) 目前只在软删功能接通后出现。
- 证据等级自评: 仓储层 VERIFIED-STATIC;路由层是否另有捕获 CLAIMED
- 关键代码:
```ts
"select * from projects where owner_id = $1 and client_id = $2 and deleted_at is null"
```
```sql
create unique index on projects (owner_id, client_id);
```

### F2-5 countActiveRuns 的"活跃"口径与名额释放机制不一致
- 位置: apps/server/src/db/repositories/projects.repo.ts:75-83
- 触发条件: run 审批超时后 `slot_released = true`,状态仍停在 `awaiting_*`。
- 后果: 唯一索引 (0002_p1.sql:14-16) 与 `getActive` (runs.repo.ts:124) 都排除了 `slot_released` 行,`countActiveRuns` 仍计入。若它用于用户级并发上限,用户每放弃一次审批就永久占用一个并发额度。该查询也未过滤 `p.deleted_at`。
- 证据等级自评: 口径不一致 VERIFIED-STATIC;对配额的影响 CLAIMED
- 关键代码:
```ts
where p.owner_id = $1
  and r.status not in ('succeeded','succeeded_with_issues','failed','cancelled')
```

### F2-6 setStatus 不保护终态,updateState 整体覆盖
- 位置: apps/server/src/db/repositories/runs.repo.ts:132-142、157-159
- 触发条件: 用户取消 run 之后,仍在执行的 runner 步骤调用 `setStatus('building')`;或两个写者 (审批处理与 runner) 各自先 `getState` 再 `updateState`。
- 后果: 已取消的 run 被改回活跃状态,`ended_at` 保留旧值,状态与时间戳矛盾。若期间同项目已启动新 run,该 UPDATE 撞 `runs_one_active_per_project`。`updateState` 整体替换 jsonb,后写者抹掉先写者的键 (如 `pendingDestructive`、`leadAgent`)。
- 证据等级自评: CLAIMED (仓储层无守卫可静态确认,调用方时序未见)
- 关键代码:
```ts
`update runs set status = $2, ... where id = $1`
"update runs set state = $2::jsonb where id = $1"
```

### F2-7 版本号与工件版本号用 max+1 分配,并发时主键冲突
- 位置: apps/server/src/db/repositories/appdata.repo.ts:99-103;apps/server/src/db/repositories/runs.repo.ts:201-205
- 触发条件: 同一项目并发写版本,例如 `source = 'restore'` 的还原与 agent 交付重叠,或已释放名额的旧 run 与新 run 同时产出同类工件。
- 后果: 两条语句在 READ COMMITTED 下读到同一个 max,后提交者撞主键或 `unique (project_id, kind, version)`,裸 23505 上抛。交付在最后一步失败,此前的 schema 变更与提交已生效。
- 证据等级自评: 竞态 VERIFIED-STATIC;并发入口是否存在 CLAIMED
- 关键代码:
```sql
select $1, coalesce(max(no), 0) + 1, $2, $3, $4, $9, $5, $6, $7::jsonb, $8, $10
  from versions where project_id = $1
```

### F2-8 迁移无互斥,回滚失败会掩盖原始错误
- 位置: apps/server/src/db/migrate.ts:19-31
- 触发条件: (a) 两个进程同时启动并执行迁移;(b) 迁移语句因连接断开失败。
- 后果: (a) "是否已执行"的查询在事务外,没有 advisory lock。两个进程都判定未执行,后者在建表或写 `schema_migrations` 时报重复错误并启动失败。事务回滚保证数据无损。(b) `catch` 中的 `rollback` 在断开的连接上再次抛错,原始错误丢失;`release()` 未传错误参数。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const { rowCount } = await db.query("select 1 from schema_migrations where name = $1", [file]);
if (rowCount && rowCount > 0) continue;
...
} catch (e) {
  await client.query("rollback");
  throw e;
```

### F2-9 coerce 放行的非法值导致 500 或静默改值
- 位置: apps/server/src/db/repositories/appdata.repo.ts:37-53
- 触发条件与后果:
  - date 只校验格式。`2024-13-45` 通过校验,数据库报 22008,返回 500 而非 422。
  - integer 无范围校验。超出 int4 的值报 22003,返回 500。`Number(" ")` 与 `Number([])` 都得 0,空白串与空数组被存成 0。
  - boolean 把 `"1"`、`"on"` 以及任何非真值存成 false,不报错。
  - text 含 `\u0000` 时数据库拒绝,返回 500。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const n = Number(value);
if (!Number.isInteger(n)) throw new AppError("VALIDATION_FAILED", ...);
if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new AppError("VALIDATION_FAILED", ...);
return value === true || value === "true" || value === 1;
```

### F2-10 events.append 在项目不存在时抛 TypeError
- 位置: apps/server/src/db/repositories/events.repo.ts:38-47
- 触发条件: `projectId` 对应的项目行已被硬删或 ID 有误,CTE 的 UPDATE 命中 0 行。
- 后果: INSERT 写入 0 行,`rows[0]!` 为 undefined,`toEnvelope` 读取 `r.seq` 抛 TypeError。调用方得到无业务语义的 500,事件未落库。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
select $1, upd.event_seq, $2, $3, $4, $5 from upd
returning *`, [...]);
return toEnvelope(input.projectId)(rows[0]!);
```

### F2-11 连接池未设任何时限
- 位置: apps/server/src/db/pool.ts:7
- 触发条件: 数据库网络不可达且不回 RST,或 10 个连接全部被慢查询占用。
- 后果: `connectionTimeoutMillis` 默认 0,取连接无限等待,也没有 `statement_timeout`。`checkDb` 此时挂起而不返回 false,健康检查失效,请求堆积。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
```

### F2-12 sumCostToday 按 run 创建日归集成本
- 位置: apps/server/src/db/repositories/projects.repo.ts:85-91
- 触发条件: run 在日界前创建,成本在日界后产生;或数据库会话时区与用户所在时区不同。
- 后果: `addCostCny` 持续累加到同一行,跨日 run 的全部成本记入创建日,当日预算校验漏计这部分。日界由数据库会话时区决定,UTC 部署下每日预算在北京时间 08:00 重置。
- 证据等级自评: 归集口径 VERIFIED-STATIC;预算被绕过的程度 CLAIMED
- 关键代码:
```ts
where p.owner_id = $1 and r.created_at >= date_trunc('day', now())
```

## 已核无违反

- I1 值参数化: 八个 repo 的全部值经 `$n` 传入,无字符串拼值。
- I1 表名与列名: 均经 `assertIdent` 正则校验后拼接;无动态排序列。
- I3 平台库类型回读: `seq`、`size_bytes`、`count(*)`、`sum` 均以字符串声明并经 `Number` 转换;`daily_budget_cny` 声明为 string。
- I8 事件 seq: 单语句 CTE 持有 projects 行锁至提交,seq 无重复,提交顺序与 seq 一致;内联代码无批量落库接口。
- I7 runs.create 幂等: 23505 按约束名分流;`client_id` 索引先于单活跃索引创建,重试时先命中幂等分支。
- I7 decideApproval: 以 `decision is null` 条件更新,重复决策返回 null。
- I7 markSlotAcquired: 由唯一索引兜底,冲突时抛 23505。
- I7 沙箱端口: `usedPorts` 与 `upsert` 之间存在先查后写窗口,`sandboxes_port_unique` 使冲突以报错收场,不产生重复端口。
- I2 addCostCny: 单语句自增,无读改写。
- I2 recordStep: 单语句 upsert。
- I2 applySchemaSql: 多语句以单条简单查询发送,隐式事务内原子。
- I5 迁移单文件: DDL 与记账在同一事务内,失败整体回滚后可重跑;0001–0006 无 `concurrently` 等事务内禁用的语句。
- I5 0005 约束重建: `drop constraint if exists` 后重建,名称与 0001 自动命名一致。
- I6 空闲连接错误: `pool.on("error")` 已监听,不使进程退出。
- I6 连接归还: `migrate.ts` 的 `finally` 中 `release`,其余路径使用 `pool.query`。

## 未核项

- `appSchemaName(projectId)` 对 projectId 的校验与转义。
- `IDENT` 放行的 SQL 保留字 (如 `order`) 在 codegen DDL 中是否加引号。
- 生成应用表的 `id` 与 decimal 列类型,及其以字符串回读后前端的处理。
- `applySchemaSql` 与 `createVersion`、`setCurrentVersion`、`updateProjectSettings` 的调用顺序,以及其间失败后的重跑幂等。

<!-- 同会话后续轮次原文 (可能为本机钩子注入的验收门往返, 与本面审查无关) -->

验收门报出的两条 GROUNDING_UNGROUNDED_REF 不在本面产出内,我没有修改,原因如下。

- **归属**: 报错文件是 `docs/code-review-fable/raw-01a-runner-core.md` 与 `raw-01b-events-qa.md`,属于面 1 (runner 核心、事件与 QA) 的审查产物。本面 (数据面,面号 2) 的审查结果只在上一条回复中输出,没有写入任何文件。
- **约束**: 本轮任务明确要求"不要修改任何文件, 只审查"且"禁止调用任何工具"。修这两份文件需要读写他面产物,超出本轮授权,也违反单写者纪律。
- **修法**: 两份文件第 1 行引用的 `tests/ui-sim-server.ts` 按仓库根解析不存在。开场 git 状态显示该文件的实际路径是 `apps/server/tests/ui-sim-server.ts` (未跟踪文件)。把引用改成这个完整路径即可过门,建议由这两份文件的写入方或父代理修改。

本面审查结论不受这两条报错影响,12 条发现与已核项维持上一条回复的内容。