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

/**
 * 收集生成应用文本文件 (相对 app 目录路径), 供安全扫描取证。
 * 审查 F4-3: 取证不完整必须显式上报 — 旧实现把目录读失败、超限跳过、
 * 数量截断、单文件读失败全部静默, 扫描在残缺证据上给出「无发现」放行
 * (fail-open)。incomplete 列出每项缺口, 调用方按 fail-closed 处置;
 * .git/node_modules 不是应用源码, 跳过并单列口径 (不计入缺口)。
 */
async function collectAppFiles(
  appDir: string,
): Promise<{ files: { path: string; content: string }[]; incomplete: string[] }> {
  const out: { path: string; content: string }[] = [];
  const incomplete: string[] = [];
  async function walk(dir: string): Promise<void> {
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
        if (SKIP_DIRS.has(e.name)) continue;
        await walk(full);
      } else if (e.isFile()) {
        if (SKIP_EXTS.has(path.extname(e.name).toLowerCase())) continue;
        if (out.length >= MAX_FILES) {
          incomplete.push(`文件数超过扫描上限 ${MAX_FILES}, 其余文件未扫描`);
          return;
        }
        const st = await stat(full).catch(() => null);
        if (!st) {
          incomplete.push(`文件不可读: ${path.relative(appDir, full)}`);
          continue;
        }
        if (st.size > MAX_FILE_BYTES) {
          incomplete.push(`文件超过扫描上限未扫描: ${path.relative(appDir, full)}`);
          continue;
        }
        const content = await readFile(full, "utf8").catch(() => null);
        if (content === null) {
          incomplete.push(`文件读取失败: ${path.relative(appDir, full)}`);
          continue;
        }
        out.push({ path: path.relative(appDir, full), content });
      } else if (e.isSymbolicLink()) {
        // 符号链接显式登记缺口 (全链路梳理 A-06): Dirent 对链接两类皆假,
        // 旧实现无声消失, 与本函数 fail-closed 口径不符 — 不跟随、不静默。
        incomplete.push(`符号链接未扫描: ${path.relative(appDir, full)}`);
      } else {
        // 特殊条目 (FIFO/socket/设备等) 同样按 fail-closed 登记缺口 (BE-P1-06)
        incomplete.push(`特殊文件类型未扫描: ${path.relative(appDir, full)}`);
      }
    }
  }
  await walk(appDir);
  return { files: out, incomplete };
}

/**
 * 基础发布 + 安全扫描门 (P2 + 发布门增强包 E-06/E-07/E-08): 发布 = 把某
 * 版本标记 live 并给出发布面地址 (本机形态为该版本预览地址)。发布前先
 * 扫描生成代码与配置, 门语义按发现分级 (E-07):
 * - 仅 critical 阻断发布 (blocked 留痕); high 及以下提示后直接发布
 *   (decision = warnings, 发现随发布记录留痕);
 * - critical 被拦后两条出路 — 修掉问题重新发布 (复扫通过记 resolved)
 *   或 Publish Anyway 显式放行 (publish_anyway 留痕, 治理见 E-08);
 * - 取证不完整 (scan-incomplete) 与 critical 同级且不可放行
 *   (fail-closed, 审查 F4-3 口径不变)。
 * 扫描无发现记 clean。
 *
 * 放行治理 (E-08): 放行必须带理由枚举 (fix-later/false-positive/
 * urgent), 记录绑本次扫描与版本; 放行的发现进项目账本 —
 * false-positive 记 baselined (后续扫描按指纹过滤不再报), 其余记
 * open 形成待复扫清单; 每次扫描后对账: open 项不在本次原始发现中
 * 即销账。已发布版本被复扫命中 critical 时结果带 liveAlert 提示
 * (不自动下线)。
 */
export class PublishService {
  constructor(private readonly deps: PublishDeps) {}

  private async emit(projectId: string, type: "publish.scanned" | "publish.live", data: unknown): Promise<void> {
    const env = await this.deps.events.append({ projectId, runId: null, type, agent: null, data });
    this.deps.bus.publish(env);
  }

