import { createHash } from "node:crypto";
import type { ScanCategory, ScanFindingDTO, ScanSeverity } from "@atoms/shared";

/**
 * 发布前安全扫描 (P2 + 发布门增强包 E-06/E-07): 对生成应用文件做敏感模式
 * 与数据访问规则扫描。纯函数, 无 IO — 调用方负责收集文件与注入上下文。
 *
 * 分级口径 (E-07, 逐条钉在 RULES 与各 pass 的元数据上):
 * - critical: 真凭据形态 (私钥块/已知格式真密钥/连接串口令/平台自有凭据
 *   值/跨项目数据区引用) — 只有这一级阻断发布;
 * - high: 高可信的凭据线索 (密钥赋值字面量/常见令牌前缀/编码藏匿/高熵
 *   随机串) 与绕过数据面的直连驱动引用 — 提示后可直接发布;
 * - medium: 数据库连接地址 (无口令) 等弱线索;
 * - low: 预留 (当前规则集无 low 项, 分级轴完整保留)。
 * category: secret (凭据类) / data-access (数据访问越界) /
 * scan-coverage (取证缺口, 由 publish.service 产生, 不在本文件)。
 *
 * 每条发现带 hash 内容指纹 (sha256(rule|file|sha256(原始命中值))):
 * baseline 与待复扫销账按指纹对账 (E-08), 指纹不含凭据明文。
 * snippet 一律脱敏 (凭据本体只留前 4 字 + ***), 不让扫描结果本身成为
 * 凭据落库/回前端的载体。
 *
 * 审查 F4-4/F6-5/F6-6/F6-7 修正 (沿袭):
 * - 每条规则遍历全部匹配, 不止首个;
 * - 占位判定只对赋值的值部分做全值匹配;
 * - 赋值面扩到带引号键名、反引号值、TS 类型标注形态。
 */

export interface ScanContext {
  /** 被扫描应用所属项目 id (8 位 hex): 数据访问规则与自有凭据匹配的基准 */
  projectId?: string;
  /** 平台自有凭据明文 (应用令牌/项目数据库口令): 只在内存中比对,
   * 命中只记标签不记值 */
  ownSecrets?: { label: string; value: string }[];
  /** 高熵串阈值 (bit/字符), 来自 Settings.scan; 缺省 DEFAULT_ENTROPY_THRESHOLD */
  entropyThreshold?: number;
}

export const DEFAULT_ENTROPY_THRESHOLD = 4.5;

const sha256Hex = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");

/** 发现指纹: 同一 (规则, 文件, 命中值) 恒得同一指纹, 值变则指纹变。 */
export function findingHash(rule: string, file: string, rawValue: string): string {
  return sha256Hex(`${rule}\n${file}\n${sha256Hex(rawValue)}`);
}

interface Sink {
  findings: ScanFindingDTO[];
  seen: Set<string>;
  /** 本文件内已由凭据类规则命中的原始值: 熵检出面对同一值不重复报 */
  reportedValues: Set<string>;
}

function pushFinding(
  sink: Sink, file: string,
  meta: { rule: string; severity: ScanSeverity; category: ScanCategory },
  snippet: string, rawValue: string,
): void {
  const hash = findingHash(meta.rule, file, rawValue);
  if (sink.seen.has(hash)) return;
  sink.seen.add(hash);
  sink.reportedValues.add(rawValue);
  sink.findings.push({ file, rule: meta.rule, snippet, severity: meta.severity, category: meta.category, hash });
}

/** 占位值全值形状: 值整体由占位词打头并以分隔符连接普通词组成, 如
 * your-api-key-here / example / test-key / changeme-123。真密钥的高熵
 * 随机串不满足该形状 (无分隔符的长随机段或不以占位词打头)。 */
const PLACEHOLDER_VALUE =
  /^(?:example|placeholder|changeme|sample|dummy|fake|xxx+|your|test[-_]?key)(?:[-_][a-z0-9]+)*$/i;

const isPlaceholderValue = (value: string): boolean => PLACEHOLDER_VALUE.test(value.trim());

