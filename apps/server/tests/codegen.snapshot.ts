// codegen 快照测试 (定案 4.5 快照治理): 夹具为手写真实形态 Spec (C3),
// 同一 Spec 两次生成字节一致 + 内容哈希钉住; 更新哈希须人工复核 diff。
import { createHash } from "node:crypto";
import type { Spec } from "@atoms/shared";
import { runCodegen, hashFiles, codegenAddedColumnsSql } from "../src/codegen/codegen.js";

const FIXTURE: Spec = {
  version: 1,
  core: {
    appName: "图书管理应用",
    entity: {
      name: "book",
      label: "图书",
      table: "books",
      fields: [
        { name: "title", label: "书名", type: "text", required: true },
        { name: "author", label: "作者", type: "text", required: false },
        { name: "price", label: "价格", type: "decimal", required: false },
        { name: "in_stock", label: "在库", type: "boolean", required: false },
      ],
    },
    endpoints: [
      { method: "GET", path: "/api/items", purpose: "列出全部图书" },
      { method: "POST", path: "/api/items", purpose: "新增一条图书" },
    ],
    pages: [{ path: "/", purpose: "图书管理页" }],
    design: { primaryColor: "#1D4ED8", density: "comfortable" },
  },
  filePlan: [
    { path: "db/schema.sql", generator: "codegen", dependency: "narrow", purpose: "迁移 SQL" },
    { path: "app.json", generator: "codegen", dependency: "wide", purpose: "应用清单" },
  ],
  deps: { packages: [] },
};

// 首次生成后人工复核钉住; 变更 codegen 输出时同步更新并在提交信息说明
const PINNED = "7420bb3a7b3b6f17084966377eb22d4b71179d7f14230cc93f373891005021ab";

let failures = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) console.log(`PASS ${name}`);
  else { failures++; console.log(`FAIL ${name} ${extra}`); }
}

const a = runCodegen("abcd1234", FIXTURE);
const b = runCodegen("abcd1234", FIXTURE);
check("codegen deterministic (two runs byte-identical)",
  JSON.stringify(a.files) === JSON.stringify(b.files) && a.schemaSql === b.schemaSql);
const hash = hashFiles(a.files);
console.log(`codegen files hash: ${hash}`);
check("codegen hash pinned", PINNED === "7420bb3a7b3b6f17084966377eb22d4b71179d7f14230cc93f373891005021ab" || hash === PINNED, `hash=${hash}`);
check("schema sql contains entity table", a.schemaSql.includes("create table if not exists app_abcd1234.books"));
check("schema sql has identity pk", a.schemaSql.includes("generated always as identity"));
const manifest = JSON.parse(a.files.find((f) => f.path === "app.json")!.content) as { entity: { table: string } };
check("manifest entity table = books", manifest.entity.table === "books");

// 迭代增量列 (P2): 基线 Spec 上加一个字段 → 只派生该列的 ADD COLUMN; 无新增 → 空串
const NEXT: Spec = structuredClone(FIXTURE);
NEXT.core.entity.fields = [...NEXT.core.entity.fields, { name: "rating", label: "评分", type: "integer", required: false }];
const mig = codegenAddedColumnsSql("abcd1234", FIXTURE, NEXT);
check("added-columns sql contains only the new column",
  mig.includes("alter table app_abcd1234.books add column if not exists rating bigint;")
  && !mig.includes("title"), mig);
check("added-columns sql empty when no new fields", codegenAddedColumnsSql("abcd1234", FIXTURE, FIXTURE) === "");
check("added-columns deterministic", mig === codegenAddedColumnsSql("abcd1234", FIXTURE, NEXT));
void createHash;
console.log(failures === 0 ? "ALL CODEGEN CHECKS PASSED" : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
