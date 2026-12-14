import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { AppError } from "@atoms/shared";
import type { AppDataRepo } from "../db/repositories/appdata.repo.js";
import type { EventsRepo } from "../db/repositories/events.repo.js";
import type { EventBusPort } from "../events/bus.js";
import type { SandboxDriverPort } from "../sandbox/sandbox.service.js";
import { scanAppFiles, type ScanFinding } from "../security/scan.js";

export interface PublishResult {
  status: "live" | "blocked";
  versionNo: number;
  url: string | null;
  scanId: string;
  findings: ScanFinding[];
  /** clean | blocked | publish_anyway | resolved (留痕口径见 migration 0004) */
  decision: string;
}

export interface PublishDeps {
  appData: AppDataRepo;
  events: EventsRepo;
  bus: EventBusPort;
  sandbox: SandboxDriverPort;
}

const SKIP_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".ico", ".pdf", ".zip", ".woff", ".woff2"]);
const MAX_FILE_BYTES = 512 * 1024;
const MAX_FILES = 200;

/** 收集生成应用文本文件 (相对 app 目录路径), 供安全扫描取证。 */
async function collectAppFiles(appDir: string): Promise<{ path: string; content: string }[]> {
  const out: { path: string; content: string }[] = [];
  async function walk(dir: string): Promise<void> {
    if (out.length >= MAX_FILES) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.isFile()) {
        if (SKIP_EXTS.has(path.extname(e.name).toLowerCase())) continue;
        const st = await stat(full).catch(() => null);
        if (!st || st.size > MAX_FILE_BYTES) continue;
        const content = await readFile(full, "utf8").catch(() => "");
        out.push({ path: path.relative(appDir, full), content });
      }
    }
  }
  await walk(appDir);
  return out;
}

/**
 * 基础发布 + 安全扫描门 (P2): 发布 = 把某版本标记 live 并给出发布面地址
 * (本机形态为该版本预览地址)。发布前先扫描生成代码与配置:
 * 有发现默认拦下 (blocked 留痕), 用户两条出路 — Resolve All (修掉问题后
 * 重新发布, 复扫通过记 resolved) 或 Publish Anyway (显式确认放行,
 * publish_anyway 留痕)。扫描无发现记 clean。
 */
export class PublishService {
  constructor(private readonly deps: PublishDeps) {}

  private async emit(projectId: string, type: "publish.scanned" | "publish.live", data: unknown): Promise<void> {
    const env = await this.deps.events.append({ projectId, runId: null, type, agent: null, data });
    this.deps.bus.publish(env);
  }

  async publish(
    projectId: string,
    opts: { versionNo?: number; confirmAnyway?: boolean },
  ): Promise<PublishResult> {
    const version = opts.versionNo !== undefined
      ? await this.deps.appData.getVersion(projectId, opts.versionNo)
      : await this.deps.appData.latestVersion(projectId);
    if (!version) throw new AppError("NOT_FOUND", "项目尚无可发布的版本");

    const appDir = path.join(this.deps.sandbox.workdirFor(projectId), "app");
    const files = await collectAppFiles(appDir);
    const findings = scanAppFiles(files);

    if (findings.length > 0 && !opts.confirmAnyway) {
      const scanId = await this.deps.appData.recordSecurityScan({
        projectId, versionNo: version.no, findings, decision: "blocked",
      });
      await this.emit(projectId, "publish.scanned", {
        versionNo: version.no, decision: "blocked", findings: findings.length,
      });
      return { status: "blocked", versionNo: version.no, url: null, scanId, findings, decision: "blocked" };
    }

    let decision: "clean" | "publish_anyway" | "resolved";
    if (findings.length > 0) {
      decision = "publish_anyway";
    } else {
      const history = await this.deps.appData.listSecurityScans(projectId);
      decision = history.some((s) => s.versionNo === version.no && s.decision === "blocked")
        ? "resolved"
        : "clean";
    }
    const scanId = await this.deps.appData.recordSecurityScan({
      projectId, versionNo: version.no, findings, decision,
    });
    await this.emit(projectId, "publish.scanned", {
      versionNo: version.no, decision, findings: findings.length,
    });
    const url = version.previewUrl;
    await this.deps.appData.publishVersion(projectId, version.no, url);
    await this.emit(projectId, "publish.live", { versionNo: version.no, url, decision });
    return { status: "live", versionNo: version.no, url, scanId, findings, decision };
  }
}