interface Rule {
  id: string;
  pattern: RegExp;
  /** assignment: 捕获组 1 为赋值字面量值, 参与占位判定与脱敏定位 */
  kind: "literal" | "assignment";
  severity: ScanSeverity;
  category: ScanCategory;
}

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
  { id: "private-key-block", kind: "literal", severity: "critical", category: "secret", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { id: "sk-key-literal", kind: "literal", severity: "critical", category: "secret", pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { id: "aws-access-key", kind: "literal", severity: "critical", category: "secret", pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: "github-token", kind: "literal", severity: "critical", category: "secret", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { id: "bearer-literal", kind: "literal", severity: "critical", category: "secret", pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/g },
  {
    id: "connection-string-password", kind: "literal", severity: "critical", category: "secret",
    pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:'"/]+:[^\s:'"/@]{3,}@[^\s'"]+/g,
  },
  {
    id: "secret-assignment", kind: "assignment", severity: "high", category: "secret",
    // 键名可带引号; 键与赋值符之间可有 TS 类型标注 (apiKey: string = "..");
    // 值可为单引号/双引号/反引号字面量。捕获组 1 = 值本体。
    pattern: /["']?(?:api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token|private[_-]?key|token)["']?\s*(?::\s*[\w<>\[\], ]+)?\s*[:=]\s*["'`]([^"'`\n]{8,})["'`]/gi,
  },
];

/** 常见令牌前缀 (E-06 补面): 形状本身即高可信凭据线索, 定级 high —
 * 前缀公开可枚举, 命中只说明形态像, 与真值匹配 (critical) 分开。 */
const TOKEN_PREFIX_PATTERNS: RegExp[] = [
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\b[sr]k_live_[A-Za-z0-9]{16,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
];

const MAX_FINDINGS_PER_RULE_FILE = 20;
const MAX_B64_CANDIDATES_PER_FILE = 500;
const MAX_URI_CANDIDATES_PER_FILE = 100;

/** 字面量凭据规则与令牌前缀在任意文本上的命中 (编码复扫共用同一判据, 不另立口径)。 */
function literalSecretHits(text: string): { rule: string; severity: ScanSeverity }[] {
  const hits: { rule: string; severity: ScanSeverity }[] = [];
  for (const rule of RULES) {
    if (rule.kind !== "literal") continue;
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(text)) hits.push({ rule: rule.id, severity: rule.severity });
  }
  for (const pattern of TOKEN_PREFIX_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) hits.push({ rule: "token-prefix-literal", severity: "high" });
  }
  return hits;
}

function shannonEntropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function charClasses(s: string): number {
  let n = 0;
  if (/[a-z]/.test(s)) n += 1;
  if (/[A-Z]/.test(s)) n += 1;
  if (/[0-9]/.test(s)) n += 1;
  if (/[^A-Za-z0-9]/.test(s)) n += 1;
  return n;
}

/** 熵检出面的良性形状豁免: URL/十六进制哈希/UUID/文件路径 — 均为有
 * 固定构造的非凭据串, 豁免按形状全值判定, 不按子串。 */
function isBenignShape(token: string): boolean {
  if (/^https?:\/\//i.test(token)) return true;
  if (/^[0-9a-fA-F]{32,}$/.test(token)) return true;
  if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(token)) return true;
  if (/^[\w.-]+(?:\/[\w.-]+)+$/.test(token)) return true;
  return false;
}

interface AppFile { path: string; content: string }

function scanOwnSecrets(sink: Sink, f: AppFile, ctx: ScanContext): void {
  for (const secret of ctx.ownSecrets ?? []) {
    if (secret.value.length < 8) continue;
    let at = f.content.indexOf(secret.value);
    let count = 0;
    while (at >= 0 && count < MAX_FINDINGS_PER_RULE_FILE) {
      count += 1;
      // snippet 只记标签, 不带值的任何片段 (自有凭据连前 4 字都不外露)
      pushFinding(sink, f.path,
        { rule: "own-secret-value", severity: "critical", category: "secret" },
        `${secret.label}的值出现在文件内容里`, secret.value);
      at = f.content.indexOf(secret.value, at + 1);
    }
  }
}

