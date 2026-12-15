import type { FieldSpec, Spec } from "@atoms/shared";

/**
 * 生成应用单页工作台渲染器 (DeterministicFakeProvider 页面模块):
 * - 保留全部平台契约锚点 (#f/#rows/#submitBtn/#cancelEdit/#feedback/#errBox/#truncBanner)
 * - 实时 KPI 统计条 (#kpiStrip): 记录数、数值列合计/均值、布尔完成率进度条
 * - 交互工具栏 (#toolbar): 实时搜索、状态/分类筛选胶囊、排序、UTF-8 BOM CSV 导出、空态一键填入示例数据
 * - 表格行内一键切换布尔状态 (PUT /api/items/:id) 与 WCAG AA 主色对比度自动守护
 */
function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hexLuminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0.1;
  const n = Number.parseInt(m[1]!, 16);
  const chan = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * chan[0]! + 0.7152 * chan[1]! + 0.0722 * chan[2]!;
}

/** WCAG AA 对比度自保 (UI-16): 主色与纯白对比度 < 4.5:1 时自动切换深字 #1C2422。 */
function contrastOnPrimary(primaryColor: string): { fg: string; sub: string } {
  const lum = hexLuminance(primaryColor);
  const ratioWhite = (1.0 + 0.05) / (lum + 0.05);
  return ratioWhite >= 4.5
    ? { fg: "#FFFFFF", sub: "rgba(255, 255, 255, 0.88)" }
    : { fg: "#1C2422", sub: "rgba(28, 36, 34, 0.82)" };
}

function buildSingleInput(f: FieldSpec): string {
  const label = escHtml(f.label);
  if (f.type === "boolean") {
    return `        <label class="check-field"><input name="${f.name}" type="checkbox"><span>${label}</span></label>`;
  }
  const inputType = f.type === "date" ? "date" : f.type === "text" ? "text" : "number";
  const step = f.type === "decimal" ? ' step="0.01"' : f.type === "integer" ? ' step="1"' : "";
  const req = f.required ? " required" : "";
  const ph = f.placeholder ? ` placeholder="${escHtml(f.placeholder)}"` : "";
  const hasList = f.type === "text" && Array.isArray(f.options) && f.options.length > 0;
  const listAttr = hasList ? ` list="dl-${f.name}"` : "";
  const datalist = hasList
    ? `<datalist id="dl-${f.name}">${f.options!.map((o) => `<option value="${escHtml(o)}"></option>`).join("")}</datalist>`
    : "";
  return `        <label>${label}<input name="${f.name}" type="${inputType}"${step}${req}${ph}${listAttr}>${datalist}</label>`;
}

function buildFormInputs(fields: FieldSpec[]): string {
  return fields.map(buildSingleInput).join("\n");
}

