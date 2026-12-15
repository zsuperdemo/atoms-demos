import type { QaCheckResult, Spec } from "@atoms/shared";

/**
 * QA 取证探针 (CS-S1 自 runner 抽出): 与判定分离 — 探针只在真实预览面上
 * 取证并逐项给三态结论, 合成归 QaJudgePort (agents/qa.ts)。三探针均无
 * 状态、只依赖 Spec 与预览地址, 可独立构造测试 (Develop 轴)。
 */
/** 探针取证统一有界超时 (审查 F1b-5): 无超时的 fetch 在预览面半开时
 * 可挂起数分钟, 拖垮 QA 阶段; 每次请求 5 秒封顶。 */
const fetchT = (url: string, init?: RequestInit): Promise<Response> =>
  fetch(url, { ...init, signal: AbortSignal.timeout(5_000) });

/** 应用名在 HTML 中的两种合法形态 (审查 F1b-4): 原串与 HTML 转义串 —
 * 生成页面把应用名写进标题/正文时通常经转义, 只认原串会误判缺失。 */
function htmlIncludesAppName(html: string, appName: string): boolean {
  if (html.includes(appName)) return true;
  const escaped = appName
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  return escaped !== appName && html.includes(escaped);
}

const RESERVED_FIELDS = new Set(["id", "created_at", "updated_at"]);

function buildSmokeSample(spec: Spec): Record<string, unknown> {
  const sample: Record<string, unknown> = {};
  const defaults: Record<string, unknown> = {
    text: "冒烟示例", integer: 1, decimal: 1.5, boolean: false, date: "2026-01-01",
  };
  for (const f of spec.core.entity.fields) {
    if (!RESERVED_FIELDS.has(f.name)) sample[f.name] = defaults[f.type] ?? "冒烟示例";
  }
  return sample;
}

async function confirmRowReadable(base: string, rowId: number): Promise<boolean> {
  // BE-P1-10 / BE-P2-08: 查倒序最新一页避免 >200 行时被 asc limit 200 截断
  const list = await fetchT(`${base}api/items?order=desc&limit=50`);
  const listBody = (await list.json()) as { data: { items: { id: number | string }[] } };
  if (listBody.data.items.some((i) => String(i.id) === String(rowId))) return true;
  const single = await fetchT(`${base}api/items/${rowId}`);
  if (!single.ok) return false;
  const singleBody = (await single.json().catch(() => null)) as { data?: { item?: { id?: number | string } } } | null;
  return singleBody?.data?.item !== undefined && String(singleBody.data.item.id) === String(rowId);
}

/** 冒烟探针: 首页可达且含应用名 + 写入一样本行并读回。证伪证据 → fail; 样本行 id 交契约探针续验。 */
export async function probeSmoke(
  spec: Spec, base: string,
): Promise<{ check: QaCheckResult; rowId: number | null }> {
  const fail = (evidence: string, rowId: number | null = null): { check: QaCheckResult; rowId: number | null } => ({
    check: { name: "smoke", verdict: "fail", evidence }, rowId,
  });
  let rowId: number | null = null;
  try {
    const home = await fetchT(base);
    if (!home.ok) return fail(`预览首页 HTTP ${home.status}`);
    if (!htmlIncludesAppName(await home.text(), spec.core.appName)) return fail("预览首页未包含应用名");
    const created = await fetchT(`${base}api/items`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(buildSmokeSample(spec)),
    });
    if (!created.ok) return fail(`冒烟写入 HTTP ${created.status}`);
    const createdBody = (await created.json()) as { data: { item: { id: number } } };
    rowId = createdBody.data.item.id;
    if (!(await confirmRowReadable(base, rowId))) return fail("冒烟写入后列表未读回样本行", rowId);
    return {
      check: { name: "smoke", verdict: "pass", evidence: `首页 200 含应用名; 样本行 #${rowId} 写入并在列表读回` },
      rowId,
    };
  } catch (e) {
    return {
      check: { name: "smoke", verdict: "abstain", evidence: `冒烟取证异常, 证据不足: ${e instanceof Error ? e.message : String(e)}` },
      rowId,
    };
  }
}

function matchesFieldType(type: Spec["core"]["entity"]["fields"][number]["type"], v: unknown): boolean {
  switch (type) {
    case "text": return typeof v === "string";
    case "integer": return (typeof v === "number" && Number.isInteger(v)) || (typeof v === "string" && /^-?\d+$/.test(v));
    case "decimal": return typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v));
    case "boolean": return typeof v === "boolean";
    case "date": return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);
  }
}

