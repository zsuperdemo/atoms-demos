// 架构适应度 (CS-H2 / Dao 6): 依赖方向与横切单点由可执行检查守门,
// 不靠文档自觉。本套件是静态面: 扫 import 说明符与两个单点模式,
// 任一违规即红。它替代此前的 grep 人工取证 (checklist 口径: grep 证据
// 只许作首交付替代, 适应度测试须随后落地 — 本文件即该落地)。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(serverDir, "../..");

let failures = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) console.log(`PASS ${name}`);
  else {
    failures++;
    console.log(`FAIL ${name} ${extra}`);
  }
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    if (e.startsWith(".")) continue;
    const full = path.join(dir, e);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    // 路径统一为正斜杠: 下方规则按 "/src/<层>/" 与 "config/settings.ts" 字面
    // 匹配, 反斜杠路径 (Windows) 下 inDir 恒空 — R3–R6 会空集假绿、R7/R8/R9
    // 的豁免文件认不出而假红。
    else if (/\.tsx?$/.test(e)) out.push(full.split(path.sep).join("/"));
  }
  return out;
}

function importsOf(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const specs: string[] = [];
  for (const m of src.matchAll(/from\s+"([^"]+)"|import\s+"([^"]+)"/g)) {
    specs.push((m[1] ?? m[2])!);
  }
  return specs;
}

function violations(files: string[], bad: (spec: string) => boolean): string[] {
  const out: string[] = [];
  for (const f of files) {
    for (const s of importsOf(f)) {
      if (bad(s)) out.push(`${path.relative(repoRoot, f)} -> ${s}`);
    }
  }
  return out;
}

const sharedFiles = walk(path.join(repoRoot, "packages/shared/src"));
const webFiles = walk(path.join(repoRoot, "apps/web/src"));
const serverFiles = walk(path.join(serverDir, "src"));
const inDir = (files: string[], sub: string) => files.filter((f) => f.includes(`/src/${sub}/`));

// R1 核心层不依赖边缘: shared 只许 zod 与自身相对引
{
  const v = violations(sharedFiles, (s) => !(s === "zod" || s.startsWith("./")));
  check("R1 shared 零外向依赖 (只 zod + 相对引)", v.length === 0, v.join("; "));
}

// R2 前端只依赖契约包: web 不许引 server
{
  const v = violations(webFiles, (s) => s.includes("apps/server") || s === "@atoms/server");
  check("R2 web 不依赖 server 实现", v.length === 0, v.join("; "));
}

// R3 agents (核心侧) 不许反向依赖 db/http/services
{
  const v = violations(inDir(serverFiles, "agents"), (s) =>
    s.includes("/db/") || s.includes("/http/") || s.includes("/services/"));
  check("R3 agents 不依赖 db/http/services", v.length === 0, v.join("; "));
}

// R4 db 层不许反向依赖 services/http/agents
// (已知放行边: appdata.repo -> codegen.appSchemaName 纯函数, CS-A5 登记)
{
  const v = violations(inDir(serverFiles, "db"), (s) =>
    s.includes("/services/") || s.includes("/http/") || s.includes("/agents/"));
  check("R4 db 不依赖 services/http/agents", v.length === 0, v.join("; "));
}

// R5 codegen 纯函数层: 只许 shared 与 node 内置
{
  const v = violations(inDir(serverFiles, "codegen"), (s) =>
    !(s === "@atoms/shared" || s.startsWith("node:") || s.startsWith("./")));
  check("R5 codegen 只依赖 shared/node", v.length === 0, v.join("; "));
}

// R6 config 是最底层: 不许引任何兄弟层
{
  const v = violations(inDir(serverFiles, "config"), (s) => s.startsWith("../"));
  check("R6 config 无兄弟层依赖", v.length === 0, v.join("; "));
}