function collectEncodedCandidates(content: string): Map<string, "base64" | "uri"> {
  const candidates = new Map<string, "base64" | "uri">();
  const b64 = /[A-Za-z0-9+/_-]{24,}={0,2}/g;
  let m: RegExpExecArray | null;
  let b64Count = 0;
  while ((m = b64.exec(content)) !== null && b64Count < MAX_B64_CANDIDATES_PER_FILE) {
    if (!candidates.has(m[0])) {
      candidates.set(m[0], "base64");
      b64Count += 1;
    }
  }
  const uri = /[A-Za-z0-9._~%+-]{12,}/g;
  let uriCount = 0;
  while ((m = uri.exec(content)) !== null && uriCount < MAX_URI_CANDIDATES_PER_FILE) {
    if (/%[0-9A-Fa-f]{2}/.test(m[0]) && !candidates.has(m[0])) {
      candidates.set(m[0], "uri");
      uriCount += 1;
    }
  }
  return candidates;
}

function decodeEncodedCandidate(token: string, encoding: "base64" | "uri"): string | null {
  try {
    const decoded = encoding === "base64"
      ? Buffer.from(token, /[-_]/.test(token) ? "base64url" : "base64").toString("utf8")
      : decodeURIComponent(token);
    if (!decoded || decoded === token || decoded.includes("\uFFFD")) return null;
    return decoded;
  } catch {
    return null;
  }
}

function scanEncoded(sink: Sink, f: AppFile, ctx: ScanContext): void {
  const candidates = collectEncodedCandidates(f.content);
  for (const [token, encoding] of candidates) {
    const decoded = decodeEncodedCandidate(token, encoding);
    if (!decoded) continue;
    if (decoded.includes("�")) continue; // 非文本字节, 不作凭据判读
    const ownHit = (ctx.ownSecrets ?? []).some((s) => s.value.length >= 8 && decoded.includes(s.value));
    const hits = literalSecretHits(decoded);
    if (!ownHit && hits.length === 0) continue;
    const inner = ownHit ? "own-secret-value" : hits[0]!.rule;
    const severity: ScanSeverity = ownHit || hits.some((h) => h.severity === "critical") ? "critical" : "high";
    pushFinding(sink, f.path,
      { rule: "encoded-secret", severity, category: "secret" },
      `${encoding === "base64" ? "Base64" : "URI"} 编码内容里命中 ${inner}`, token);
  }
}

