/**
 * UI 全链路行为驱动测试·第二轮 (2026-12-15 用户令): chrome-headless-shell + CDP
 * 在真实页面上点击/填写/提交, 逐点断言可见结果。验收面 =
 * docs/ui-fullchain2/FEATURE-MATRIX.md (77 点, 与上轮 69 点逐项对账)。
 * 分相执行 (UI2_PHASE): main = Fake 供应商主面 + 冒烟计时; sim-flaky /
 * sim-broken = 经 tests/ui-sim-server.ts 在完整 HTTP 栈注入页面替身的
 * 仿真面 (repairing 成功/失败两路)。PG 集群经 pg-env 单点启停, 本轮独立
 * 端口/目录, 与 ui-fullchain (55441) 及 ui-check 采集面错开。
 * 结果增量写入 docs/ui-fullchain2/results.json; 截图落 docs/ui-fullchain2/shots/。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "pg";
import { createPool } from "../src/db/pool.js";
import { runMigrations } from "../src/db/migrate.js";
import {
  REPO_ROOT, SERVER_DIR, chromeBin, chromeHeadlessArgs, killByCommandLine, scratchPath, startPg, tmpLog,
} from "./pg-env.js";

// 分相配置: main 与 sim 两相的服务栈串行运行 (单写者纪律), HTTP/WEB 端口
// 沿 vite 代理写死口径 (8080/5173) 复用; PG/CDP/沙箱/scratch 按相隔离。
const PHASE = process.env["UI2_PHASE"] ?? "main";
const IS_SIM = PHASE === "sim-flaky" || PHASE === "sim-broken";
const PG_PORT = IS_SIM ? 55444 : 55443;
// scratch 落测试盘面根 (pg-env scratchPath): 不占 tmpfs — /tmp 为 512MB tmpfs 且多线共用,
// 曾因写满触发 PG PANIC (run5/run8 环境面根因)
const SCRATCH = scratchPath(IS_SIM ? "atoms-uifull2-sim-scratch" : "atoms-uifull2-scratch");
const DATA_DIR = path.join(SCRATCH, "pgdata");
const PG_LOG = tmpLog(IS_SIM ? "atoms-pg-uifull2-sim.log" : "atoms-pg-uifull2.log");
const HTTP_PORT = 8080;
const WEB_PORT = 5173;
const CDP_PORT = IS_SIM ? 9226 : 9225;
const BASE = `http://127.0.0.1:${HTTP_PORT}`;
const WEB = `http://localhost:${WEB_PORT}`;
const PROJECTS_DIR = path.join(SCRATCH, "projects");
const CHROME_PROFILE = path.join(SCRATCH, "chrome");
const FIXTURES = scratchPath("uifull-fixtures"); // 上传夹具 (须为浏览器可读的真实绝对路径)
const DB_URL = `postgres://postgres@127.0.0.1:${PG_PORT}/${IS_SIM ? "atoms_ui2_sim" : "atoms_ui2"}`;
const WEB_DIR = path.join(REPO_ROOT, "apps", "web");
const SHOTS = path.join(REPO_ROOT, "docs", "ui-fullchain2", "shots");
const RESULTS = path.join(REPO_ROOT, "docs", "ui-fullchain2", "results.json");
const SMOKE_TIMINGS = path.join(REPO_ROOT, "docs", "ui-fullchain2", "smoke-timings.json");
const SANDBOX_START = IS_SIM ? "19600" : "19500";
const SANDBOX_END = IS_SIM ? "19699" : "19599";
const SERVER_ENTRY = IS_SIM ? "tests/ui-sim-server.ts" : "src/index.ts";
const CHROME = chromeBin();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------- 结果记账 (增量落盘) ----------------
interface PointResult { id: string; result: "pass" | "fail" | "untested"; detail?: string; shot?: string }
const results: PointResult[] = [];
async function record(id: string, ok: boolean | null, detail?: string, shot?: string): Promise<void> {
  const r: PointResult = { id, result: ok === null ? "untested" : ok ? "pass" : "fail", detail, shot };
  const i = results.findIndex((x) => x.id === id);
  if (i >= 0) results[i] = r; else results.push(r);
  console.log(`  ${r.result.toUpperCase()} ${id}${detail ? ` — ${detail}` : ""}`);
  await writeFile(RESULTS, JSON.stringify(results, null, 2));
}

// ---------------- CDP 客户端 ----------------
interface CdpMsg { id?: number; method?: string; params?: Record<string, unknown>; sessionId?: string }
class Cdp {
  private ws!: WebSocket;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  dialogs: string[] = [];
  async connect(): Promise<void> {
    const ver = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json()) as { webSocketDebuggerUrl: string };
    this.ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise<void>((res, rej) => {
      this.ws.addEventListener("open", () => res(), { once: true });
      this.ws.addEventListener("error", () => rej(new Error("ws error")), { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data)) as CdpMsg & { result?: Record<string, unknown>; error?: { message: string } };
      if (m.id !== undefined && this.pending.has(m.id)) {
        const p = this.pending.get(m.id)!;
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result ?? {});
      }
      if (m.method === "Page.javascriptDialogOpening") {
        this.dialogs.push(String((m.params as { message?: string })?.message ?? ""));
        void this.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId).catch(() => undefined);
      }
    });
  }
  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  async ev<T>(expr: string, sessionId?: string): Promise<T> {
    const inApp = sessionId === "__app__";
    const r = await this.send("Runtime.evaluate", {
      expression: expr, awaitPromise: true, returnByValue: true,
      ...(inApp ? { contextId: appContextId ?? undefined } : {}),
    }, inApp ? pageSession : sessionId ?? pageSession) as { result?: { value?: T; subtype?: string }; exceptionDetails?: { text?: string; exception?: { description?: string } } };
    if (r.exceptionDetails) {
      throw new Error(`evaluate failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? "?"}`);
    }
    return r.result?.value as T;
  }
}

// ---------------- 页面操作助手 (主页面 session 可省) ----------------
let cdp: Cdp;
let pageSession: string | undefined;
let appContextId: number | null = null;

const bodyText = (s?: string) => cdp.ev<string>("document.body ? document.body.innerText : ''", s);
async function waitText(substr: string, timeoutMs = 60000, s?: string): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if ((await bodyText(s)).includes(substr)) return true; } catch { /* 页面切换中 */ }
    await sleep(400);
  }
  return false;
}
async function waitGone(substr: string, timeoutMs = 30000, s?: string): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (!(await bodyText(s)).includes(substr)) return true; } catch { return true; }
    await sleep(400);
  }
  return false;
}
/** 按可见文字点按钮/可点元素 (精确优先) */
async function clickText(text: string, s?: string, exact = false): Promise<boolean> {
  return cdp.ev<boolean>(`(() => {
    // 不可见元素 (display:none 等) 的 innerText 在 headless 下仍可能非空, 必须先按可见性过滤,
    // 否则会误点隐藏的「取消编辑」之类按钮 (A04 实测: 点编辑实际命中隐藏的取消编辑)
    const els = [...document.querySelectorAll('button, a, [role="tab"], li, label')].filter((e) => e.getClientRects().length > 0);
    const t = ${JSON.stringify(text)};
    const match = (e) => ${exact ? "e.innerText && e.innerText.trim() === t" : "e.innerText && e.innerText.includes(t)"};
    // 优先真正的可点元素 (button/a/tab), 避免点中包裹层 li — 点 li 不会触发子 button 的 onClick
    const hit = els.filter((e) => match(e) && (e.tagName === 'BUTTON' || e.tagName === 'A' || e.getAttribute('role') === 'tab'))
      .find((e) => !e.disabled) ?? els.find((e) => match(e));
    // disabled 按钮的合成 click 是静默空转 (busy 窗口): 视为未点中, 让重试环等窗口过去
    if (!hit || hit.disabled) return false;
    hit.scrollIntoView({ block: 'center' });
    hit.click();
    return true;
  })()`, s);
}
/** 状态切换后元素可能迟到数百毫秒渲染, 单次点击落空不等于产品缺陷: 轮询重试点击 */
/** 真实按键 (CDP 输入通道, 落在当前焦点元素上; 合成 KeyboardEvent 不走浏览器默认行为, 不算数)。 */
const KEY_CODES: Record<string, number> = {
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Escape: 27, Home: 36, End: 35,
};
async function pressKey(key: string): Promise<void> {
  const vk = KEY_CODES[key];
  if (vk === undefined) throw new Error(`pressKey: 未登记的键 ${key}`);
  for (const type of ["rawKeyDown", "keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }, pageSession);
  }
  await sleep(200);
}
async function clickTextRetry(text: string, timeoutMs = 25000, s?: string): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await clickText(text, s)) return true;
    await sleep(400);
  }
  return false;
}
/** 等待计划确认面的确认按钮真实渲染 (headline 先行, 卡片数据随后, 两者有时差) */
async function waitApprovalCard(timeoutMs = 90000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ok = await cdp.ev<boolean>(`(() => {
      const c = document.querySelector('.approval-card');
      return !!c && [...c.querySelectorAll('button')].some((b) => b.innerText.includes('确认, 开始搭建'));
    })()`).catch(() => false);
    if (ok) return true;
    await sleep(400);
  }
  return false;
}
/** 等待发布成功面 (.publish-live) 与「打开应用」真实挂载, 避免误命中时间线 SSE 文本 */
async function waitPublishLive(timeoutMs = 60000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ok = await cdp.ev<boolean>(`(() => {
      const el = document.querySelector('.publish-live');
      return !!el && el.getClientRects().length > 0 && el.innerText.includes('打开应用');
    })()`).catch(() => false);
    if (ok) return true;
    await sleep(300);
  }
  return false;
}
async function setField(selector: string, value: string, s?: string): Promise<boolean> {
  const ok = await cdp.ev<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.focus();
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`, s);
  return ok;
}
async function fieldValue(selector: string, s?: string): Promise<string> {
  return cdp.ev<string>(`document.querySelector(${JSON.stringify(selector)})?.value ?? ''`, s);
}
async function disabledOf(text: string, s?: string): Promise<boolean | null> {
  return cdp.ev<boolean | null>(`(() => {
    const els = [...document.querySelectorAll('button')];
    const hit = els.find((e) => e.innerText && e.innerText.includes(${JSON.stringify(text)}));
    return hit ? hit.disabled : null;
  })()`, s);
}
async function shot(name: string): Promise<string> {
  const r = await cdp.send("Page.captureScreenshot", { format: "png" }, pageSession) as { data?: string };
  const file = path.join(SHOTS, `${name}.png`);
  if (r.data) await writeFile(file, Buffer.from(r.data, "base64"));
  return `shots/${name}.png`;
}
async function navigate(url: string): Promise<void> {
  await cdp.send("Page.navigate", { url }, pageSession);
  await sleep(600);
}
/** 预览 iframe 的求值入口。iframe 指向平台反代路径 /p/<访问键>/ 且带
 *  sandbox; 它是否另起进程取决于浏览器 (完整版 Chrome 对 sandbox 帧做
 *  进程隔离, headless-shell 不做), 两种都认:
 *  - 同进程: Page.getFrameTree 定位子帧 + createIsolatedWorld, 以 "__app__"
 *    哨兵走该上下文求值;
 *  - 独立进程: 帧是单独的 iframe target, 附着后以其 sessionId 求值。 */
const APP_FRAME_URL = new RegExp("/p/[0-9a-f]{8}-[0-9a-f]{16}/");
const appFrameSessions = new Map<string, string>();
async function appSession(): Promise<string | null> {
  const tree = await cdp.send("Page.getFrameTree", {}, pageSession) as {
    frameTree?: { frame: { id: string; url: string }; childFrames?: unknown[] };
  };
  let frameId: string | null = null;
  const walk = (n: { frame: { id: string; url: string }; childFrames?: unknown[] }): void => {
    if (n !== tree.frameTree && APP_FRAME_URL.test(n.frame.url)) frameId = n.frame.id;
    for (const c of (n.childFrames ?? []) as typeof n[]) walk(c);
  };
  if (tree.frameTree) walk(tree.frameTree);
  if (frameId) {
    const w = await cdp.send("Page.createIsolatedWorld", {
      frameId, worldName: "atoms-ui-test", grantUniveralAccess: true,
    }, pageSession) as { executionContextId?: number };
    if (!w.executionContextId) return null;
    appContextId = w.executionContextId;
    return "__app__";
  }
  const { targetInfos } = await cdp.send("Target.getTargets") as {
    targetInfos?: { targetId: string; type: string; url: string }[];
  };
  const target = (targetInfos ?? []).find((t) => t.type === "iframe" && APP_FRAME_URL.test(t.url));
  if (!target) return null;
  let sid = appFrameSessions.get(target.targetId);
  if (!sid) {
    const att = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true }) as { sessionId?: string };
    if (!att.sessionId) return null;
    sid = att.sessionId;
    appFrameSessions.set(target.targetId, sid);
  }
  return sid;
}
async function waitAppSession(timeoutMs = 30000): Promise<string | null> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await appSession();
    if (s) {
      try { if (await cdp.ev<boolean>("!!document.querySelector('form')", s)) return s; } catch { /* 未就绪 */ }
    }
    await sleep(500);
  }
  return null;
}

// ---------------- 场景助手 ----------------
const headline = () => cdp.ev<string>("document.querySelector('.status-headline')?.innerText ?? ''");
async function waitHeadline(text: string, timeoutMs = 90000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if ((await headline()).includes(text)) return true; } catch { /* 切换中 */ }
    await sleep(250);
  }
  return false;
}
async function goHome(): Promise<void> {
  await navigate(WEB + "/");
  await waitText("说一句话, 做出一个应用", 30000);
}
/** 当前项目 id (经页面自身 API 上下文读取, 仅供夹具定位, 不作断言面) */
async function currentProjectIdByName(name: string): Promise<string | null> {
  return cdp.ev<string | null>(`(async () => {
    const r = await fetch('/api/projects');
    const j = await r.json();
    const hit = (j.data.items || []).find((p) => p.name === ${JSON.stringify(name)});
    return hit ? hit.id : null;
  })()`);
}
/** 走完审批直到完成 (autoApprove 关闭时; F-UI-01 合并确认口径下
 * 一次确认即全程, 循环内的点击只作兜底) */
async function approveToDone(timeoutMs = 240000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const h = await headline().catch(() => "");
    if (h.includes("做好了")) return true;
    if (h.includes("这次没做成") || h.includes("已经停下来了")) return false;
    if (h.includes("请你确认")) { await clickText("确认, 开始搭建"); await sleep(800); continue; }
    await sleep(600);
  }
  return false;
}

// ---------------- 跨场景状态 (供 T-DESIGN-01 / M02b / T-A11Y-03 汇总) ----------------
const primaryCounts: Record<string, number> = {};
let prdConfirmAccOk = false;
let anywayReasonHeightOk = false;

async function countVisiblePrimaryButtons(): Promise<number> {
  return cdp.ev<number>(`(() => {
    return [...document.querySelectorAll('button.primary')].filter((b) => {
      if (b.getClientRects().length === 0) return false;
      const st = getComputedStyle(b);
      return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0;
    }).length;
  })()`);
}

async function checkHomeQuotaDisplay(): Promise<void> {
  const q = await cdp.ev<{ text: string; monoCount: number }>(`(() => {
    const el = document.querySelector('.page-head-user');
    return {
      text: el ? el.innerText.replace(/\\s+/g, ' ').trim() : '',
      monoCount: el ? el.querySelectorAll('.mono').length : 0,
    };
  })()`);
  const matched = /今天的使用量约\s*¥\d+\.\d{2}\s*\/\s*限额\s*¥\d+\.\d{2}/.test(q.text);
  await record("H15", matched && q.monoCount >= 2,
    `首页页眉额度与限额等宽展示 (mono=${q.monoCount}, text='${q.text}')`);
}

async function checkWorkspacePlatformBadge(): Promise<void> {
  const badge = await cdp.ev<{ visible: boolean; text: string }>(`(() => {
    const el = document.querySelector('.rail-platform');
    if (!el || el.getClientRects().length === 0) return { visible: false, text: '' };
    return { visible: true, text: el.innerText.replace(/\\s+/g, ' ').trim() };
  })()`);
  const ok = badge.visible && (badge.text.includes("演示模式") || badge.text.includes("当前引擎："));
  await record("L15", ok, `直达工作区保留模式/引擎标识 (visible=${badge.visible}, text='${badge.text}')`);
}

async function checkPrdConfirmAcceptance(): Promise<boolean> {
  return cdp.ev<boolean>(`(() => {
    const c = document.querySelector('.approval-card');
    if (!c) return false;
    const txt = c.innerText;
    const hasFeat = txt.includes('包含的功能');
    const hasAcc = txt.includes('做好后会这样检查');
    const lis = c.querySelectorAll('.plan-list li').length;
    const noEars = !/\\b(WHEN|THE APP SHALL|SHALL)\\b/i.test(txt);
    return hasFeat && hasAcc && lis >= 2 && noEars;
  })()`);
}

async function verifyRejectedFeedbackPersisted(expected: string): Promise<boolean> {
  return cdp.ev<boolean>(`(async () => {
    const m = /^\\/projects\\/([0-9a-f]{8})/.exec(location.pathname);
    if (!m) return false;
    const dRes = await fetch('/api/projects/' + m[1] + '/detail');
    const dJson = await dRes.json();
    const runId = dJson?.data?.lastRunId ?? dJson?.data?.activeRun?.id;
    if (!runId) return false;
    const rRes = await fetch('/api/projects/' + m[1] + '/runs/' + runId);
    const rJson = await rRes.json();
    const list = rJson?.data?.approvals || [];
    return list.some((a) => a.decision === 'reject' && a.feedback === ${JSON.stringify(expected)});
  })()`);
}

async function checkDoneFactsAndArchive(): Promise<void> {
  const archOk = await cdp.ev<boolean>(`(() => {
    const p = document.querySelector('.plan-card');
    if (!p) return false;
    const txt = p.innerText;
    const hasAcc = txt.includes('做好后会这样检查');
    const lis = p.querySelectorAll('.plan-list li').length;
    const noEars = !/\\b(WHEN|THE APP SHALL|SHALL)\\b/i.test(txt);
    return hasAcc && lis >= 2 && noEars;
  })()`);
  await record("M02b", prdConfirmAccOk && archOk,
    `计划确认卡与归档卡均呈人话验收标准且零 WHEN/SHALL 泄露 (确认卡=${prdConfirmAccOk}, 归档卡=${archOk})`);
  const facts = await cdp.ev<{ visible: boolean; text: string }>(`(() => {
    const el = document.querySelector('.timeline-facts');
    if (!el || el.getClientRects().length === 0) return { visible: false, text: '' };
    return { visible: true, text: el.innerText.replace(/\\s+/g, ' ').trim() };
  })()`);
  const durOk = /总耗时\s*(\d+(\.\d+)?\s*秒|\d+\s*分\s*\d+\s*秒)/.test(facts.text) && !facts.text.includes("NaN");
  const stepOk = /完成\s*[1-9]\d*\s*步/.test(facts.text);
  await record("M16", facts.visible && durOk && stepOk,
    `完成态事实小结 (text='${facts.text}', durOk=${durOk}, stepOk=${stepOk})`);
}

async function checkGeneratedAppUi16(s: string): Promise<void> {
  const ops = await cdp.ev<{ gapOk: boolean; minH: number; detail: string }>(`(() => {
    const tr = document.querySelector('#rows tr');
    const btns = tr ? [...tr.querySelectorAll('.ops button')] : [];
    if (btns.length < 2) return { gapOk: false, minH: 0, detail: 'buttons=' + btns.length };
    const r0 = btns[0].getBoundingClientRect();
    const r1 = btns[1].getBoundingClientRect();
    const hGap = r1.left - r0.right;
    const vGap = r1.top - r0.bottom;
    const minH = Math.min(r0.height, r1.height);
    return { gapOk: hGap >= 5 || vGap >= 5, minH, detail: 'hGap=' + Math.round(hGap) + ',minH=' + Math.round(minH) };
  })()`, s);
  const dialogsBefore = cdp.dialogs.length;
  await setField("input[name='title']", "内联反馈检验项", s);
  await clickText("新增任务", s);
  await waitText("内联反馈检验项", 20000, s);
  const fbText = await cdp.ev<string>(`(() => {
    const el = document.querySelector('#feedback');
    return el && !el.hidden ? el.textContent.trim() : '';
  })()`, s);
  await cdp.ev<boolean>(`(() => {
    const inp = document.querySelector("input[name='title']");
    if (inp) inp.removeAttribute('required');
    return !!inp;
  })()`, s);
  await setField("input[name='title']", "", s);
  await clickText("新增任务", s);
  let errText = "";
  for (let i = 0; i < 20 && !errText; i++) {
    errText = await cdp.ev<string>(`(() => {
      const el = document.querySelector('#errBox');
      return el && !el.hidden ? el.textContent.trim() : '';
    })()`, s);
    if (!errText) await sleep(200);
  }
  await cdp.ev<boolean>(`(() => {
    const inp = document.querySelector("input[name='title']");
    if (inp) inp.setAttribute('required', '');
    return !!inp;
  })()`, s);
  const noAlert = cdp.dialogs.length === dialogsBefore;
  const ok = ops.gapOk && ops.minH >= 35 && fbText.includes("已新增") && errText.length > 0 && noAlert;
  await record("A10", ok,
    `生成应用 UI-16: 按钮间距(${ops.detail}), 成功提示='${fbText}', 内联报错='${errText.slice(0, 30)}', 无alert=${noAlert}`);
}

async function checkPublishContrast(): Promise<void> {
  const res = await cdp.ev<{ ratio: number; fg: string; bg: string }>(`(() => {
    const parse = (c) => {
      const m = /rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/.exec(c || '');
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
    };
    const lum = ([r, g, b]) => {
      const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const live = document.querySelector('.publish-live');
    const muted = document.querySelector('.publish-live .muted');
    if (!live || !muted) return { ratio: 0, fg: '', bg: '' };
    const fg = getComputedStyle(muted).color;
    const bg = getComputedStyle(live).backgroundColor;
    const l1 = lum(parse(fg));
    const l2 = lum(parse(bg));
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    return { ratio: Math.round(ratio * 100) / 100, fg, bg };
  })()`);
  await record("T-A11Y-02", res.ratio >= 4.5,
    `.publish-live .muted 实测对比度=${res.ratio}:1 (fg=${res.fg}, bg=${res.bg}, 要求>=4.5:1)`);
}

async function checkPublishDiffFlow(): Promise<void> {
  await setField("textarea[aria-label='说出你想做的应用']", "在待办应用里新增一个标签字段 tag, 类型文本, 展示名 标签");
  await clickTextRetry("开始生成");
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    const h = await headline().catch(() => "");
    if (h && !h.includes("做好了")) break;
    await sleep(400);
  }
  const built = await approveToDone(240000);
  await clickText("版本");
  await sleep(800);
  const diff = await cdp.ev<{ visible: boolean; text: string }>(`(() => {
    const el = document.querySelector('.publish-diff');
    if (!el || el.getClientRects().length === 0) return { visible: false, text: '' };
    return { visible: true, text: el.innerText.replace(/\\s+/g, ' ').trim() };
  })()`);
  const diffShot = await shot("D-publish-diff");
  const hasSummary = diff.visible && diff.text.includes("相对当前线上第") && diff.text.includes("新增记录项「标签」");
  await clickTextRetry("发布第");
  let diffCleared = false;
  for (let i = 0; i < 40 && !diffCleared; i++) {
    diffCleared = await cdp.ev<boolean>("!document.querySelector('.publish-diff')");
    if (!diffCleared) await sleep(500);
  }
  await record("R16", built && hasSummary && diffCleared,
    `发布前版本差异对比: 可见=${diff.visible}, 含新增字段说明=${hasSummary}, 发布新版后收起=${diffCleared}`, diffShot);
}

async function checkReducedMotionAndControls(): Promise<void> {
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  }, pageSession);
  await setField("textarea[aria-label='说出你想做的应用']", "@");
  await waitText("这一轮由这位带头", 15000);
  const rm = await cdp.ev<{ bf: string; wbf: string; bg: string }>(`(() => {
    const p = document.querySelector('.mention-popup');
    if (!p) return { bf: '', wbf: '', bg: '' };
    const st = getComputedStyle(p);
    return { bf: st.backdropFilter || 'none', wbf: st.webkitBackdropFilter || 'none', bg: st.backgroundColor };
  })()`);
  await setField("textarea[aria-label='说出你想做的应用']", "");
  await cdp.send("Emulation.setEmulatedMedia", { features: [] }, pageSession);
  await record("T-A11Y-01", rm.bf === "none" && rm.wbf === "none" && rm.bg === "rgb(255, 255, 255)",
    `prefers-reduced-motion: reduce 降级 .mention-popup (backdropFilter=${rm.bf}, bg=${rm.bg})`);

  const ctrl = await cdp.ev<{ minH: number; pickerText: string; noEng: boolean }>(`(() => {
    const sels = ['.example-row .chip', '.file-picker', ".req-form button[type='submit']"];
    const hs = sels.flatMap((s) => [...document.querySelectorAll(s)]
      .filter((e) => e.getClientRects().length > 0)
      .map((e) => e.getBoundingClientRect().height));
    const wrap = document.querySelector('.file-picker-wrap');
    const txt = wrap ? wrap.innerText.trim() : '';
    return {
      minH: hs.length ? Math.min(...hs) : 0,
      pickerText: txt,
      noEng: !/Choose File|No file chosen/i.test(txt),
    };
  })()`);
  await record("T-A11Y-03", ctrl.minH >= 39.5 && anywayReasonHeightOk && ctrl.pickerText.includes("选择参考文件") && ctrl.noEng,
    `主要控件高度>=40px (min=${Math.round(ctrl.minH)}px, anywayRadio>=40px=${anywayReasonHeightOk}) 且无英文 Choose File`);

  const entries = Object.entries(primaryCounts);
  const allOneOrLess = entries.length >= 4 && entries.every(([, n]) => n <= 1);
  await record("T-DESIGN-01", allOneOrLess,
    `各工作区状态可见 button.primary <= 1: ${entries.map(([k, v]) => `${k}=${v}`).join(", ")}`);
}

async function checkMobileClarifyAbovePreview(): Promise<boolean> {
  await goHome();
  await setField("input[aria-label='空项目名称']", "移动澄清顺序测试项目");
  await clickText("新建空项目");
  await waitText("移动澄清顺序测试项目", 20000);
  await clickText("移动澄清顺序测试项目");
  await waitText("还没有对话", 20000);
  await setField("textarea[aria-label='说出你想做的应用']", "做个留言板");
  await clickTextRetry("开始生成");
  const shown = await waitText("Mike 想先问你一下", 60000);
  if (!shown) return false;
  return cdp.ev<boolean>(`(() => {
    window.scrollTo(0, 0);
    const box = document.querySelector('.clarify-box');
    const side = document.querySelector('.ws-side');
    if (!box || !side || box.getClientRects().length === 0) return false;
    const bt = box.getBoundingClientRect().top + window.scrollY;
    const st = side.getBoundingClientRect().top + window.scrollY;
    return bt < st && document.documentElement.scrollWidth <= 391;
  })()`);
}

// ---------------- 场景 M15: 时间线自动跟随与暂停 (B21) ----------------
async function scenarioAutoFollow(): Promise<void> {
  console.log("\n[场景 M15] 时间线自动跟随与回到最新");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 380, deviceScaleFactor: 1, mobile: false }, pageSession);
  try {
    await goHome();
    await setField("input[aria-label='空项目名称']", "时间线跟随测试项目");
    await clickText("新建空项目");
    await waitText("时间线跟随测试项目", 20000);
    await clickText("时间线跟随测试项目");
    await waitText("还没有对话", 20000);
    await cdp.ev<boolean>("(() => { const c = document.querySelector('.switch-row input[type=checkbox]'); if (c && !c.checked) c.click(); return !!c && c.checked; })()");
    await setField("textarea[aria-label='说出你想做的应用']", "做一个记账本应用, 可以记录收入和支出, 并统计总额");
    await clickText("开始生成");
    let autoFollowed = false;
    let pausedNoJump = false;
    let btnAppeared = false;
    let btnReturned = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 120000 && !btnAppeared) {
      const st = await cdp.ev<{ sh: number; ch: number; top: number; hasBtn: boolean }>(`(() => {
        const m = document.querySelector('.ws-main');
        return {
          sh: m ? m.scrollHeight : 0,
          ch: m ? m.clientHeight : 0,
          top: m ? m.scrollTop : 0,
          hasBtn: !!document.querySelector('.follow-latest-btn'),
        };
      })()`).catch(() => ({ sh: 0, ch: 0, top: 0, hasBtn: false }));
      if (!autoFollowed && st.sh > st.ch + 60 && st.top > 0) {
        autoFollowed = true;
        await cdp.ev<boolean>("(() => { const m = document.querySelector('.ws-main'); if (!m) return false; m.scrollTo({ top: 0, behavior: 'instant' }); m.dispatchEvent(new Event('scroll')); return true; })()");
      } else if (autoFollowed && st.hasBtn) {
        btnAppeared = true;
        pausedNoJump = st.top <= 16;
      }
      if (!btnAppeared) await sleep(80);
    }
    if (btnAppeared) {
      await cdp.ev<boolean>("(() => { const b = document.querySelector('.follow-latest-btn'); if (!b) return false; b.click(); return true; })()");
      for (let i = 0; i < 25 && !btnReturned; i++) {
        await sleep(150);
        btnReturned = await cdp.ev<boolean>(`(() => {
          const m = document.querySelector('.ws-main');
          const gone = !document.querySelector('.follow-latest-btn');
          const nearBottom = !!m && (m.scrollHeight - m.scrollTop - m.clientHeight <= 64);
          return gone && nearBottom;
        })()`);
      }
    }
    await waitHeadline("做好了", 180000);
    await record("M15", autoFollowed && btnAppeared && pausedNoJump && btnReturned,
      `时间线自动跟随=${autoFollowed}, 上滚暂停不抢回=${pausedNoJump}, 出现回到最新=${btnAppeared}, 点击回底=${btnReturned}`,
      await shot("M15-autofollow"));
  } finally {
    await cdp.send("Emulation.clearDeviceMetricsOverride", {}, pageSession);
  }
}

async function checkOneClickReviseFlow(resubmit: () => Promise<boolean>): Promise<void> {
  const ready = await resubmit();
  if (!ready) { await record("M04c", false, "重拟前置计划确认面未出现"); return; }
  const oldRunId = await cdp.ev<string | null>(`(async () => {
    const m = /^\\/projects\\/([0-9a-f]{8})/.exec(location.pathname);
    if (!m) return null;
    const d = await (await fetch('/api/projects/' + m[1] + '/detail')).json();
    return d?.data?.activeRun?.id ?? d?.data?.lastRunId ?? null;
  })()`);
  const fb = "加一个来源字段";
  await setField("input[aria-label='修改意见（可选）']", fb);
  await sleep(250);
  const clicked = await clickTextRetry("按修改意见重拟", 10000);
  let newRunId: string | null = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    const cur = await cdp.ev<string | null>(`(async () => {
      const m = /^\\/projects\\/([0-9a-f]{8})/.exec(location.pathname);
      if (!m) return null;
      const d = await (await fetch('/api/projects/' + m[1] + '/detail')).json();
      return d?.data?.activeRun?.id ?? null;
    })()`).catch(() => null);
    if (cur && cur !== oldRunId) { newRunId = cur; break; }
    await sleep(400);
  }
  const newCard = !!newRunId && await waitApprovalCard(90000);
  const checkRes = await cdp.ev<{ oldCancelled: boolean; reqHasFb: boolean; cardHasFb: boolean }>(`(async () => {
    const m = /^\\/projects\\/([0-9a-f]{8})/.exec(location.pathname);
    if (!m || !${JSON.stringify(oldRunId)} || !${JSON.stringify(newRunId)}) {
      return { oldCancelled: false, reqHasFb: false, cardHasFb: false };
    }
    const o = await (await fetch('/api/projects/' + m[1] + '/runs/' + ${JSON.stringify(oldRunId)})).json();
    const n = await (await fetch('/api/projects/' + m[1] + '/runs/' + ${JSON.stringify(newRunId)})).json();
    const txt = document.querySelector('.approval-card')?.innerText ?? '';
    return {
      oldCancelled: o?.data?.run?.status === 'cancelled',
      reqHasFb: String(n?.data?.run?.requirement ?? '').includes(${JSON.stringify(fb)}),
      cardHasFb: txt.includes('来源') || txt.includes(${JSON.stringify(fb)}),
    };
  })()`);
  await record("M04c", clicked && newCard && checkRes.oldCancelled && checkRes.reqHasFb && checkRes.cardHasFb,
    `按修改意见重拟: 点击=${clicked}, 旧轮取消=${checkRes.oldCancelled}, 自动起新轮并融入意见=${checkRes.reqHasFb && checkRes.cardHasFb}`,
    await shot("B-revise-feedback"));
  if (newCard) {
    await clickTextRetry("这份不对, 重写");
    await waitHeadline("已经停下来了", 60000);
  }
}

async function checkSourceInspectorFlow(): Promise<void> {
  const clicked = await cdp.ev<boolean>(`(() => {
    const card = document.querySelector('.version-card');
    const btn = card && [...card.querySelectorAll('button')].find((b) => b.innerText.includes('查看源码'));
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  const switched = clicked && await waitText("生成源码与数据结构", 15000);
  let loaded = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 20000 && !loaded) {
    loaded = await cdp.ev<boolean>("!!document.querySelector('.source-code-box') && document.querySelectorAll('.source-pill').length >= 3").catch(() => false);
    if (!loaded) await sleep(300);
  }
  const pills = await cdp.ev<string[]>("[...document.querySelectorAll('.source-pill')].map((b) => b.innerText.trim())");
  const hasCopy = await cdp.ev<boolean>("[...document.querySelectorAll('.source-inspector button')].some((b) => b.innerText.includes('复制源码'))");
  const hasCore = ["app.json", "db/schema.sql", "web/index.html"].every((p) => pills.includes(p));
  await clickText("db/schema.sql", undefined, true);
  await sleep(300);
  const schemaText = await cdp.ev<string>("document.querySelector('.source-code-box')?.innerText ?? ''");
  await clickText("web/index.html", undefined, true);
  await sleep(300);
  const htmlText = await cdp.ev<string>("document.querySelector('.source-code-box')?.innerText ?? ''");
  const onRecordsTab = await cdp.ev<boolean>("document.querySelector('#tab-records')?.getAttribute('aria-selected') === 'true'");
  await record("R17", switched && loaded && onRecordsTab && hasCore && hasCopy && /create table/i.test(schemaText) && /<html|<!doctype html/i.test(htmlText),
    `查看源码检视器: 切至详细记录=${onRecordsTab}, 核心文件=${hasCore} (${pills.join(",")}), 复制源码按钮=${hasCopy}`,
    await shot("B-source-inspector"));
  await clickText("版本");
  await sleep(400);
}

async function checkGeneratedAppKpiToolbar(s: string): Promise<void> {
  const beforeKpi = await cdp.ev<string>("document.querySelector('#kpiStrip')?.innerText ?? ''", s);
  await setField("input[name='item']", "晚餐聚餐", s);
  await setField("input[name='amount']", "44.5", s);
  await setField("input[name='category']", "餐饮", s);
  await setField("input[name='spent_on']", "2026-12-15", s);
  await cdp.ev<boolean>("(() => { const b = document.querySelector('form button[type=submit]'); if (b) { b.click(); return true; } return false; })()", s);
  const row2Ok = await waitText("晚餐聚餐", 20000, s);
  const afterKpi = await cdp.ev<string>("document.querySelector('#kpiStrip')?.innerText ?? ''", s);
  const kpiUpdated = beforeKpi.includes("共 1 条") && afterKpi.includes("共 2 条") && afterKpi.includes("70");
  await setField("#searchInput", "晚餐聚餐", s);
  await sleep(300);
  const filtered = await cdp.ev<{ count: number; text: string }>(`(() => {
    const rows = [...document.querySelectorAll('#rows tr')];
    return { count: rows.length, text: rows.map((r) => r.innerText).join(' ') };
  })()`, s);
  await setField("#searchInput", "", s);
  await sleep(300);
  const restored = await cdp.ev<number>("document.querySelectorAll('#rows tr').length", s);
  const hasExport = await cdp.ev<boolean>("!!document.querySelector('#toolbar #exportCsvBtn') && document.querySelector('#exportCsvBtn').innerText.includes('导出 CSV')", s);
  const searchOk = filtered.count === 1 && filtered.text.includes("晚餐聚餐") && !filtered.text.includes("午餐") && restored === 2;
  await record("A12", row2Ok && kpiUpdated && searchOk && hasExport,
    `生成应用实时工作台: KPI统计动态更新=${kpiUpdated}, 工具栏搜索过滤=${searchOk}, 导出CSV按钮=${hasExport}`,
    await shot("E-kpi-toolbar"));
}

async function checkMobileSymmetryAndTray(): Promise<void> {
  const layout = await cdp.ev<{
    trayOk: boolean;
    twoCol: boolean;
    equalWidth: boolean;
    detail: string;
  }>(`(() => {
    const tray = document.querySelector('.hero-tray');
    const inp = document.querySelector('.hero-tray .hero-input');
    const cards = [...document.querySelectorAll('.example-grid .example-card')];
    if (!tray || !inp || cards.length !== 4) {
      return { trayOk: false, twoCol: false, equalWidth: false, detail: 'missing elements: cards=' + cards.length };
    }
    const tr = tray.getBoundingClientRect();
    const ir = inp.getBoundingClientRect();
    const trayOk = tr.width >= ir.width + 6 && tr.height >= ir.height + 6 && ir.left > tr.left && ir.top > tr.top;
    const rs = cards.map((c) => c.getBoundingClientRect());
    const row1Same = Math.abs(rs[0].top - rs[1].top) <= 2;
    const row2Same = Math.abs(rs[2].top - rs[3].top) <= 2;
    const twoRows = rs[2].top > rs[0].bottom;
    const equalWidth = Math.abs(rs[0].width - rs[1].width) <= 2 && Math.abs(rs[2].width - rs[3].width) <= 2;
    return {
      trayOk,
      twoCol: row1Same && row2Same && twoRows,
      equalWidth,
      detail: 'trayPad=' + Math.round(ir.left - tr.left) + 'px, cardW=' + Math.round(rs[0].width) + '/' + Math.round(rs[1].width),
    };
  })()`);
  await record("V05", layout.trayOk && layout.twoCol && layout.equalWidth,
    `移动端 Tray-in-Card (.hero-tray)=${layout.trayOk}, 对称 2x2 示例卡=${layout.twoCol && layout.equalWidth} (${layout.detail})`);
}

// ---------------- 场景 A: 首页基础 ----------------
async function scenarioHomeBasics(): Promise<void> {
  console.log("\n[场景 A] 首页基础");
  await goHome();
  const t = await bodyText();
  await record("H01", t.includes("应用工坊") && t.includes("说一句话, 做出一个应用") && !t.includes("登录"), "无登录页, 品牌与主标题呈现", await shot("A-home"));
  // 本套件的服务栈用内置示例生成器 (LLM_PROVIDER=fake): 首页须如实标明
  const demoNote = await cdp.ev<string>("document.querySelector('.demo-note')?.innerText ?? ''");
  await record("H14", demoNote.includes("演示模式") && demoNote.includes("没有接入真实大模型"), `首页标明演示模式 (${demoNote.slice(0, 30)})`);
  await checkHomeQuotaDisplay();
  await setField("textarea[aria-label='描述你想做的应用']", "我想做一个库存表, 能记录商品数量");
  await record("H02", (await disabledOf("开始做")) === false, "填写后开始做可点");
  await setField("textarea[aria-label='描述你想做的应用']", "");
  await sleep(300);
  await record("H03", (await disabledOf("开始做")) === true, "清空后开始做禁用, 空提交不可达");
  await record("H10", (await disabledOf("新建空项目")) === true, "空项目名为空时新建按钮禁用");
  await setField("input[aria-label='空项目名称']", "全链路测试空项目甲");
  await clickText("新建空项目");
  const listed = await waitText("全链路测试空项目甲", 20000);
  await record("H09", listed, "空项目新建后列表出现条目");
  const meta = await cdp.ev<boolean>(`(() => {
    const cards = [...document.querySelectorAll('.project-card')];
    const hit = cards.find((c) => c.innerText.includes('全链路测试空项目甲'));
    return !!hit && hit.innerText.includes('还没开始');
  })()`);
  await record("H11", meta, "条目呈现状态词「还没开始」, 点击进工作区", undefined);
  await clickText("全链路测试空项目甲");
  const inWs = await waitText("还没有对话", 20000);
  await record("H11b", inWs, "条目点击进入工作区 (空状态呈现)");
  const wsPath = await cdp.ev<string>("location.pathname");
  await clickText("全部应用");
  await record("L01", await waitText("我的应用", 20000), "工作区返回按钮回项目列表");
  // 工作区有自己的地址: 浏览器后退回到工作区, 前进回到列表, 地址可直接打开
  const isWsPath = new RegExp("^/projects/[0-9a-f]{8}$").test(wsPath);
  const listPath = await cdp.ev<string>("location.pathname");
  await cdp.ev<boolean>("(history.back(), true)");
  const backOk = await waitText("还没有对话", 20000) && (await cdp.ev<string>("location.pathname")) === wsPath;
  await cdp.ev<boolean>("(history.forward(), true)");
  const fwdOk = await waitText("我的应用", 20000) && (await cdp.ev<string>("location.pathname")) === "/";
  await navigate(WEB + wsPath);
  const directOk = await waitText("还没有对话", 20000) && (await bodyText()).includes("全链路测试空项目甲");
  await checkWorkspacePlatformBadge();
  primaryCounts.idle = await countVisiblePrimaryButtons();
  await record("X05", isWsPath && listPath === "/" && backOk && fwdOk && directOk,
    `工作区地址 ${wsPath}: 后退回工作区=${backOk}, 前进回列表=${fwdOk}, 地址直开=${directOk}`);
  // 打不开的地址 (不存在或不属于这个浏览器的项目): 说人话并回首页, 不停在空白页
  await navigate(WEB + "/projects/00000000");
  const noticed = await waitText("这个应用在这里打不开", 20000);
  const backHome = await waitText("说一句话, 做出一个应用", 20000) && (await cdp.ev<string>("location.pathname")) === "/";
  await record("X06", noticed && backHome, "打不开的项目地址: 呈现说明并回到首页", await shot("A-notice"));
}

// ---------------- 场景 B: 一句话主链 + 审批全流程 + 生成应用 ----------------
let appS: string | null = null;
async function runMainApprovalFlow(): Promise<boolean> {
  await goHome();
  await setField("textarea[aria-label='描述你想做的应用']", "做一个待办清单应用, 可以添加、完成和删除待办事项");
  await clickText("开始做");
  const m01 = await waitText("请你确认", 90000);
  await record("H04", m01, "一句话提交自动建项目进工作区并发起生成");
  await record("M01", await waitText("开始了", 10000), "时间线出现开始条目, 等待态呈现");
  const card = await cdp.ev<boolean>(`(() => {
    const c = document.querySelector('.approval-card');
    return !!c && c.innerText.includes('产品计划') && c.innerText.includes('搭建方案') && c.innerText.includes('确认, 开始搭建') && c.innerText.includes('这份不对, 重写');
  })()`);
  await record("M02", card, "计划确认面双摘要同屏 (计划+方案子块)/确认主按钮/驳回次级", await shot("B-approval-prd"));
  prdConfirmAccOk = await checkPrdConfirmAcceptance();
  primaryCounts.approval = await countVisiblePrimaryButtons();
  const rail = await cdp.ev<boolean>(`(() => {
    const chips = [...document.querySelectorAll('.agent-chip')];
    return chips.length === 5 && chips.some((c) => c.innerText.includes('检查员'))
      && chips.some((c) => c.innerText.includes('带头'))
      && chips.some((c) => c.classList.contains('agent-working'));
  })()`);
  await record("L02", rail, "团队 chips 五名全呈现 (含检查员, 角色集 shared 单点) 且带头与正在工作态可见");
  const resubmit = async (): Promise<boolean> => {
    await setField("textarea[aria-label='说出你想做的应用']", "做一个待办清单应用, 可以添加、完成和删除待办事项");
    await clickTextRetry("开始生成");
    return waitApprovalCard(90000);
  };
  const rejectFb = "请把优先级改成整数";
  await setField("input[aria-label='修改意见（可选）']", rejectFb);
  await clickTextRetry("这份不对, 重写");
  const rejPrd = await waitHeadline("已经停下来了", 60000);
  const rejPrdMsg = await waitText("产品计划没有通过", 20000);
  await record("M04", rejPrd && rejPrdMsg, "驳回计划后本轮收口, 呈现没有通过与可重新提交说明", await shot("B-reject-prd"));
  const fbSaved = await verifyRejectedFeedbackPersisted(rejectFb);
  await record("M04b", fbSaved, `驳回时填写修改意见并落库 (${rejectFb}, persisted=${fbSaved})`);
  await checkOneClickReviseFlow(resubmit);
  const rePrd = await resubmit();
  if (!rePrd) { await record("M03", false, "驳回后重新提交未再达计划确认面"); return false; }
  await clickTextRetry("确认, 开始搭建");
  const doneMerged = await waitHeadline("做好了", 240000);
  await record("M03", doneMerged, "一次确认后方案门自动通过, 全程无第二次确认直达完成", await shot("B-approval-merged"));
  const reenter = async (): Promise<boolean> => {
    await clickText("全部应用");
    await waitText("我的应用", 20000);
    for (let attempt = 0; attempt < 2; attempt++) {
      const clicked = await cdp.ev<boolean>(`(() => {
        const cards = [...document.querySelectorAll('.project-card')];
        const hit = cards.find((c) => (c.innerText ?? '').startsWith(${JSON.stringify("做一个待办清单应用")}));
        if (!hit) return false;
        hit.scrollIntoView({ block: 'center' });
        hit.click();
        return true;
      })()`);
      if (clicked && await waitText("说出你想做的应用", 15000)) break;
      await sleep(1000);
    }
    return waitApprovalCard(90000);
  };
  await resubmit();
  await clickTextRetry("确认, 开始搭建");
  const specFace = await reenter();
  await record("M05a", specFace, "重新进入后方案确认面呈现 (合并授权不跨页面存续)", await shot("B-approval-spec"));
  await clickTextRetry("这份不对, 重写");
  const rejSpec = await waitHeadline("已经停下来了", 60000);
  const rejSpecMsg = await waitText("搭建方案没有通过", 20000);
  await record("M05", rejSpec && rejSpecMsg, "驳回方案后本轮收口, 消息指明没有通过的是搭建方案");
  await resubmit();
  await clickTextRetry("确认, 开始搭建");
  await reenter();
  await clickTextRetry("计划也要改");
  const rejBack = await waitHeadline("已经停下来了", 60000);
  const rejBackMsg = await waitText("产品计划没有通过", 20000);
  await record("M06", rejBack && rejBackMsg, "方案面点「计划也要改」后收口, 消息指明没有通过的是产品计划");
  await resubmit();
  await clickTextRetry("确认, 开始搭建");
  const building = await waitHeadline("动手搭建", 60000).catch(() => false);
  const done = await waitHeadline("做好了", 240000);
  await record("M07", done, `确认方案后构建推进至完成 (途经动手搭建=${building})`);
  return done;
}

async function checkRightPanelTabsAndZip(): Promise<void> {
  await clickText("详细记录");
  const rec = await waitText("原始事件", 15000);
  const refreshReady = await waitText("刷新输出", 10000);
  const recCodes = await cdp.ev<boolean>(`(() => {
    const t = document.body.innerText;
    return (t.includes('run.created') || t.includes('step.'))
      && !!document.querySelector('.raw-events-box') && !!document.querySelector('.console-box')
      && t.includes('刷新输出') && t.includes('复制日志');
  })()`);
  await record("R04", rec && refreshReady && recCodes, "详细记录页签双区独立呈现原始事件码、运行输出与刷新/复制按钮");
  await clickText("版本");
  primaryCounts.version = await countVisiblePrimaryButtons();
  const vcard = await cdp.ev<boolean>(`(() => {
    const cards = [...document.querySelectorAll('.version-card')];
    const latest = cards.filter((c) => c.classList.contains('latest'));
    const older = cards.filter((c) => !c.classList.contains('latest'));
    return cards.some((c) => c.innerText.includes('第 1 版'))
      && cards.every((c) => c.innerText.includes('检查结果') && c.innerText.includes('保存位置：'))
      && latest.length === 1 && latest[0].innerText.includes('打开这一版')
      && older.every((c) => !c.innerText.includes('打开这一版') && c.innerText.includes('回到这一版'));
  })()`);
  await record("R05", vcard, "版本卡含版本号/摘要/检查词; 仅最新版可直接打开, 旧版给「回到这一版」", await shot("B-version-tab"));
  await record("R01", rec && vcard, "预览/版本/详细记录三页签可切换");
  const dl = await cdp.ev<{ links: number; cards: number; status: number; type: string; magic: string }>(`(async () => {
    const cards = [...document.querySelectorAll('.version-card')];
    const links = cards.map((c) => [...c.querySelectorAll('a')].find((a) => a.innerText.includes('下载代码'))).filter(Boolean);
    const oldest = links[0];
    if (!oldest) return { links: 0, cards: cards.length, status: 0, type: '', magic: '' };
    const r = await fetch(oldest.getAttribute('href'));
    const head = new Uint8Array(await r.arrayBuffer()).slice(0, 2);
    return { links: links.length, cards: cards.length, status: r.status, type: r.headers.get('content-type') || '', magic: String.fromCharCode(...head) };
  })()`);
  await record("R15", dl.cards >= 1 && dl.links === dl.cards && dl.status === 200 && dl.type === "application/zip" && dl.magic === "PK",
    `每张版本卡都有「下载代码」(${dl.links}/${dl.cards}), 下载得到 zip (${dl.status} ${dl.type})`);
}

async function checkTabKeyboardAndDeviceToggle(): Promise<void> {
  await cdp.ev<boolean>("(document.querySelector('#tab-version').focus(), true)");
  const tabState = () => cdp.ev<string>(`(() => {
    const sel = [...document.querySelectorAll('[role=tab]')].filter((t) => t.getAttribute('aria-selected') === 'true');
    const cur = sel[0];
    const panel = cur ? document.getElementById(cur.getAttribute('aria-controls')) : null;
    const paired = !!panel && panel.getAttribute('aria-labelledby') === cur.id;
    return sel.length + ':' + (cur ? cur.id : '') + ':' + (document.activeElement ? document.activeElement.id : '') + ':' + paired;
  })()`);
  const walk: string[] = [];
  for (const key of ["ArrowRight", "ArrowRight", "End", "Home", "ArrowLeft"]) {
    await pressKey(key);
    walk.push(await tabState());
  }
  const want = ["tab-records", "tab-preview", "tab-records", "tab-preview", "tab-records"].map((id) => `1:${id}:${id}:true`);
  await record("K01", walk.join(" ") === want.join(" "), `页签键盘漫游 (右/右回绕/End/Home/左回绕): ${walk.map((w) => w.split(":")[1]).join(" → ")}`);
  try {
    await clickTextRetry("预览");
    const frameReady = await (async () => {
      const t0 = Date.now();
      while (Date.now() - t0 < 30000) {
        if (await cdp.ev<boolean>("!!document.querySelector('.device-frame')")) return true;
        await sleep(400);
      }
      return false;
    })();
    if (!frameReady) throw new Error("预览页签切换后 device-frame 未出现");
    const w0 = await cdp.ev<number>("document.querySelector('.device-frame').getBoundingClientRect().width");
    await clickTextRetry("手机");
    await sleep(600);
    const dev = await cdp.ev<{ dev: string; w: number; pressed: boolean }>(`(() => {
      const f = document.querySelector('.device-frame');
      const mb = [...document.querySelectorAll('.device-row .seg')].find((b) => b.innerText.includes('手机'));
      return { dev: f.getAttribute('data-device'), w: f.getBoundingClientRect().width, pressed: mb?.getAttribute('aria-pressed') === 'true' };
    })()`);
    await record("R02", dev.dev === "mobile" && dev.w < w0 && dev.pressed,
      `设备切换至手机后预览框变窄 (${Math.round(w0)}→${Math.round(dev.w)}, aria-pressed=${dev.pressed})`);
    await clickTextRetry("电脑");
    await sleep(400);
  } catch (e) {
    await record("R02", false, `设备切换段异常: ${e instanceof Error ? e.message : String(e)}`);
    await clickTextRetry("预览").catch(() => undefined);
  }
}

async function runMainRightPanelChecks(done: boolean): Promise<void> {
  const planKept = await cdp.ev<boolean>(`(() => {
    const p = document.querySelector('.plan-card');
    return !!p && p.innerText.includes('产品计划') && p.innerText.includes('搭建方案');
  })()`);
  const stages = await cdp.ev<boolean>(`(() => {
    const items = [...document.querySelectorAll('.stage-scale li')];
    return items.length === 6 && items.every((li) => li.className.includes('stage-done'));
  })()`);
  await record("M08", done && planKept, "完成态保留计划+方案双摘要", await shot("B-done"));
  await checkDoneFactsAndArchive();
  await record("L03", stages, "阶段刻度六段全部完成态");
  const tl = await cdp.ev<boolean>(`(() => {
    const rows = [...document.querySelectorAll('.tl-entry')];
    return rows.length >= 8 && rows.every((r) => !/run\\.|step\\.|approval\\./.test(r.innerText));
  })()`);
  await record("M11", tl, "时间线逐条人话且无事件码");
  const convo = await cdp.ev<boolean>(`(() => {
    const msgs = [...document.querySelectorAll('.msg')];
    return msgs.some((m) => m.innerText.includes('做一个待办清单应用')) && msgs.some((m) => m.innerText.includes('Emma'));
  })()`);
  await record("L04", convo, "对话流含用户需求与智能体署名消息");
  await checkRightPanelTabsAndZip();
  await checkSourceInspectorFlow();
  await checkTabKeyboardAndDeviceToggle();
}

async function runGeneratedAppCrudChecks(): Promise<void> {
  appS = await waitAppSession(60000);
  await record("A01", !!appS && (await bodyText(appS ?? undefined)).includes("还没有记录"), "预览 iframe 内应用呈现标题带/表单/空状态");
  if (!appS) return;
  const s = appS;
  await setField("input[name='title']", "买牛奶", s);
  await clickText("新增任务", s);
  const added = await waitText("买牛奶", 20000, s);
  await record("A02", added, "新增记录后表格出现新行", await shot("B-app-added"));
  await setField("input[name='title']", "", s);
  await clickText("新增任务", s);
  await sleep(800);
  const rowsAfterInvalid = await cdp.ev<number>("document.querySelectorAll('#rows tr').length", s);
  const validity = await cdp.ev<boolean>("!document.querySelector(\"input[name='title']\").checkValidity()", s);
  await record("A03", validity && rowsAfterInvalid === 1, "必填为空被浏览器校验拦截, 未新增行");
  await setField("input[name='title']", "已完成的事项", s);
  await cdp.ev<boolean>("(() => { const c = document.querySelector(\"input[name='done']\"); if (!c.checked) c.click(); return c.checked; })()", s);
  await clickText("新增任务", s);
  const badge = await waitText("已完成的事项", 20000, s);
  const badgeOk = badge && await cdp.ev<boolean>(`[...document.querySelectorAll('#rows tr')].some((tr) => tr.innerText.includes('已完成的事项') && tr.querySelector('.badge'))`, s);
  await record("A08", !!badgeOk, "布尔字段以徽记呈现");
  const hasEdit = await cdp.ev<boolean>("[...document.querySelectorAll('button')].some((b) => b.innerText.includes('编辑'))", s);
  if (!hasEdit) {
    await record("A04", false, "生成应用行内无「编辑」按钮, 与计划承诺的新增/查看/编辑/删除不符 (editingId 为未接线死代码)");
  } else {
    await cdp.ev<boolean>(`(() => {
      const tr = [...document.querySelectorAll('#rows tr')].find((r) => r.innerText.includes('买牛奶'));
      const b = tr && [...tr.querySelectorAll('button')].find((x) => x.innerText.includes('编辑'));
      if (b) { b.click(); return true; } return false;
    })()`, s);
    await sleep(400);
    const btnAfterEdit = await cdp.ev<string>("document.querySelector('form button[type=submit]')?.innerText ?? ''", s);
    await setField("input[name='title']", "买牛奶和鸡蛋", s);
    await clickText("保存", s).catch(() => clickText("新增任务", s));
    const edited = await waitText("买牛奶和鸡蛋", 20000, s);
    const btnAfterSave = await cdp.ev<string>("document.querySelector('form button[type=submit]')?.innerText ?? ''", s);
    await record("A04", edited, `编辑回填保存后行内容更新 (点编辑后按钮=${btnAfterEdit}, 保存后按钮=${btnAfterSave})`);
  }
  const longVal = "超长待办事项标题".repeat(12);
  await setField("input[name='title']", longVal, s);
  await clickText("新增任务", s);
  const longOk = await waitText(longVal.slice(0, 20), 20000, s);
  const noOverflow = await cdp.ev<boolean>("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1", s);
  await record("A06", longOk && noOverflow, "超长值单元格换行, 应用页无横向溢出", await shot("B-app-long"));
  const before = await cdp.ev<number>("document.querySelectorAll('#rows tr').length", s);
  await cdp.ev<boolean>(`(() => {
    const tr = [...document.querySelectorAll('#rows tr')].find((r) => r.innerText.includes('已完成的事项'));
    const b = tr && [...tr.querySelectorAll('button')].find((x) => x.innerText.includes('删除'));
    if (b) { b.click(); return true; } return false;
  })()`, s);
  await sleep(1200);
  const after = await cdp.ev<number>("document.querySelectorAll('#rows tr').length", s);
  const goneRow = !(await bodyText(s)).includes("已完成的事项");
  await record("A05", goneRow && after === before - 1, "删除后该行消失");
  const xss = "<script>alert(1)</script>测试";
  await setField("input[name='title']", xss, s);
  await clickText("新增任务", s);
  const xssShown = await waitText("测试", 20000, s);
  await record("X04", xssShown && cdp.dialogs.length === 0, "特殊字符记录以纯文本呈现, 未触发脚本弹窗");
  await checkGeneratedAppUi16(s);
  await clickText("重新打开预览");
  await sleep(2500);
  appS = await waitAppSession(60000);
  const persisted = appS ? (await bodyText(appS)).includes("买牛奶") : false;
  await record("A07", persisted, "重新打开预览后此前记录仍在");
  const openWinOk = await cdp.ev<boolean>(`(() => {
    const a = [...document.querySelectorAll('.preview-foot a')].find((el) => el.innerText.includes('新窗口打开'));
    return !!a && a.getAttribute('target') === '_blank' && (a.getAttribute('href') || '').includes('/p/');
  })()`);
  await record("R03", !!appS && openWinOk, `重新打开预览后应用可交互, 含新窗口打开入口 (${openWinOk})`);
}

async function scenarioMainChain(): Promise<void> {
  console.log("\n[场景 B] 一句话主链/审批/生成应用");
  const done = await runMainApprovalFlow();
  if (!done) return;
  await runMainRightPanelChecks(done);
  await runGeneratedAppCrudChecks();
}

// ---------------- 场景 C: 迭代/回滚/@ 指定 (承场景 B 工作区) ----------------
async function runIterateRequirement(text: string): Promise<boolean> {
  await setField("textarea[aria-label='说出你想做的应用']", text);
  await clickTextRetry("开始生成");
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    const h = await headline().catch(() => "");
    if (h && !h.includes("做好了")) break;
    await sleep(500);
  }
  return approveToDone();
}

async function waitForRollbackV3(): Promise<{ hasV3: boolean; anchor: boolean }> {
  let hasV3 = false;
  let anchor = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 120000 && !(hasV3 && anchor)) {
    const t = await bodyText();
    hasV3 = t.includes("第 3 版");
    anchor = t.includes("已经回到第") && t.includes("版了");
    if (!(hasV3 && anchor)) await sleep(600);
  }
  return { hasV3, anchor };
}

