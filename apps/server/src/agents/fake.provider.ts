import type { FieldSpec, Prd, Spec } from "@atoms/shared";
import type { DraftProgress, GeneratedFile, LLMProviderPort, ProviderDraft } from "./ports.js";

/** B4 流式形态 (测试替身): 确定性地按四分位报告累计字符数, 与真实
 * 供应商的增量回调同形状, 供编排层进度事件链路在 Fake 面可测。 */
function reportSlices(onProgress: DraftProgress | undefined, total: number): void {
  if (!onProgress) return;
  for (const f of [0.25, 0.5, 0.75, 1]) onProgress({ chars: Math.round(total * f) });
}

/**
 * DeterministicFakeProvider — 测试替身, 不是智能实现。
 * 同一输入必然同一输出 (无随机、无时钟), 供简单核端到端验收可复现;
 * 真实生成质量由真实供应商适配器承担 (待用户定供应商与额度后接入)。
 * 模板按需求关键词确定性选型, 字段集为手写真实形态 (LESSONS-GUARD C3)。
 */
interface EntityTemplate {
  appTitle: string;
  entityName: string;
  entityLabel: string;
  primaryColor: string;
  fields: FieldSpec[];
}

const TEMPLATES: { keywords: RegExp; tpl: EntityTemplate }[] = [
  {
    keywords: /待办|任务清单|todo/i,
    tpl: {
      appTitle: "待办事项应用",
      entityName: "task",
      entityLabel: "任务",
      primaryColor: "#13524E",
      fields: [
        { name: "title", label: "标题", type: "text", required: true },
        { name: "done", label: "已完成", type: "boolean", required: false },
        { name: "due_date", label: "截止日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /记账|账单|消费|支出|收入/,
    tpl: {
      appTitle: "记账本应用",
      entityName: "expense",
      entityLabel: "账目",
      primaryColor: "#835417",
      fields: [
        { name: "item", label: "事项", type: "text", required: true },
        { name: "amount", label: "金额", type: "decimal", required: true },
        { name: "category", label: "分类", type: "text", required: false },
        { name: "spent_on", label: "日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /图书|书籍|借阅/,
    tpl: {
      appTitle: "图书管理应用",
      entityName: "book",
      entityLabel: "图书",
      primaryColor: "#1D4ED8",
      fields: [
        { name: "title", label: "书名", type: "text", required: true },
        { name: "author", label: "作者", type: "text", required: false },
        { name: "isbn", label: "ISBN", type: "text", required: false },
        { name: "status", label: "状态", type: "text", required: false },
      ],
    },
  },
  {
    keywords: /留言|评论|访客/,
    tpl: {
      appTitle: "留言板应用",
      entityName: "message",
      entityLabel: "留言",
      primaryColor: "#6D28D9",
      fields: [
        { name: "author", label: "留言人", type: "text", required: true },
        { name: "content", label: "内容", type: "text", required: true },
        { name: "created_on", label: "日期", type: "date", required: false },
      ],
    },
  },
  {
    keywords: /库存|存货|仓库/,
    tpl: {
      appTitle: "库存管理应用",
      entityName: "inventory_item",
      entityLabel: "库存项",
      primaryColor: "#A13A2E",
      fields: [
        { name: "name", label: "名称", type: "text", required: true },
        { name: "quantity", label: "数量", type: "integer", required: true },
        { name: "unit_price", label: "单价", type: "decimal", required: false },
        { name: "location", label: "存放位置", type: "text", required: false },
      ],
    },
  },
];

const FALLBACK: EntityTemplate = {
  appTitle: "数据管理应用",
  entityName: "item",
  entityLabel: "条目",
  primaryColor: "#13524E",
  fields: [
    { name: "name", label: "名称", type: "text", required: true },
    { name: "note", label: "备注", type: "text", required: false },
    { name: "created_on", label: "日期", type: "date", required: false },
  ],
};

function pickTemplate(requirement: string): EntityTemplate {
  for (const { keywords, tpl } of TEMPLATES) {
    if (keywords.test(requirement)) return tpl;
  }
  return FALLBACK;
}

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

function buildFormInputs(fields: FieldSpec[]): string {
  return fields
    .map((f) => {
      const label = escHtml(f.label);
      if (f.type === "boolean") {
        return `        <label class="check-field"><input name="${f.name}" type="checkbox"><span>${label}</span></label>`;
      }
      const inputType = f.type === "date" ? "date" : f.type === "text" ? "text" : "number";
      const step = f.type === "decimal" ? ' step="0.01"' : f.type === "integer" ? ' step="1"' : "";
      return `        <label>${label}<input name="${f.name}" type="${inputType}"${step}${f.required ? " required" : ""}></label>`;
    })
    .join("\n");
}

function buildPageStyles(primaryColor: string): string {
  const { fg, sub } = contrastOnPrimary(primaryColor);
  return `  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; margin: 0; color: #232720; background: #f7f4ee; }
  .band { background: ${primaryColor}; color: ${fg}; padding: 22px 24px; }
  .band h1 { font-size: 21px; margin: 0; font-weight: 650; overflow-wrap: anywhere; }
  .band p { margin: 4px 0 0; font-size: 13px; color: ${sub}; }
  .wrap { max-width: 880px; margin: 0 auto; padding: 20px 16px 36px; display: flex; flex-direction: column; gap: 16px; }
  .card { background: #fff; border: 1px solid #e7e1d2; border-radius: 14px; box-shadow: 0 1px 2px rgba(35, 39, 32, 0.05), 0 8px 22px rgba(35, 39, 32, 0.06); }
  form.card { padding: 20px; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px; }
  label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 550; color: #4a4f45; overflow-wrap: anywhere; }
  label.check-field { flex-direction: row; align-items: center; gap: 10px; min-height: 40px; align-self: end; cursor: pointer; }
  input { height: 40px; padding: 0 10px; border: 1px solid #d9d2c2; border-radius: 8px; font: inherit; font-size: 14px; color: #232720; background: #fff; width: 100%; }
  input[type="checkbox"] { width: 20px; height: 20px; accent-color: ${primaryColor}; flex-shrink: 0; }
  input:focus-visible, button:focus-visible { outline: 2px solid ${primaryColor}; outline-offset: 2px; }
  .form-actions { grid-column: 1 / -1; display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  form button[type="submit"] { flex: 1; min-width: 140px; height: 42px; border: 0; border-radius: 8px; background: ${primaryColor}; color: ${fg}; font-size: 15px; font-weight: 600; cursor: pointer; }
  form button[type="submit"]:hover:not(:disabled) { filter: brightness(1.08); }
  form button[type="submit"]:disabled, button.secondary:disabled { opacity: 0.6; cursor: not-allowed; }
  #cancelEdit { min-height: 42px; padding: 0 16px; }
  .feedback { padding: 10px 14px; border-radius: 10px; background: #e6f2ef; border: 1px solid #b8d8d2; color: #0e3b37; font-size: 14px; }
  .err-box { padding: 10px 14px; border-radius: 10px; background: #f9e8e4; border: 1px solid #e7b5ac; color: #a62b1f; font-size: 14px; }
  .trunc-banner { padding: 10px 14px; border-top: 1px solid #eee9dc; background: #fbf6e8; color: #6c4610; font-size: 13px; }
  .table-card { padding: 6px 0; overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th { font-size: 12px; letter-spacing: 0.05em; color: #5a6158; background: #fbfaf6; text-align: left; padding: 10px 14px; white-space: nowrap; }
  td { border-top: 1px solid #eee9dc; padding: 10px 14px; text-align: left; font-size: 14px; overflow-wrap: anywhere; }
  td.num { font-variant-numeric: tabular-nums; }
  tbody tr:nth-child(even) { background: #faf7f0; }
  tbody tr:hover { background: #f3efe3; }
  .badge { display: inline-block; padding: 1px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; }
  .badge.yes { background: ${primaryColor}; color: ${fg}; }
  .badge.no { background: #e8e2d4; color: #4a4f45; }
  .ops { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button.secondary { padding: 6px 12px; min-height: 36px; border: 1px solid #d9d2c2; border-radius: 8px; background: #fff; color: #3d433a; cursor: pointer; font-size: 13px; }
  button.secondary:hover:not(:disabled) { background: #f7f4ee; }
  button.secondary.danger:hover:not(:disabled) { border-color: #a62b1f; color: #a62b1f; background: #fff5f4; }
  td.empty { text-align: center; color: #5a6158; padding: 28px 14px; }
  @media (max-width: 640px) { button.secondary { min-height: 40px; } }`;
}

function buildPageScriptHead(entityLabel: string, fieldSpecs: { name: string; type: FieldSpec["type"] }[]): string {
  const safeAddLabel = JSON.stringify(`新增${entityLabel}`);
  return `const FIELDS = ${JSON.stringify(fieldSpecs)};
const ADD_LABEL = ${safeAddLabel};
const form = document.getElementById("f");
const rowsEl = document.getElementById("rows");
const submitBtn = document.getElementById("submitBtn");
const cancelBtn = document.getElementById("cancelEdit");
const feedbackEl = document.getElementById("feedback");
const errEl = document.getElementById("errBox");
const truncEl = document.getElementById("truncBanner");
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

function buildPageScriptLoad(): string {
  return `async function load() {
  try {
    const res = await fetch("/api/items");
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || !body.data || !Array.isArray(body.data.items)) {
      showError((body && body.error && body.error.message) || "加载数据失败, 请稍后重试");
      return;
    }
    const items = body.data.items;
    rowsEl.innerHTML = "";
    if (body.data.truncated === true || items.length >= 200) {
      const total = typeof body.data.total === "number" ? body.data.total : items.length;
      truncEl.textContent = "当前仅显示前 " + items.length + " 条记录（共 " + total + " 条），如需查看更多请联系平台管理员或导出数据。";
      truncEl.hidden = false;
    } else {
      truncEl.hidden = true;
    }
    if (items.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = FIELDS.length + 1;
      td.className = "empty";
      td.textContent = "还没有记录。在上面填好, 点新增就会出现在这里。";
      tr.appendChild(td);
      rowsEl.appendChild(tr);
      return;
    }
    for (const row of items) {
      const tr = document.createElement("tr");
      for (const f of FIELDS) {
        const td = document.createElement("td");
        if (f.type === "integer" || f.type === "decimal") td.className = "num";
        const v = row[f.name];
        if (typeof v === "boolean") {
          const badge = document.createElement("span");
          badge.className = "badge " + (v ? "yes" : "no");
          badge.textContent = v ? "是" : "否";
          td.appendChild(badge);
        } else {
          td.textContent = v === null || v === undefined ? "" : f.type === "date" ? formatDate(v) : String(v);
        }
        tr.appendChild(td);
      }
      const ops = document.createElement("td");
      ops.className = "ops";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "secondary"; edit.textContent = "编辑";
      edit.onclick = () => { startEdit(row); };
      ops.appendChild(edit);
      const del = document.createElement("button");
      del.type = "button";
      del.className = "secondary danger"; del.textContent = "删除";
      del.onclick = async () => {
        del.disabled = true;
        clearNotice();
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
      ops.appendChild(del);
      tr.appendChild(ops);
      rowsEl.appendChild(tr);
    }
  } catch {
    showError("加载数据失败, 请刷新重试");
  }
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

function buildPageScript(entityLabel: string, fieldSpecs: { name: string; type: FieldSpec["type"] }[]): string {
  return [buildPageScriptHead(entityLabel, fieldSpecs), buildPageScriptLoad(), buildPageScriptForm()].join("\n");
}

export class DeterministicFakeProvider implements LLMProviderPort {
  readonly id = "fake-deterministic";

  async draftPrd(requirement: string, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>> {
    const tpl = pickTemplate(requirement);
    const prd: Prd = {
      version: 1,
      title: tpl.appTitle,
      summary: `根据需求「${requirement.trim()}」生成的${tpl.appTitle}: 支持${tpl.entityLabel}的新增、查看、编辑与删除, 数据持久化保存。`,
      entity: { name: tpl.entityName, label: tpl.entityLabel, fields: tpl.fields },
      features: [
        `${tpl.entityLabel}列表查看`,
        `新增${tpl.entityLabel}`,
        `编辑${tpl.entityLabel}`,
        `删除${tpl.entityLabel}`,
      ],
      acceptance: [
        `WHEN 用户提交一条${tpl.entityLabel}, THE APP SHALL 保存后在列表中可见`,
        `WHEN 用户刷新页面, THE APP SHALL 仍能读到此前保存的${tpl.entityLabel}`,
        `WHEN 用户删除一条${tpl.entityLabel}, THE APP SHALL 在列表中移除且刷新后不复现`,
      ],
    };
    reportSlices(onProgress, JSON.stringify(prd).length);
    return { value: prd };
  }

  /**
   * 迭代 PRD (测试替身确定性实现): 从变更需求中解析一个新增字段。
   * 解析规则 (手写夹具口径, C3): snake_case 标识为字段名; 类型由中文关键词定
   * (整数→integer, 小数/金额→decimal, 日期→date, 是否/布尔→boolean, 其余 text);
   * 展示名取「展示名 X」或「X 字段」前的中文词, 缺失回落字段名。
   * 解析不到新字段时原样返回基线 PRD (不伪造增量, 由调用方按字段差集发现无变化)。
   */
  async draftIterationPrd(base: Prd, requirement: string, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>> {
    // 破坏性增量 (G-04 夹具口径): 「删除/去掉/移除字段 X」删字段;
    // 「X 改成/改为 <类型词>」改字段类型。命中任一即按破坏性增量产出,
    // 由 runner 的 awaiting_destructive 门处置, 不走下方新增字段路径。
    const removeMatch = requirement.match(/(?:删除|去掉|移除)(?:字段|列)?\s*([a-z][a-z0-9_]*)/);
    const typeMatch = requirement.match(/([a-z][a-z0-9_]*)\s*(?:改成|改为)\s*(整数|小数|金额|日期|是否|布尔|文本)/);
    if (removeMatch || typeMatch) {
      const prd: Prd = structuredClone(base);
      if (removeMatch) {
        prd.entity.fields = prd.entity.fields.filter((f) => f.name !== removeMatch[1]);
      }
      if (typeMatch) {
        const typeMap: Record<string, FieldSpec["type"]> = {
          整数: "integer", 小数: "decimal", 金额: "decimal", 日期: "date",
          是否: "boolean", 布尔: "boolean", 文本: "text",
        };
        prd.entity.fields = prd.entity.fields.map((f) =>
          f.name === typeMatch[1] ? { ...f, type: typeMap[typeMatch[2]!]! } : f);
      }
      prd.summary = `${base.summary} 本次迭代: ${requirement.trim()}`;
      reportSlices(onProgress, JSON.stringify(prd).length);
      return { value: prd };
    }
    const existing = new Set(base.entity.fields.map((f) => f.name));
    const candidates = requirement.match(/[a-z][a-z0-9_]{1,47}/g) ?? [];
    const name = candidates.find((c) => !existing.has(c) && !["api", "items", "id"].includes(c));
    if (!name) {
      const clone = structuredClone(base);
      reportSlices(onProgress, JSON.stringify(clone).length);
      return { value: clone };
    }
    const type: FieldSpec["type"] =
      /整数/.test(requirement) ? "integer"
      : /小数|金额/.test(requirement) ? "decimal"
      : /日期/.test(requirement) ? "date"
      : /是否|布尔/.test(requirement) ? "boolean"
      : "text";
    const labelMatch = requirement.match(/展示名[:：]?\s*([^\s,，、]+)/) ?? requirement.match(/([一-龥]{1,10})(?:字段|列)/);
    const label = labelMatch?.[1] ?? name;
    const prd: Prd = structuredClone(base);
    prd.entity.fields = [...prd.entity.fields, { name, label, type, required: false }];
    prd.features = [...prd.features, `新增字段「${label}」的录入与展示`];
    prd.summary = `${base.summary} 本次迭代: ${requirement.trim()}`;
    reportSlices(onProgress, JSON.stringify(prd).length);
    return { value: prd };
  }

  async draftSpec(prd: Prd, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>> {
    const tpl = pickTemplate(prd.title + prd.summary);
    const table = prd.entity.name.endsWith("s") ? prd.entity.name : `${prd.entity.name}s`;
    const spec: Spec = {
      version: 1,
      core: {
        appName: prd.title,
        entity: { name: prd.entity.name, label: prd.entity.label, table, fields: prd.entity.fields },
        endpoints: [
          { method: "GET", path: "/api/items", purpose: `列出全部${prd.entity.label}` },
          { method: "POST", path: "/api/items", purpose: `新增一条${prd.entity.label}` },
          { method: "PUT", path: "/api/items/:id", purpose: `更新一条${prd.entity.label}` },
          { method: "DELETE", path: "/api/items/:id", purpose: `删除一条${prd.entity.label}` },
        ],
        pages: [{ path: "/", purpose: `${prd.entity.label}管理页 (表单 + 列表)` }],
        design: { primaryColor: tpl.primaryColor, density: "comfortable" },
      },
      filePlan: [
        { path: "db/schema.sql", generator: "codegen", dependency: "narrow", purpose: "项目库 schema 迁移 SQL" },
        { path: "web/api.d.ts", generator: "codegen", dependency: "narrow", purpose: "前端 API 客户端类型" },
        { path: "app.json", generator: "codegen", dependency: "wide", purpose: "应用清单 (汇合文件, 单写者)" },
        { path: "server.mjs", generator: "template", dependency: "narrow", purpose: "模板运行时 (Hono 形态的零依赖子进程服务)" },
        { path: "web/index.html", generator: "alex", dependency: "narrow", purpose: "应用单页 (表单 + 列表 + CRUD 交互)" },
      ],
      deps: { packages: [] },
    };
    reportSlices(onProgress, JSON.stringify(spec).length);
    return { value: spec };
  }

  async draftAppPage(
    spec: Spec,
    onProgress?: DraftProgress,
    _repairContext?: { problems: string },
  ): Promise<ProviderDraft<GeneratedFile>> {
    const { entity, design, appName } = spec.core;
    const safeAppName = escHtml(appName);
    const safeEntityLabel = escHtml(entity.label);
    const inputs = buildFormInputs(entity.fields);
    const fieldSpecs = entity.fields.map((f) => ({ name: f.name, type: f.type }));
    const headers = entity.fields.map((f) => `<th>${escHtml(f.label)}</th>`).join("");
    const content = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeAppName}</title>
<style>
${buildPageStyles(design.primaryColor)}
</style>
</head>
<body>
<header class="band">
  <h1>${safeAppName}</h1>
  <p>在这里新增和查看${safeEntityLabel}</p>
</header>
<div class="wrap">
<form id="f" class="card">
${inputs}
  <div class="form-actions">
    <button type="submit" id="submitBtn">新增${safeEntityLabel}</button>
    <button type="button" id="cancelEdit" class="secondary" style="display:none">取消编辑</button>
  </div>
</form>
<div id="feedback" class="feedback" role="status" aria-live="polite" hidden></div>
<div id="errBox" class="err-box" role="alert" hidden></div>
<div class="card table-card">
<table>
  <thead><tr>${headers}<th>操作</th></tr></thead>
  <tbody id="rows"><tr><td colspan="${entity.fields.length + 1}" class="empty">正在加载…</td></tr></tbody>
</table>
<div id="truncBanner" class="trunc-banner" role="status" hidden></div>
</div>
</div>
<script>
${buildPageScript(entity.label, fieldSpecs)}
</script>
</body>
</html>
`;
    reportSlices(onProgress, content.length);
    return { value: { path: "web/index.html", content } };
  }
}