function checkRowFields(spec: Spec, row: Record<string, unknown>): string | null {
  for (const f of spec.core.entity.fields) {
    if (RESERVED_FIELDS.has(f.name)) continue;
    if (!(f.name in row)) return `字段 ${f.name} 未在读回行中出现`;
    const v = row[f.name];
    if (v === null || v === undefined) {
      if (f.required) return `必填字段 ${f.name} 读回为 null`;
      continue;
    }
    if (!matchesFieldType(f.type, v)) return `字段 ${f.name} 读回类型与 Spec(${f.type}) 不符: ${typeof v}`;
  }
  return null;
}

/** 契约探针: 样本行经数据 API 读回, 校验信封形状与字段类型 (B4 规范形按 Spec 派生期望)。 */
export async function probeContract(
  spec: Spec, base: string, rowId: number | null,
): Promise<QaCheckResult> {
  if (rowId === null) {
    return { name: "contract", verdict: "abstain", evidence: "冒烟未产出样本行, 契约取证前提缺失, 证据不足" };
  }
  try {
    const list = await fetchT(`${base}api/items?order=desc&limit=50`);
    const body = (await list.json()) as { data?: { items?: Record<string, unknown>[] } };
    const items = body?.data?.items;
    if (!Array.isArray(items)) {
      return { name: "contract", verdict: "fail", evidence: "列表响应信封形状不符 {data:{items:[]}}" };
    }
    let row = items.find((i) => String(i["id"]) === String(rowId));
    if (!row) {
      const single = await fetchT(`${base}api/items/${rowId}`);
      if (single.ok) {
        const singleBody = (await single.json().catch(() => null)) as { data?: { item?: Record<string, unknown> } } | null;
        if (singleBody?.data?.item) row = singleBody.data.item;
      }
    }
    if (!row) return { name: "contract", verdict: "fail", evidence: `样本行 #${rowId} 未在契约读回中出现` };
    const fieldErr = checkRowFields(spec, row);
    if (fieldErr) return { name: "contract", verdict: "fail", evidence: fieldErr };
    return {
      name: "contract", verdict: "pass",
      evidence: `信封 {data:{items}} 形状成立; 样本行 ${spec.core.entity.fields.length} 字段类型与 Spec 一致`,
    };
  } catch (e) {
    return { name: "contract", verdict: "abstain", evidence: `契约取证请求失败, 证据不足: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    // 冒烟样本行清理 (不污染用户数据): 契约探针收尾统一删除, 成败不影响判定
    await fetchT(`${base}api/items/${rowId}`, { method: "DELETE" }).catch(() => undefined);
  }
}

/** UI 探针: 首页结构与设计 token。应用名缺失为证伪 → fail; 自定义结构/token 漂移只记证据不足 (G3 warning 口径)。 */
export async function probeUi(spec: Spec, base: string): Promise<QaCheckResult> {
  let html: string;
  try {
    const home = await fetchT(base);
    if (!home.ok) {
      return { name: "ui", verdict: "abstain", evidence: `首页 HTTP ${home.status}, 可达性由 smoke 定性, UI 不重复定罪` };
    }
    html = await home.text();
  } catch (e) {
    return { name: "ui", verdict: "abstain", evidence: `UI 取证请求失败, 证据不足: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!htmlIncludesAppName(html, spec.core.appName)) {
    return { name: "ui", verdict: "fail", evidence: "首页未呈现 Spec 应用名" };
  }
  const missing = spec.core.entity.fields
    .filter((f) => !["id", "created_at", "updated_at"].includes(f.name))
    .filter((f) => !new RegExp(`name=["']${f.name}["']`).test(html))
    .map((f) => f.name);
  if (missing.length > 0) {
    return { name: "ui", verdict: "abstain", evidence: `页面为自定义结构, 字段输入项不可确认: ${missing.join(", ")}` };
  }
  if (!html.toLowerCase().includes(spec.core.design.primaryColor.toLowerCase())) {
    return { name: "ui", verdict: "abstain", evidence: `主色 token ${spec.core.design.primaryColor} 未在页面检出 (G3 漂移 warning)` };
  }
  return { name: "ui", verdict: "pass", evidence: "应用名、全字段输入项与主色 token 均在首页检出" };
}
