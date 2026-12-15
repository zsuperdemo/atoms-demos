/**
 * Real Paid FastCode + Real Chrome Full-UI Click-Driven Smoke Test.
 * Reads FASTCODE_API_KEY strictly from process.env in memory (never logged/written).
 * Single-port server (WEB_DIST_DIR=apps/web/dist) + embedded PG + headless Chrome CDP.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import {
  REPO_ROOT, SERVER_DIR, chromeBin, chromeHeadlessArgs,
  killByCommandLine, scratchPath, startPg, tmpLog, type PgCluster,
} from "./pg-env.js";

const PG_PORT = 55447;
const HTTP_PORT = 18089;
const CDP_PORT = 9229;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const MODEL = process.env["LLM_MODEL"]?.trim() || "claude-opus-5-5";
const SCRATCH = scratchPath("atoms-ui-fastcode-smoke");
const DATA_DIR = path.join(SCRATCH, "pgdata");
const PROJECTS_DIR = path.join(SCRATCH, "projects");
const CHROME_PROFILE = path.join(SCRATCH, "chrome");
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/atoms_fc_ui`;
const SHOT_DIR = process.env["UI_FASTCODE_SHOT_DIR"]?.trim() || path.join(SCRATCH, "shots");
const DESKTOP_SHOT = path.join(SHOT_DIR, "fastcode-paid-desktop.png");
const MOBILE_SHOT = path.join(SHOT_DIR, "fastcode-paid-mobile.png");
const CUSTOM_REQ = "做一个客户线索跟进系统，包含客户名称、预计金额、是否已签约和下次跟进日期";
const APP_FRAME_RE = /\/p\/[0-9a-f]{8}-[0-9a-f]{16}\//;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail?: string): void {
  if (cond) {
    passed += 1;
    console.log(`  PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function waitFor(fn: () => Promise<boolean>, timeoutMs: number, stepMs = 400): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await fn()) return true;
    } catch { /* transient evaluation while page transitions */ }
    await sleep(stepMs);
  }
  return false;
}

interface CdpMessage {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  sessionId?: string;
  result?: Record<string, unknown>;
  error?: { message: string };
}

class ChromeCdp {
  private ws!: WebSocket;
  private seq = 0;
  private inflight = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  pageSession = "";
  appContextId: number | null = null;
  appSessions = new Map<string, string>();
  consoleErrors: string[] = [];
  pageErrors: string[] = [];
  httpErrors: string[] = [];

  async connect(port: number): Promise<void> {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(5000) });
    const ver = (await res.json()) as { webSocketDebuggerUrl: string };
    this.ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve(), { once: true });
      this.ws.addEventListener("error", () => reject(new Error("CDP ws error")), { once: true });
    });
    this.ws.addEventListener("message", (ev) => this.onMessage(JSON.parse(String(ev.data)) as CdpMessage));
  }

  private onMessage(m: CdpMessage): void {
    if (m.id !== undefined && this.inflight.has(m.id)) {
      const p = this.inflight.get(m.id)!;
      this.inflight.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve(m.result ?? {});
      return;
    }
    this.recordEvent(m);
  }

  private recordEvent(m: CdpMessage): void {
    const params = m.params ?? {};
    if (m.method === "Runtime.exceptionThrown") {
      this.recordException(params);
    } else if (m.method === "Runtime.consoleAPICalled" && params["type"] === "error") {
      const args = (params["args"] as { value?: unknown; description?: string }[] | undefined) ?? [];
      this.consoleErrors.push(args.map((a) => String(a.value ?? a.description ?? "")).join(" "));
    } else if (m.method === "Log.entryAdded") {
      const entry = params["entry"] as { level?: string; text?: string } | undefined;
      if (entry?.level === "error") this.consoleErrors.push(entry.text ?? "log error");
    } else if (m.method === "Network.responseReceived") {
      this.recordHttpStatus(params);
    } else if (m.method === "Page.javascriptDialogOpening") {
      void this.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId).catch(() => { /* ignore */ });
    }
  }

  private recordException(params: Record<string, unknown>): void {
    const det = params["exceptionDetails"] as { text?: string; exception?: { description?: string } } | undefined;
    this.pageErrors.push(det?.exception?.description ?? det?.text ?? "exception");
  }

  private recordHttpStatus(params: Record<string, unknown>): void {
    const resp = params["response"] as { status?: number; url?: string } | undefined;
    if (resp?.status && (resp.status === 401 || resp.status >= 500)) {
      this.httpErrors.push(`${resp.status} ${resp.url ?? ""}`);
    }
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.inflight.delete(id)) reject(new Error(`CDP timeout: ${method}`));
      }, 15_000);
      this.inflight.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  async attachPage(): Promise<void> {
    const created = await this.send("Target.createTarget", { url: "about:blank" }) as { targetId: string };
    const att = await this.send("Target.attachToTarget", { targetId: created.targetId, flatten: true }) as { sessionId: string };
    this.pageSession = att.sessionId;
    await this.send("Page.enable", {}, this.pageSession);
    await this.send("Runtime.enable", {}, this.pageSession);
    await this.send("Network.enable", {}, this.pageSession);
    await this.send("Log.enable", {}, this.pageSession);
    await this.setViewport(1440, 900);
  }

  async setViewport(width: number, height: number, mobile = false): Promise<void> {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width, height, deviceScaleFactor: mobile ? 2 : 1, mobile,
    }, this.pageSession);
  }

  async ev<T>(expr: string, target?: string): Promise<T> {
    const isIsolated = target === "__app__";
    const sid = isIsolated ? this.pageSession : (target ?? this.pageSession);
    const res = await this.send("Runtime.evaluate", {
      expression: expr, awaitPromise: true, returnByValue: true,
      ...(isIsolated && this.appContextId ? { contextId: this.appContextId } : {}),
    }, sid) as {
      result?: { value?: T };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    };
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? "eval error");
    }
    return res.result?.value as T;
  }

  close(): void {
    try { this.ws.close(); } catch { /* socket already closed */ }
  }
}

