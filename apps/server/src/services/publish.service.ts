import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { AppError, type PublishAnywayReason, type PublishResultDTO, type ScanFindingDTO } from "@atoms/shared";
import type { Settings } from "../config/settings.js";
import type { AppDataRepo } from "../db/repositories/appdata.repo.js";
import type { EventsRepo } from "../db/repositories/events.repo.js";
import type { EventBusPort } from "../events/bus.js";
import type { SandboxDriverPort } from "../sandbox/sandbox.service.js";
import { previewPathFor } from "../lib/preview-url.js";
import { findingHash, scanAppFiles } from "../security/scan.js";

export interface PublishDeps {
  appData: AppDataRepo;
  events: EventsRepo;
  bus: EventBusPort;
  sandbox: SandboxDriverPort;
  settings: Settings;
  /** 平台自有凭据明文供给 (E-06): 组合根以项目 id 派生应用令牌并解密
   * 项目数据库口令后注入; 扫描只在内存中比对, 不落库不进日志。 */
  ownSecrets: (projectId: string) => Promise<{ label: string; value: string }[]>;
}

const SKIP_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".ico", ".pdf", ".zip", ".woff", ".woff2"]);
const SKIP_DIRS = new Set([".git", "node_modules"]);
const isOsMetadataFile = (name: string): boolean => name.startsWith("._") || name === ".DS_Store";
const MAX_FILE_BYTES = 512 * 1024;
const MAX_FILES = 200;

async function collectSingleFile(
  appDir: string,
  full: string,
  fileName: string,
  out: { path: string; content: string }[],
  incomplete: string[],
): Promise<boolean> {
  if (SKIP_EXTS.has(path.extname(fileName).toLowerCase())) return true;
  if (out.length >= MAX_FILES) {
    incomplete.push(`文件数超过扫描上限 ${MAX_FILES}, 其余文件未扫描`);
    return false;
  }
  const rel = path.relative(appDir, full);
  const st = await stat(full).catch(() => null);
  if (!st) { incomplete.push(`文件不可读: ${rel}`); return true; }
  if (st.size > MAX_FILE_BYTES) { incomplete.push(`文件超过扫描上限未扫描: ${rel}`); return true; }
  const content = await readFile(full, "utf8").catch(() => null);
  if (content === null) { incomplete.push(`文件读取失败: ${rel}`); return true; }
  out.push({ path: rel, content });
  return true;
}

async function walkAppDir(
  appDir: string,
  dir: string,
  out: { path: string; content: string }[],
  incomplete: string[],
): Promise<void> {
  if (out.length >= MAX_FILES) return;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    incomplete.push(`目录不可读: ${path.relative(appDir, dir) || "."}`);
    return;
  }
  for (const e of entries) {
    if (isOsMetadataFile(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) await walkAppDir(appDir, full, out, incomplete);
    } else if (e.isFile()) {
      const keepGoing = await collectSingleFile(appDir, full, e.name, out, incomplete);
      if (!keepGoing) return;
    } else {
      const kind = e.isSymbolicLink() ? "符号链接" : "特殊文件类型";
      incomplete.push(`${kind}未扫描: ${path.relative(appDir, full)}`);
    }
  }
}

/**
 * 收集生成应用文本文件 (相对 app 目录路径), 供安全扫描取证。
 * 审查 F4-3: 取证不完整必须显式上报 (fail-closed)。
 */
async function collectAppFiles(
  appDir: string,
): Promise<{ files: { path: string; content: string }[]; incomplete: string[] }> {
  const out: { path: string; content: string }[] = [];
  const incomplete: string[] = [];
  await walkAppDir(appDir, appDir, out, incomplete);
  return { files: out, incomplete };
}

interface PublishOptions {
  versionNo?: number;
  confirmAnyway?: boolean;
  anywayReason?: PublishAnywayReason;
  anywayNote?: string;
}

interface PreparedScan {
  findings: ScanFindingDTO[];
  critical: ScanFindingDTO[];
  incomplete: string[];
  liveAlert: { versionNo: number; criticalCount: number } | null;
}

/**
 * 基础发布 + 安全扫描门 (P2 + 发布门增强包 E-06/E-07/E-08)。
 */
export class PublishService {
  constructor(private readonly deps: PublishDeps) {}

  private async emit(projectId: string, type: "publish.scanned" | "publish.live", data: unknown): Promise<void> {
    const env = await this.deps.events.append({ projectId, runId: null, type, agent: null, data });
    this.deps.bus.publish(env);
  }

  private async listOpenFindings(projectId: string): Promise<ScanFindingDTO[]> {
    return (await this.deps.appData.listFindingLedger(projectId))
      .filter((l) => l.state === "open")
      .map(({ file, rule, snippet, severity, category, hash }) =>
        ({ file, rule, snippet, severity, category, hash }));
  }