function buildBaseStyles(primaryColor: string, fg: string, sub: string): string {
  return `  :root { --c-bg: #f7f4ee; --c-card: #ffffff; --c-surface: #fbfaf6; --c-sunken: #faf7f0; --c-border: #e7e1d2; --c-outline: #d9d2c2; --c-divider: #eee9dc; --c-ink: #232720; --c-ink-2: #4a4f45; --c-muted: #5a6158; --c-primary: ${primaryColor}; --c-on-primary: ${fg}; --c-ok-bg: #e6f2ef; --c-ok-bd: #b8d8d2; --c-ok-fg: #0e3b37; --c-err-bg: #f9e8e4; --c-err-bd: #e7b5ac; --c-err-fg: #a62b1f; --c-warn-bg: #fbf6e8; --c-warn-fg: #6c4610; --sh-top: inset 0 1px 0 rgba(255, 255, 255, 0.9); --sh-band: inset 0 1px 0 rgba(255, 255, 255, 0.22); --sh-card: 0 1px 2px rgba(35, 39, 32, 0.05), 0 8px 22px rgba(35, 39, 32, 0.06); --sh-kpi: 0 1px 2px rgba(35, 39, 32, 0.04); }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; margin: 0; color: var(--c-ink); background: var(--c-bg); }
  .band { background: ${primaryColor}; color: ${fg}; padding: 22px 24px; box-shadow: var(--sh-band); }
  .band-inner { max-width: 920px; margin: 0 auto; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap; }
  .band h1 { font-size: 21px; margin: 0; font-weight: 650; overflow-wrap: anywhere; letter-spacing: -0.01em; }
  .band p { margin: 4px 0 0; font-size: 13px; color: ${sub}; }
  .wrap { max-width: 920px; margin: 0 auto; padding: 20px 16px 40px; display: flex; flex-direction: column; gap: 16px; }
  .card { background: var(--c-card); border: 1px solid var(--c-border); border-radius: 14px; box-shadow: var(--sh-top), var(--sh-card); }
  form.card { padding: 20px; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px; }
  label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 550; color: var(--c-ink-2); overflow-wrap: anywhere; }
  label.check-field { flex-direction: row; align-items: center; gap: 10px; min-height: 40px; align-self: end; cursor: pointer; }
  input, select { height: 40px; padding: 0 10px; border: 1px solid var(--c-outline); border-radius: 8px; font: inherit; font-size: 14px; color: var(--c-ink); background: var(--c-card); width: 100%; transition: border-color 120ms cubic-bezier(0.2, 0, 0, 1); }
  input[type="checkbox"] { width: 20px; height: 20px; accent-color: var(--c-primary); flex-shrink: 0; }
  input:focus-visible, select:focus-visible, button:focus-visible { outline: 2px solid var(--c-primary); outline-offset: 2px; }
  .form-actions { grid-column: 1 / -1; display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  form button[type="submit"] { flex: 1; min-width: 140px; height: 42px; border: 0; border-radius: 8px; background: var(--c-primary); color: var(--c-on-primary); font-size: 15px; font-weight: 600; cursor: pointer; box-shadow: var(--sh-band); transition: filter 120ms cubic-bezier(0.2, 0, 0, 1), transform 120ms cubic-bezier(0.2, 0, 0, 1); }
  form button[type="submit"]:hover:not(:disabled) { filter: brightness(1.08); }
  form button[type="submit"]:active:not(:disabled), button.secondary:active:not(:disabled), .pill:active, .badge-toggle:active:not(:disabled) { transform: translateY(1px); }
  form button[type="submit"]:disabled, button.secondary:disabled { opacity: 0.6; cursor: not-allowed; }
  #cancelEdit { min-height: 42px; padding: 0 16px; }
  .feedback { padding: 10px 14px; border-radius: 10px; background: var(--c-ok-bg); border: 1px solid var(--c-ok-bd); color: var(--c-ok-fg); font-size: 14px; }
  .err-box { padding: 10px 14px; border-radius: 10px; background: var(--c-err-bg); border: 1px solid var(--c-err-bd); color: var(--c-err-fg); font-size: 14px; }
  .trunc-banner { padding: 10px 14px; border-top: 1px solid var(--c-divider); background: var(--c-warn-bg); color: var(--c-warn-fg); font-size: 13px; }`;
}

