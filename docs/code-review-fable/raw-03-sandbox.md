# 面 3 审查结果: 沙箱与进程管理

共 16 条发现。本轮按要求未调用任何工具, 全部结论来自内联的三个文件的静态阅读。`template/app/server.mjs`、`docs/code-audit/GAP-INVENTORY.md`、`docs/LESSONS-GUARD.md` 未内联, 因此已关闭项去重未执行, 依赖模板运行时行为的结论标为 CLAIMED。

## 不变量清单

- **I1 端口唯一**: 任一时刻一个端口至多归属一个进程 (项目进程或池进程), 账本、池内存表、实际监听三者一致。
- **I2 端口可回收**: 不再运行的项目不长期占用端口区间。
- **I3 进程全路径回收**: 成功、失败、超时、平台重启四类退出路径下, 驱动启动的子进程均被回收或仍可被账本定位。
- **I4 归属先于处置**: 只向已确认归属且仍存活的进程发信号。
- **I5 账本与事实一致**: `status=ready` 蕴含进程存活且端口可达; 进程死亡后账本有终局状态。
- **I6 池复用隔离**: 池进程换绑后, 上一项目的文件、日志、凭据、预览 URL 不指向下一项目。
- **I7 路径封闭**: 项目 id 与文件名拼接结果不离开 `projectsDir/<id>/app`。
- **I8 git 有界且原子**: 提交有重试上限, 失败后工作区与索引可继续使用; 回滚后的工作区等于目标版本。
- **I9 启动有终局**: `start` 在有界时间内返回成功或失败, 失败后账本为终局状态。
- **I10 平台自身稳定**: 子进程层面的失败不导致平台进程退出。

主要矛盾: 归属与占用的事实分散在账本 (DB)、内存表 (`children`/`pool`)、操作系统 (pid/端口) 三处, 驱动没有项目级互斥, 也没有启动期对账, 三处在并发、崩溃、平台重启下分叉。

## 发现

### F3-1 平台重启后池进程无法回收, 端口永久占用
- 位置: apps/server/src/sandbox/sandbox.service.ts:40-47, 163-175, 334-367
- 触发条件: `poolSize > 0`, 平台进程退出或崩溃后重启。
- 后果:
  - warm 池进程不在账本中, 新实例无法定位, 永久存活并占用端口; 每次重启泄漏 `poolSize` 个进程与端口。
  - bound 池进程账本有 pid, 但其命令行是 `.pool/server.mjs`, 不含项目 `appDir`, `isOurProcess` 恒为 false; `stop` 不发信号却写入 `stopped`, 旧进程继续持有旧 appToken 并在旧端口提供服务。
  - `SandboxDriverPort` 与驱动类没有关停方法, `pool` 为私有字段, 外部代码无法在平台退出时回收。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
