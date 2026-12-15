import type { Prd, Spec } from "@atoms/shared";
import type { DraftProgress, GeneratedFile, LLMProviderPort, ProviderDraft } from "./ports.js";
import { pickPrimaryColor, synthesizeInitialPrd, synthesizeIterationPrd } from "./fake-domains.js";
import { renderGeneratedAppPage } from "./fake-page.js";

/** B4 流式形态 (测试替身): 确定性地按四分位报告累计字符数, 与真实
 * 供应商的增量回调同形状, 供编排层进度事件链路在 Fake 面可测。 */
function reportSlices(onProgress: DraftProgress | undefined, total: number): void {
  if (!onProgress) return;
  for (const f of [0.25, 0.5, 0.75, 1]) onProgress({ chars: Math.round(total * f) });
}

/**
 * DeterministicFakeProvider — 确定性演示与验收生成器。
 * 同一输入必然同一输出 (无随机、无时钟), 委托 fake-domains.ts 进行领域/语义/CSV 合成,
 * 委托 fake-page.ts 渲染交互式单页工作台。
 */
export class DeterministicFakeProvider implements LLMProviderPort {
  readonly id = "fake-deterministic";

  async draftPrd(requirement: string, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>> {
    const prd = synthesizeInitialPrd(requirement);
    reportSlices(onProgress, JSON.stringify(prd).length);
    return { value: prd };
  }

  async draftIterationPrd(base: Prd, requirement: string, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>> {
    const prd = synthesizeIterationPrd(base, requirement);
    reportSlices(onProgress, JSON.stringify(prd).length);
    return { value: prd };
  }

  async draftSpec(prd: Prd, onProgress?: DraftProgress): Promise<ProviderDraft<unknown>> {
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
        pages: [{ path: "/", purpose: `${prd.entity.label}管理工作台 (统计 + 表单 + 搜索筛选列表)` }],
        design: { primaryColor: pickPrimaryColor(prd.title + prd.summary), density: "comfortable" },
      },
      filePlan: [
        { path: "db/schema.sql", generator: "codegen", dependency: "narrow", purpose: "项目库 schema 迁移 SQL" },
        { path: "web/api.d.ts", generator: "codegen", dependency: "narrow", purpose: "前端 API 客户端类型" },
        { path: "app.json", generator: "codegen", dependency: "wide", purpose: "应用清单 (汇合文件, 单写者)" },
        { path: "server.mjs", generator: "template", dependency: "narrow", purpose: "模板运行时 (Hono 形态的零依赖子进程服务)" },
        { path: "web/index.html", generator: "alex", dependency: "narrow", purpose: "应用单页工作台 (统计 + 表单 + 搜索筛选 + CSV 导出 + CRUD)" },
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
    const content = renderGeneratedAppPage(spec);
    reportSlices(onProgress, content.length);
    return { value: { path: "web/index.html", content } };
  }
}