function buildWorkbenchStyles(): string {
  return `  .kpi-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
  .kpi-card { background: var(--c-card); border: 1px solid var(--c-border); border-radius: 12px; padding: 14px 16px; box-shadow: var(--sh-top), var(--sh-kpi); display: flex; flex-direction: column; gap: 4px; }
  .kpi-label { font-size: 12px; color: var(--c-muted); font-weight: 600; letter-spacing: 0.03em; }
  .kpi-value { font-size: 22px; font-weight: 700; color: var(--c-ink); font-variant-numeric: tabular-nums; line-height: 1.25; }
  .kpi-sub { font-size: 12px; color: var(--c-muted); font-variant-numeric: tabular-nums; }
  .kpi-bar { height: 6px; border-radius: 999px; background: var(--c-divider); overflow: hidden; margin-top: 4px; }
  .kpi-bar-fill { width: 100%; height: 100%; border-radius: 999px; background: var(--c-primary); transform-origin: left center; transition: transform 200ms cubic-bezier(0.2, 0, 0, 1); }
  .toolbar { padding: 14px 16px 12px; border-bottom: 1px solid var(--c-divider); display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
  .toolbar-left { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; flex: 1; min-width: 220px; }
  .toolbar-right { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .search-input { width: 210px; max-width: 100%; height: 36px; font-size: 13px; background: var(--c-surface); }
  .sort-select { width: auto; min-width: 126px; height: 36px; font-size: 13px; background: var(--c-surface); cursor: pointer; }
  .pills { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .pill { padding: 5px 11px; min-height: 32px; border: 1px solid var(--c-outline); border-radius: 999px; background: var(--c-card); color: var(--c-ink-2); font-size: 12px; font-weight: 550; cursor: pointer; transition: background 120ms, color 120ms, border-color 120ms, transform 120ms; }
  .pill:hover { background: var(--c-bg); }
  .pill.active { background: var(--c-primary); color: var(--c-on-primary); border-color: var(--c-primary); }
  .table-card { overflow: hidden; }
  .table-scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th { font-size: 12px; letter-spacing: 0.05em; color: var(--c-muted); background: var(--c-surface); text-align: left; padding: 10px 14px; white-space: nowrap; }
  td { border-top: 1px solid var(--c-divider); padding: 10px 14px; text-align: left; font-size: 14px; overflow-wrap: anywhere; }
  td.num { font-variant-numeric: tabular-nums; }
  tbody tr:nth-child(even) { background: var(--c-sunken); }
  tbody tr:hover { background: #f3efe3; }
  .badge { display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; border: 0; }
  .badge.yes { background: var(--c-primary); color: var(--c-on-primary); }
  .badge.no { background: #e8e2d4; color: var(--c-ink-2); }
  .badge-toggle { cursor: pointer; min-height: 28px; transition: filter 120ms, transform 120ms; }
  .badge-toggle:hover:not(:disabled) { filter: brightness(1.06); }
  .badge-toggle:disabled { opacity: 0.55; cursor: wait; }
  .ops { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button.secondary { padding: 6px 12px; min-height: 36px; border: 1px solid var(--c-outline); border-radius: 8px; background: var(--c-card); color: #3d433a; cursor: pointer; font-size: 13px; font-weight: 500; transition: background 120ms, border-color 120ms, color 120ms, transform 120ms; }
  button.secondary:hover:not(:disabled) { background: var(--c-bg); }
  button.secondary.danger:hover:not(:disabled) { border-color: var(--c-err-fg); color: var(--c-err-fg); background: #fff5f4; }
  td.empty { text-align: center; color: var(--c-muted); padding: 28px 14px; }
  .empty-wrap { display: flex; flex-direction: column; align-items: center; gap: 10px; }
  @media (max-width: 640px) { button.secondary { min-height: 40px; } .search-input { width: 100%; } .toolbar { flex-direction: column; align-items: stretch; } }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }`;
}

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildPageScriptHead(
  appName: string,
  entityLabel: string,
  fieldSpecs: { name: string; label: string; type: FieldSpec["type"]; options?: string[] }[],
): string {
  return `const APP_NAME = ${safeJson(appName)};
const ENTITY_LABEL = ${safeJson(entityLabel)};
const FIELDS = ${safeJson(fieldSpecs)};
const ADD_LABEL = ${safeJson(`新增${entityLabel}`)};
const form = document.getElementById("f");
const rowsEl = document.getElementById("rows");
const submitBtn = document.getElementById("submitBtn");
const cancelBtn = document.getElementById("cancelEdit");
const feedbackEl = document.getElementById("feedback");
const errEl = document.getElementById("errBox");
const truncEl = document.getElementById("truncBanner");
const kpiEl = document.getElementById("kpiStrip");
const searchEl = document.getElementById("searchInput");
const pillsEl = document.getElementById("filterPills");
const sortEl = document.getElementById("sortSelect");
const exportBtn = document.getElementById("exportCsvBtn");
let allItems = [];
let activeFilter = "all";
let editingId = null;
let feedbackTimer = null;
function showFeedback(msg) {
  errEl.hidden = true;
  feedbackEl.textContent = msg;
  feedbackEl.hidden = false;
  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { feedbackEl.hidden = true; }, 3000);
}
function showError(msg) {
  feedbackEl.hidden = true;
  errEl.textContent = msg;
  errEl.hidden = false;
}
function clearNotice() { errEl.hidden = true; }
function datePart(v) {
  if (typeof v !== "string") return "";
  const m = /^(\\d{4})-(\\d{2})-(\\d{2})/.exec(v);
  return m ? m[0] : "";
}
function formatDate(v) {
  const p = datePart(v);
  if (!p) return v === null || v === undefined ? "" : String(v);
  const parts = p.split("-");
  return parts[0] + "年" + Number(parts[1]) + "月" + Number(parts[2]) + "日";
}`;
}

