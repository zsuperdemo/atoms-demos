/**
 * 生成应用页面渲染单元检查 (G-02): 日期值本地可读呈现。
 * 取证面 = DeterministicFakeProvider 实际产出的页面全文: FIELDS 须带字段类型;
 * 页面内 datePart/formatDate 函数原文抽出直接执行验算 (不复制实现, 验真源);
 * 编辑回填须经 datePart 转 YYYY-MM-DD。
 */
import { DeterministicFakeProvider } from "../src/agents/fake.provider.js";
import type { Prd, Spec } from "@atoms/shared";

let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function checkBaseLedgerPage(provider: DeterministicFakeProvider): Promise<Spec> {
  const prd = (await provider.draftPrd("做一个记账本应用, 可以记录收入和支出")).value;
  const spec = (await provider.draftSpec(prd as never)).value as unknown as Spec;
  const page = (await provider.draftAppPage(spec)).value.content;

  check("FIELDS 带字段类型 (含 date)", page.includes('"type":"date"') && page.includes('"name":"spent_on"'));
  check("表格渲染对 date 字段走 formatDate", page.includes('f.type === "date" ? formatDate(v)'));
  check("编辑回填对 date 输入走 datePart", page.includes("el.value = datePart(row[f.name])"));

  const start = page.indexOf("function datePart");
  const end = page.indexOf("async function load()");
  check("页面含 datePart/formatDate 函数", start >= 0 && end > start);
  if (start >= 0 && end > start) {
    const src = page.slice(start, end);
    const fns = new Function(`${src}; return { datePart, formatDate };`)() as {
      datePart: (v: unknown) => string;
      formatDate: (v: unknown) => string;
    };
    check("datePart 取 ISO 日期段", fns.datePart("2026-12-15") === "2026-12-15");
    check("datePart 取 ISO 时间戳日期段", fns.datePart("2026-12-15T00:00:00.000Z") === "2026-12-15");
    check("datePart 非日期返回空串", fns.datePart("hello") === "" && fns.datePart(null) === "");
    check("formatDate 渲染年月日", fns.formatDate("2026-12-15") === "2026年12月15日");
    check("formatDate 渲染时间戳为年月日", fns.formatDate("2026-01-05T16:00:00.000Z") === "2026年1月5日");
    check("formatDate 空值返回空串", fns.formatDate(null) === "");
  }

  // UI-16 + BE-P2-07 + Wave 2 工作台锚点
  check("UI-16 无阻塞 alert() 弹窗", !page.includes("alert("));
  check("UI-16 含内联 feedback 与 errBox 反馈区", page.includes('id="feedback"') && page.includes('id="errBox"'));
  check("UI-16 含初始加载态、tabular-nums 与 200 行截断提示",
    page.includes("正在加载…") && page.includes("tabular-nums") && page.includes('id="truncBanner"'));
  check("UI-16 含 form-actions 与 ops 布局及删除危险 hover",
    page.includes('class="form-actions"') && page.includes('ops.className = "ops"') && page.includes("secondary danger"));
  check("Wave2 生成页含 #kpiStrip/#toolbar/#searchInput/#exportCsvBtn/行内布尔切换",
    page.includes('id="kpiStrip"')
      && page.includes('id="toolbar"')
      && page.includes('id="searchInput"')
      && page.includes('id="exportCsvBtn"')
      && page.includes("badge-toggle")
      && page.includes("toggleBooleanCell"));
  return spec;
}

async function checkXssAndContrast(provider: DeterministicFakeProvider, spec: Spec): Promise<void> {
  const xssSpec: Spec = structuredClone(spec);
  xssSpec.core.appName = '记账<script>alert(1)</script>"&';
  xssSpec.core.design.primaryColor = "#FACC15"; // 浅黄主色: 与白字对比度 < 4.5:1
  xssSpec.core.entity.fields = [
    { name: "title", label: "标题<img src=x>", type: "text", required: true },
    { name: "done", label: "完成", type: "boolean", required: false },
  ];
  const xssPage = (await provider.draftAppPage(xssSpec)).value.content;
  check("BE-P2-07 应用名与字段标签经 HTML 转义不注入脚本",
    !xssPage.includes("<script>alert(1)</script>") && xssPage.includes("&lt;script&gt;") && xssPage.includes("&lt;img src=x&gt;"));
  check("UI-16 浅色主色自动切换深字 #1C2422 保证 AA 对比度",
    xssPage.includes("background: #FACC15; color: #1C2422;") && xssPage.includes('class="check-field"'));
}

