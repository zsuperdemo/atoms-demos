import { useEffect, useRef, useState } from "react";
import type { MeDTO, ProjectSummaryDTO } from "@atoms/shared";
import { api, ApiClientError } from "../lib/api.js";
import { useTweenedNumber } from "../lib/useTweenedNumber.js";
import { projectStatusWord, relativeTime, staggerDelayMs } from "../lib/humanize.js";

/** 示例卡: 点一下即新建项目并发起生成, 不要求先输入文字 */
const EXAMPLES: { title: string; desc: string; requirement: string }[] = [
  { title: "待办清单", desc: "记下要做的事, 做完打勾", requirement: "做一个待办清单应用, 可以添加、完成和删除待办事项" },
  { title: "记账本", desc: "记下每一笔花销和收入", requirement: "做一个记账本应用, 可以记录收入和支出, 并统计总额" },
  { title: "图书管理", desc: "登记书名、作者和借出状态", requirement: "做一个图书管理应用, 可以登记图书并记录借出和归还" },
  { title: "留言板", desc: "写下留言, 大家都能看到", requirement: "做一个留言板应用, 可以发布留言并查看全部留言" },
];

export function ProjectListPage({
  me: meProp,
  onOpen,
}: {
  me: MeDTO;
  onOpen: (p: ProjectSummaryDTO) => void;
}) {
  const [me, setMe] = useState<MeDTO>(meProp);
  // 用量金额平滑 (DESIGN 数字平滑规范): 与流式字数共用 ola 律补间钩子,
  // 数值变化时平滑跟随, 落定值与服务端用量严格一致
  const usedShown = useTweenedNumber(me.quota.usedCny);
  const [items, setItems] = useState<ProjectSummaryDTO[] | null>(null);
  const [idea, setIdea] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const r = await api.listProjects();
      setItems(r.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "加载失败, 请刷新页面重试");
    }
  }

  useEffect(() => {
    void load();
    // 用量呈现 (G-06): 进页刷新一次 me, 让今日用量与进行中数量是当前值而非进站快照
    void api.me().then(setMe).catch(() => undefined);
  }, []);

  // 一句话入口的意图状态 (审查 F5-10): 建项目成功而发起生成失败时,
  // 旧实现把半成品留在服务端且重试从头再建一个空项目。意图内复用
  // 已建项目 id 与两处 clientId, 重试只补未完成的那一步; 失败后刷新
  // 列表, 已建项目立即可见可点进, 不做无声孤儿。
  const intentRef = useRef<{
    key: string; projectClientId: string; runClientId: string; project: ProjectSummaryDTO | null;
  } | null>(null);

  /** 一句话入口: 建项目 → 发起生成 → 进工作区 */
  async function startWith(requirement: string, projectName: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const key = `${projectName}::${requirement}`;
    if (intentRef.current?.key !== key) {
      intentRef.current = {
        key, projectClientId: crypto.randomUUID(), runClientId: crypto.randomUUID(), project: null,
      };
    }
    const intent = intentRef.current;
    try {
      if (!intent.project) {
        const { project } = await api.createProject(projectName, intent.projectClientId);
        intent.project = project;
      }
      await api.createRun(intent.project.id, requirement, false, undefined, intent.runClientId);
      const project = intent.project;
      intentRef.current = null;
      onOpen(project);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "没有开始成功, 请再试一次");
      void load();
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await api.createProject(name.trim());
      setName("");
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "新建失败, 请再试一次");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <span className="brand-mark" aria-hidden="true">A</span>
        <span className="brand-name">应用工坊</span>
        <span className="small muted page-head-user">
          {me.user.name}
          {" · "}今天的使用量约 ¥{usedShown.toFixed(2)}
          {me.quota.activeRuns > 0 ? ` · 有 ${me.quota.activeRuns} 个正在生成` : ""}
        </span>
      </header>

      <section className="hero" aria-label="一句话做应用">
        <div className="hero-glow" aria-hidden="true" />
        <h1>说一句话, 做出一个应用</h1>
        <p className="hero-sub">不用懂技术。把你想要的东西说出来, 剩下的交给我们。</p>
        <form
          className="hero-input"
          onSubmit={(e) => {
            e.preventDefault();
            const text = idea.trim();
            if (text) void startWith(text, text.length > 16 ? `${text.slice(0, 16)}…` : text);
          }}
        >
          <textarea
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="例如: 我想做一个记账本, 能记下每天花了多少钱"
            aria-label="描述你想做的应用"
            rows={3}
          />
          <div className="hero-input-foot">
            <span className="small muted">写完点右边的按钮, 马上开始做</span>
            <button className="primary btn-lg" type="submit" disabled={busy || !idea.trim()}>
              开始做 →
            </button>
          </div>
        </form>
        {me.platform.demoMode && (
          <p className="small muted demo-note" role="note">
            <span className="demo-badge">演示模式</span>
            现在用的是内置的示例生成器, 没有接入真实大模型: 做得很快、不花钱, 但做出来的样子是固定套路。
          </p>
        )}
        <div className="example-cards">
          <span className="small muted example-lead">不知道说什么? 点一个现成的:</span>
          <div className="example-grid">
            {EXAMPLES.map((x, i) => (
              <button key={x.title} type="button" className="example-card rise-in" disabled={busy}
                style={{ animationDelay: `${staggerDelayMs(i)}ms` }}
                onClick={() => void startWith(x.requirement, x.title)}>
                <span className="example-card-title">{x.title}</span>
                <span className="example-card-desc">{x.desc}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {error && <div className="error-text" role="alert">{error}</div>}

      <section aria-label="我的应用">
        <div className="section-head">
          <h2>我的应用</h2>
          <form className="create-row" onSubmit={create}>
            <input
              placeholder="先建一个空项目, 名字随便起"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="空项目名称"
            />
            <button className="btn-secondary" type="submit" disabled={busy || !name.trim()}>新建空项目</button>
          </form>
        </div>
        {items === null && <p className="muted">正在加载…</p>}
        {items !== null && items.length === 0 && (
          <div className="empty">
            <p>还没有做过应用。</p>
            <p className="small">在上面说一句话, 或者点一个现成的例子, 就可以开始了。</p>
          </div>
        )}
        <div className="project-grid">
          {items?.map((p, i) => {
            const st = projectStatusWord(p.status);
            return (
              <button key={p.id} type="button" className="project-card rise-in"
                style={{ animationDelay: `${staggerDelayMs(i)}ms` }} onClick={() => onOpen(p)}>
                <span className="project-card-name">{p.name}</span>
                <span className="project-card-meta">
                  <span className={`status-dot tone-${st.tone}`} aria-hidden="true" />
                  <span>{st.word}</span>
                  {p.currentVersionNo ? <span>· 第 {p.currentVersionNo} 版</span> : null}
                  <span className="muted">· {relativeTime(p.updatedAt)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
