/**
 * 安全扫描器单元检查: 命中面 (真密钥形态) 与豁免面 (占位值/env 引用) 双向钉住,
 * 防止扫描器过松 (漏报) 或过严 (误杀正常代码) 两个方向的退化 (E12/C5)。
 * 发布门增强包 E-06/E-07 扩面: 分级与分类逐条钉住、自有凭据值匹配、
 * 编码变体复扫、令牌前缀、熵检出真假样本校准、数据访问规则、指纹稳定性。
 * 注: 夹具密钥串以拼接构造, 避免以明文字面量形态出现在源码中。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findingHash, scanAppFiles } from "../src/security/scan.js";

let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const SK = "sk-" + "3e623abc123def456ghi789jkl0";
const AKIA = "AK" + "IAIOSFODNN7EXAMPL1";
const dirty = scanAppFiles([
  { path: "web/config.js", content: `const FASTCODE_API_KEY = "${SK}";` },
  { path: "server.key", content: "-----BEGIN PRIV" + "ATE KEY-----\nMIIabc" },
  { path: "aws.txt", content: `key=${AKIA}` },
]);
check("sk- 字面量命中", dirty.some((f) => f.rule === "sk-key-literal"), JSON.stringify(dirty.map((d) => d.rule)));
check("私钥块命中", dirty.some((f) => f.rule === "private-key-block"));
check("AWS key 命中", dirty.some((f) => f.rule === "aws-access-key"));

// E-07 分级钉住: 真凭据形态 = critical/secret; 赋值字面量 = high/secret
{
  const sk = dirty.find((f) => f.rule === "sk-key-literal");
  check("sk- 定级 critical/secret", sk?.severity === "critical" && sk?.category === "secret", JSON.stringify(sk));
  const assigned = scanAppFiles([
    { path: "cfg.js", content: `const cfg = { api_key: "<REDACTED_SECRET>" };` },
  ]);
  const a = assigned.find((f) => f.rule === "secret-assignment");
  check("密钥赋值命中且定级 high", !!a && a.severity === "high" && a.category === "secret", JSON.stringify(assigned));
  check("每条发现带 64 位 hex 指纹", dirty.every((f) => /^[0-9a-f]{64}$/.test(f.hash)));
}

const clean = scanAppFiles([
  { path: "server.mjs", content: `const APP_TOKEN=<redacted> const k = process.env.FASTCODE_API_KEY;` },
  { path: "web/index.html", content: `<input name="password" type="password"> const api_key = "your-api-key-here";` },
  { path: "app.json", content: JSON.stringify({ appName: "待办事项应用" }) },
]);
check("env 引用与占位值不误报", clean.length === 0, JSON.stringify(clean));

// E-06 自有凭据值匹配: 值出现即 critical, snippet 不带值本体
{
  const own = "apptoken-" + "0123456789abcdef".repeat(2);
  const hits = scanAppFiles(
    [{ path: "web/page.js", content: `fetch("/x", { headers: { t: "${own}" } })` }],
    { ownSecrets: [{ label: "应用令牌", value: own }] },
  );
  const hit = hits.find((f) => f.rule === "own-secret-value");
  check("自有凭据值命中 own-secret-value/critical", !!hit && hit.severity === "critical", JSON.stringify(hits.map((h) => h.rule)));
  check("自有凭据 snippet 不含值本体", !!hit && !hit.snippet.includes(own.slice(0, 8)), hit?.snippet);
  const absent = scanAppFiles(
    [{ path: "web/page.js", content: `fetch("/x")` }],
    { ownSecrets: [{ label: "应用令牌", value: own }] },
  );
  check("自有凭据未出现不报", !absent.some((f) => f.rule === "own-secret-value"));
}

// E-06 编码变体复扫: base64 与 URI 编码藏匿的密钥解码后命中
{
  const b64 = Buffer.from(`key=${SK}`, "utf8").toString("base64");
  const hits = scanAppFiles([{ path: "a.js", content: `const blob = "${b64}";` }]);
  const hit = hits.find((f) => f.rule === "encoded-secret");
  check("base64 藏匿密钥命中 encoded-secret/critical", !!hit && hit.severity === "critical", JSON.stringify(hits.map((h) => h.rule)));
  const uri = encodeURIComponent(`token=${SK}`);
  const hits2 = scanAppFiles([{ path: "b.js", content: `const q = "${uri}";` }]);
  check("URI 编码藏匿密钥命中 encoded-secret", hits2.some((f) => f.rule === "encoded-secret"), JSON.stringify(hits2.map((h) => h.rule)));
  const plainB64 = Buffer.from("hello world, this is a normal sentence", "utf8").toString("base64");
  const hits3 = scanAppFiles([{ path: "c.js", content: `const blob = "${plainB64}";` }]);
  check("普通文本 base64 不误报", !hits3.some((f) => f.rule === "encoded-secret"), JSON.stringify(hits3.map((h) => h.rule)));
}

// E-06 令牌前缀: Slack/Google/Stripe live/JWT 形态定级 high
{
  const jwt = "eyJhbGciOiJIUzI1NiJ9" + "." + "eyJzdWIiOiIxMjM0NTY3ODkwIn0" + "." + "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJVadQssw5c";
  const hits = scanAppFiles([
    { path: "t1.js", content: `const a = "${"xoxb-" + "1234567890abcd"}";` },
    { path: "t2.js", content: `const b = "${"AIza" + "SyD1234567890abcdefgh1234"}";` },
    { path: "t3.js", content: `const c = "${"sk_" + "live_" + "abcdefgh12345678"}";` },
    { path: "t4.js", content: `const d = "${jwt}";` },
  ]);
  const prefs = hits.filter((f) => f.rule === "token-prefix-literal");
  check("令牌前缀四形态全命中", prefs.length >= 4, JSON.stringify(hits.map((h) => `${h.file}:${h.rule}`)));
  check("令牌前缀定级 high", prefs.every((f) => f.severity === "high"));
}

// E-06 熵检出校准: 真随机串命中, 良性形状 (哈希/URL/词组/重复串) 不报
{
  const token = "g7H2" + "kL9pQ4rS" + "8tU1vW3x" + "Y5zA6bC7" + "dE8f";
  const hits = scanAppFiles([{ path: "e.js", content: `const nonce = "${token}";` }]);
  const hit = hits.find((f) => f.rule === "high-entropy-string");
  check("高熵随机串命中 high-entropy-string/high", !!hit && hit.severity === "high", JSON.stringify(hits.map((h) => h.rule)));
  const benign = scanAppFiles([
    { path: "b1.js", content: `const h = "${"9f86d081884c7d659a2feaa0c55ad015" + "a3bf4f1b2b0b822cd15d6c15b0f00a08"}";` },
    { path: "b2.js", content: `const u = "https://example.com/some/very/long/path/segment";` },
    { path: "b3.js", content: `const w = "the-quick-brown-fox-jumps-over-lazy";` },
    { path: "b4.js", content: `const r = "${"a".repeat(36)}";` },
    { path: "b5.js", content: `const id = "550e8400-e29b-41d4-a716-446655440000";` },
  ]);
  check("良性形状不触发熵检出", !benign.some((f) => f.rule === "high-entropy-string"),
    JSON.stringify(benign.filter((f) => f.rule === "high-entropy-string")));
  const lowered = scanAppFiles(
    [{ path: "e.js", content: `const nonce = "${token}";` }],
    { entropyThreshold: 6.0 },
  );
  check("阈值 6.0 时同一串不命中 (阈值真被消费)", !lowered.some((f) => f.rule === "high-entropy-string"));
  // 含插值的 URL 模板串是代码不是字面量值: 表观熵为构造伪影不检出
  // (e2e-p2 实测: 平台模板 server.mjs 的 data 面 URL 模板必中此伪影)
  const tpl = scanAppFiles([
    { path: "tpl.mjs", content: "const u = `${PLATFORM}/internal/apps/${PROJECT_ID}/data${idPart}`;" },
  ]);
  check("含插值的模板串不触发熵检出", !tpl.some((f) => f.rule === "high-entropy-string"),
    JSON.stringify(tpl.map((h) => h.rule)));
}

// E-06 数据访问规则: 跨区 critical / 平台表与驱动 high / 无口令地址 medium
{
  const ctx = { projectId: "abcd1234" };
  const hits = scanAppFiles([
    { path: "db/schema.sql", content: "create table app_abcd1234.items (id bigint);" },
    { path: "srv.js", content: `const q = "select * from app_deadbeef.items";` },
    { path: "srv2.js", content: `const q2 = "select * from projects where id = 1";` },
    { path: "srv3.js", content: `import pg from "pg"; const pool = new Pool({});` },
    { path: "srv4.js", content: `const url = "postgres://db.internal:5432/appdb";` },
    { path: "srv5.js", content: `const url2 = "${"postgres://user:" + "p4ss" + "w0rd@db.internal/appdb"}";` },
  ], ctx);
  const cross = hits.find((f) => f.rule === "cross-schema-access");
  check("自家数据区不报, 跨区命中 critical/data-access",
    !!cross && cross.severity === "critical" && cross.category === "data-access",
    JSON.stringify(hits.map((h) => `${h.file}:${h.rule}`)));
  check("平台表直引命中 high", hits.some((f) => f.rule === "platform-table-access" && f.severity === "high"));
  check("直连驱动命中 high", hits.some((f) => f.rule === "direct-db-driver" && f.severity === "high"));
  check("无口令连接地址命中 medium", hits.some((f) => f.rule === "db-connection-string" && f.severity === "medium"));
  check("带口令连接串只记 critical 不重复记 medium",
    hits.some((f) => f.rule === "connection-string-password" && f.severity === "critical")
    && hits.filter((f) => f.rule === "db-connection-string").length === 1,
    JSON.stringify(hits.map((h) => `${h.file}:${h.rule}`)));
  const noCtx = scanAppFiles([{ path: "srv.js", content: `const q = "select * from app_deadbeef.items";` }]);
  check("无项目上下文时数据访问规则不启用", noCtx.length === 0, JSON.stringify(noCtx.map((h) => h.rule)));
}

// 指纹稳定性: 同输入同指纹, 值变指纹变 (baseline/销账对账前提)
{
  check("findingHash 确定性", findingHash("r", "f", "v") === findingHash("r", "f", "v"));
  check("findingHash 值敏感", findingHash("r", "f", "v1") !== findingHash("r", "f", "v2"));
  const once = scanAppFiles([{ path: "x.js", content: `const k = "${SK}"; const k2 = "${SK}";` }]);
  check("同文件同值重复出现只记一条", once.filter((f) => f.rule === "sk-key-literal").length === 1,
    JSON.stringify(once.map((h) => h.rule)));
}

// BE-P1-07 编码预算与 base64url + 令牌前缀 + 扩展平台表回归
{
  const noise = Array.from({ length: 80 }, (_, i) => `const veryLongNormalIdentifierName_${String(i).padStart(4, "0")} = ${i};`).join("\n");
  const uriSecret = `sk%2D${SK.slice(3)}`;
  const b64urlPayload = Buffer.from(`token=${"AIza" + "SyAbCdEfGhIjKlMnOpQrStUvWxYz123"}`, "utf8").toString("base64url");
  const tailB64 = Buffer.from(SK, "utf8").toString("base64");
  const hits = scanAppFiles([
    { path: "big.js", content: `${noise}\nconst u = "${uriSecret}";\nconst p = "${b64urlPayload}";\nconst t = "${tailB64}";` },
    { path: "sql.js", content: `const q = "select * from scan_finding_ledger join artifacts on true";` },
  ], { projectId: "abcd1234" });
  check("BE-P1-07 80+ 常规标识不饿死 URI 编码密钥",
    hits.some((f) => f.file === "big.js" && f.rule === "encoded-secret" && f.snippet.includes("URI")),
    JSON.stringify(hits.map((h) => `${h.rule}:${h.snippet}`)));
  check("BE-P1-07 80+ 常规标识不饿死文件尾部 Base64 密钥",
    hits.some((f) => f.file === "big.js" && f.rule === "encoded-secret" && f.severity === "critical" && f.snippet.includes("Base64")),
    JSON.stringify(hits.map((h) => `${h.rule}:${h.snippet}`)));
  check("BE-P1-07 Base64url 内的令牌前缀被检出",
    hits.some((f) => f.file === "big.js" && f.rule === "encoded-secret" && f.snippet.includes("token-prefix-literal")),
    JSON.stringify(hits.map((h) => `${h.rule}:${h.snippet}`)));
  check("BE-P1-07 扩展平台表 scan_finding_ledger/artifacts 命中",
    hits.filter((f) => f.file === "sql.js" && f.rule === "platform-table-access").length >= 2,
    JSON.stringify(hits.filter((f) => f.file === "sql.js")));
}

// E-09 (B9) 模板 SAST 门禁: template/app/server.mjs 自身不得含任何 critical/high 发现
{
  const tplPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../template/app/server.mjs");
  const tplContent = readFileSync(tplPath, "utf8");
  const tplHits = scanAppFiles([{ path: "server.mjs", content: tplContent }], { projectId: "abcd1234" });
  const severe = tplHits.filter((f) => f.severity === "critical" || f.severity === "high");
  check("E-09 (B9) template/app/server.mjs 通过 SAST 零 critical/high 发现", severe.length === 0,
    JSON.stringify(severe));
}

console.log(failures === 0 ? "\nSCAN UNIT ALL GREEN" : `\nSCAN UNIT FAILURES: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