function buildPageScriptLoadAndState(): string {
  return `async function load() {
  try {
    const res = await fetch("/api/items");
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || !body.data || !Array.isArray(body.data.items)) {
      showError((body && body.error && body.error.message) || "加载数据失败, 请稍后重试");
      return;
    }
    allItems = body.data.items;
    if (body.data.truncated === true || allItems.length >= 200) {
      const total = typeof body.data.total === "number" ? body.data.total : allItems.length;
      truncEl.textContent = "当前仅显示前 " + allItems.length + " 条记录（共 " + total + " 条），可先导出 CSV 备份或联系平台管理员。";
      truncEl.hidden = false;
    } else {
      truncEl.hidden = true;
    }
    renderAll();
  } catch {
    showError("加载数据失败, 请刷新重试");
  }
}
function numVal(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") { const n = Number(v); return Number.isFinite(n) ? n : null; }
  return null;
}
function fmtNum(n, isInt) {
  return isInt ? String(Math.round(n)) : n.toFixed(2).replace(/\\.00$/, "");
}
function getFilteredItems() {
  const q = (searchEl.value || "").trim().toLowerCase();
  const boolField = FIELDS.find((f) => f.type === "boolean");
  const optField = !boolField ? FIELDS.find((f) => Array.isArray(f.options) && f.options.length > 0) : null;
  const list = allItems.filter((row) => {
    if (boolField && activeFilter === "bool:true" && !row[boolField.name]) return false;
    if (boolField && activeFilter === "bool:false" && !!row[boolField.name]) return false;
    if (optField && activeFilter.startsWith("opt:") && String(row[optField.name] ?? "") !== activeFilter.slice(4)) return false;
    if (!q) return true;
    return FIELDS.some((f) => String(row[f.name] ?? "").toLowerCase().includes(q));
  });
  const sortMode = sortEl.value;
  const numField = FIELDS.find((f) => f.type === "decimal" || f.type === "integer");
  return [...list].sort((a, b) => {
    if (sortMode === "oldest") return Number(a.id) - Number(b.id);
    if (sortMode === "num_desc" && numField) return (numVal(b[numField.name]) ?? -Infinity) - (numVal(a[numField.name]) ?? -Infinity);
    if (sortMode === "num_asc" && numField) return (numVal(a[numField.name]) ?? Infinity) - (numVal(b[numField.name]) ?? Infinity);
    return Number(b.id) - Number(a.id);
  });
}`;
}

