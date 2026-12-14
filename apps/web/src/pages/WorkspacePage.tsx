import type { ProjectSummaryDTO } from "@atoms/shared";

const STAGES = ["路由", "PRD", "Spec", "编码", "验证", "交付"];

/** P0 静态骨架: 三栏布局与阶段刻度先落位, 数据接线在 P1。 */
export function WorkspacePage({
  project,
  onBack,
}: {
  project: ProjectSummaryDTO;
  onBack: () => void;
}) {
  return (
    <div className="workspace">
      <aside className="ws-col" aria-label="对话与阶段">
        <button type="button" onClick={onBack}>← 返回项目列表</button>
        <h2 style={{ fontSize: "var(--text-h2)" }}>{project.name}</h2>
        <div className="label">生成阶段</div>
        <ol className="stage-scale">
          {STAGES.map((s, i) => (
            <li key={s} className={i === 0 ? "active" : undefined}>
              <span className="mono">{String(i + 1).padStart(2, "0")}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        <p className="muted small">在下方输入一句话需求开始生成（P1 接线）。</p>
        <input placeholder="例如：做一个待办事项应用" disabled aria-label="需求输入" />
      </aside>
      <main className="ws-col" aria-label="预览">
        <div className="label" style={{ marginBottom: "var(--space-3)" }}>预览</div>
        <div className="ws-preview">生成后在此实时预览</div>
      </main>
      <aside className="ws-col" aria-label="代码与文档">
        <div className="label" style={{ marginBottom: "var(--space-3)" }}>代码 · 文档 · 数据库 · 日志</div>
        <p className="muted small">暂无内容。生成开始后，文件树、PRD 与 Spec 会出现在这里。</p>
      </aside>
    </div>
  );
}