// R7 env 单点 (B5/CS-S6): process.env 读取只许出现在 config/settings.ts
{
  const hits: string[] = [];
  for (const f of serverFiles) {
    if (f.endsWith("config/settings.ts")) continue;
    if (/process\.env\s*[.[]/.test(readFileSync(f, "utf8"))) hits.push(path.relative(repoRoot, f));
  }
  check("R7 process.env 只在 settings.ts 读取", hits.length === 0, hits.join("; "));
}

// R8 日志单点 (Dao 8/CS-S4): console.* 只许 lib/log.ts 与 CLI 入口 migrate.ts
{
  const hits: string[] = [];
  for (const f of serverFiles) {
    if (f.endsWith("lib/log.ts") || f.endsWith("db/migrate.ts")) continue;
    if (/console\.(log|error|warn)\s*\(/.test(readFileSync(f, "utf8"))) hits.push(path.relative(repoRoot, f));
  }
  check("R8 console 只在 log.ts/migrate.ts 出现", hits.length === 0, hits.join("; "));
}

// R9 密码学实现单点 (entropy EG-02): HMAC/加解密原语只许 lib/crypto.ts,
// 其余模块 (含 lib/app-token.ts) 一律委托, 禁止内联 createHmac 等平行实现
{
  const hits: string[] = [];
  for (const f of serverFiles) {
    if (f.endsWith("lib/crypto.ts")) continue;
    if (/createHmac|createCipheriv|createDecipheriv/.test(readFileSync(f, "utf8"))) hits.push(path.relative(repoRoot, f));
  }
  check("R9 createHmac/createCipheriv/createDecipheriv 只在 lib/crypto.ts 出现", hits.length === 0, hits.join("; "));
}

// R10 发布契约单点 (entropy EG-03): PublishResultDTO 与 ScanFindingDTO
// 只许在 packages/shared 定义, server/web 只许 import 消费, 禁止本地再定义
{
  const hits: string[] = [];
  for (const f of [...serverFiles, ...webFiles]) {
    if (/interface\s+(PublishResult|PublishResultDTO|ScanFinding|ScanFindingDTO)\b/.test(readFileSync(f, "utf8"))) {
      hits.push(path.relative(repoRoot, f));
    }
  }
  check("R10 发布结果/扫描发现类型只在 shared 定义", hits.length === 0, hits.join("; "));
}

// R11 角色集合单点 (entropy EG-04): AgentRole 全集与主导子集只许在
// packages/shared 定义; server/web 源码再现角色名单字面 (联合类型或
// 名单数组) 即红。单个角色值的使用 (emit 实参、呈现表逐键登记) 不在此列。
{
  const hits: string[] = [];
  const unionPat = /"(mike|emma|bob|alex|qa)"\s*\|\s*"(mike|emma|bob|alex|qa)"/;
  const arrayPat = /\[\s*"mike"\s*,\s*"emma"/;
  for (const f of [...serverFiles, ...webFiles]) {
    const src = readFileSync(f, "utf8");
    if (unionPat.test(src) || arrayPat.test(src)) hits.push(path.relative(repoRoot, f));
  }
  check("R11 角色名单只在 shared 定义 (server/web 无本地角色集合字面)", hits.length === 0, hits.join("; "));
}

// R12 传递分层策略与仓内卫生: 根目录 .codespecs.json 存在且 enforce_transitive=true,
// 且 apps/ 与 packages/ 源码树内零 AppleDouble (._*) 残留文件。
function findAppleDouble(dir: string): string[] {
  const found: string[] = [];
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e === ".git" || e === "dist") continue;
    const full = path.join(dir, e);
    if (e.startsWith("._")) {
      found.push(path.relative(repoRoot, full));
      continue;
    }
    if (statSync(full).isDirectory()) found.push(...findAppleDouble(full));
  }
  return found;
}

{
  const policyPath = path.join(repoRoot, ".codespecs.json");
  let policyOk = false;
  let policyNote = "missing .codespecs.json";
  if (existsSync(policyPath)) {
    try {
      const parsed = JSON.parse(readFileSync(policyPath, "utf8")) as { enforce_transitive?: unknown };
      policyOk = parsed.enforce_transitive === true;
      policyNote = policyOk ? "" : `enforce_transitive=${String(parsed.enforce_transitive)}`;
    } catch (e) {
      policyNote = `invalid JSON: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  const appleDoubles = [
    ...findAppleDouble(path.join(repoRoot, "apps")),
    ...findAppleDouble(path.join(repoRoot, "packages")),
  ];
  check(
    "R12 .codespecs.json 有效且 enforce_transitive=true, apps/packages 零 ._* 残留",
    policyOk && appleDoubles.length === 0,
    [policyNote, appleDoubles.length ? `._*=${appleDoubles.join(",")}` : ""].filter(Boolean).join("; "),
  );
}

console.log(failures === 0 ? "\nARCH FITNESS ALL GREEN" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
