import type { AgentRole, LeadAgent } from "./agents.js";

// 生命周期与领域状态词汇 (v4 定案 4.3): 全系统各只有一套。

/** 统一生命周期相位; 各领域状态必须可投影到此。
 * (G-09: stopping 从未产生 — stop 为阶段边界协作取消无独立驻留期, 已摘除。) */
export type LifecyclePhase = "starting" | "running" | "stopped" | "failed";

/** runs.status 全集 (与平台库 CHECK 约束同源, 改一处须同步迁移)。 */
export const RUN_STATUSES = [
  "queued", "routing", "planning_prd", "awaiting_prd", "planning_spec",
  "awaiting_spec", "building", "awaiting_destructive", "verifying",
  "repairing", "delivering", "answering",
  "succeeded", "succeeded_with_issues", "failed", "cancelled",
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUN_TERMINAL_STATUSES: readonly RunStatus[] = [
  "succeeded", "succeeded_with_issues", "failed", "cancelled",
];

export type UserRole = "user" | "guest" | "admin";

export interface UserDTO {
  id: string;
  email: string | null;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface ProjectSummaryDTO {
  id: string;
  name: string;
  status: "draft" | "building" | "ready" | "error";
  currentVersionNo: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeDTO {
  user: UserDTO;
  csrfToken: string;
  quota: { dailyBudgetCny: number; usedCny: number; activeRuns: number };
  /**
   * 平台当前的运行形态。demoMode = 生成走内置示例生成器 (不调用真实大模型):
   * 界面据此如实标明, 免得使用者把固定套路的产出当成模型按描述写出来的。
   * engineLabel = 界面展示的引擎/模型标签 (UI-09 / N08 / E-04)。
   */
  platform: { demoMode: boolean; engineLabel?: string };
}

/** 破坏性变更清单项 (G-04): 迭代增量相对基线删除字段或改变字段类型。 */
export interface DestructiveChangeDTO {
  kind: "field_removed" | "field_type_changed";
  name: string;
  label: string;
  fromType?: string;
  toType?: string;
}

export interface RunDTO {
  id: string;
  projectId: string;
  /** run 类型 (G-10: 与 DB CHECK 同源收窄 — repairing 是 run 内状态, 澄清复用普通 run) */
  kind: "create" | "iterate";
  status: RunStatus;
  /** 本轮主导智能体 (N11): @ 指定值, 缺省 "mike"; 真源在 runs.state, 此处为投影 */
  leadAgent: LeadAgent;
  /** 破坏性变更待确认清单 (G-04): 真源在 runs.state.pendingDestructive, 此处为投影; 无待确认时为 null */
  destructiveChanges: DestructiveChangeDTO[] | null;
  requirement: string | null;
  slotReleased: boolean;
  /** 本次 run 已完成或执行的步骤数 (B20 完成态摘要投影) */
  stepCount?: number;
  error: unknown;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

export interface ArtifactDTO {
  id: string;
  runId: string;
  kind: "prd" | "spec" | "qa_report";
  version: number;
  content: unknown;
  createdAt: string;
}

export interface ApprovalDTO {
  id: string;
  runId: string;
  kind: "prd" | "spec" | "destructive_migration";
  artifactId: string | null;
  decision: "approve" | "reject" | null;
  feedback: string | null;
  auto: boolean;
  deadlineAt: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface MessageDTO {
  id: string;
  projectId: string;
  runId: string | null;
  role: "user" | "agent" | "system";
  agent: AgentRole | null;
  content: string;
  createdAt: string;
}

export interface PreviewDTO {
  status: string;
  /** 平台反代路径 (/p/<访问键>/, 与平台同源); 项目尚无版本时为 null。
   * 沙箱的本机端口是平台内部事实, 不出边界。 */
  url: string | null;
}

export interface VersionDTO {
  no: number;
  summary: string;
  branch: string | null;
  /** QA 三态结论 (对齐附录 N03): { status, unknownCount, detail } */
  testResult: unknown;
  previewUrl: string | null;
  commitSha: string;
  runId: string | null;
  /** 对话锚点 (N12): 该版本生成时的 run 与对话消息位置, 回滚后从此锚点继续迭代 */
  anchorMessageId: string | null;
  createdAt: string;
}

export interface VersionFileDTO {
  path: string;
  content: string;
  sizeBytes: number;
}

export interface VersionFilesResponseDTO {
  versionNo: number;
  commitSha: string;
  files: VersionFileDTO[];
}

/** 发布面 (P2): 当前 live 部署; 无 live 时为 null。 */
export interface PublishDTO {
  versionNo: number;
  url: string | null;
  publishedAt: string;
}

/** 发布前差异字段项 (B24 / E-14)。 */
export interface PublishDiffFieldDTO {
  name: string;
  label: string;
  type: string;
}

/** 发布前差异字段类型变更项 (B24 / E-14)。 */
export interface PublishDiffChangedFieldDTO {
  name: string;
  label: string;
  fromType: string;
  toType: string;
}

/** 发布前与当前 live 版本的差异对比 (B24 / E-14)。 */
export interface PublishDiffDTO {
  fromVersionNo: number;
  toVersionNo: number;
  versionsAhead: number;
  fromSummary: string;
  toSummary: string;
  fromCheck: VersionDTO["testResult"];
  toCheck: VersionDTO["testResult"];
  addedFields: PublishDiffFieldDTO[];
  removedFields: PublishDiffFieldDTO[];
  changedFields: PublishDiffChangedFieldDTO[];
  appNameChanged: boolean;
  primaryColorChanged: boolean;
  pageChanged: boolean;
}

/** 安全扫描发现项 (契约镜像, entropy EG-03): 产生逻辑在 server 的
 * security/scan, 形状以本定义为唯一真源, 两端共同消费。
 * 发布门增强包 (E-06/E-07): severity 分级 (仅 critical 阻断发布) +
 * category 分类 + hash 内容指纹 (baseline 与待复扫销账按指纹对账,
 * 指纹为 sha256 摘要, 不含凭据明文)。 */
export type ScanSeverity = "critical" | "high" | "medium" | "low";
export type ScanCategory = "secret" | "data-access" | "scan-coverage";

export interface ScanFindingDTO {
  file: string;
  rule: string;
  snippet: string;
  severity: ScanSeverity;
  category: ScanCategory;
  hash: string;
}

/** Publish Anyway 放行理由枚举 (E-08): 必选其一, 自由文本仅作补充说明。
 * fix-later = 先发布, 问题记入待复扫清单; false-positive = 确认误报,
 * 该条进项目 baseline 不再重复报; urgent = 急需发布, 仅本次放行。 */
export type PublishAnywayReason = "fix-later" | "false-positive" | "urgent";

/** 发布动作结果 (entropy EG-03 收敛): 服务端返回与前端解析共用本定义,
 * 禁止任一端再本地定义同形类型。 */
export interface PublishResultDTO {
  status: "live" | "blocked";
  versionNo: number;
  url: string | null;
  scanId: string;
  findings: ScanFindingDTO[];
  /** clean | blocked | publish_anyway | resolved | warnings (留痕口径见 migration 0004/0008) */
  decision: string;
  /** 本次扫描后仍未处理的待复扫清单 (E-08: fix-later 放行留 open 的项,
   * 复扫已清除的自动销账, 不在此列) */
  openFindings: ScanFindingDTO[];
  /** 已发布版本被本次扫描命中 critical 的待处理提示 (E-08 发布后复扫);
   * 不自动下线, 无则 null */
  liveAlert: { versionNo: number; criticalCount: number } | null;
  /** decision = publish_anyway 时的放行理由留痕; 其余为 null */
  anywayReason: PublishAnywayReason | null;
}

export interface FileDTO {
  id: string;
  projectId: string;
  name: string;
  ext: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
}

export interface ProjectDetailDTO {
  project: ProjectSummaryDTO;
  preview: PreviewDTO;
  activeRun: RunDTO | null;
  /** 最近一次 run 的 id (含已终结): 详情页重进时回落定位计划/审批面
   * (审查 F5-6: 无活跃 run 时前端无从恢复上次 run 的计划卡与待决审批)。 */
  lastRunId: string | null;
  latestVersionNo: number | null;
  latestVersion: VersionDTO | null;
  /** 全部版本 (按 no 升序, 版本卡列表与回滚入口消费) */
  versions: VersionDTO[];
  /** 当前发布面; 未发布为 null */
  publish: PublishDTO | null;
  /** 待复扫清单 (E-08): 发布前先呈; 复扫清除后自动销账 */
  openFindings: ScanFindingDTO[];
  /** 已发布版本最近一次被拦扫描命中 critical 的待处理提示; 无则 null */
  scanAlert: { versionNo: number; criticalCount: number } | null;
  /** 待发布版本相对当前 live 版本的差异对比 (B24 / E-14); 无差异或未发布时可省略或为 null */
  publishDiff?: PublishDiffDTO | null;
}