async function scenarioIterateRollback(): Promise<void> {
  console.log("\n[场景 C] 对话迭代/回滚/@ 指定");
  const okV2 = await runIterateRequirement("在待办应用里新增一个优先级字段 priority, 类型整数, 展示名 优先级");
  await clickText("版本");
  await sleep(800);
  const hasV2 = (await bodyText()).includes("第 2 版");
  await clickTextRetry("预览");
  await sleep(500);
  appS = await waitAppSession(60000);
  let formHasPriority = false; let oldDataKept = false;
  if (appS) {
    formHasPriority = await cdp.ev<boolean>("!!document.querySelector(\"input[name='priority']\")", appS);
    oldDataKept = (await bodyText(appS)).includes("买牛奶");
  }
  await record("M12", okV2 && hasV2 && formHasPriority && oldDataKept,
    `迭代生成第 2 版 (新字段表单=${formHasPriority}, 旧数据保留=${oldDataKept})`, await shot("C-v2"));
  await clickText("版本");
  await sleep(800);
  await clickTextRetry("回到这一版");
  const { hasV3, anchor } = await waitForRollbackV3();
  await record("R06", hasV3 && anchor, `回滚后新增 restore 版本行 (版本行=${hasV3}, 对话锚点=${anchor})`, await shot("C-rollback"));
  const okV4 = await runIterateRequirement("在待办应用里新增一个优先级字段 priority, 类型整数, 展示名 优先级");
  await clickText("版本");
  await sleep(800);
  const hasV4 = (await bodyText()).includes("第 4 版");
  await record("R07", okV4 && hasV4, "从回滚点再迭代生成第 4 版");
  await setField("textarea[aria-label='说出你想做的应用']", "@Bob 新增一个备注字段 remark, 类型文本, 展示名 备注");
  await clickTextRetry("开始生成");
  const leadOk = await waitText("这一轮由 Bob 带头", 60000);
  const specified = (await bodyText()).includes("你指定的");
  await record("M13", leadOk && specified, "@Bob 文本指定后主导标注 Bob 且注明你指定的");
  await approveToDone(180000);
}