async function clickText(cdp: ChromeCdp, text: string, target?: string): Promise<boolean> {
  return cdp.ev<boolean>(`(() => {
    const els = [...document.querySelectorAll('button, a, [role="tab"]')].filter((e) => e.getClientRects().length > 0);
    const hit = els.find((e) => !e.disabled && (e.innerText || '').trim() === ${JSON.stringify(text)})
      ?? els.find((e) => !e.disabled && (e.innerText || '').includes(${JSON.stringify(text)}));
    if (!hit) return false;
    hit.scrollIntoView({ block: 'center' });
    hit.click();
    return true;
  })()`, target);
}

async function clickSelector(cdp: ChromeCdp, selector: string, target?: string): Promise<boolean> {
  return cdp.ev<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el || el.disabled) return false;
    el.scrollIntoView({ block: 'center' });
    el.click();
    return true;
  })()`, target);
}

async function setInput(cdp: ChromeCdp, selector: string, value: string, target?: string): Promise<boolean> {
  return cdp.ev<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.focus();
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`, target);
}

async function pressKey(cdp: ChromeCdp, key: string, vk: number): Promise<void> {
  for (const type of ["rawKeyDown", "keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent", {
      type, key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
    }, cdp.pageSession);
  }
  await sleep(180);
}

async function capturePng(cdp: ChromeCdp, filePath: string): Promise<void> {
  const res = await cdp.send("Page.captureScreenshot", { format: "png" }, cdp.pageSession) as { data?: string };
  if (!res.data) throw new Error(`screenshot empty: ${filePath}`);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, Buffer.from(res.data, "base64"));
}

async function resolveAppFrame(cdp: ChromeCdp): Promise<string | null> {
  const { targetInfos } = await cdp.send("Target.getTargets") as {
    targetInfos?: { targetId: string; type: string; url: string }[];
  };
  const iframe = (targetInfos ?? []).find((t) => t.type === "iframe" && APP_FRAME_RE.test(t.url));
  if (iframe) {
    let sid = cdp.appSessions.get(iframe.targetId);
    if (!sid) {
      const att = await cdp.send("Target.attachToTarget", { targetId: iframe.targetId, flatten: true }) as { sessionId?: string };
      if (!att.sessionId) return null;
      sid = att.sessionId;
      cdp.appSessions.set(iframe.targetId, sid);
    }
    return sid;
  }
  const tree = await cdp.send("Page.getFrameTree", {}, cdp.pageSession) as {
    frameTree?: { frame: { id: string; url: string }; childFrames?: unknown[] };
  };
  let frameId: string | null = null;
  const walk = (n: { frame: { id: string; url: string }; childFrames?: unknown[] }): void => {
    if (n !== tree.frameTree && APP_FRAME_RE.test(n.frame.url)) frameId = n.frame.id;
    for (const c of (n.childFrames ?? []) as typeof n[]) walk(c);
  };
  if (tree.frameTree) walk(tree.frameTree);
  if (!frameId) return null;
  const w = await cdp.send("Page.createIsolatedWorld", {
    frameId, worldName: "atoms-fc-smoke", grantUniveralAccess: true,
  }, cdp.pageSession) as { executionContextId?: number };
  if (!w.executionContextId) return null;
  cdp.appContextId = w.executionContextId;
  return "__app__";
}