function buildPageScriptKpiAndPills(): string {
  return `function addKpiCard(label, value, sub, pct) {
  const card = document.createElement("div");
  card.className = "kpi-card";
  const l = document.createElement("div"); l.className = "kpi-label"; l.textContent = label;
  const v = document.createElement("div"); v.className = "kpi-value"; v.textContent = value;
  card.appendChild(l); card.appendChild(v);
  if (sub) { const s = document.createElement("div"); s.className = "kpi-sub"; s.textContent = sub; card.appendChild(s); }
  if (typeof pct === "number") {
    const bar = document.createElement("div"); bar.className = "kpi-bar";
    const fill = document.createElement("div"); fill.className = "kpi-bar-fill"; fill.style.transform = "scaleX(" + (pct / 100) + ")";
    bar.appendChild(fill); card.appendChild(bar);
  }
  kpiEl.appendChild(card);
}
function renderKpis(visible) {
  kpiEl.innerHTML = "";
  const total = allItems.length;
  const sub = visible.length !== total ? "当前筛选显示 " + visible.length + " 条" : ENTITY_LABEL + "总览";
  addKpiCard("记录总数", "共 " + total + " 条", sub);
  const numFields = FIELDS.filter((f) => f.type === "decimal" || f.type === "integer").slice(0, 2);
  for (const nf of numFields) {
    const vals = visible.map((r) => numVal(r[nf.name])).filter((x) => x !== null);
    const sum = vals.reduce((acc, x) => acc + x, 0);
    const avg = vals.length > 0 ? sum / vals.length : 0;
    addKpiCard(nf.label + "合计", fmtNum(sum, nf.type === "integer"), "均值 " + fmtNum(avg, false) + " · 有效 " + vals.length + " 条");
  }
  const bf = FIELDS.find((f) => f.type === "boolean");
  if (bf) {
    const done = visible.filter((r) => !!r[bf.name]).length;
    const pct = visible.length > 0 ? Math.round((done / visible.length) * 100) : 0;
    addKpiCard(bf.label, done + " / " + visible.length + " · " + pct + "%", "点击表格徽记可一键切换", pct);
  } else if (numFields.length === 0) {
    const firstText = FIELDS.find((f) => f.type === "text");
    const distinct = firstText ? new Set(visible.map((r) => String(r[firstText.name] ?? "").trim()).filter(Boolean)).size : 0;
    addKpiCard("去重" + (firstText ? firstText.label : "项"), distinct + " 项", "已持久化保存");
  }
}
function renderPills() {
  pillsEl.innerHTML = "";
  const defs = [{ id: "all", label: "全部 (" + allItems.length + ")" }];
  const bf = FIELDS.find((f) => f.type === "boolean");
  if (bf) {
    const yes = allItems.filter((r) => !!r[bf.name]).length;
    defs.push({ id: "bool:true", label: bf.label + " (" + yes + ")" });
    defs.push({ id: "bool:false", label: "未" + bf.label + " (" + (allItems.length - yes) + ")" });
  } else {
    const optField = FIELDS.find((f) => Array.isArray(f.options) && f.options.length > 0);
    if (optField) {
      for (const opt of optField.options.slice(0, 5)) {
        const cnt = allItems.filter((r) => String(r[optField.name] ?? "") === opt).length;
        defs.push({ id: "opt:" + opt, label: opt + " (" + cnt + ")" });
      }
    }
  }
  for (const d of defs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill" + (activeFilter === d.id ? " active" : "");
    btn.textContent = d.label;
    btn.onclick = () => { activeFilter = d.id; renderAll(); };
    pillsEl.appendChild(btn);
  }
}`;
}

function buildPageScriptTableAndActions(): string {
  return `async function toggleBooleanCell(row, fieldName, btn) {
  btn.disabled = true;
  clearNotice();
  const payload = {};
  for (const f of FIELDS) payload[f.name] = f.name === fieldName ? !row[fieldName] : row[f.name];
  try {
    const res = await fetch("/api/items/" + row.id, {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const b = await res.json().catch(() => null);
      showError((b && b.error && b.error.message) || "状态更新失败");
      return;
    }
    showFeedback("已切换状态");
    await load();
  } catch {
    showError("状态更新请求未送达");
  } finally {
    btn.disabled = false;
  }
}
async function seedSampleData(btn) {
  btn.disabled = true;
  clearNotice();
  const samples = [0, 1].map((idx) => {
    const row = {};
    for (const f of FIELDS) {
      if (f.type === "boolean") row[f.name] = idx === 0;
      else if (f.type === "integer") row[f.name] = (idx + 1) * 5;
      else if (f.type === "decimal") row[f.name] = idx === 0 ? 68.5 : 120;
      else if (f.type === "date") row[f.name] = idx === 0 ? "2026-12-15" : "2026-12-20";
      else if (Array.isArray(f.options) && f.options.length > 0) row[f.name] = f.options[idx % f.options.length];
      else row[f.name] = "示例" + f.label + " " + (idx + 1);
    }
    return row;
  });
  try {
    for (const s of samples) {
      const res = await fetch("/api/items", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(s),
      });
      if (!res.ok) throw new Error("seed failed");
    }
    showFeedback("已填入 2 条示例数据");
    await load();
  } catch {
    showError("填入示例数据失败, 请手动录入");
  } finally {
    btn.disabled = false;
  }
}
function exportCsv() {
  const visible = getFilteredItems();
  const esc = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  const head = FIELDS.map((f) => esc(f.label)).join(",");
  const lines = visible.map((r) => FIELDS.map((f) => {
    const v = r[f.name];
    return esc(typeof v === "boolean" ? (v ? "是" : "否") : f.type === "date" ? datePart(v) : v);
  }).join(","));
  const blob = new Blob(["\\uFEFF" + [head, ...lines].join("\\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = APP_NAME + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  showFeedback("已导出 " + visible.length + " 条记录 (CSV)");
}`;
}

