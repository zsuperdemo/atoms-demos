import type { ScanFindingDTO } from "@atoms/shared";

/**
 * 发布前安全扫描 (P2, 对齐附录发布安全扫描门口径): 对生成应用文件做敏感模式
 * 扫描。纯函数, 无 IO — 调用方负责收集文件。规则为确定性模式集:
 * 密钥格式类 (私钥块 / sk- / AKIA / ghp_ / Bearer 字面量 / 连接串口令) 一律
 * 命中; 赋值类 (key/secret/password/token = "字面量") 对占位值豁免, 且只认
 * 引号字面量 — process.env 引用等代码引用不命中 (那是正确用法)。
 *
 * 审查 F4-4/F6-5/F6-6/F6-7 修正:
 * - 每条规则遍历全部匹配, 不止首个 (旧实现首个匹配若为占位, 后续真密钥
 *   被整文件豁免);
 * - 占位判定只对赋值的值部分做全值匹配 (旧实现对整个匹配串做子串判定,
 *   键名里带 test/example 字样即可豁免真密钥);
 * - 赋值面扩到带引号键名、反引号值、TS 类型标注形态, 并新增 Bearer
 *   字面量与连接串口令两类;
 * - snippet 一律脱敏 (密钥本体只留前 4 字 + ***), 不让扫描结果本身成为
 *   密钥落库/回前端的载体。
 */
interface Rule {
  id: string;
  pattern: RegExp;
  /** assignment: 捕获组 1 为赋值字面量值, 参与占位判定与脱敏定位 */
  kind: "literal" | "assignment";
}

/** 占位值全值形状: 值整体由占位词打头并以分隔符连接普通词组成, 如
 * your-api-key-here / example / test-key / changeme-123。真密钥的高熵
 * 随机串不满足该形状 (无分隔符的长随机段或不以占位词打头)。 */
const PLACEHOLDER_VALUE =
  /^(?:example|placeholder|changeme|sample|dummy|fake|xxx+|your|test[-_]?key)(?:[-_][a-z0-9]+)*$/i;

const isPlaceholderValue = (value: string): boolean => PLACEHOLDER_VALUE.test(value.trim());

/** 脱敏: 字面量命中只留前 4 字; 赋值命中保留键名与赋值符, 值只留前 4 字。 */
function redactSnippet(rule: Rule, m: RegExpExecArray): string {
  if (rule.kind === "assignment" && m[1] !== undefined) {
    const valueStart = m[0].indexOf(m[1]);
    const head = valueStart >= 0 ? m[0].slice(0, valueStart) : m[0].slice(0, 24);
    return `${head}${m[1].slice(0, 4)}***`;
  }
  return `${m[0].slice(0, 4)}***`;
}

const RULES: Rule[] = [
  { id: "private-key-block", kind: "literal", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { id: "sk-key-literal", kind: "literal", pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { id: "aws-access-key", kind: "literal", pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: "github-token", kind: "literal", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { id: "bearer-literal", kind: "literal", pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/g },
  {
    id: "connection-string-password", kind: "literal",
    pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:'"/]+:[^\s:'"/@]{3,}@[^\s'"]+/g,
  },
  {
    id: "secret-assignment", kind: "assignment",
    // 键名可带引号; 键与赋值符之间可有 TS 类型标注 (apiKey: string = "..");
    // 值可为单引号/双引号/反引号字面量。捕获组 1 = 值本体。
    pattern: /["']?(?:api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token|private[_-]?key|token)["']?\s*(?::\s*[\w<>\[\], ]+)?\s*[:=]\s*["'`]([^"'`\n]{8,})["'`]/gi,
  },
];

const MAX_FINDINGS_PER_RULE_FILE = 20;

export function scanAppFiles(files: { path: string; content: string }[]): ScanFindingDTO[] {
  const findings: ScanFindingDTO[] = [];
  for (const f of files) {
    for (const rule of RULES) {
      rule.pattern.lastIndex = 0;
      let m: RegExpExecArray | null;
      let count = 0;
      while ((m = rule.pattern.exec(f.content)) !== null && count < MAX_FINDINGS_PER_RULE_FILE) {
        count += 1;
        if (rule.kind === "assignment" && m[1] !== undefined && isPlaceholderValue(m[1])) continue;
        findings.push({ file: f.path, rule: rule.id, snippet: redactSnippet(rule, m) });
      }
    }
  }
  return findings;
}