// ---------------- 场景 D: 干净发布 (承场景 C) ----------------
async function scenarioPublishClean(): Promise<void> {
  console.log("\n[场景 D] 干净发布");
  await clickText("版本");
  await sleep(800);
  await clickTextRetry("发布应用");
  const live = await waitPublishLive(60000);
  const t = await bodyText();
  await record("R08", live && t.includes("打开应用"), "干净发布直通, 呈现已发布面与打开应用链接", await shot("D-published"));
  await record("R12", live && /第 \d+ 版/.test(t), "发布面显示版本号与发布时间");
  await checkPublishContrast();
  await checkPublishDiffFlow();
}

// ---------------- 发布夹具助手 ----------------
async function buildAutoProject(name: string, requirement: string): Promise<string | null> {
  await goHome();
  await setField("input[aria-label='空项目名称']", name);
  await clickText("新建空项目");
  await waitText(name, 20000);
  await clickText(name);
  await waitText("还没有对话", 20000);
  await cdp.ev<boolean>("(() => { const c = document.querySelector('.switch-row input[type=checkbox]'); if (c && !c.checked) { c.click(); } return !!c && c.checked; })()");
  await setField("textarea[aria-label='说出你想做的应用']", requirement);
  await clickTextRetry("开始生成");
  const done = await waitHeadline("做好了", 240000);
  if (!done) return null;
  return currentProjectIdByName(name);
}
async function plantLeak(pid: string): Promise<string> {
  const p = path.join(PROJECTS_DIR, pid, "app", "web", "leaked-config.js");
  const fake = "sk-" + "deadbeef".repeat(3) + "12";
  await writeFile(p, `const FASTCODE_API_KEY = "${fake}";\n`);
  return p;
}