function scanEntropy(sink: Sink, f: AppFile, threshold: number): void {
  const literal = /["'`]([^"'`\s]{20,})["'`]/g;
  let m: RegExpExecArray | null;
  let count = 0;
  while ((m = literal.exec(f.content)) !== null && count < MAX_FINDINGS_PER_RULE_FILE) {
    const token = m[1]!;
    if (sink.reportedValues.has(token)) continue;
    // 含 ${} 插值的模板串是代码而非字面量值 (如 URL 路径模板
    // `${PLATFORM}/internal/apps/${PROJECT_ID}/data...`): 插值段与
    // 路径段拼出的表观熵是构造伪影, e2e-p2 实测每个生成应用必中。
    // 无插值的模板字面量仍照常检出。
    if (token.includes("${")) continue;
    if (isPlaceholderValue(token) || isBenignShape(token)) continue;
    if (charClasses(token) < 2) continue;
    const entropy = shannonEntropy(token);
    if (entropy < threshold) continue;
    count += 1;
    pushFinding(sink, f.path,
      { rule: "high-entropy-string", severity: "high", category: "secret" },
      `高熵随机串 (实测熵 ${entropy.toFixed(1)}, 阈值 ${threshold})`, token);
  }
}

function scanDataAccess(sink: Sink, f: AppFile, ctx: ScanContext): void {
  const projectId = ctx.projectId;
  if (!projectId) return;
  // 跨项目数据区: app_<其他项目 id> 的 schema 引用 (自家 app_<本项目> 合法)
  const schemaRef = /\bapp_([0-9a-f]{8})\b/g;
  let m: RegExpExecArray | null;
  let count = 0;
  while ((m = schemaRef.exec(f.content)) !== null && count < MAX_FINDINGS_PER_RULE_FILE) {
    if (m[1] === projectId) continue;
    count += 1;
    pushFinding(sink, f.path,
      { rule: "cross-schema-access", severity: "critical", category: "data-access" },
      `引用了其他应用的数据区 ${m[0]}`, m[0]);
  }
  // 平台内部表直引: 生成应用的数据只许经平台数据 API, SQL 里直引平台
  // 表名即绕过数据面 (自家实体表在 app_ 数据区内且以 schema 限定, 不命中)
  const platformTable =
    /\b(?:from|join|insert\s+into|update|delete\s+from)\s+(?:public\.)?["`]?(projects|sessions|users|runs|run_steps|versions|deployments|security_scans|events|files|approvals|messages|artifacts|sandboxes|scan_finding_ledger|schema_migrations|audit_log|share_links|db_snapshots|templates)["`]?\b/gi;
  count = 0;
  while ((m = platformTable.exec(f.content)) !== null && count < MAX_FINDINGS_PER_RULE_FILE) {
    count += 1;
    pushFinding(sink, f.path,
      { rule: "platform-table-access", severity: "high", category: "data-access" },
      m[0].slice(0, 40), m[0]);
  }
  // 直连驱动引用: 引入数据库驱动/连接构造即绕过平台数据 API 的形态
  const driver =
    /\bfrom\s+["'](?:pg|mysql2?|mongodb|@prisma\/client|knex|sequelize|typeorm)["']|\brequire\(\s*["'](?:pg|mysql2?|mongodb)["']\s*\)|\bnew\s+(?:Pool|Client)\s*\(|\bcreateConnection\s*\(|\bMongoClient\b/g;
  count = 0;
  while ((m = driver.exec(f.content)) !== null && count < MAX_FINDINGS_PER_RULE_FILE) {
    count += 1;
    pushFinding(sink, f.path,
      { rule: "direct-db-driver", severity: "high", category: "data-access" },
      m[0].slice(0, 40), m[0]);
  }
  // 无口令连接地址: 带口令形态已由 connection-string-password (critical)
  // 覆盖, 此处只记未被其命中的同跨度地址 (弱线索, medium)
  const withPassword = /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:'"/]+:[^\s:'"/@]{3,}@[^\s'"]+/g;
  const covered: [number, number][] = [];
  while ((m = withPassword.exec(f.content)) !== null) covered.push([m.index, m.index + m[0].length]);
  const bare = /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s'"]+/g;
  count = 0;
  while ((m = bare.exec(f.content)) !== null && count < MAX_FINDINGS_PER_RULE_FILE) {
    const start = m.index;
    if (covered.some(([a, b]) => start >= a && start < b)) continue;
    count += 1;
    const scheme = m[0].slice(0, m[0].indexOf("://") + 3);
    pushFinding(sink, f.path,
      { rule: "db-connection-string", severity: "medium", category: "data-access" },
      `${scheme}***`, m[0]);
  }
}

export function scanAppFiles(files: AppFile[], ctx: ScanContext = {}): ScanFindingDTO[] {
  const sink: Sink = { findings: [], seen: new Set(), reportedValues: new Set() };
  const threshold = ctx.entropyThreshold ?? DEFAULT_ENTROPY_THRESHOLD;
  for (const f of files) {
    sink.reportedValues = new Set();
    for (const rule of RULES) {
      rule.pattern.lastIndex = 0;
      let m: RegExpExecArray | null;
      let count = 0;
      while ((m = rule.pattern.exec(f.content)) !== null && count < MAX_FINDINGS_PER_RULE_FILE) {
        count += 1;
        if (rule.kind === "assignment" && m[1] !== undefined && isPlaceholderValue(m[1])) continue;
        const rawValue = rule.kind === "assignment" && m[1] !== undefined ? m[1] : m[0];
        pushFinding(sink, f.path,
          { rule: rule.id, severity: rule.severity, category: rule.category },
          redactSnippet(rule, m), rawValue);
      }
    }
    for (const pattern of TOKEN_PREFIX_PATTERNS) {
      pattern.lastIndex = 0;
      let m: RegExpExecArray | null;
      let count = 0;
      while ((m = pattern.exec(f.content)) !== null && count < MAX_FINDINGS_PER_RULE_FILE) {
        count += 1;
        pushFinding(sink, f.path,
          { rule: "token-prefix-literal", severity: "high", category: "secret" },
          `${m[0].slice(0, 4)}***`, m[0]);
      }
    }
    scanOwnSecrets(sink, f, ctx);
    scanEncoded(sink, f, ctx);
    scanEntropy(sink, f, threshold);
    scanDataAccess(sink, f, ctx);
  }
  return sink.findings;
}
