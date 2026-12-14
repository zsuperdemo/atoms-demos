/**
 * 安全扫描器单元检查: 命中面 (真密钥形态) 与豁免面 (占位值/env 引用) 双向钉住,
 * 防止扫描器过松 (漏报) 或过严 (误杀正常代码) 两个方向的退化 (E12/C5)。
 * 注: 夹具密钥串以拼接构造, 避免以明文字面量形态出现在源码中。
 */
import { scanAppFiles } from "../src/security/scan.js";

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

const clean = scanAppFiles([
  { path: "server.mjs", content: `const APP_TOKEN=<redacted> const k = process.env.FASTCODE_API_KEY;` },
  { path: "web/index.html", content: `<input name="password" type="password"> const api_key = "your-api-key-here";` },
  { path: "app.json", content: JSON.stringify({ appName: "待办事项应用" }) },
]);
check("env 引用与占位值不误报", clean.length === 0, JSON.stringify(clean));

console.log(failures === 0 ? "\nSCAN UNIT ALL GREEN" : `\nSCAN UNIT FAILURES: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