// ---------------- 场景 E: 发布被拦 + 复扫 (含 A09 记账本数据类型) ----------------
async function scenarioPublishBlocked(): Promise<void> {
  console.log("\n[场景 E] 发布被拦/复扫 + 记账本数据类型");
  const pid = await buildAutoProject("发布拦截测试项目", "做一个记账本应用, 可以记录收入和支出, 并统计总额");
  await record("L06", !!pid, "自动确认开启后无审批直通构建完成");
  if (!pid) return;
  appS = await waitAppSession(60000);
  if (appS) {
    const s = appS;
    await setField("input[name='item']", "午餐", s);
    await setField("input[name='amount']", "25.5", s);
    await setField("input[name='category']", "餐饮", s);
    await setField("input[name='spent_on']", "2026-12-15", s);
    await cdp.ev<boolean>("(() => { const b = document.querySelector('form button[type=submit]'); if (b) { b.click(); return true; } return false; })()", s);
    const rowOk = await waitText("午餐", 20000, s);
    const t = await bodyText(s);
    // G-02 后日期为本地可读格式 (2026年12月15日), 不再呈现 ISO 原始串
    await record("A09", rowOk && t.includes("25.5") && t.includes("2026年12月15日"), "记账本金额小数与日期录入后正确显示 (日期本地可读格式)", await shot("E-ledger-row"));
    await checkGeneratedAppKpiToolbar(s);
  } else {
    await record("A09", false, "记账本预览 iframe 未就绪");
    await record("A12", false, "记账本预览 iframe 未就绪");
  }
  const leak = await plantLeak(pid);
  await clickText("版本");
  await sleep(800);
  await clickTextRetry("发布应用");
  const blocked = await waitText("先拦下了", 60000);
  const findings = await cdp.ev<number>("document.querySelectorAll('.findings li').length");
  // F-UI-20 口径 (全链路梳理): 普通视图只呈 人话规则 · 文件名, 全路径
  // 与片段收入「技术细节」折叠 — 可见面与折叠面分别断言。
  const threeSeg = await cdp.ev<boolean>(`(() => {
    const li = document.querySelector('.findings li');
    if (!li) return false;
    const fold = li.querySelector('details.finding-tech');
    return li.innerText.includes('leaked-config.js')
      && !!fold && (fold.textContent ?? '').includes('leaked-config.js');
  })()`);
  await record("R09", blocked && findings >= 1 && threeSeg, `发布被拦面呈现 ${findings} 条发现 (人话规则·文件名可见, 路径与片段入技术细节折叠=${threeSeg}) 与两处置按钮`, await shot("E-blocked"));
  await rm(leak, { force: true });
  await clickTextRetry("我已处理, 重新检查");
  const live = await waitPublishLive(60000);
  await record("R10", live, "清除问题后复扫转发布成功面");
}