function buildPageScriptRows(): string {
  return `function renderRows(items) {
  rowsEl.innerHTML = "";
  if (items.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = FIELDS.length + 1;
    td.className = "empty";
    const box = document.createElement("div");
    box.className = "empty-wrap";
    const msg = document.createElement("span");
    msg.textContent = allItems.length === 0
      ? "还没有记录。在上面填好，点新增就会出现在这里。"
      : "当前搜索或筛选条件下没有匹配记录。";
    box.appendChild(msg);
    if (allItems.length === 0) {
      const seedBtn = document.createElement("button");
      seedBtn.type = "button"; seedBtn.id = "seedSampleBtn"; seedBtn.className = "secondary";
      seedBtn.textContent = "填入示例数据";
      seedBtn.onclick = () => { void seedSampleData(seedBtn); };
      box.appendChild(seedBtn);
    }
    td.appendChild(box); tr.appendChild(td); rowsEl.appendChild(tr);
    return;
  }
  for (const row of items) {
    const tr = document.createElement("tr");
    for (const f of FIELDS) {
      const td = document.createElement("td");
      if (f.type === "integer" || f.type === "decimal") td.className = "num";
      const v = row[f.name];
      if (typeof v === "boolean") {
        const badge = document.createElement("button");
        badge.type = "button";
        badge.className = "badge " + (v ? "yes" : "no") + " badge-toggle";
        badge.textContent = v ? "是" : "否";
        badge.title = "点击切换状态";
        badge.onclick = () => { void toggleBooleanCell(row, f.name, badge); };
        td.appendChild(badge);
      } else {
        td.textContent = v === null || v === undefined ? "" : f.type === "date" ? formatDate(v) : String(v);
      }
      tr.appendChild(td);
    }
    const ops = document.createElement("td");
    ops.className = "ops";
    const edit = document.createElement("button");
    edit.type = "button"; edit.className = "secondary"; edit.textContent = "编辑";
    edit.onclick = () => { startEdit(row); };
    ops.appendChild(edit);
    const del = document.createElement("button");
    del.type = "button"; del.className = "secondary danger"; del.textContent = "删除";
    del.onclick = async () => {
      del.disabled = true; clearNotice();
      try {
        const dRes = await fetch("/api/items/" + row.id, { method: "DELETE" });
        if (!dRes.ok) {
          const dBody = await dRes.json().catch(() => null);
          showError((dBody && dBody.error && dBody.error.message) || "删除失败, 请稍后重试");
          return;
        }
        if (editingId === row.id) { form.reset(); resetEdit(); }
        showFeedback("已删除");
        await load();
      } catch {
        showError("删除请求未送达, 请检查网络后重试");
      } finally {
        del.disabled = false;
      }
    };
    ops.appendChild(del); tr.appendChild(ops); rowsEl.appendChild(tr);
  }
}
function renderAll() {
  const visible = getFilteredItems();
  renderKpis(visible);
  renderPills();
  renderRows(visible);
}`;
}

function buildPageScriptForm(): string {
  return `function startEdit(row) {
  editingId = row.id;
  clearNotice();
  for (const f of FIELDS) {
    const el = form.elements.namedItem(f.name);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = !!row[f.name];
    else if (el.type === "date") el.value = datePart(row[f.name]);
    else el.value = row[f.name] === null || row[f.name] === undefined ? "" : String(row[f.name]);
  }
  submitBtn.textContent = "保存修改";
  cancelBtn.style.display = "";
  const first = form.querySelector("input, select, textarea");
  if (first) first.focus();
}
function resetEdit() {
  editingId = null;
  submitBtn.textContent = ADD_LABEL;
  cancelBtn.style.display = "none";
}
cancelBtn.addEventListener("click", () => { form.reset(); resetEdit(); clearNotice(); });
searchEl.addEventListener("input", () => { renderAll(); });
sortEl.addEventListener("change", () => { renderAll(); });
exportBtn.addEventListener("click", () => { exportCsv(); });
form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  clearNotice();
  const data = {};
  for (const f of FIELDS) {
    const el = form.elements.namedItem(f.name);
    if (el.type === "checkbox") data[f.name] = el.checked;
    else if (el.type === "number") data[f.name] = el.value === "" ? null : Number(el.value);
    else data[f.name] = el.value === "" ? null : el.value;
  }
  const wasEdit = editingId !== null;
  submitBtn.disabled = true;
  try {
    const res = await fetch(wasEdit ? "/api/items/" + editingId : "/api/items", {
      method: wasEdit ? "PUT" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      showError((errBody && errBody.error && errBody.error.message) || "保存失败, 请检查填写内容");
      return;
    }
    form.reset();
    resetEdit();
    showFeedback(wasEdit ? "已保存修改" : "已新增");
    await load();
  } catch {
    showError("保存请求未送达, 请检查网络后重试");
  } finally {
    submitBtn.disabled = false;
  }
});
load();`;
}