async function checkCustomAndCsvSynthesis(provider: DeterministicFakeProvider): Promise<Prd> {
  const crmPrd = (await provider.draftPrd("做一个客户线索跟进系统，记录客户姓名、预算金额、签约日期和是否重点跟进")).value as Prd;
  const crmTypes = new Set(crmPrd.entity.fields.map((f) => f.type));
  check("Wave2 非五例需求合成专属领域实体与多类型字段 (非泛化兜底)",
    crmPrd.entity.name === "lead" && crmPrd.entity.fields.length >= 5
      && crmTypes.has("decimal") && crmTypes.has("boolean") && crmTypes.has("date"),
    JSON.stringify(crmPrd.entity));

  const customPrd = (await provider.draftPrd("做一个手冲咖啡品鉴工具，包含豆种、烘焙度、评分、冲煮日期和是否复购")).value as Prd;
  check("Wave2 自由描述子句合成专属应用名与推断类型字段",
    customPrd.title.includes("手冲咖啡品鉴")
      && customPrd.entity.fields.length === 5
      && customPrd.entity.fields.some((f) => f.label === "评分" && f.type === "decimal")
      && customPrd.entity.fields.some((f) => f.label === "是否复购" && f.type === "boolean"),
    JSON.stringify(customPrd.entity));

  const csvPrd = (await provider.draftPrd(
    "帮我把这份表做成应用\n用户上传参考文件:\n- sales.csv\n  内容节选: 客户名,合同金额,签约日期,是否签约\n甲公司,8800.5,2026-12-15,true",
  )).value as Prd;
  check("Wave2 CSV 表头+样本行直接合成强类型字段",
    csvPrd.entity.fields.length === 4
      && csvPrd.entity.fields.some((f) => f.label === "合同金额" && f.type === "decimal")
      && csvPrd.entity.fields.some((f) => f.label === "签约日期" && f.type === "date")
      && csvPrd.entity.fields.some((f) => f.label === "是否签约" && f.type === "boolean"),
    JSON.stringify(csvPrd.entity.fields));
  return crmPrd;
}

async function checkRevisionAndWorkbenchPage(provider: DeterministicFakeProvider, crmPrd: Prd): Promise<void> {
  const revAdd = (await provider.draftPrd("做一个记账本应用\n修改要求：加一个报销人字段")).value as Prd;
  const revRetype = (await provider.draftIterationPrd(revAdd, "把金额改成整数")).value as Prd;
  check("Wave2 修订子句支持初稿加字段与迭代改类型",
    revAdd.entity.fields.some((f) => f.label === "报销人")
      && revRetype.entity.fields.some((f) => f.name === "amount" && f.type === "integer"),
    JSON.stringify(revRetype.entity.fields));

  const crmSpec = (await provider.draftSpec(crmPrd)).value as unknown as Spec;
  const crmPage = (await provider.draftAppPage(crmSpec)).value.content;
  check("Wave2 生成页含枚举 datalist、实时 KPI 与布尔行内切换",
    crmPage.includes("<datalist ") && crmPage.includes('id="kpiStrip"') && crmPage.includes("badge-toggle"));
}

const provider = new DeterministicFakeProvider();
const baseSpec = await checkBaseLedgerPage(provider);
await checkXssAndContrast(provider, baseSpec);
const crmPrd = await checkCustomAndCsvSynthesis(provider);
await checkRevisionAndWorkbenchPage(provider, crmPrd);

console.log(failures === 0 ? "\nPAGE RENDER ALL GREEN" : `\nPAGE RENDER FAILURES: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