// ---------------- 场景 F: Publish Anyway ----------------
async function scenarioPublishAnyway(): Promise<void> {
  console.log("\n[场景 F] 仍然发布");
  const pid = await buildAutoProject("仍然发布测试项目", "做一个图书管理应用, 可以登记图书并记录借出和归还");
  if (!pid) { await record("R11", false, "前置构建未完成"); return; }
  await plantLeak(pid);
  await clickText("版本");
  await sleep(800);
  await clickTextRetry("发布应用");
  await waitText("先拦下了", 60000);
  anywayReasonHeightOk = await cdp.ev<boolean>(`(() => {
    const ls = [...document.querySelectorAll('.anyway-reason')].filter((e) => e.getClientRects().length > 0);
    return ls.length >= 3 && ls.every((e) => e.getBoundingClientRect().height >= 39.5);
  })()`);
  // E-08: 放行改为先选理由 (fix-later) 再确认发布
  await clickText("先发布, 之后我会处理");
  await sleep(300);
  await clickTextRetry("确认仍然发布");
  const live = await waitPublishLive(60000);
  await record("R11", live, "选放行理由后点「确认仍然发布」转已发布成功面", await shot("F-anyway"));
  const t = await bodyText();
  await record("R13", live && t.includes("等着处理"), "放行后版本页签呈现待复扫清单 (fix-later 留 open)", await shot("F-open-list"));
}