  async publish(
    projectId: string,
    opts: {
      versionNo?: number;
      confirmAnyway?: boolean;
      anywayReason?: PublishAnywayReason;
      anywayNote?: string;
    },
  ): Promise<PublishResultDTO> {
    // 审查 F4-2: 扫描对象恒为当前 workdir (即最新版本的代码面), 与任意
    // 历史 versionNo 无绑定 — 发布旧版本号会把新代码的扫描结论贴到旧版
    // 头上并将其标 live。故只许发布最新版本, 指定旧号直接拒绝。
    const version = await this.deps.appData.latestVersion(projectId);
    if (!version) throw new AppError("NOT_FOUND", "项目尚无可发布的版本");
    if (opts.versionNo !== undefined && opts.versionNo !== version.no) {
      throw new AppError("CONFLICT_VERSION", `只能发布最新版本 (当前最新为第 ${version.no} 版); 扫描对象为当前代码面, 与旧版本不对应`);
    }

    const appDir = path.join(this.deps.sandbox.workdirFor(projectId), "app");
    const { files, incomplete } = await collectAppFiles(appDir);
    const rawFindings = scanAppFiles(files, {
      projectId,
      ownSecrets: await this.deps.ownSecrets(projectId),
      entropyThreshold: this.deps.settings.scan.entropyThreshold,
    });
    // 审查 F4-3: 取证不完整与有发现同级拦截 (fail-closed): 缺口以
    // scan-incomplete 发现形态呈现 (critical/scan-coverage), confirmAnyway
    // 亦不可越过 — 证据不全时不许人工放行, 先补齐可扫描面。
    for (const gap of incomplete) {
      rawFindings.push({
        file: "(scan)", rule: "scan-incomplete", snippet: gap,
        severity: "critical", category: "scan-coverage",
        hash: findingHash("scan-incomplete", "(scan)", gap),
      });
    }

    // E-08 账本对账 (每次扫描后执行, 与本次发布结论无关):
    // - baselined (已确认误报) 按指纹过滤, 不再进入本次发现面;
    // - open (待复扫) 项不在本次原始发现中 = 已修复, 销账删除。
    const ledger = await this.deps.appData.listFindingLedger(projectId);
    const baselined = new Set(ledger.filter((l) => l.state === "baselined").map((l) => l.hash));
    const rawHashes = new Set(rawFindings.map((f) => f.hash));
    const staleOpen = ledger
      .filter((l) => l.state === "open" && !rawHashes.has(l.hash))
      .map((l) => l.hash);
    // BE-P1-06: 仅当扫描取证完整时才自动销账, 取证缺口时绝不静默删除未解决发现 (fail-closed)
    if (incomplete.length === 0 && staleOpen.length > 0) {
      await this.deps.appData.deleteFindingLedger(projectId, staleOpen);
    }
    const findings = rawFindings.filter((f) => !baselined.has(f.hash));
    const openNow = async (): Promise<ScanFindingDTO[]> =>
      (await this.deps.appData.listFindingLedger(projectId))
        .filter((l) => l.state === "open")
        .map(({ file, rule, snippet, severity, category, hash }) =>
          ({ file, rule, snippet, severity, category, hash }));

    const critical = findings.filter((f) => f.severity === "critical");
    // 发布后复扫提示 (E-08): 当前 live 版本正是被扫版本且命中 critical 时,
    // 结果带 liveAlert — 只提示待处理, 不自动下线。
    const live = await this.deps.appData.latestLiveDeployment(projectId);
    const liveAlert = live && live.versionNo === version.no && critical.length > 0
      ? { versionNo: version.no, criticalCount: critical.length }
      : null;

    if (critical.length > 0 && (!opts.confirmAnyway || incomplete.length > 0)) {
      const scanId = await this.deps.appData.recordSecurityScan({
        projectId, versionNo: version.no, findings, decision: "blocked",
      });
      await this.emit(projectId, "publish.scanned", {
        versionNo: version.no, decision: "blocked", findings: findings.length,
        critical: critical.length,
      });
      return {
        status: "blocked", versionNo: version.no, url: null, scanId, findings,
        decision: "blocked", openFindings: await openNow(), liveAlert, anywayReason: null,
      };
    }

    let decision: "clean" | "publish_anyway" | "resolved" | "warnings";
    let anywayReason: PublishAnywayReason | null = null;
    if (critical.length > 0) {
      // E-08: 放行必须带理由枚举, 自由文本仅作补充; 无理由直接拒绝,
      // 不落扫描记录 (未发生的放行不留痕)。
      if (!opts.anywayReason) {
        throw new AppError("VALIDATION_FAILED", "仍然发布需要先选择一个理由");
      }
      if (opts.anywayNote !== undefined && opts.anywayNote.length > 500) {
        throw new AppError("VALIDATION_FAILED", "补充说明太长了 (最多 500 字)");
      }
      decision = "publish_anyway";
      anywayReason = opts.anywayReason;
    } else if (findings.length > 0) {
      // E-07: 无 critical 时不阻断 — high 及以下随发布留痕 (warnings)
      decision = "warnings";
    } else {
      const history = await this.deps.appData.listSecurityScans(projectId);
      decision = history.some((s) => s.versionNo === version.no && s.decision === "blocked")
        ? "resolved"
        : "clean";
    }
    const scanId = await this.deps.appData.recordSecurityScan({
      projectId, versionNo: version.no, findings, decision,
      anywayReason, anywayNote: opts.anywayNote ?? null,
    });
    if (decision === "publish_anyway" && anywayReason) {
      // 放行发现入账: 只记被放行的 critical (即本次被拦下的那批) —
      // 同批的 high 及以下本就不阻断, 不进待复扫清单。
      // false-positive → baselined (以后不再报);
      // fix-later/urgent → open (待复扫清单, 修复后复扫自动销账)。
      await this.deps.appData.upsertFindingLedger({
        projectId, findings: critical,
        state: anywayReason === "false-positive" ? "baselined" : "open",
        reason: anywayReason, note: opts.anywayNote ?? null,
        scanId, versionNo: version.no,
      });
    }
    // BE-P1-06: publish_anyway 落账后重算 liveAlert, 使与 ProjectDetailDTO.scanAlert 一致
    // (false-positive 已进 baseline 不再告警; fix-later/urgent 已登记到 openFindings)
    const finalLiveAlert = decision === "publish_anyway" && anywayReason === "false-positive"
      ? null
      : liveAlert;
    await this.emit(projectId, "publish.scanned", {
      versionNo: version.no, decision, findings: findings.length,
      critical: critical.length, anywayReason,
    });
    // 发布链接恒为平台反代路径 (由项目 id 派生, 不取版本行里的存量值):
    // 早期版本行存的是沙箱回环地址, 发给第三方即打不开。
    const url = previewPathFor(this.deps.settings.storage.masterKey, projectId);
    await this.deps.appData.publishVersion(projectId, version.no, url);
    await this.emit(projectId, "publish.live", { versionNo: version.no, url, decision });
    return {
      status: "live", versionNo: version.no, url, scanId, findings, decision,
      openFindings: await openNow(), liveAlert: finalLiveAlert, anywayReason,
    };
  }
}
