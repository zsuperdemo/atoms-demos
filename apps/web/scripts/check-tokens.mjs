// 设计 token 对账 (EG-01 防回归): DESIGN.md front matter 是声明真源,
// tokens.css 是消费面; 三项检查任一失败即退出 1, 接入 web build 前置。
// 1) 映射表内的颜色键值必须两面一致 (防 E11 型多落点漂移);
// 2) 同值变量组只许出现在白名单 (语义不同但同值的已登记组), 新增同值
//    别名一律拦截 (别名靠删除治理, 不靠再登记);
// 3) web 源码里 var(--x) 引用必须都有定义。
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const fail = (msg) => failures.push(msg);

// --- 解析 DESIGN.md front matter 的 colors 段 ---
const design = readFileSync(path.join(webDir, "DESIGN.md"), "utf8");
const fmEnd = design.indexOf("\n---");
const fm = design.slice(0, fmEnd);
const designColors = {};
{
  let inColors = false;
  for (const line of fm.split("\n")) {
    if (/^colors:/.test(line)) { inColors = true; continue; }
    if (inColors && /^\S/.test(line)) break;
    const m = line.match(/^  ([a-z0-9-]+):\s*"(#[0-9a-fA-F]{6})"/);
    if (inColors && m) designColors[m[1]] = m[2].toLowerCase();
  }
}

// --- 解析 tokens.css 变量 ---
const tokensCss = readFileSync(path.join(webDir, "src/styles/tokens.css"), "utf8");
const cssVars = {};
for (const m of tokensCss.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
  cssVars[m[1]] = m[2].toLowerCase();
}

// --- 检查 1: 映射一致 ---
const MAPPING = {
  "--primary": "primary",
  "--on-primary": "on-primary",
  "--primary-container": "primary-container",
  "--on-primary-container": "on-primary-container",
  "--secondary": "secondary",
  "--accent": "tertiary",
  "--on-accent": "on-tertiary",
  "--accent-deep": "accent-text-light",
  "--accent-bright": "accent-text-dark",
  "--neutral": "neutral",
  "--surface": "surface",
  "--surface-raised": "surface-raised",
  "--surface-sunken": "surface-sunken",
  "--outline": "outline",
  "--outline-variant": "outline-variant",
  "--inverse-surface": "inverse-surface",
  "--inverse-raised": "inverse-raised",
  "--on-inverse": "on-inverse",
  "--on-inverse-muted": "on-inverse-muted",
  "--ink-2": "on-surface-2",
  "--error-container": "error-container",
  "--error-on-inverse": "error-on-inverse",
  "--warning-container": "warning-container",
  "--ink": "on-surface",
  "--ink-3": "on-surface-muted",
  "--error": "error",
  "--on-error": "on-error",
};
for (const [cssVar, key] of Object.entries(MAPPING)) {
  if (cssVars[cssVar] !== designColors[key]) {
    fail(`色值漂移: ${cssVar}=${cssVars[cssVar] ?? "<缺失>"} 与 DESIGN.md ${key}=${designColors[key] ?? "<缺失>"} 不一致`);
  }
}

// --- 检查 2: 同值组白名单 ---
const WHITELIST_GROUPS = [
  ["--on-primary", "--on-error", "--surface-raised"], // 白: 主按钮字/错误字/卡面, 语义不同
  ["--primary", "--status-progress", "--agent-bob"], // 深青: 主色/进行态/Bob 专属色
  ["--accent-deep", "--status-warning"], // 深琥珀: 浅底强调字/警告态
  ["--ink-3", "--status-neutral"], // 次级字色/中性态
  ["--error", "--status-error"], // 错误基色/错误态
];
{
  const byValue = new Map();
  for (const [name, value] of Object.entries(cssVars)) {
    if (!byValue.has(value)) byValue.set(value, []);
    byValue.get(value).push(name);
  }
  const allowed = new Set(WHITELIST_GROUPS.map((g) => [...g].sort().join(",")));
  for (const [value, names] of byValue) {
    if (names.length > 1 && !allowed.has([...names].sort().join(","))) {
      fail(`未登记的同值变量组 ${value}: ${names.join(", ")} — 同值别名应删除, 语义不同须先登记白名单`);
    }
  }
}

// --- 检查 3: 引用有定义 ---
function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    if (e.startsWith(".")) continue;
    const full = path.join(dir, e);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(css|tsx?)$/.test(e) && !full.endsWith("tokens.css")) out.push(full);
  }
  return out;
}
{
  const defined = new Set(Object.keys(cssVars));
  // 非颜色变量 (字阶/间距等) 也在 tokens.css 内, 一并纳入定义集
  for (const m of tokensCss.matchAll(/(--[a-z0-9-]+):/g)) defined.add(m[1]);
  for (const f of walk(path.join(webDir, "src"))) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/var\(\s*(--[a-z0-9-]+)\s*[,)]/g)) {
      if (!defined.has(m[1])) fail(`${path.relative(webDir, f)} 引用未定义变量 ${m[1]}`);
    }
  }
}