// ---------------- 场景 G: 澄清回合 ----------------
async function clarifyProject(name: string): Promise<boolean> {
  await goHome();
  await setField("input[aria-label='空项目名称']", name);
  await clickText("新建空项目");
  await waitText(name, 20000);
  await clickText(name);
  await waitText("还没有对话", 20000);
  await setField("textarea[aria-label='说出你想做的应用']", "做个留言板");
  await clickTextRetry("开始生成");
  return waitText("Mike 想先问你一下", 60000);
}
async function scenarioPublishWarnings(): Promise<void> {
  console.log("\n[场景 H] 分级发布 (high 提示直发, E-07)");
  const pid = await buildAutoProject("分级发布测试项目", "做一个课程表应用, 可以记录课程名称和上课时间");
  if (!pid) { await record("R14", false, "前置构建未完成"); return; }
  const warnPath = path.join(PROJECTS_DIR, pid, "app", "web", "notes-config.js");
  await writeFile(warnPath, `const cfg = { api_key: "<REDACTED_SECRET>" };\n`);
  await clickText("版本");
  await sleep(800);
  await clickTextRetry("发布应用");
  const live = await waitPublishLive(60000);
  const t = await bodyText();
  const notice = t.includes("需要留意") && t.includes("需要注意");
  await record("R14", live && notice, "仅 high 发现时直接发布成功并呈现分级提醒清单", await shot("H-warnings"));
  await rm(warnPath, { force: true });
}

async function scenarioClarify(): Promise<void> {
  console.log("\n[场景 G] 澄清回合");
  const shown = await clarifyProject("澄清测试项目甲");
  if (!shown) { await record("M09", false, "短需求未触发澄清盒"); await record("M10", null, "澄清未触发, 跳过路径未测"); return; }
  primaryCounts.clarify = await countVisiblePrimaryButtons();
  await setField(".clarify-box input", "记录留言内容和留言人这两项");
  await clickText("回答, 继续");
  const cont = await waitHeadline("产品计划写好了，请你确认", 120000);
  await record("M09", cont, "澄清回答提交后继续至计划确认面", await shot("G-clarify-answered"));
  const shown2 = await clarifyProject("澄清测试项目乙");
  if (!shown2) { await record("M10", false, "第二次短需求未触发澄清盒"); return; }
  await clickText("跳过这一步");
  const cont2 = await waitHeadline("产品计划写好了，请你确认", 120000);
  await record("M10", cont2, "澄清跳过后继续至计划确认面");
}

// ---------------- 场景 H: @ 浮层与左栏其余功能 ----------------
async function checkMentionPopupAndKeyboard(): Promise<void> {
  const openMention = async (): Promise<void> => {
    await setField("textarea[aria-label='说出你想做的应用']", "");
    await setField("textarea[aria-label='说出你想做的应用']", "@");
    await waitText("这一轮由这位带头", 15000);
    await cdp.ev<boolean>(`(document.querySelector("textarea[aria-label='说出你想做的应用']").focus(), true)`);
  };
  const activeName = () => cdp.ev<string>(`(() => {
    const a = document.querySelectorAll('.mention-popup .mention-active');
    const m = a.length === 1 ? new RegExp('@([A-Za-z]+)').exec(a[0].innerText) : null;
    return m ? m[1] : '';
  })()`);
  await openMention();
  const ariaOk = await cdp.ev<boolean>(`(() => {
    const ta = document.querySelector("textarea[aria-label='说出你想做的应用']");
    const lb = document.querySelector('#mention-listbox[role="listbox"]');
    const act = document.querySelector('.mention-popup .mention-active');
    return ta?.getAttribute('aria-expanded') === 'true' && !!lb && !!act
      && ta?.getAttribute('aria-activedescendant') === act.id && act.getAttribute('aria-selected') === 'true';
  })()`);
  const k1 = await activeName();
  await pressKey("ArrowDown");
  const k2 = await activeName();
  await pressKey("ArrowUp");
  const k3 = await activeName();
  await pressKey("Escape");
  const escClosed = await cdp.ev<boolean>("!document.querySelector('.mention-popup')");
  await openMention();
  await pressKey("ArrowDown");
  const picked = await activeName();
  await pressKey("Enter");
  const kbChip = !!picked && await waitText(`这一轮由 ${picked} 带头`, 15000);
  const kbClosed = await cdp.ev<boolean>("!document.querySelector('.mention-popup')");
  await record("K02", ariaOk && !!k1 && !!k2 && k1 !== k2 && k3 === k1 && escClosed && kbChip && kbClosed,
    `@ 浮层键盘与ARIA=${ariaOk}: 下移 ${k1}→${k2}, 上移回 ${k3}, Escape 关闭=${escClosed}, Enter 选中 ${picked} (chip=${kbChip})`);
  await clickText("取消");
  await waitGone(`这一轮由 ${picked} 带头`, 15000);
}

async function checkRailExampleStopAndUpload(): Promise<void> {
  await clickText("做一个记账本应用");
  const started = await waitText("开始了", 30000);
  await record("L05", started, "左栏示例 chip 点击即发起生成");
  await clickTextRetry("停下来");
  const stopped = await waitHeadline("已经停下来了", 60000);
  await record("L13", stopped, "运行中点停下来后呈现已停下来状态", await shot("H-stopped"));
  const doc = await cdp.send("DOM.getDocument", {}, pageSession) as { root?: { nodeId: number } };
  const rootId = doc.root?.nodeId ?? 0;
  const q = await cdp.send("DOM.querySelector", { nodeId: rootId, selector: "input[type='file']" }, pageSession) as { nodeId?: number };
  if (q.nodeId) {
    await cdp.send("DOM.setFileInputFiles", { nodeId: q.nodeId, files: [path.join(FIXTURES, "sample.csv")] }, pageSession);
    const up = await waitText("sample.csv", 20000);
    await record("L11", up, "上传 .csv 后文件列表出现文件名");
    await cdp.send("DOM.setFileInputFiles", { nodeId: q.nodeId, files: [path.join(FIXTURES, "evil.exe")] }, pageSession);
    await sleep(1500);
    const errText = await cdp.ev<string>("document.querySelector('.error-text')?.innerText ?? ''");
    const notListed = !(await bodyText()).includes("evil.exe");
    await record("L12", errText.length > 0 && notListed, `上传 .exe 被拒并呈现错误提示: ${errText.slice(0, 60)}`);
  } else {
    await record("L11", false, "未找到文件上传 input");
    await record("L12", null, "上传 input 缺失, 非法类型未测");
  }
}

async function scenarioRail(): Promise<void> {
  console.log("\n[场景 H] @ 浮层/左栏功能");
  await goHome();
  await setField("input[aria-label='空项目名称']", "左栏功能测试项目");
  await clickText("新建空项目");
  await waitText("左栏功能测试项目", 20000);
  await clickText("左栏功能测试项目");
  await waitText("还没有对话", 20000);
  await record("L14", (await disabledOf("开始生成")) === true, "需求为空时开始生成禁用");
  await setField("textarea[aria-label='说出你想做的应用']", "@");
  const popup = await waitText("这一轮由这位带头", 15000);
  const noQa = await cdp.ev<boolean>(`(() => {
    const p = document.querySelector('.mention-popup');
    return !!p && !p.innerText.includes('检查员');
  })()`);
  await record("L07", popup && noQa, "@ 浮层打开且候选不含检查员", await shot("H-mention"));
  await setField("textarea[aria-label='说出你想做的应用']", "@zz");
  const noHit = await waitText("没有找到这位成员", 15000);
  await record("L09", noHit, "@ 无匹配时呈现没有找到这位成员");
  await setField("textarea[aria-label='说出你想做的应用']", "@");
  await waitText("这一轮由这位带头", 15000);
  await clickText("@Bob");
  const chip = await waitText("这一轮由 Bob 带头", 15000);
  const cleared = (await fieldValue("textarea[aria-label='说出你想做的应用']")).trim() === "";
  await record("L08", chip && cleared, `选择 Bob 后主导 chip 出现且 @ 片段清除 (输入框='${await fieldValue("textarea[aria-label='说出你想做的应用']")}')`);
  await clickText("取消");
  const chipGone = await waitGone("这一轮由 Bob 带头", 15000);
  await record("L10", chipGone, "点取消后主导 chip 消失");
  await checkMentionPopupAndKeyboard();
  await checkReducedMotionAndControls();
  await checkRailExampleStopAndUpload();
}

// ---------------- 场景 I: 首页示例卡四张 ----------------
async function scenarioExamples(): Promise<void> {
  console.log("\n[场景 I] 首页示例卡");
  const cases: [string, string][] = [["H05", "待办清单"], ["H06", "记账本"], ["H07", "图书管理"], ["H08", "留言板"]];
  for (const [id, title] of cases) {
    await goHome();
    const clicked = await cdp.ev<boolean>(`(() => {
      const cards = [...document.querySelectorAll('.example-card')];
      const hit = cards.find((c) => c.innerText.includes(${JSON.stringify(title)}));
      if (hit) { hit.click(); return true; } return false;
    })()`);
    const face = clicked && await waitText("请你确认", 120000);
    await record(id, !!face, `示例卡「${title}」点入进工作区并发起生成至计划确认面`);
    if (face) await clickText("全部应用");
  }
}