42:     const cmdline = await readFile(`/proc/${pid}/cmdline`, "utf8");
43:     return cmdline.includes(appDir);
...
163:     const child = spawn(process.execPath, [runtimePath], {
164:       cwd: blankDir,
...
355:       if (ownedInMemory || await isOurProcess(pid, appDir)) {
...
367:     if (row) await this.sandboxes.setStatus(projectId, "stopped");
```

### F3-2 stop 优先采用账本 pid, 账本 pid 陈旧时内存中的活进程不被杀且登记被删除
- 位置: apps/server/src/sandbox/sandbox.service.ts:334-339, 355, 366, 309-311; apps/server/src/db/repositories/sandboxes.repo.ts:56-61
- 触发条件: 账本行存在且 `pid` 为旧值 (`setStatus("stopped")` 不清 pid), 同时 `children` 中登记了新进程。两条可达路径:
  - 冷启就绪后第 309 行 `upsert` 抛错 (DB 故障或 port 唯一约束冲突)。该行不在 try 内, 子进程存活且留在 `children`, 账本仍是旧行。
  - 冷启在第 300-309 行等待就绪期间, 同项目又收到 `stop` 或 `start`。
- 后果: `pid` 取旧值, `ownedInMemory` 为 false, 对旧 pid 的 `isOurProcess` 为 false, 不发任何信号; 第 366 行删除内存登记。新进程成为孤儿并占用端口, 该项目下次 `allocatePort` 探测原端口被占用后端口漂移, 预览 URL 变更。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
334:     const pid = row?.pid ?? child?.pid ?? null;
...
339:       const ownedInMemory = child !== undefined && child.pid === pid;
...
355:       if (ownedInMemory || await isOurProcess(pid, appDir)) {
...
366:     this.children.delete(projectId);
```

### F3-3 start/stop 无项目级互斥, 并发调用产生孤儿进程与池条目换绑串扰
- 位置: apps/server/src/sandbox/sandbox.service.ts:275-313, 261-273
- 触发条件: 同一项目的 `start`/`stop`/`restart` 并发执行。调用方是否串行化不在本面代码内。
- 后果:
  - 并发 `start`: 两次调用各自生成子进程, `children.set` 后写覆盖先写; 先写进程失去内存登记, 账本被后者覆盖, 成为孤儿。
  - 并发 `stop` (池路径): 两次调用都通过第 263 行检查并各发一次 `/__unbind`。第一次完成后条目回到 warm, 可被项目 Z 签出并绑定。第二次的 `/__unbind` 此时到达会解绑 Z, 随后第 269-271 行把 Z 正在使用的条目标为 warm; 下一项目 W 绑定后, Z 的预览 URL 提供 W 的应用。
- 证据等级自评: CLAIMED (无锁可静态证明; 并发调用的可达性取决于调用方)
- 关键代码:
```ts
263:     if (!entry || entry.projectId !== projectId) return false;
264:     const ok = await this.poolControl(entry, "/__unbind");
265:     if (!ok || entry.child.exitCode !== null) {
...
269:     entry.state = "warm";
270:     entry.projectId = null;
```

### F3-4 端口分配无进程内预留, 健康检查不验证应答者身份
- 位置: apps/server/src/sandbox/sandbox.service.ts:101-122, 144-152, 315-325
- 触发条件: 两个分配在"探测空闲"与"进程开始监听"之间交叠。
  - 两个项目并发冷启: 账本在就绪后才写入, 两者读到相同的 `usedPorts`。
  - 冷启与池回填并发: `allocatePort` 不排除池端口, warming 条目尚未监听, 探测结果为空闲。`poolSize=1` 时两个并发 `start` 即可触发, 一方签出后非等待式回填, 另一方落入冷启。
- 后果: 两个进程拿到同一端口, 后监听者因 EADDRINUSE 退出。`waitHealthy` 只请求 `http://127.0.0.1:<port>/healthz`, 先监听者的应答会让失败方也判定为就绪。
  - 冷启方失败时: 账本写入 `ready`, pid 为已退出进程, 端口实际属于一个池进程; 该池进程之后绑定其他项目, 本项目预览 URL 显示其他项目的应用。
  - 两个项目互撞时: 后写账本的一方触发 port 唯一约束, 进入 F3-2 的第一条路径。
- 证据等级自评: VERIFIED-STATIC (无预留、无身份校验); 时序后果 CLAIMED
- 关键代码:
```ts
102:     const used = await this.sandboxes.usedPorts();
...
108:       if (p !== existing?.port && used.has(p)) continue;
...
119:       if (await portFree(p)) return p;
...
319:         const r = await fetch(`http://127.0.0.1:${port}/healthz`);
320:         if (r.ok) return;
```

### F3-5 spawn 未注册 error 监听, 生成失败使平台进程崩溃
- 位置: apps/server/src/sandbox/sandbox.service.ts:163, 286
- 触发条件: `spawn` 异步失败。冷启路径 `cwd: appDir` 不存在 (未调用 `writeAppFiles` 即 `start`, 或项目目录已被删除) 时为 ENOENT; 另有 EAGAIN、ENOMEM、EMFILE。
- 后果: `ChildProcess` 发出无监听者的 `error` 事件, Node 将其作为未捕获异常抛出。平台进程若无全局 `uncaughtException` 处理则退出, 全部沙箱按 F3-1 成为孤儿。
- 证据等级自评: VERIFIED-STATIC (两处均无 `child.on("error")`); 平台是否有全局处理未核
- 关键代码:
```ts
286:     const child = spawn(process.execPath, [path.join(appDir, "server.mjs")], {
287:       cwd: appDir,
...
298:     child.stdout?.on("data", ...);
299:     child.stderr?.on("data", ...);
300:     this.children.set(projectId, child);
```

### F3-6 对已退出的内存登记子进程按 pid 发 SIGTERM, PID 复用时误杀
- 位置: apps/server/src/sandbox/sandbox.service.ts:339, 355-356
- 触发条件: 冷启子进程在就绪后自行退出 (冷启路径没有 exit 监听, `children` 保留已退出对象), 其 pid 被系统分配给其他进程后, 对该项目调用 `stop`/`start`/`restart`。
- 后果: `ownedInMemory` 只比较 pid 数值, 不检查 `child.exitCode`, 跳过 cmdline 核验, 向无关进程发送 SIGTERM。
- 证据等级自评: VERIFIED-STATIC (代码路径); 发生概率取决于 pid 回绕
- 关键代码:
```ts
339:       const ownedInMemory = child !== undefined && child.pid === pid;
...
355:       if (ownedInMemory || await isOurProcess(pid, appDir)) {
356:         try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ }
```

### F3-7 沙箱运行期退出不回写账本, status 停留在 ready
- 位置: apps/server/src/sandbox/sandbox.service.ts:182-186, 286-300
- 触发条件: 就绪后的子进程崩溃或被 OOM 终止。
- 后果: 冷启子进程没有 exit 监听; 池子进程的 exit 监听只清内存表。两种情况下账本保持 `ready` 与旧 pid、旧端口, 预览 URL 返回连接拒绝, 平台侧没有状态变化可供前端或自动修复消费。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
182:     child.on("exit", () => {
183:       if (!this.pool.delete(child)) return;
184:       if (entry.projectId) this.children.delete(entry.projectId);
185:       this.refillPool();
186:     });
```

### F3-8 冷启路径的端口在账本中只增不减
- 位置: apps/server/src/db/repositories/sandboxes.repo.ts:56-68; apps/server/src/sandbox/sandbox.service.ts:306, 367
- 触发条件: 冷启项目累计数量达到 `portEnd - portStart + 1` (含已停止与启动失败的项目)。
- 后果: `usedPorts` 不区分状态, `setStatus("stopped")` 与 error 行都保留 port, 只有回池路径的 `releaseClaim` 清空。区间耗尽后新项目 `start` 抛"沙箱端口账本已满", 此时可能没有任何沙箱在运行。项目删除是否清行不在本面代码内。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
58:       "update sandboxes set status = $2, updated_at = now() where project_id = $1",
...
65:       "select port from sandboxes where port is not null",
```

### F3-9 waitHealthy 单次请求无超时, 10 秒上限不成立
- 位置: apps/server/src/sandbox/sandbox.service.ts:315-325
- 触发条件: 沙箱进程接受连接但不返回响应头 (应用启动阶段同步阻塞或死循环)。
- 后果: `fetch` 未带 `AbortSignal`, 单次迭代等待 undici 默认头部超时 (约 300 秒), 50 次迭代的总时长远超 10 秒, `start` 与池回填长时间不返回。`checkoutFromPool` 会 `await this.refilling`, 其他项目的 `start` 被同一次回填阻塞。另外循环只判 `exitCode`, 被信号终止的子进程 (`signalCode` 非空) 要等满轮次才报失败。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
316:     for (let i = 0; i < 50; i++) {
317:       if (child.exitCode !== null) throw new AppError(...);
318:       try {
319:         const r = await fetch(`http://127.0.0.1:${port}/healthz`);
```

### F3-10 writeAppFiles 与 workdirFor 未做路径封闭校验
- 位置: apps/server/src/sandbox/sandbox.service.ts:77-79, 92-94
- 触发条件: `files[].path` 含 `..` 段, 或 `projectId` 含路径分隔符、`..`、等于 `.pool`。文件清单来自模型生成, 上游是否校验不在本面代码内。
- 后果: 写入 `appDir` 之外的任意位置。一级 `..` 即可写 `<workdir>/.git/hooks/pre-commit`, 平台下一次 `gitCommitAll` 会以平台进程的完整环境变量执行该钩子 (git.ts 的 `execFileP` 继承 `process.env`, 未设置 `core.hooksPath`)。`projectId=".pool"` 时项目目录与池运行时目录重合。
- 证据等级自评: VERIFIED-STATIC (驱动层无校验); 上游可达性 CLAIMED
- 关键代码:
```ts
92:       const dest = path.join(appDir, f.path);
93:       await mkdir(path.dirname(dest), { recursive: true });
94:       await writeFile(dest, f.content, "utf8");
```

### F3-11 池进程的工作目录与日志文件跨项目共享
- 位置: apps/server/src/sandbox/sandbox.service.ts:155-177
- 触发条件: `poolSize > 0`, 多个项目先后或同时使用池进程。
- 后果:
  - 全部池进程的 cwd 是同一个 `.pool/blank`。应用代码按相对路径写的文件落在共享目录, 下一个绑定的项目可读取。模板运行时是否在 `/__bind` 时切换 cwd 未核。
  - 池进程的 stdout/stderr 在生成时固定写入 `.pool/pool.log`, 绑定后各项目的应用日志混写在该文件, 项目自己的 `sandbox.log` 无内容; 读取 `sandbox.log` 做诊断的消费方在池路径下取不到日志。
- 证据等级自评: VERIFIED-STATIC (日志落点与初始 cwd); cwd 串扰 CLAIMED
- 关键代码:
```ts
162:     const logPath = path.join(dir, "pool.log");
163:     const child = spawn(process.execPath, [runtimePath], {
164:       cwd: blankDir,
...
176:     child.stdout?.on("data", (d: Buffer) => void appendFile(logPath, d).catch(() => undefined));
```

### F3-12 回池与账本让出非原子, 失败后池条目与账本分叉
- 位置: apps/server/src/sandbox/sandbox.service.ts:330-332, 247-255, 280
- 触发条件:
  - `releaseToPool` 成功后 `releaseClaim` 抛错 (DB 故障)。
  - 签出后 `upsert` 抛错, 随后的 `/__unbind` 失败 (返回值未检查)。
- 后果:
  - 第一种: 条目已是 warm, 账本仍记录原项目占用该端口。其他项目签出该条目时 `upsert` 触发 port 唯一约束, 被第 280 行的 `.catch(() => null)` 无日志吞掉后转冷启。`warm[0]` 每次选中同一条目, 池对其他项目持续失效, 直到原项目再次启动。
  - 第二种: 条目被标为 warm, 进程内仍绑定着上一项目的 appToken 与 appDir。
- 证据等级自评: VERIFIED-STATIC (代码路径); 触发依赖 DB 或控制面故障
- 关键代码:
```ts
249:       await this.poolControl(entry, "/__unbind");
250:       entry.state = "warm";
...
330:     if (child && await this.releaseToPool(projectId, child)) {
331:       if (row) await this.sandboxes.releaseClaim(projectId);
```

### F3-13 gitCommitAll 的仓库探测会命中上级仓库
- 位置: apps/server/src/services/runner/git.ts:47-56
- 触发条件: 项目 `workdir` 位于某个已有 git 仓库的工作树内 (例如 `projectsDir` 配置在平台仓库目录下), 且 `workdir` 自身尚无 `.git`。
- 后果: `rev-parse --git-dir` 向上找到父仓库并成功, 不执行 `init`。不带路径参数的 `git add -A` 作用于整个父仓库工作树, 父仓库的未提交改动与未跟踪文件以项目版本消息被提交; 后续 `gitCheckoutPaths` 也作用于父仓库。
- 证据等级自评: CLAIMED (git 语义可静态证明; `projectsDir` 的实际位置未核)
- 关键代码:
```ts
47:   try {
48:     await execFileP("git", ["-C", workdir, "rev-parse", "--git-dir"]);
49:   } catch {
50:     await execFileP("git", ["-C", workdir, "init", "-q"]);
51:   }
52:   await git(["add", "-A"]);
```

### F3-14 gitCheckoutPaths 不删除目标提交之后新增的文件
- 位置: apps/server/src/services/runner/git.ts:21-23
- 触发条件: 回滚到版本 A, 而 A 之后的版本新增过文件。
- 后果: `git checkout <sha> -- <paths>` 只恢复 A 中存在的路径, 后续版本新增的文件留在工作区与索引。回滚后的应用是 A 的文件加上后续版本的残留文件; 下一次 `gitCommitAll` 把这一混合状态提交为新版本。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
21: export async function gitCheckoutPaths(workdir: string, sha: string, paths: string[]): Promise<void> {
22:   await execFileP("git", ["-C", workdir, "checkout", sha, "--", ...paths]);
23: }
```

### F3-15 残留 index.lock 无清理, git 调用无超时
- 位置: apps/server/src/services/runner/git.ts:29-42, 45-58
- 触发条件: 平台进程在 `git add`/`git commit` 执行期间被终止, `.git/index.lock` 残留; 或 git 子进程挂起。
- 后果: 重试 3 次、间隔 250ms 只覆盖瞬时锁竞争。残留锁使该项目此后每次提交都失败, 构建交付与回滚落账不可用, 需人工删除锁文件。`execFileP` 未设 `timeout`, 挂起的 git 进程使调用方无限等待, 重试上限不生效。
- 证据等级自评: VERIFIED-STATIC
- 关键代码:
```ts
33:   for (let i = 0; i < attempts; i++) {
34:     try {
35:       return await commit();
...
45:   const git = (args: string[]) =>
46:     execFileP("git", ["-C", workdir, "-c", "user.name=Muse", "-c", "user.email=muse@local", ...args]);
```

### F3-16 提交判据使用工作区状态, 与暂存区内容不一致
- 位置: apps/server/src/services/runner/git.ts:52-56; apps/server/src/sandbox/sandbox.service.ts:285, 298-299
- 触发条件: `add -A` 没有暂存任何变化, 随后在 `status --porcelain` 之前工作区文件被修改。`sandbox.log` 位于 `workdir` 内, 运行中的沙箱持续追加, 是现成的并发写入方。
- 后果: `status` 非空而暂存区为空, `git commit` 以"无可提交内容"退出码 1 失败, 重试后构建交付可能报错。`sandbox.log` 被 `add -A` 纳入每个版本, "无变更时复用 HEAD"在沙箱有日志输出时不成立。仓库是否有 `.gitignore` 排除该文件未核。
- 证据等级自评: CLAIMED
- 关键代码:
```ts
52:   await git(["add", "-A"]);
53:   const status = await execFileP("git", ["-C", workdir, "status", "--porcelain"]);
54:   if (status.stdout.trim().length > 0) {
55:     await git(["commit", "-q", "-m", message]);
56:   }
```

## 已核无违反

- **池条目并发签出 (I1/I6)**: 第 222-226 行在取到 warm 条目后同步置 `bound` 并写 `projectId`, 中间没有 await, 两个并发 `start` 取不到同一条目。
- **池回填端口选择 (I1)**: `findPoolPort` 同时排除账本端口与池内存表端口, 且 `refilling` 保证回填串行, 池条目之间不撞号。与冷启的互撞见 F3-4。
- **预热失败回收 (I3)**: `spawnWarm` 在 `waitHealthy` 抛错后先 `pool.delete` 再 SIGKILL, exit 监听因 `delete` 返回 false 提前返回, 无重复回填与残留条目。
- **绑定失败回收 (I3)**: `/__bind` 失败时条目移出池并 SIGKILL, 返回 null 走冷启。
- **冷启就绪失败终局 (I9)**: `waitHealthy` 抛错后 SIGKILL 子进程、删除内存登记、账本写 `error`。超时上限的缺口见 F3-9, 就绪后 `upsert` 失败的缺口见 F3-2。
- **账本 pid 的归属核验 (I4)**: 平台重启后的冷启进程经 `/proc/<pid>/cmdline` 含 `appDir` 才发信号; `appDir` 以 `/app` 结尾且后接 `/server.mjs`, 不同项目 id 不会前缀误匹配。内存登记路径的缺口见 F3-6。
- **僵尸态判定 (I3)**: 第 349 行从最后一个 `)` 之后取状态字段, 进程名含空格或括号时解析仍正确。
- **子进程环境 (I6)**: 冷启与池进程的 `env` 均为显式白名单 (PATH 与应用变量), 平台环境变量不下传。
- **提交重试上限 (I8)**: `commitWithRetry` 循环次数固定为 `attempts`, 超限抛出最后一次错误, 无无限循环。
- **git 参数注入 (I7)**: `gitCheckoutPaths` 的路径位于 `--` 之后; `sha` 位于选项位, 其来源未核。
- **回池账本让出 (I1)**: `releaseClaim` 同时清空 port、pid、preview_url, 正常路径下条目被下一项目绑定时不触发 port 唯一约束。异常路径见 F3-12。

<!-- 附注: 同会话第二轮为本机钩子注入的验收门提示, 与本面审查无关, 原文见 raw-03-sandbox.appendix.txt -->