// --- 检查 4: 动效与 float 阴影逐值对齐 (DESIGN.md front matter motion/elevation) ---
// tokens.css 的动效面同为多落点: front matter 是声明真源, 此处逐值钉住,
// 任一面改值而另一面未跟即红 (与检查 1 同纪律, 覆盖非颜色 token)。
{
  const parseSection = (name) => {
    const out = {};
    let inSec = false;
    for (const line of fm.split("\n")) {
      if (new RegExp(`^${name}:`).test(line)) { inSec = true; continue; }
      if (inSec && /^\S/.test(line)) break;
      const m = line.match(/^  ([a-z0-9-]+):\s*(.+?)\s*$/);
      if (inSec && m) out[m[1]] = m[2].replace(/^"|"$/g, "");
    }
    return out;
  };
  const norm = (v) => (v ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const cssAll = {};
  for (const m of tokensCss.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) cssAll[m[1]] = m[2];
  const designMotion = parseSection("motion");
  const designElevation = parseSection("elevation");
  const MOTION_MAPPING = {
    "--dur-fast": ["motion", "duration-fast"],
    "--dur-exit": ["motion", "duration-exit"],
    "--dur-base": ["motion", "duration-base"],
    "--dur-slow": ["motion", "duration-slow"],
    "--dur-celebrate": ["motion", "duration-celebrate"],
    "--ease": ["motion", "easing-standard"],
    "--ease-celebrate": ["motion", "easing-celebrate"],
    "--stagger-step": ["motion", "stagger-step"],
    "--shadow-card-rest": ["elevation", "card-rest"],
    "--shadow-tray-recess": ["elevation", "tray-recess"],
    "--shadow-hero-rest": ["elevation", "hero-rest"],
    "--shadow-btn-primary": ["elevation", "btn-primary-rest"],
    "--shadow-btn-press": ["elevation", "btn-primary-press"],
    "--shadow-float": ["elevation", "float"],
    "--raised-ring": ["elevation", "ring"],
  };
  for (const [cssVar, [sec, key]] of Object.entries(MOTION_MAPPING)) {
    const designVal = sec === "motion" ? designMotion[key] : designElevation[key];
    const cssVal = (cssAll[cssVar] ?? "").replaceAll("var(--outline-variant)", designColors["outline-variant"] ?? "");
    if (norm(cssVal) !== norm(designVal)) {
      fail(`动效值漂移: ${cssVar}=${cssVal ?? "<缺失>"} 与 DESIGN.md ${sec}.${key}=${designVal ?? "<缺失>"} 不一致`);
    }
  }
}

// --- 检查 5: 登记双向差集 (全链路梳理 F-UI-17) ---
// DESIGN colors 的每个键必须有 tokens.css 落点 (经 MAPPING), tokens.css
// 的每个 hex 色变量必须已登记 (MAPPING 或正文登记组); 任一方向缺口即红,
// 防「实现了未登记 / 登记了未实现」型分叉再次静默出现。
const BODY_REGISTERED = new Set([
  "--status-success", "--status-progress", "--status-warning", "--status-error", "--status-neutral",
  "--agent-mike", "--agent-emma", "--agent-bob", "--agent-alex", "--agent-qa",
]); // DESIGN 正文语义色组与 Components 智能体专属色的登记落点
{
  const mappedKeys = new Set(Object.values(MAPPING));
  for (const key of Object.keys(designColors)) {
    if (!mappedKeys.has(key)) fail(`DESIGN colors 键 ${key} 无 tokens.css 落点 (未进 MAPPING)`);
  }
  for (const name of Object.keys(cssVars)) {
    if (!(name in MAPPING) && !BODY_REGISTERED.has(name)) {
      fail(`tokens.css 变量 ${name} 未在 DESIGN 登记 (不在 MAPPING 也不在正文登记组)`);
    }
  }
}

// --- 检查 6: 消费面裸色值扫描 (全链路梳理 F-UI-16 / UI-01) ---
// tokens.css 是唯一许写色值字面量的文件; 其余 CSS 与 TSX 源码出现
// hex/rgba/rgb 字面量即红 — 新裸值在构建前置即被拦, 不靠审计轮次发现。
{
  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const stylesDir = path.join(webDir, "src/styles");
  for (const e of readdirSync(stylesDir)) {
    if (e.startsWith(".")) continue;
    if (!e.endsWith(".css") || e === "tokens.css") continue;
    const src = stripComments(readFileSync(path.join(stylesDir, e), "utf8"));
    for (const m of src.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g)) {
      fail(`${e} 含裸色值 ${m[0]} (消费面只许引 var(--token), 色值字面量只许在 tokens.css)`);
    }
  }
  for (const f of walk(path.join(webDir, "src"))) {
    if (!f.endsWith(".tsx")) continue;
    const src = stripComments(readFileSync(f, "utf8"));
    for (const m of src.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g)) {
      fail(`${path.relative(webDir, f)} 含裸色值 ${m[0]} (消费面只许引 var(--token), 色值字面量只许在 tokens.css)`);
    }
  }
}

if (failures.length > 0) {
  console.error(`check-tokens FAIL (${failures.length}):`);
  for (const f of failures) console.error(` - ${f}`);
  process.exit(1);
}
console.log(`check-tokens OK: ${Object.keys(MAPPING).length} 个映射色一致, 同值组 ${WHITELIST_GROUPS.length} 组白名单, 引用全有定义, 登记双向无差集, 消费面无裸色值`);