  private async runAndReconcileScan(projectId: string, versionNo: number): Promise<PreparedScan> {
    const appDir = path.join(this.deps.sandbox.workdirFor(projectId), "app");
    const { files, incomplete } = await collectAppFiles(appDir);
    const rawFindings = scanAppFiles(files, {
      projectId,
      ownSecrets: await this.deps.ownSecrets(projectId),
      entropyThreshold: this.deps.settings.scan.entropyThreshold,
    });
    for (const gap of incomplete) {
      rawFindings.push({
        file: "(scan)", rule: "scan-incomplete", snippet: gap,
        severity: "critical", category: "scan-coverage",
        hash: findingHash("scan-incomplete", "(scan)", gap),
      });
    }
    const ledger = await this.deps.appData.listFindingLedger(projectId);
    const baselined = new Set(ledger.filter((l) => l.state === "baselined").map((l) => l.hash));
    const rawHashes = new Set(rawFindings.map((f) => f.hash));
    const staleOpen = ledger
      .filter((l) => l.state === "open" && !rawHashes.has(l.hash))
      .map((l) => l.hash);
    if (incomplete.length === 0 && staleOpen.length > 0) {
      await this.deps.appData.deleteFindingLedger(projectId, staleOpen);
    }
    const findings = rawFindings.filter((f) => !baselined.has(f.hash));
    const critical = findings.filter((f) => f.severity === "critical");
    const live = await this.deps.appData.latestLiveDeployment(projectId);
    const liveAlert = live && live.versionNo === versionNo && critical.length > 0
      ? { versionNo, criticalCount: critical.length }
      : null;
    return { findings, critical, incomplete, liveAlert };
  }

  private async resolvePublishDecision(
    projectId: string,
    versionNo: number,
    scan: PreparedScan,
    opts: PublishOptions,
  ): Promise<{ decision: "clean" | "publish_anyway" | "resolved" | "warnings"; anywayReason: PublishAnywayReason | null }> {
    if (scan.critical.length > 0) {
      if (!opts.anywayReason) throw new AppError("VALIDATION_FAILED", "仍然发布需要先选择一个理由");
      if (opts.anywayNote !== undefined && opts.anywayNote.length > 500) {
        throw new AppError("VALIDATION_FAILED", "补充说明太长了 (最多 500 字)");
      }
      return { decision: "publish_anyway", anywayReason: opts.anywayReason };
    }
    if (scan.findings.length > 0) return { decision: "warnings", anywayReason: null };
    const history = await this.deps.appData.listSecurityScans(projectId);
    const wasBlocked = history.some((s) => s.versionNo === versionNo && s.decision === "blocked");
    return { decision: wasBlocked ? "resolved" : "clean", anywayReason: null };
  }

  private async handleBlockedPublish(
    projectId: string,
    versionNo: number,
    scan: PreparedScan,
  ): Promise<PublishResultDTO> {
    const scanId = await this.deps.appData.recordSecurityScan({
      projectId, versionNo, findings: scan.findings, decision: "blocked",
    });
    await this.emit(projectId, "publish.scanned", {
      versionNo, decision: "blocked", findings: scan.findings.length, critical: scan.critical.length,
    });
    return {
      status: "blocked", versionNo, url: null, scanId, findings: scan.findings,
      decision: "blocked", openFindings: await this.listOpenFindings(projectId),
      liveAlert: scan.liveAlert, anywayReason: null,
    };
  }

  async publish(projectId: string, opts: PublishOptions): Promise<PublishResultDTO> {
    const version = await this.deps.appData.latestVersion(projectId);
    if (!version) throw new AppError("NOT_FOUND", "项目尚无可发布的版本");
    if (opts.versionNo !== undefined && opts.versionNo !== version.no) {
      throw new AppError("CONFLICT_VERSION", `只能发布最新版本 (当前最新为第 ${version.no} 版); 扫描对象为当前代码面, 与旧版本不对应`);
    }
    const scan = await this.runAndReconcileScan(projectId, version.no);
    if (scan.critical.length > 0 && (!opts.confirmAnyway || scan.incomplete.length > 0)) {
      return this.handleBlockedPublish(projectId, version.no, scan);
    }
    const { decision, anywayReason } = await this.resolvePublishDecision(projectId, version.no, scan, opts);
    const scanId = await this.deps.appData.recordSecurityScan({
      projectId, versionNo: version.no, findings: scan.findings, decision,
      anywayReason, anywayNote: opts.anywayNote ?? null,
    });
    if (decision === "publish_anyway" && anywayReason) {
      await this.deps.appData.upsertFindingLedger({
        projectId, findings: scan.critical,
        state: anywayReason === "false-positive" ? "baselined" : "open",
        reason: anywayReason, note: opts.anywayNote ?? null,
        scanId, versionNo: version.no,
      });
    }
    const finalLiveAlert = decision === "publish_anyway" && anywayReason === "false-positive"
      ? null
      : scan.liveAlert;
    await this.emit(projectId, "publish.scanned", {
      versionNo: version.no, decision, findings: scan.findings.length,
      critical: scan.critical.length, anywayReason,
    });
    const url = previewPathFor(this.deps.settings.storage.masterKey, projectId);
    await this.deps.appData.publishVersion(projectId, version.no, url);
    await this.emit(projectId, "publish.live", { versionNo: version.no, url, decision });
    return {
      status: "live", versionNo: version.no, url, scanId, findings: scan.findings, decision,
      openFindings: await this.listOpenFindings(projectId), liveAlert: finalLiveAlert, anywayReason,
    };
  }
}
