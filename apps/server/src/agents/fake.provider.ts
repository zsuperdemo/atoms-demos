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

  async draftAppPage(spec: Spec, onProgress?: DraftProgress): Promise<ProviderDraft<GeneratedFile>> {
    const { entity, design, appName } = spec.core;
    const inputs = entity.fields
      .map((f) => {
        const inputType =
          f.type === "boolean" ? "checkbox" : f.type === "date" ? "date" : f.type === "text" ? "text" : "number";
        const step = f.type === "decimal" ? ' step="0.01"' : f.type === "integer" ? ' step="1"' : "";
        return `        <label>${f.label}<input name="${f.name}" type="${inputType}"${step}${f.required ? " required" : ""}></label>`;
      })
      .join("\n");
    const fieldSpecs = entity.fields.map((f) => ({ name: f.name, type: f.type }));
    const content = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${appName}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: system-ui, sans-serif; margin: 0; color: #232720; background: #f7f4ee; }
  .band { background: ${design.primaryColor}; color: #fff; padding: 22px 24px; }
  .band h1 { font-size: 21px; margin: 0; font-weight: 650; overflow-wrap: anywhere; }
  .band p { margin: 4px 0 0; font-size: 13px; color: rgba(255, 255, 255, 0.85); }
  .wrap { max-width: 880px; margin: 0 auto; padding: 20px 16px 36px; display: flex; flex-direction: column; gap: 16px; }
  .card { background: #fff; border: 1px solid #e7e1d2; border-radius: 14px; box-shadow: 0 1px 2px rgba(35, 39, 32, 0.05), 0 8px 22px rgba(35, 39, 32, 0.06); }
  form.card { padding: 20px; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px; }
  label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 550; color: #4a4f45; overflow-wrap: anywhere; }
  input { height: 40px; padding: 0 10px; border: 1px solid #d9d2c2; border-radius: 8px; font: inherit; font-size: 14px; color: #232720; background: #fff; width: 100%; }
  input[type="checkbox"] { width: 20px; height: 20px; accent-color: ${design.primaryColor}; }
  input:focus-visible { outline: 2px solid ${design.primaryColor}; outline-offset: 1px; }
  form button[type="submit"] { grid-column: 1 / -1; height: 42px; border: 0; border-radius: 8px; background: ${design.primaryColor}; color: #fff; font-size: 15px; font-weight: 600; cursor: pointer; }
  form button[type="submit"]:hover { filter: brightness(1.1); }
  .table-card { padding: 6px 0; overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th { font-size: 12px; letter-spacing: 0.05em; color: #6b7268; background: #fbfaf6; text-align: left; padding: 10px 14px; white-space: nowrap; }
  td { border-top: 1px solid #eee9dc; padding: 10px 14px; text-align: left; font-size: 14px; overflow-wrap: anywhere; }
  tbody tr:nth-child(even) { background: #faf7f0; }
  tbody tr:hover { background: #f3efe3; }
  .badge { display: inline-block; padding: 1px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; }
  .badge.yes { background: ${design.primaryColor}; color: #fff; }
  .badge.no { background: #e8e2d4; color: #55504a; }
  button.secondary { padding: 4px 12px; min-height: 32px; border: 1px solid #d9d2c2; border-radius: 8px; background: #fff; color: #55504a; cursor: pointer; font-size: 13px; }
  td.empty { text-align: center; color: #6b7268; padding: 28px 14px; }
</style>
</head>
<body>
<header class="band">
  <h1>${appName}</h1>
  <p>在这里新增和查看${entity.label}</p>
</header>
<div class="wrap">
<form id="f" class="card">
${inputs}
  <button type="submit" id="submitBtn">新增${entity.label}</button>
  <button type="button" id="cancelEdit" class="secondary" style="display:none">取消编辑</button>
</form>
<div class="card table-card">
<table>
  <thead><tr>${entity.fields.map((f) => `<th>${f.label}</th>`).join("")}<th>操作</th></tr></thead>
  <tbody id="rows"></tbody>
</table>
</div>
</div>
<script>
const FIELDS = ${JSON.stringify(fieldSpecs)};
const form = document.getElementById("f");
const rowsEl = document.getElementById("rows");
let editingId = null;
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
}
async function load() {
  const res = await fetch("/api/items");
  const body = await res.json();
  rowsEl.innerHTML = "";
  if (body.data.items.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = FIELDS.length + 1;
    td.className = "empty";
    td.textContent = "还没有记录。在上面填好, 点新增就会出现在这里。";
    tr.appendChild(td);
    rowsEl.appendChild(tr);
  }
  for (const row of body.data.items) {
    const tr = document.createElement("tr");
    for (const f of FIELDS) {
      const td = document.createElement("td");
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
    const edit = document.createElement("button");
    edit.className = "secondary"; edit.textContent = "编辑";
    edit.onclick = () => { startEdit(row); };
    ops.appendChild(edit);
    const del = document.createElement("button");
    del.className = "secondary"; del.textContent = "删除";
    del.onclick = async () => { await fetch("/api/items/" + row.id, { method: "DELETE" }); if (editingId === row.id) { form.reset(); resetEdit(); } await load(); };
    ops.appendChild(del);
    tr.appendChild(ops);
    rowsEl.appendChild(tr);
  }
}
function startEdit(row) {
  editingId = row.id;
  for (const f of FIELDS) {
    const el = form.elements.namedItem(f.name);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = !!row[f.name];
    else if (el.type === "date") el.value = datePart(row[f.name]);
    else el.value = row[f.name] === null || row[f.name] === undefined ? "" : String(row[f.name]);
  }
  document.getElementById("submitBtn").textContent = "保存修改";
  document.getElementById("cancelEdit").style.display = "";
  const first = form.querySelector("input, select, textarea");
  if (first) first.focus();
}
function resetEdit() {
  editingId = null;
  document.getElementById("submitBtn").textContent = "新增${entity.label}";
  document.getElementById("cancelEdit").style.display = "none";
}
document.getElementById("cancelEdit").addEventListener("click", () => { form.reset(); resetEdit(); });
form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const data = {};
  for (const f of FIELDS) {
    const el = form.elements.namedItem(f.name);
    if (el.type === "checkbox") data[f.name] = el.checked;
    else if (el.type === "number") data[f.name] = el.value === "" ? null : Number(el.value);
    else data[f.name] = el.value === "" ? null : el.value;
  }
  const res = await fetch(editingId ? "/api/items/" + editingId : "/api/items", { method: editingId ? "PUT" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  if (!res.ok) { alert("保存失败"); return; }
  form.reset();
  resetEdit();
  await load();
});
load();
</script>
</body>
</html>
`;
    reportSlices(onProgress, content.length);
    return { value: { path: "web/index.html", content } };
  }
}
