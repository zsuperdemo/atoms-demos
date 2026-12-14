/**
 * 生成应用页面渲染单元检查 (G-02): 日期值本地可读呈现。
 * 取证面 = DeterministicFakeProvider 实际产出的页面全文: FIELDS 须带字段类型;
 * 页面内 datePart/formatDate 函数原文抽出直接执行验算 (不复制实现, 验真源);
 * 编辑回填须经 datePart 转 YYYY-MM-DD。
 */
import { DeterministicFakeProvider } from "../src/agents/fake.provider.js";
import type { Spec } from "@atoms/shared";

let failures = 0;
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const provider = new DeterministicFakeProvider();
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

console.log(failures === 0 ? "\nPAGE RENDER ALL GREEN" : `\nPAGE RENDER FAILURES: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