async function waitAppFrameReady(cdp: ChromeCdp, timeoutMs = 45000): Promise<string | null> {
  let ctx: string | null = null;
  const ok = await waitFor(async () => {
    const found = await resolveAppFrame(cdp);
    if (!found) return false;
    const ready = await cdp.ev<boolean>("!!document.querySelector('form')", found);
    if (!ready) return false;
    ctx = found;
    return true;
  }, timeoutMs, 500);
  return ok ? ctx : null;
}

interface Stack {
  cluster: PgCluster;
  server: ChildProcess;
  chrome: ChildProcess;
  cdp: ChromeCdp;
}

async function bootStack(apiKey: string): Promise<Stack> {
  await rm(SCRATCH, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await mkdir(CHROME_PROFILE, { recursive: true });
  const cluster = await startPg({ port: PG_PORT, dataDir: DATA_DIR, logFile: tmpLog("atoms-pg-ui-fc.log") });
  const admin = new Client({ connectionString: cluster.adminUrl });
  await admin.connect();
  await admin.query("create database atoms_fc_ui");
  await admin.end();
  const pool = createPool(DB_URL);
  await runMigrations(pool);
  await pool.end();

  const server = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      DATABASE_URL: DB_URL,
      MASTER_KEY: Buffer.alloc(32, 9).toString("base64"),
      PORT: String(HTTP_PORT),
      WEB_DIST_DIR: path.join(REPO_ROOT, "apps", "web", "dist"),
      PROJECTS_DIR,
      SANDBOX_PORT_START: "19700",
      SANDBOX_PORT_END: "19799",
      LLM_PROVIDER: "fastcode",
      LLM_MODEL: MODEL,
      FASTCODE_API_KEY: apiKey,
      AUTO_APPROVE: "0",
    },
  });
  server.stdout?.on("data", (d: Buffer) => process.stdout.write(`[server] ${d}`));
  server.stderr?.on("data", (d: Buffer) => process.stdout.write(`[server:err] ${d}`));

  const healthy = await waitFor(async () => {
    const r = await fetch(`${BASE}/healthz`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  }, 30000, 400);
  if (!healthy) throw new Error("single-port server did not become healthy");

  const bin = chromeBin();
  const chrome = spawn(bin, [
    ...chromeHeadlessArgs(bin),
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${CHROME_PROFILE}`,
    "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--window-size=1440,900",
    "about:blank",
  ], { stdio: "ignore" });

  const cdpReady = await waitFor(async () => {
    const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  }, 20000, 300);
  if (!cdpReady) throw new Error("Chrome CDP endpoint did not open");

  const cdp = new ChromeCdp();
  await cdp.connect(CDP_PORT);
  await cdp.attachPage();
  return { cluster, server, chrome, cdp };
}

async function testHomePage(cdp: ChromeCdp): Promise<void> {
  console.log("\n[1] Home Page (Real FastCode Mode)");
  await cdp.send("Page.navigate", { url: `${BASE}/` }, cdp.pageSession);
  const loaded = await waitFor(async () => (await cdp.ev<string>("document.body.innerText")).includes("说一句话, 做出一个应用"), 20000);
  check("首页正常加载", loaded);

  const engine = await cdp.ev<{ note: string; examples: number }>(`(() => ({
    note: document.querySelector('.demo-note')?.innerText?.trim() ?? '',
    examples: document.querySelectorAll('.example-card').length,
  }))()`);
  check("引擎标识显示真实模型且非演示模式", engine.note.includes(MODEL) && !engine.note.includes("演示模式"), engine.note);
  check("4 张示例卡可见", engine.examples === 4, `count=${engine.examples}`);

  await setInput(cdp, '[aria-label="空项目名称"]', "空白演示项目");
  await clickText(cdp, "新建空项目");
  const blankOk = await waitFor(async () => (await cdp.ev<string>("document.querySelector('.project-grid')?.innerText ?? ''")).includes("空白演示项目"), 10000);
  check("创建空白项目并呈现在列表", blankOk);

  await setInput(cdp, '[aria-label="描述你想做的应用"]', CUSTOM_REQ);
  const counter = await cdp.ev<string>("document.querySelector('.hero-input-meta')?.innerText ?? ''");
  const expectedCount = `${CUSTOM_REQ.length} / 2000`;
  check("首页输入框字数统计准确", counter.includes(expectedCount), counter.replace(/\s+/g, " ").trim());
  check("点击首页「开始做」发起真实生成", await clickText(cdp, "开始做"));
}

async function testLeftRail(cdp: ChromeCdp): Promise<void> {
  console.log("\n[2] Workspace Left Rail & Mention / Upload / Auto-Approve");
  const onWs = await waitFor(async () => /^\/projects\/[0-9a-f]{8}/.test(await cdp.ev<string>("location.pathname")), 20000);
  check("跳转至工作区路由", onWs);

  const rail = await cdp.ev<{ badge: string; chips: number; hasUpload: boolean }>(`(() => {
    const up = document.querySelector('input[type="file"][aria-label="上传参考文件"]');
    return {
      badge: document.querySelector('.rail-platform')?.innerText?.trim() ?? '',
      chips: document.querySelectorAll('.agent-group .agent-chip').length,
      hasUpload: !!up && !up.disabled,
    };
  })()`);
  check("工作区引擎标识含真实模型且非演示模式", rail.badge.includes(MODEL) && !rail.badge.includes("演示模式"), rail.badge);
  check("左侧团队 5 名成员胶囊完整呈现", rail.chips === 5, `chips=${rail.chips}`);
  check("参考文件上传控件就绪可用", rail.hasUpload);

  await setInput(cdp, '[aria-label="说出你想做的应用"]', "@");
  const mentionOpen = await waitFor(async () => cdp.ev<boolean>("!!document.querySelector('#mention-listbox')"), 5000);
  const firstActive = await cdp.ev<string>("document.querySelector('[aria-label=\"说出你想做的应用\"]')?.getAttribute('aria-activedescendant') ?? ''");
  await pressKey(cdp, "ArrowDown", 40);
  const secondActive = await cdp.ev<string>("document.querySelector('[aria-label=\"说出你想做的应用\"]')?.getAttribute('aria-activedescendant') ?? ''");
  await pressKey(cdp, "Escape", 27);
  const mentionClosed = await cdp.ev<boolean>("!document.querySelector('#mention-listbox')");
  await setInput(cdp, '[aria-label="说出你想做的应用"]', "");
  check("@ 提及弹层打开/方向键切换/Esc 关闭", mentionOpen && firstActive !== secondActive && mentionClosed,
    `${firstActive} -> ${secondActive}`);

  const toggled = await cdp.ev<boolean>(`(() => {
    const cb = document.querySelector('.switch-row input[type="checkbox"]');
    if (!cb) return false;
    const init = cb.checked;
    cb.click();
    const mid = cb.checked;
    cb.click();
    return mid !== init && cb.checked === init;
  })()`);
  check("自动确认开关可来回切换", toggled);
}

async function testPlanAndStreamingBuild(cdp: ChromeCdp): Promise<void> {
  console.log("\n[3] Real LLM Streaming, Emma Plan Card & Bob+Alex+QA Completion");
  const seenChars = new Set<number>();
  const sampleProgress = async (): Promise<void> => {
    const txt = await cdp.ev<string>("document.querySelector('.timeline')?.innerText ?? ''").catch(() => "");
    for (const m of txt.matchAll(/已生成约\s*([\d,]+)\s*字/g)) {
      const n = Number((m[1] ?? "").replace(/,/g, ""));
      if (n > 0) seenChars.add(n);
    }
  };

  const cardReady = await waitFor(async () => {
    await sampleProgress();
    const h = await cdp.ev<string>("document.querySelector('.status-headline')?.innerText ?? ''");
    if (h.includes("这次没做成")) return true;
    return cdp.ev<boolean>(`(() => {
      const c = document.querySelector('.approval-card');
      return !!c && [...c.querySelectorAll('button')].some((b) => b.innerText.includes('确认, 开始搭建'));
    })()`);
  }, 180000, 300);
  const hasCard = await cdp.ev<boolean>("!!document.querySelector('.approval-card')");
  check("Emma 真实 PRD 计划确认卡渲染", cardReady && hasCard);

  const cardCheck = await cdp.ev<{ ok: boolean; detail: string }>(`(() => {
    const c = document.querySelector('.approval-card');
    if (!c) return { ok: false, detail: 'missing' };
    const t = c.innerText;
    const hasFeat = t.includes('包含的功能');
    const hasAcc = t.includes('做好后会这样检查');
    const noEars = !/\\b(WHEN|THE APP SHALL|SHALL)\\b/i.test(t);
    const hasInput = !!c.querySelector('.approval-reject-input');
    return { ok: hasFeat && hasAcc && noEars && hasInput, detail: 'feat=' + hasFeat + ' acc=' + hasAcc + ' input=' + hasInput };
  })()`);
  check("计划确认卡含功能清单、人话验收与反馈框", cardCheck.ok, cardCheck.detail);
  check("点击「确认, 开始搭建」继续真实搭建", await clickText(cdp, "确认, 开始搭建"));

  const countBeforeBuild = seenChars.size;
  let testedScrollPause = false;
  let scrollPauseOk = false;
  const done = await waitFor(async () => {
    await sampleProgress();
    if (!testedScrollPause && seenChars.size > countBeforeBuild) {
      testedScrollPause = true;
      scrollPauseOk = await verifyTimelineScrollPause(cdp);
    }
    const h = await cdp.ev<string>("document.querySelector('.status-headline')?.innerText ?? ''");
    return h.includes("做好了") || h.includes("已先保留应用") || h.includes("这次没做成");
  }, 420000, 350);

  const headline = await cdp.ev<string>("document.querySelector('.status-headline')?.innerText ?? ''");
  const facts = await cdp.ev<string>("document.querySelector('.timeline-facts')?.innerText?.replace(/\\s+/g, ' ').trim() ?? ''");
  const charsSorted = [...seenChars].sort((a, b) => a - b);
  if (headline !== "做好了") {
    const errInfo = await cdp.ev<string>(`(async () => {
      const m = /^\\/projects\\/([0-9a-f]{8})/.exec(location.pathname);
      if (!m) return 'no-project';
      const d = await (await fetch('/api/projects/' + m[1] + '/detail')).json();
      const evs = await (await fetch('/api/projects/' + m[1] + '/events')).json().catch(() => ({}));
      const failed = (evs?.data?.items || []).filter((e) => e.type === 'step.failed');
      return JSON.stringify({ run: d?.data?.activeRun, failed });
    })()`).catch(() => "");
    console.log(`  DIAG run failure detail: ${errInfo.slice(0, 600)}`);
  }
  check("观测到真实 LLM 流式字数递增进度", charsSorted.length >= 2 && charsSorted[0]! < charsSorted.at(-1)!,
    `samples=${charsSorted.slice(0, 6).join(",")}`);
  check("时间线上滚暂停自动跟随并点击「回到最新」恢复", scrollPauseOk);
  check("Bob + Alex + QA 真实全流程完成 (succeeded)", done && headline === "做好了", headline);
  check("完成摘要呈总耗时与步数", facts.includes("总耗时") && facts.includes("完成"), facts);
}

async function verifyTimelineScrollPause(cdp: ChromeCdp): Promise<boolean> {
  await cdp.setViewport(1440, 420);
  await sleep(300);
  await cdp.ev<void>(`(() => {
    const el = document.querySelector('.ws-main');
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event('scroll'));
  })()`);
  await sleep(150);
  await cdp.ev<void>(`(() => {
    const el = document.querySelector('.ws-main');
    if (!el) return;
    el.scrollTop = 0;
    el.dispatchEvent(new Event('scroll'));
  })()`);
  const btnShown = await waitFor(async () => cdp.ev<boolean>("!!document.querySelector('.follow-latest-btn')"), 60000, 300);
  let recovered = false;
  if (btnShown) {
    await clickSelector(cdp, ".follow-latest-btn");
    recovered = await waitFor(async () => cdp.ev<boolean>("!document.querySelector('.follow-latest-btn')"), 5000, 200);
  }
  await cdp.setViewport(1440, 900);
  await sleep(250);
  return btnShown && recovered;
}

interface LeadRec { name: string; amount: string; date: string; signed: boolean }

async function submitIframeForm(cdp: ChromeCdp, appCtx: string, rec: LeadRec): Promise<boolean> {
  return cdp.ev<boolean>(`(() => {
    const form = document.querySelector('form');
    if (!form) return false;
    const fields = [...form.querySelectorAll('input, select, textarea')].filter((e) => e.type !== 'hidden' && e.type !== 'submit' && !e.disabled);
    const setVal = (el, v) => {
      el.focus();
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    let textIdx = 0;
    for (const el of fields) {
      if (el.tagName === 'SELECT') {
        const opt = [...el.options].find((o) => o.value);
        if (opt) setVal(el, opt.value);
      } else if (el.type === 'checkbox') {
        if (el.checked !== ${JSON.stringify(rec.signed)}) el.click();
      } else if (el.type === 'number') {
        setVal(el, ${JSON.stringify(rec.amount)});
      } else if (el.type === 'date') {
        setVal(el, ${JSON.stringify(rec.date)});
      } else {
        setVal(el, textIdx++ === 0 ? ${JSON.stringify(rec.name)} : '高意向客户');
      }
    }
    const btn = form.querySelector('button[type="submit"], input[type="submit"]') ?? form.querySelector('button');
    if (!btn) return false;
    btn.click();
    return true;
  })()`, appCtx);
}

async function clickRowAction(cdp: ChromeCdp, appCtx: string, rowNeedle: string, btnLabel: string): Promise<boolean> {
  return cdp.ev<boolean>(`(() => {
    const tbodyRows = [...document.querySelectorAll('tbody tr')];
    const rows = tbodyRows.length ? tbodyRows : [...document.querySelectorAll('tr, li')];
    const row = rows.find((r) => (r.innerText || '').includes(${JSON.stringify(rowNeedle)})
      && [...r.querySelectorAll('button')].some((b) => (b.innerText || '').trim() === ${JSON.stringify(btnLabel)} || (b.innerText || '').includes(${JSON.stringify(btnLabel)})));
    if (!row) return false;
    const btns = [...row.querySelectorAll('button')];
    const btn = btns.find((b) => (b.innerText || '').trim() === ${JSON.stringify(btnLabel)})
      ?? btns.find((b) => (b.innerText || '').includes(${JSON.stringify(btnLabel)}));
    if (!btn) return false;
    btn.click();
    return true;
  })()`, appCtx);
}

async function testPreviewAndIframeCrud(cdp: ChromeCdp): Promise<void> {
  console.log("\n[4] Preview Device Modes & Real Clicks Inside LLM-Generated App Iframe");
  await clickText(cdp, "平板");
  const isTablet = await cdp.ev<boolean>("document.querySelector('.device-frame')?.getAttribute('data-device') === 'tablet'");
  await clickText(cdp, "手机");
  const isMobile = await cdp.ev<boolean>("document.querySelector('.device-frame')?.getAttribute('data-device') === 'mobile'");
  await clickText(cdp, "电脑");
  const isDesktop = await cdp.ev<boolean>("document.querySelector('.device-frame')?.getAttribute('data-device') === 'desktop'");
  check("预览视口切换 (电脑/平板/手机)", isTablet && isMobile && isDesktop);

  await clickSelector(cdp, '[aria-label="刷新预览"]');
  await sleep(1200);
  cdp.appSessions.clear();
  const appCtx = await waitAppFrameReady(cdp, 45000);
  check("预览 iframe 真实应用就绪", !!appCtx);
  if (!appCtx) return;

  await submitIframeForm(cdp, appCtx, { name: "星河科技", amount: "88000", date: "2026-12-20", signed: false });
  const r1 = await waitFor(async () => (await cdp.ev<string>("document.body.innerText", appCtx)).includes("星河科技"), 15000);
  check("iframe 内真实填表新增第 1 条记录 (POST)", r1);

  await submitIframeForm(cdp, appCtx, { name: "蓝鲸数据", amount: "125000", date: "2026-12-28", signed: true });
  const r2 = await waitFor(async () => (await cdp.ev<string>("document.body.innerText", appCtx)).includes("蓝鲸数据"), 15000);
  check("iframe 内真实填表新增第 2 条记录并更新列表/KPI", r2);

  const editClicked = await clickRowAction(cdp, appCtx, "星河科技", "编辑");
  await sleep(300);
  await submitIframeForm(cdp, appCtx, { name: "星河科技-已更新", amount: "99000", date: "2026-12-22", signed: true });
  const edited = await waitFor(async () => (await cdp.ev<string>("document.body.innerText", appCtx)).includes("星河科技-已更新"), 15000);
  check("iframe 内点击行「编辑」并保存修改 (PUT)", editClicked && edited);

  const delClicked = await clickRowAction(cdp, appCtx, "蓝鲸数据", "删除");
  await sleep(300);
  await clickRowAction(cdp, appCtx, "蓝鲸数据", "确认删除").catch(() => false);
  const deleted = await waitFor(async () => !(await cdp.ev<string>("document.body.innerText", appCtx)).includes("蓝鲸数据"), 15000);
  check("iframe 内点击行「删除」移除记录 (DELETE)", delClicked && deleted);

  await clickSelector(cdp, '[aria-label="刷新预览"]');
  await sleep(1200);
  cdp.appSessions.clear();
  const reloadedCtx = await waitAppFrameReady(cdp, 45000);
  const persisted = !!reloadedCtx && await waitFor(
    async () => (await cdp.ev<string>("document.body.innerText", reloadedCtx)).includes("星河科技-已更新"),
    15000,
  );
  check("刷新预览后 PostgreSQL 数据持久化仍在", persisted);
  await capturePng(cdp, DESKTOP_SHOT);
  console.log(`  INFO desktop screenshot saved -> ${DESKTOP_SHOT}`);
}

async function testRecordsAndVersionTabs(cdp: ChromeCdp): Promise<string | null> {
  console.log("\n[5] Detailed Records (SourceInspector / Logs) & Version / Publish");
  await clickSelector(cdp, "#tab-records");
  const expectedFiles = ["app.json", "db/schema.sql", "web/api.d.ts", "web/index.html", "server.mjs"];
  const filesLoaded = await waitFor(async () => {
    const pills = await cdp.ev<string[]>("[...document.querySelectorAll('.source-pill')].map((e) => e.innerText.trim())");
    return expectedFiles.every((f) => pills.includes(f));
  }, 15000);
  check("详细记录页 SourceInspector 加载全部 5 个源码文件", filesLoaded);

  await clickText(cdp, "db/schema.sql");
  const sqlCode = await cdp.ev<string>("document.querySelector('.source-code-box')?.innerText ?? ''");
  await clickText(cdp, "web/index.html");
  const htmlCode = await cdp.ev<string>("document.querySelector('.source-code-box')?.innerText ?? ''");
  check("切换源码文件标签正确更新代码内容", sqlCode.toLowerCase().includes("create table") && htmlCode.includes("<"));

  await clickText(cdp, "复制源码");
  const srcCopy = await waitFor(async () => cdp.ev<boolean>("!!document.querySelector('.source-inspector .copy-feedback')"), 5000);
  check("点击「复制源码」显示反馈提示", srcCopy);

  await clickSelector(cdp, '[aria-label="刷新输出"]');
  await sleep(500);
  await clickText(cdp, "复制日志");
  const logCheck = await cdp.ev<{ events: number; logsLen: number }>(`(() => ({
    events: document.querySelectorAll('.raw-events li').length,
    logsLen: (document.querySelector('.console-box')?.innerText ?? '').length,
  }))()`);
  check("原始事件与运行输出正常呈现", logCheck.events >= 5 && logCheck.logsLen > 0,
    `events=${logCheck.events}, logsLen=${logCheck.logsLen}`);

  await clickSelector(cdp, "#tab-version");
  const v1Visible = await waitFor(async () => (await cdp.ev<string>("document.querySelector('#panel-version')?.innerText ?? ''")).includes("第 1 版"), 10000);
  check("版本页展示第 1 版卡片", v1Visible);

  await clickText(cdp, "查看源码");
  const jumped = await cdp.ev<boolean>("document.querySelector('#tab-records')?.getAttribute('aria-selected') === 'true'");
  await clickSelector(cdp, "#tab-version");
  check("版本卡「查看源码」直达源码查看器", jumped);

  const zipCheck = await cdp.ev<{ status: number; isPk: boolean }>(`(async () => {
    const a = document.querySelector('#panel-version a[download]');
    if (!a) return { status: 0, isPk: false };
    const r = await fetch(a.getAttribute('href'));
    const buf = new Uint8Array(await r.arrayBuffer());
    return { status: r.status, isPk: buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b };
  })()`);
  check("下载代码 ZIP 返回 200 且含 PK 文件头", zipCheck.status === 200 && zipCheck.isPk, JSON.stringify(zipCheck));

  await clickText(cdp, "发布应用");
  const pubOk = await waitFor(async () => cdp.ev<boolean>("!!document.querySelector('.publish-live a')"), 30000);
  const pubHref = await cdp.ev<string | null>("document.querySelector('.publish-live a')?.getAttribute('href') ?? null");
  check("点击「发布应用」成功并产出发布地址", pubOk && !!pubHref, pubHref ?? "");
  return pubHref;
}

async function testCostAndPublishedDirect(cdp: ChromeCdp, pubHref: string | null): Promise<void> {
  console.log("\n[6] Top-Bar Cost Readout (> ¥0.00) & Direct Published App + Mobile View");
  await clickText(cdp, "← 全部应用");
  let costText = "";
  let costVal = 0;
  await waitFor(async () => {
    costText = await cdp.ev<string>("document.querySelector('.page-head-user')?.innerText?.replace(/\\s+/g, ' ').trim() ?? ''");
    const m = /今天的使用量约\s*¥(\d+\.\d{2})/.exec(costText);
    costVal = m ? Number(m[1]) : 0;
    return costVal > 0;
  }, 10000, 300);
  check("顶栏实时用量金额严格大于 ¥0.00", costVal > 0, costText);

  if (pubHref) {
    const fullUrl = pubHref.startsWith("http") ? pubHref : `${BASE}${pubHref}`;
    const httpRes = await fetch(fullUrl, { signal: AbortSignal.timeout(10000) });
    check("直开已发布应用 URL 返回 200 OK", httpRes.status === 200, `${httpRes.status} ${pubHref}`);
    await cdp.send("Page.navigate", { url: fullUrl }, cdp.pageSession);
    const liveData = await waitFor(async () => (await cdp.ev<string>("document.body.innerText")).includes("星河科技-已更新"), 15000);
    check("直开已发布应用完整渲染持久化记录", liveData);

    await cdp.setViewport(390, 844, true);
    await sleep(450);
    await capturePng(cdp, MOBILE_SHOT);
    console.log(`  INFO mobile screenshot saved -> ${MOBILE_SHOT}`);
  }

  check("全链路零 console/page/401/5xx 报错",
    cdp.consoleErrors.length === 0 && cdp.pageErrors.length === 0 && cdp.httpErrors.length === 0,
    `console=${cdp.consoleErrors.length} page=${cdp.pageErrors.length} http=${cdp.httpErrors.length}`);
}

async function main(): Promise<void> {
  const apiKey = process.env["FASTCODE_API_KEY"]?.trim();
  if (!apiKey) throw new Error("FASTCODE_API_KEY env var is required");
  console.log(`[ui-fastcode] starting real paid Chrome smoke (model=${MODEL})`);
  const t0 = Date.now();
  const stack = await bootStack(apiKey);
  try {
    await testHomePage(stack.cdp);
    await testLeftRail(stack.cdp);
    await testPlanAndStreamingBuild(stack.cdp);
    await testPreviewAndIframeCrud(stack.cdp);
    const pubHref = await testRecordsAndVersionTabs(stack.cdp);
    await testCostAndPublishedDirect(stack.cdp, pubHref);
  } finally {
    stack.cdp.close();
    stack.chrome.kill("SIGTERM");
    stack.server.kill("SIGTERM");
    await sleep(500);
    await killByCommandLine(PROJECTS_DIR);
    await stack.cluster.stop().catch(() => { /* cluster stop best-effort */ });
    await rm(SCRATCH, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => { /* cleanup */ });
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed in ${secs}s`);
  console.log(failed === 0 ? "UI FASTCODE SMOKE ALL GREEN" : `UI FASTCODE SMOKE FAILURES: ${failed}`);
  process.exit(failed === 0 ? 0 : 1);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