function buildSortOptions(fields: FieldSpec[]): string {
  const numField = fields.find((f) => f.type === "decimal" || f.type === "integer");
  const base = `<option value="newest">最新优先</option><option value="oldest">最早优先</option>`;
  if (!numField) return base;
  const lbl = escHtml(numField.label);
  return `${base}<option value="num_desc">${lbl}降序</option><option value="num_asc">${lbl}升序</option>`;
}

/** 根据 Spec 确定性渲染全功能交互式单页 HTML 应用。 */
export function renderGeneratedAppPage(spec: Spec): string {
  const { entity, design, appName } = spec.core;
  const safeAppName = escHtml(appName);
  const safeEntityLabel = escHtml(entity.label);
  const { fg, sub } = contrastOnPrimary(design.primaryColor);
  const fieldSpecs = entity.fields.map((f) => ({
    name: f.name,
    label: f.label,
    type: f.type,
    ...(f.options ? { options: f.options } : {}),
  }));
  const headers = entity.fields.map((f) => `<th>${escHtml(f.label)}</th>`).join("");
  const script = [
    buildPageScriptHead(appName, entity.label, fieldSpecs),
    buildPageScriptLoadAndState(),
    buildPageScriptKpiAndPills(),
    buildPageScriptTableAndActions(),
    buildPageScriptRows(),
    buildPageScriptForm(),
  ].join("\n");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeAppName}</title>
<style>
${buildBaseStyles(design.primaryColor, fg, sub)}
${buildWorkbenchStyles()}
</style>
</head>
<body>
<header class="band">
  <div class="band-inner">
    <div>
      <h1>${safeAppName}</h1>
      <p>在这里新增、筛选、统计和管理${safeEntityLabel}</p>
    </div>
  </div>
</header>
<main class="wrap">
<section id="kpiStrip" class="kpi-strip" aria-label="实时统计概览"></section>
<form id="f" class="card">
${buildFormInputs(entity.fields)}
  <div class="form-actions">
    <button type="submit" id="submitBtn">新增${safeEntityLabel}</button>
    <button type="button" id="cancelEdit" class="secondary" style="display:none">取消编辑</button>
  </div>
</form>
<div id="feedback" class="feedback" role="status" aria-live="polite" hidden></div>
<div id="errBox" class="err-box" role="alert" hidden></div>
<section class="card table-card">
<div id="toolbar" class="toolbar">
  <div class="toolbar-left">
    <input id="searchInput" class="search-input" type="search" placeholder="搜索${safeEntityLabel}…" aria-label="搜索${safeEntityLabel}">
    <div id="filterPills" class="pills" role="group" aria-label="快速筛选"></div>
  </div>
  <div class="toolbar-right">
    <select id="sortSelect" class="sort-select" aria-label="排序方式">${buildSortOptions(entity.fields)}</select>
    <button type="button" id="exportCsvBtn" class="secondary">导出 CSV</button>
  </div>
</div>
<div class="table-scroll">
<table>
  <thead><tr>${headers}<th>操作</th></tr></thead>
  <tbody id="rows"><tr><td colspan="${entity.fields.length + 1}" class="empty">正在加载…</td></tr></tbody>
</table>
</div>
<div id="truncBanner" class="trunc-banner" role="status" hidden></div>
</section>
</main>
<script>
${script}
</script>
</body>
</html>
`;
}
