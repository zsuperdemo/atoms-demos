/**
 * 发布前安全扫描 (P2, 对齐附录发布安全扫描门口径): 对生成应用文件做敏感模式
 * 扫描。纯函数, 无 IO — 调用方负责收集文件。规则为确定性模式集:
 * 密钥格式类 (私钥块 / sk- / AKIA / ghp_) 一律命中; 赋值类 (key/secret/password
 * = "字面量") 对占位值 (example/your-/xxx/test/placeholder 等) 豁免, 且只认
 * 引号字面量 — process.env 引用等代码引用不命中 (那是正确用法)。
 */
export interface ScanFinding {
  file: string;
  rule: string;
  snippet: string;
}

interface Rule {
  id: string;
  pattern: RegExp;
  /** 赋值类规则的占位豁免判定 */
  placeholderExempt?: boolean;
}

const PLACEHOLDER = /example|your[-_]|xxx|placeholder|changeme|sample|test[-_]?key|dummy|fake/i;

const RULES: Rule[] = [
  { id: "private-key-block", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { id: "sk-key-literal", pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/ },
  { id: "aws-access-key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: "github-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  {
    id: "secret-assignment",
    pattern: /(?:api[_-]?key|secret|password|passwd|access[_-]?token)\s*[:=]\s*["'][^"'\n]{8,}["']/i,
    placeholderExempt: true,
  },
];

export function scanAppFiles(files: { path: string; content: string }[]): ScanFinding[] {
  const findings: ScanFinding[] = [];
  for (const f of files) {
    for (const rule of RULES) {
      const m = rule.pattern.exec(f.content);
      if (!m) continue;
      if (rule.placeholderExempt && PLACEHOLDER.test(m[0])) continue;
      findings.push({ file: f.path, rule: rule.id, snippet: m[0].slice(0, 80) });
    }
  }
  return findings;
}