// ---------------- 场景 J: 异常与边界 ----------------
async function checkRapidSubmitIdempotency(): Promise<void> {
  await setField("textarea[aria-label='描述你想做的应用']", "做一个库存管理应用, 可以记录商品出入库");
  const pt = await cdp.ev<{ x: number; y: number } | null>(`(() => {
    const b = [...document.querySelectorAll('button')].find((e) => e.innerText.includes('开始做'));
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (pt) {
    for (let i = 0; i < 3; i++) {
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: pt.x, y: pt.y, button: "left", clickCount: 1 }, pageSession);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: pt.x, y: pt.y, button: "left", clickCount: 1 }, pageSession);
      await sleep(40);
    }
  }
  await waitText("全部应用", 60000);
  await clickText("全部应用");
  await waitText("我的应用", 30000);
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    const loaded = await cdp.ev<boolean>("document.querySelectorAll('.project-card').length > 0 || document.body.innerText.includes('还没有做过应用')");
    if (loaded) break;
    await sleep(400);
  }
  const projCount = await cdp.ev<number>(`[...document.querySelectorAll('.project-card')].filter((c) => c.innerText.includes('库存')).length`);
  await record("X02", projCount === 1, `开始做连点 3 次后库存类项目数 = ${projCount} (期望 1)`, await shot("J-rapid"));
}

async function checkReloadRecoveryAndAbstain(): Promise<void> {
  const pidName = "刷新恢复测试项目";
  await setField("input[aria-label='空项目名称']", pidName);
  await clickText("新建空项目");
  await waitText(pidName, 20000);
  await clickText(pidName);
  await waitText("还没有对话", 20000);
  await cdp.ev<boolean>("(() => { const c = document.querySelector('.switch-row input[type=checkbox]'); if (c && !c.checked) { c.click(); } return !!c && c.checked; })()");
  await setField("textarea[aria-label='说出你想做的应用']", "做一个图书管理应用, 可以登记图书并记录借出和归还");
  await clickText("开始生成");
  let midState = "";
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    const h = await headline().catch(() => "");
    if (h && !h.includes("还没有开始") && !h.includes("做好了")) { midState = h; break; }
    if (h.includes("做好了")) { midState = "已完成"; break; }
    await sleep(300);
  }
  const inWorkspace = "new RegExp('^/projects/[0-9a-f]{8}$').test(location.pathname)";
  const urlBefore = await cdp.ev<string>("location.pathname");
  let stayed = await cdp.ev<boolean>(inWorkspace);
  if (midState && midState !== "已完成") {
    await cdp.send("Page.reload", {}, pageSession);
    await sleep(1500);
    await waitText(pidName, 30000);
    stayed = stayed && await cdp.ev<boolean>(`${inWorkspace} && location.pathname === ${JSON.stringify(urlBefore)} && !!document.querySelector('.workspace')`);
  }
  const recovered = await waitHeadline("做好了", 240000);
  const tlRows = await cdp.ev<number>("document.querySelectorAll('.tl-entry').length");
  const headNow = await headline().catch(() => "");
  await record("X03", stayed && recovered && tlRows >= 5, `生成中 (${midState}) 刷新后原地留在工作区 (${urlBefore}, 留在原地=${stayed}) 并恢复完成, 时间线 ${tlRows} 条, 当前 headline=${headNow}`, await shot("J-reload"));
  await goHome();
  await setField("input[aria-label='空项目名称']", "弃权测试项目");
  await clickText("新建空项目");
  await waitText("弃权测试项目", 20000);
  await clickText("弃权测试项目");
  await waitText("还没有对话", 20000);
  await setField("textarea[aria-label='说出你想做的应用']", "abc");
  await clickText("开始生成");
  const abstain = await waitText("还差一点信息", 60000);
  await record("M14", abstain, "3 字需求呈现还差一点信息 (弃权人话), 不生成版本", await shot("J-abstain"));
}

async function scenarioExceptions(): Promise<void> {
  console.log("\n[场景 J] 异常与边界");
  await goHome();
  const longReq = "做一个待办清单应用, 可以添加、完成和删除待办事项, 还要能按日期查看每天的安排, 并且可以给重要的事情加上标记, 方便我一眼就找到最重要的事情, 同时希望界面简单清楚, 家里人打开也能马上会用, 不用学就会操作的那种应用";
  await setField("textarea[aria-label='描述你想做的应用']", longReq);
  await clickTextRetry("开始做");
  const inWs = await waitText("请你确认", 120000);
  const tailShown = (await bodyText()).includes("不用学就会操作的那种应用");
  const noOverflow = await cdp.ev<boolean>("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1");
  await record("H12", inWs && tailShown && noOverflow, `超长需求 (${longReq.length} 字) 完整呈现且页面无横向溢出`, await shot("J-long-req"));
  await clickText("全部应用");
  await setField("textarea[aria-label='描述你想做的应用']", "做一个留言板 <script>alert(1)</script> 带\"引号\"和😀的应用");
  await clickTextRetry("开始做");
  const xIn = await waitText("带\"引号\"和😀的应用", 60000);
  await record("X01", xIn && cdp.dialogs.length === 0, "特殊字符需求原样呈现, 脚本未执行 (无弹窗)", await shot("J-special"));
  await clickText("全部应用");
  await checkRapidSubmitIdempotency();
  await checkReloadRecoveryAndAbstain();
}

// ---------------- 场景 K: 移动视口主链 ----------------
async function scenarioMobile(): Promise<void> {
  console.log("\n[场景 K] 移动视口 390");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, pageSession);
  await goHome();
  const noOverflow = await cdp.ev<boolean>("document.documentElement.scrollWidth <= 391");
  const cardsVisible = await cdp.ev<boolean>("[...document.querySelectorAll('.example-card')].length === 4");
  await record("V01", noOverflow && cardsVisible, "移动首页无横向溢出, 四张示例卡呈现", await shot("K-mobile-home"));
  await checkMobileSymmetryAndTray();
  await cdp.ev<boolean>(`(() => {
    const hit = [...document.querySelectorAll('.example-card')].find((c) => c.innerText.includes('待办清单'));
    if (hit) { hit.click(); return true; } return false;
  })()`);
  const done = await (async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 240000) {
      const h = await headline().catch(() => "");
      if (h.includes("做好了")) return true;
      if (h.includes("请你确认")) { await clickText("确认, 开始搭建"); await sleep(800); continue; }
      await sleep(600);
    }
    return false;
  })();
  await record("V02", done, "移动视口完成审批至生成完成主链", await shot("K-mobile-done"));
  // V04 (F-UI-10): 纵排按 DESIGN 登记序 — 以四组首元素的纵向位置实测
  // 排序 (状态与主动作 → 预览 → 进程 → 对话), 回滚到顶后截图留证。
  const orderOk = await cdp.ev<boolean>(`(() => {
    window.scrollTo(0, 0);
    const top = (sel) => {
      const el = document.querySelector(sel);
      return el ? el.getBoundingClientRect().top + window.scrollY : Number.POSITIVE_INFINITY;
    };
    const a = top('.rail-title');
    const b = top('.ws-side');
    const c = top('.ws-main');
    const d = top('.msg-list');
    return a < b && b < c && c < d;
  })()`);
  await sleep(400);
  const mobileOrderShot = await shot("K-mobile-order");
  await clickText("预览");
  await sleep(800);
  appS = await waitAppSession(60000);
  let added = false;
  if (appS) {
    await setField("input[name='title']", "手机端新增事项", appS);
    await clickText("新增任务", appS);
    added = await waitText("手机端新增事项", 20000, appS);
  }
  await record("V03", added, "移动视口预览内新增记录成功");
  const clarifyAbovePreview = await checkMobileClarifyAbovePreview();
  await record("V04", orderOk && clarifyAbovePreview,
    `移动纵排顺序实测: 四区序=${orderOk}, 390px 澄清框在预览上方且无溢出=${clarifyAbovePreview}`, mobileOrderShot);
  await cdp.send("Emulation.clearDeviceMetricsOverride", {}, pageSession);
}

// ---------------- 场景 S: 冒烟金路计时 (SMK01) ----------------
const TIMINGS: Record<string, number> = {};
async function scenarioSmoke(): Promise<void> {
  console.log("\n[场景 S] 冒烟金路计时");
  const seg: Record<string, number> = { stackReadyMs: TIMINGS.stackReadyMs ?? -1 };
  let t = Date.now();
  await goHome();
  seg.homeMs = Date.now() - t;
  t = Date.now();
  await setField("textarea[aria-label='描述你想做的应用']", "做一个待办清单应用, 可以添加、完成和删除待办事项");
  await clickText("开始做");
  const done = await approveToDone(240000);
  seg.generateMs = Date.now() - t;
  t = Date.now();
  appS = await waitAppSession(60000);
  let added = false;
  if (appS) {
    await setField("input[name='title']", "冒烟金路记录", appS);
    await clickText("新增任务", appS);
    added = await waitText("冒烟金路记录", 20000, appS);
  }
  seg.previewMs = Date.now() - t;
  t = Date.now();
  await clickText("版本");
  await sleep(800);
  await clickTextRetry("发布应用");
  const live = await waitPublishLive(60000);
  seg.publishMs = Date.now() - t;
  seg.totalMs = seg.homeMs + seg.generateMs + seg.previewMs + seg.publishMs;
  await writeFile(SMOKE_TIMINGS, JSON.stringify({ phase: PHASE, at: new Date().toISOString(), ...seg }, null, 2));
  await record("SMK01", done && added && live,
    `金路走通 (生成完成=${done}, 预览新增=${added}, 发布=${live}); 分段ms=${JSON.stringify(seg)}`, await shot("S-smoke-done"));
}

// ---------------- 场景 N02: 流式进度呈现 ----------------
async function scenarioStreaming(): Promise<void> {
  console.log("\n[场景 N02] 流式进度呈现");
  await goHome();
  await setField("input[aria-label='空项目名称']", "流式呈现测试项目");
  await clickText("新建空项目");
  await waitText("流式呈现测试项目", 20000);
  await clickText("流式呈现测试项目");
  await waitText("还没有对话", 20000);
  let sawProgress = false; let peak = 0; let sample = "";
  let stopPoll = false;
  const poll = (async () => {
    while (!stopPoll) {
      const r = await cdp.ev<{ n: number; sample: string }>(`(() => {
        const rows = [...document.querySelectorAll('.tl-entry')].filter((x) => x.innerText.includes('已生成约'));
        return { n: rows.length, sample: rows.length ? rows[rows.length - 1].innerText.replace(/\\s+/g, ' ').slice(0, 90) : '' };
      })()`).catch(() => ({ n: 0, sample: "" }));
      if (r.n > 0) { sawProgress = true; peak = Math.max(peak, r.n); sample = r.sample; }
      await sleep(120);
    }
  })();
  await setField("textarea[aria-label='说出你想做的应用']", "做一个记账本应用, 可以记录收入和支出, 并统计总额");
  await clickTextRetry("开始生成");
  const doneOk = await approveToDone(240000);
  stopPoll = true;
  await poll;
  await clickText("详细记录");
  await sleep(800);
  const recHas = (await bodyText()).includes("step.progress");
  await record("N02", (sawProgress || recHas) && peak <= 3 && doneOk,
    `进度条目: 时间线活捕=${sawProgress} (样例「${sample}」), 同时可见峰值=${peak} (折叠上限内), 详细记录含 step.progress=${recHas}, 全程完成=${doneOk}`,
    await shot("N-streaming"));
}

// ---------------- 场景 N03/N04: 破坏性变更确认面 ----------------
async function buildManualProject(name: string, requirement: string): Promise<boolean> {
  await goHome();
  await setField("input[aria-label='空项目名称']", name);
  await clickText("新建空项目");
  await waitText(name, 20000);
  await clickText(name);
  await waitText("还没有对话", 20000);
  await setField("textarea[aria-label='说出你想做的应用']", requirement);
  await clickTextRetry("开始生成");
  return approveToDone(240000);
}
/** 等破坏性确认卡出现 (其确认按钮文案与 prd/spec 不同, 单独等待) */
async function waitDestructiveCard(timeoutMs = 90000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ok = await cdp.ev<boolean>(`(() => {
      const c = document.querySelector('.approval-card');
      return !!c && c.innerText.includes('这次改动会动到你已经填过的内容');
    })()`).catch(() => false);
    if (ok) return true;
    // 途经 prd/spec 确认面时先点确认推进
    const h = await headline().catch(() => "");
    if (h.includes("请你确认")) { await clickText("确认, 开始搭建"); await sleep(800); }
    await sleep(500);
  }
  return false;
}
async function scenarioDestructive(): Promise<void> {
  console.log("\n[场景 N03/N04] 破坏性变更确认面");
  const built = await buildManualProject("破坏性确认测试项目", "做一个待办清单应用, 可以添加、完成和删除待办事项");
  if (!built) {
    await record("N03", false, "前置 v1 构建未完成");
    await record("N04", null, "前置失败未测");
    return;
  }
  // N03: 删字段 due_date → 确认路
  await setField("textarea[aria-label='说出你想做的应用']", "删除字段 due_date");
  await clickTextRetry("开始生成");
  const card1 = await waitDestructiveCard();
  const cardText = await cdp.ev<string>("document.querySelector('.approval-card')?.innerText ?? ''");
  const listOk = cardText.includes("去掉「") && (cardText.includes("截止日期") || cardText.includes("due_date"));
  await clickTextRetry("确认, 照新方案做");
  const done1 = await waitHeadline("做好了", 240000);
  await clickTextRetry("预览");
  await sleep(500);
  appS = await waitAppSession(60000);
  const noDue = appS ? !(await cdp.ev<boolean>("!!document.querySelector(\"input[name='due_date']\")", appS)) : false;
  await record("N03", card1 && listOk && done1 && noDue,
    `删字段确认面: 出现=${card1}, 清单人话=${listOk}, 确认后完成=${done1}, 预览无 due_date 输入=${noDue}`, await shot("N-destructive-approved"));
  // N04: 改类型 done→文本 → 拒绝路
  await setField("textarea[aria-label='说出你想做的应用']", "done 改成文本");
  await clickTextRetry("开始生成");
  const card2 = await waitDestructiveCard();
  await clickTextRetry("不删这些, 其他照做");
  const done2 = await waitHeadline("做好了", 240000);
  await clickTextRetry("预览");
  await sleep(500);
  appS = await waitAppSession(60000);
  const stillCheckbox = appS ? await cdp.ev<boolean>("!!document.querySelector(\"input[name='done'][type='checkbox']\")", appS) : false;
  await record("N04", card2 && done2 && stillCheckbox,
    `改类型确认面: 出现=${card2}, 拒绝后继续完成 (未取消)=${done2}, done 仍为勾选框=${stillCheckbox}`, await shot("N-destructive-rejected"));
}

// ---------------- 场景 N01: 用量呈现 ----------------
async function scenarioUsage(): Promise<void> {
  console.log("\n[场景 N01] 项目列表用量呈现");
  await goHome();
  await setField("input[aria-label='空项目名称']", "用量呈现测试项目");
  await clickText("新建空项目");
  await waitText("用量呈现测试项目", 20000);
  await clickText("用量呈现测试项目");
  await waitText("还没有对话", 20000);
  await setField("textarea[aria-label='说出你想做的应用']", "做一个留言板应用, 可以发布留言并查看全部留言");
  await clickText("开始生成");
  await waitText("请你确认", 90000);
  await clickText("全部应用");
  await waitText("我的应用", 20000);
  await sleep(600);
  const head = await cdp.ev<string>("document.querySelector('.page-head-user')?.innerText ?? ''");
  const activeShown = /有 \d+ 个正在生成/.test(head);
  // Fake 供应商不回报用量 (fake.provider 无 usage 字段), 金额 ¥0.00 为构造正确;
  // 本面断言呈现格式与进行中计数, 非零金额在真实供应商面核对 (REPORT 层 4)
  const moneyOk = /今天的使用量约 ¥\d+\.\d{2}/.test(head);
  await record("N01", activeShown && moneyOk,
    `页眉原文「${head}」: 进行中呈现=${activeShown}, 金额格式 (今天的使用量约 ¥X.XX)=${moneyOk}`, await shot("N-usage"));
}

// ---------------- 场景 N05: 账号面消失反面断言 ----------------
async function scenarioNoAuth(): Promise<void> {
  console.log("\n[场景 N05] 账号面消失反面断言");
  await goHome();
  const homeClean = await cdp.ev<boolean>("!document.body.innerText.includes('登录') && !document.body.innerText.includes('注册')");
  const codes = await cdp.ev<{ login: number; register: number }>(`(async () => {
    const a = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const b = await fetch('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    return { login: a.status, register: b.status };
  })()`);
  await record("N05", homeClean && codes.login === 404 && codes.register === 404,
    `首页无登录/注册文案=${homeClean}; 已摘除接口 login=${codes.login}, register=${codes.register} (期望均 404)`);
}

// ---------------- 场景 SIM3: 沙箱池复用零串扰 ----------------
async function scenarioIsolation(): Promise<void> {
  console.log("\n[场景 SIM3] 沙箱池双应用零串扰");
  const a = await buildAutoProject("串扰测试甲待办", "做一个待办清单应用, 可以添加、完成和删除待办事项");
  if (!a) { await record("SIM3", false, "甲应用构建未完成"); return; }
  appS = await waitAppSession(60000);
  if (appS) {
    await setField("input[name='title']", "甲专属记录ZZ1", appS);
    await clickText("新增任务", appS);
    await waitText("甲专属记录ZZ1", 20000, appS);
  }
  const b = await buildAutoProject("串扰测试乙记账", "做一个记账本应用, 可以记录收入和支出, 并统计总额");
  if (!b) { await record("SIM3", false, "乙应用构建未完成"); return; }
  appS = await waitAppSession(60000);
  let bClean = false; let bAdded = false;
  if (appS) {
    bClean = !(await bodyText(appS)).includes("甲专属记录ZZ1");
    await setField("input[name='item']", "乙专属记录ZZ2", appS);
    await setField("input[name='amount']", "9.9", appS);
    await setField("input[name='category']", "测试", appS);
    await setField("input[name='spent_on']", "2026-12-15", appS);
    await cdp.ev<boolean>("(() => { const b = document.querySelector('form button[type=submit]'); if (b) { b.click(); return true; } return false; })()", appS);
    bAdded = await waitText("乙专属记录ZZ2", 20000, appS);
  }
  await goHome();
  await clickText("串扰测试甲待办");
  await waitText("全部应用", 20000);
  appS = await waitAppSession(60000);
  if (!appS) {
    await clickText("重新打开预览");
    await sleep(2000);
    appS = await waitAppSession(60000);
  }
  let aOk = false;
  if (appS) {
    const t = await bodyText(appS);
    aOk = t.includes("甲专属记录ZZ1") && !t.includes("乙专属记录ZZ2");
  }
  await record("SIM3", bClean && bAdded && aOk,
    `乙预览无甲记录=${bClean}, 乙新增成功=${bAdded}, 回甲预览: 甲记录在且无乙记录=${aOk}`, await shot("SIM3-isolation"));
}

// ---------------- 场景 SIM1/SIM2: repairing 仿真 (独立相) ----------------
async function scenarioSimRepair(): Promise<void> {
  const isFlaky = PHASE === "sim-flaky";
  console.log(`\n[场景 ${isFlaky ? "SIM1" : "SIM2"}] repairing ${isFlaky ? "成功路" : "仍失败终局"}`);
  const name = isFlaky ? "仿真修复成功项目" : "仿真修复失败项目";
  await goHome();
  await setField("input[aria-label='空项目名称']", name);
  await clickText("新建空项目");
  await waitText(name, 20000);
  await clickText(name);
  await waitText("还没有对话", 20000);
  await cdp.ev<boolean>("(() => { const c = document.querySelector('.switch-row input[type=checkbox]'); if (c && !c.checked) { c.click(); } return !!c && c.checked; })()");
  let sawRepairing = false;
  let stopPoll = false;
  const poll = (async () => {
    while (!stopPoll) {
      const t = await bodyText().catch(() => "");
      if (t.includes("发现小问题") || t.includes("正在修检查发现的问题") || t.includes("修好了, 重新检查") || t.includes("我来修一次")) sawRepairing = true;
      await sleep(250);
    }
  })();
  await setField("textarea[aria-label='说出你想做的应用']", "做一个待办清单应用, 可以添加、完成和删除待办事项");
  await clickText("开始生成");
  if (isFlaky) {
    const done = await waitHeadline("做好了", 300000);
    stopPoll = true;
    await poll;
    const convo = (await bodyText()).includes("我来修一次");
    await record("SIM1", done && (sawRepairing || convo),
      `修复呈现: 途经修复态=${sawRepairing}, 对话含修复说明=${convo}, 终态做好了=${done}`, await shot("SIM1-repaired"));
  } else {
    const failed = await waitHeadline("这次没做成", 300000);
    stopPoll = true;
    await poll;
    const listMsg = (await bodyText()).includes("修过一次后检查仍未通过");
    await clickText("详细记录");
    await sleep(1000);
    // 终局是检查门失败 (非步骤抛错), 无 step.failed 事件; 详细记录面断言修复闭环留痕:
    // 两轮检查步 (初检 + 修复后复检) 的 step.started · qa 行各一
    const recOk = await cdp.ev<boolean>(`(() => {
      const rows = [...document.querySelectorAll('.raw-events li')];
      return rows.filter((r) => r.innerText.includes('step.started') && r.innerText.includes('qa')).length >= 2;
    })()`);
    await record("SIM2", failed && listMsg && recOk,
      `终局呈现: 没做成=${failed}, 问题清单消息=${listMsg}, 途经修复态=${sawRepairing}, 详细记录含两轮检查步留痕=${recOk}`, await shot("SIM2-failed"));
  }
}

// ---------------- 引导与收尾 ----------------
const SCENARIOS: Record<string, () => Promise<void>> = {
  smoke: scenarioSmoke,
  home: scenarioHomeBasics,
  examples: scenarioExamples,
  main: scenarioMainChain,
  iterate: scenarioIterateRollback,
  publish: scenarioPublishClean,
  blocked: scenarioPublishBlocked,
  anyway: scenarioPublishAnyway,
  warnings: scenarioPublishWarnings,
  clarify: scenarioClarify,
  rail: scenarioRail,
  exceptions: scenarioExceptions,
  streaming: scenarioStreaming,
  autofollow: scenarioAutoFollow,
  destructive: scenarioDestructive,
  usage: scenarioUsage,
  isolation: scenarioIsolation,
  noauth: scenarioNoAuth,
  mobile: scenarioMobile,
  simrepair: scenarioSimRepair,
};
const ORDER = IS_SIM
  ? ["simrepair"]
  : ["smoke", "home", "examples", "main", "iterate", "publish", "blocked", "anyway", "warnings", "clarify", "rail", "exceptions", "streaming", "autofollow", "destructive", "usage", "isolation", "noauth", "mobile"];

function resolveOnlyScenarios(): string[] {
  const onlyIdx = process.argv.indexOf("--only");
  const onlyArg = process.argv.find((a) => a.startsWith("--only="))?.slice(7)
    ?? (onlyIdx >= 0 ? process.argv[onlyIdx + 1] : undefined);
  return onlyArg && !onlyArg.startsWith("--") ? onlyArg.split(",") : ORDER;
}

async function prepareUiFixturesAndLedger(only: string[]): Promise<void> {
  const freshLedger = !IS_SIM && only.length === ORDER.length;
  if (!freshLedger) {
    try {
      const prev = JSON.parse(await readFile(RESULTS, "utf8")) as PointResult[];
      for (const r of prev) if (!results.some((x) => x.id === r.id)) results.push(r);
    } catch { /* 首轮无既有结果 */ }
  }
  await rm(PROJECTS_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await mkdir(SCRATCH, { recursive: true });
  await mkdir(SHOTS, { recursive: true });
  await mkdir(FIXTURES, { recursive: true });
  await writeFile(path.join(FIXTURES, "sample.csv"), "name,amount\n午餐,25\n");
  await writeFile(path.join(FIXTURES, "evil.exe"), "MZ-fake-executable-for-ui-test");
}

async function bootUiStack(adminUrl: string, procs: ChildProcess[]): Promise<void> {
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`create database ${IS_SIM ? "atoms_ui2_sim" : "atoms_ui2"}`);
  } finally {
    await admin.end().catch(() => undefined);
  }
  const pool = createPool(DB_URL);
  try { await runMigrations(pool); } finally { await pool.end().catch(() => undefined); }
  const spawnBg = (cmd: string, args: string[], cwd: string, env: Record<string, string>, tag: string) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env } });
    p.stdout?.on("data", (d: Buffer) => process.stdout.write(`[${tag}] ${d}`));
    p.stderr?.on("data", (d: Buffer) => process.stdout.write(`[${tag}:err] ${d}`));
    procs.push(p);
    return p;
  };
  spawnBg(process.execPath, ["--import", "tsx", SERVER_ENTRY], SERVER_DIR, {
    DATABASE_URL: DB_URL,
    MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
    PORT: String(HTTP_PORT),
    PROJECTS_DIR,
    SANDBOX_PORT_START: SANDBOX_START,
    SANDBOX_PORT_END: SANDBOX_END,
    PLATFORM_INTERNAL_URL: BASE,
    PUBLIC_ORIGIN: WEB,
    LLM_PROVIDER: "fake",
    ...(IS_SIM ? { UI_SIM_PROVIDER: PHASE === "sim-flaky" ? "flaky" : "broken" } : {}),
  }, "server");
  spawnBg(process.execPath, [path.join(WEB_DIR, "node_modules", "vite", "bin", "vite.js"), "--port", String(WEB_PORT), "--strictPort"], WEB_DIR, {}, "vite");
  spawnBg(CHROME, [...chromeHeadlessArgs(CHROME), "--remote-debugging-port=" + CDP_PORT, "--remote-debugging-address=127.0.0.1",
    "--no-sandbox", "--disable-gpu", "--window-size=1440,900", `--user-data-dir=${CHROME_PROFILE}`,
    "about:blank"], os.tmpdir(), {}, "chrome");

  let healthy = false;
  for (let i = 0; i < 90 && !healthy; i++) {
    try {
      const a = await fetch(`${BASE}/healthz`);
      const b = await fetch(`${WEB}/`);
      const c = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      healthy = a.ok && b.ok && c.ok;
    } catch { /* retry */ }
    if (!healthy) await sleep(700);
  }
  if (!healthy) throw new Error("server/web/chrome 未就绪");
}

async function attachUiCdpSession(): Promise<void> {
  cdp = new Cdp();
  await cdp.connect();
  await cdp.send("Target.setDiscoverTargets", { discover: true });
  const t = await cdp.send("Target.createTarget", { url: WEB + "/" }) as { targetId?: string };
  const att = await cdp.send("Target.attachToTarget", { targetId: t.targetId, flatten: true }) as { sessionId?: string };
  pageSession = att.sessionId;
  await cdp.send("Page.enable", {}, pageSession);
  await cdp.send("Runtime.enable", {}, pageSession);
  await cdp.send("DOM.enable", {}, pageSession);
  await sleep(1500);
}

async function main(): Promise<void> {
  const mainT0 = Date.now();
  const only = resolveOnlyScenarios();
  await prepareUiFixturesAndLedger(only);
  const cluster = await startPg({ port: PG_PORT, dataDir: DATA_DIR, logFile: PG_LOG });
  const procs: ChildProcess[] = [];
  try {
    await bootUiStack(cluster.adminUrl, procs);
    TIMINGS.stackReadyMs = Date.now() - mainT0;
    await attachUiCdpSession();
    for (const name of ORDER) {
      if (!only.includes(name)) continue;
      try {
        await SCENARIOS[name]!();
      } catch (e) {
        console.log(`  SCENARIO ${name} threw: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } finally {
    for (const p of procs) { try { p.kill("SIGTERM"); } catch { /* 已退出 */ } }
    await killByCommandLine(PROJECTS_DIR);
    await killByCommandLine(CHROME_PROFILE);
    await cluster.stop().catch(() => undefined);
  }
  const fails = results.filter((r) => r.result === "fail");
  const untested = results.filter((r) => r.result === "untested");
  console.log(`\nUI-FULLCHAIN DONE: total=${results.length} pass=${results.length - fails.length - untested.length} fail=${fails.length} untested=${untested.length}`);
  if (fails.length) console.log(`FAILED: ${fails.map((f) => f.id).join(", ")}`);
  process.exit(fails.length ? 1 : 0);
}

void main();
