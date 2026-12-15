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

function PageHeader({ me, usedShown }: { me: MeDTO; usedShown: number }) {
  const budget = me.quota.dailyBudgetCny;
  const nearLimit = budget > 0 && usedShown / budget >= 0.8;
  return (
    <header className="page-head">
      <span className="brand-mark" aria-hidden="true">A</span>
      <span className="brand-name">应用工坊</span>
      <span className="small muted page-head-user">
        <span>{me.user.name}</span>
        <span className={nearLimit ? "quota-warn" : undefined}>
          今天的使用量约 <span className="mono">¥{usedShown.toFixed(2)}</span> / 限额{" "}
          <span className="mono">¥{budget.toFixed(2)}</span>
        </span>
        {me.quota.activeRuns > 0 && (
          <span>有 <span className="mono">{me.quota.activeRuns}</span> 个正在生成</span>
        )}
      </span>
    </header>
  );
}

function HeroComposer({
  idea,
  onIdeaChange,
  busy,
  platform,
  onSubmitIdea,
  onStartExample,
}: {
  idea: string;
  onIdeaChange: (v: string) => void;
  busy: boolean;
  platform: MeDTO["platform"];
  onSubmitIdea: () => void;
  onStartExample: (requirement: string, title: string) => void;
}) {
  return (
    <section className="hero" aria-label="一句话做应用">
      <div className="hero-glow" aria-hidden="true" />
      <h1>说一句话, 做出一个应用</h1>
      <p className="hero-sub">不用懂技术，说出你想要的，剩下的交给我们。</p>
      <div className="hero-tray">
        <form
          className="hero-input"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitIdea();
          }}
        >
          <textarea
            value={idea}
            maxLength={2000}
            onChange={(e) => onIdeaChange(e.target.value)}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey) && e.key === "Enter" && !busy && idea.trim()) {
                e.preventDefault();
                onSubmitIdea();
              }
            }}
            placeholder="例如: 我想做一个记账本, 能记下每天花了多少钱"
            aria-label="描述你想做的应用"
            rows={3}
          />
          <div className="hero-input-foot">
            <span className="hero-input-meta small muted">
              <span>写完点右边的按钮, 马上开始做</span>
              <span className="kbd-hint mono" aria-hidden="true">⌘↵</span>
              <span className="mono" aria-label={`已输入 ${idea.length} 字，最多 2000 字`}>
                {idea.length} / 2000
              </span>
            </span>
            <button className="primary btn-lg" type="submit" disabled={busy || !idea.trim()}>
              开始做
            </button>
          </div>
        </form>
      </div>
      {platform.demoMode ? (
        <p className="small muted demo-note" role="note">
          <span className="demo-badge">演示模式</span>
          现在用的是内置的示例生成器, 没有接入真实大模型: 做得很快、不花钱, 但做出来的样子是固定套路。
        </p>
      ) : platform.engineLabel ? (
        <p className="small muted demo-note" role="note">
          当前引擎：{platform.engineLabel}
        </p>
      ) : null}
      <div className="example-cards">
        <span className="small muted example-lead">不知道说什么? 点一个现成的:</span>
        <div className="example-grid">
          {EXAMPLES.map((x, i) => (
            <button
              key={x.title}
              type="button"
              className="example-card rise-in"
              disabled={busy}
              style={{ animationDelay: `${staggerDelayMs(i)}ms` }}
              onClick={() => onStartExample(x.requirement, x.title)}
            >
              <span className="example-card-title">{x.title}</span>
              <span className="example-card-desc">{x.desc}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function ProjectCardGrid({
  items,
  error,
  onOpen,
}: {
  items: ProjectSummaryDTO[] | null;
  error: string | null;
  onOpen: (p: ProjectSummaryDTO) => void;
}) {
  if (items === null && !error) return <p className="muted">正在加载…</p>;
  if (items !== null && items.length === 0) {
    return (
      <div className="empty">
        <p>还没有做过应用。</p>
        <p className="small">在上面说一句话, 或者点一个现成的例子, 就可以开始了。</p>
      </div>
    );
  }
  return (
    <div className="project-grid">
      {items?.map((p, i) => {
        const st = projectStatusWord(p.status);
        return (
          <button
            key={p.id}
            type="button"
            className="project-card rise-in"
            style={{ animationDelay: `${staggerDelayMs(i)}ms` }}
            onClick={() => onOpen(p)}
          >
            <span className="project-card-name">{p.name}</span>
            <span className="project-card-meta">
              <span className={`status-dot tone-${st.tone}`} aria-hidden="true" />
              <span>{st.word}</span>
              {p.currentVersionNo ? (
                <span className="mono">第 {p.currentVersionNo} 版</span>
              ) : null}
              <span className="muted mono">{relativeTime(p.updatedAt)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function useProjectStarter(
  onOpen: (p: ProjectSummaryDTO) => void,
  onError: (msg: string | null) => void,
  onReload: () => Promise<void>,
) {
  const [busy, setBusy] = useState(false);
  const intentRef = useRef<{
    key: string; projectClientId: string; runClientId: string; project: ProjectSummaryDTO | null;
  } | null>(null);

  async function startWith(requirement: string, projectName: string) {
    if (busy) return;
    setBusy(true);
    onError(null);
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
      onError(err instanceof ApiClientError ? err.message : "没有开始成功, 请再试一次");
      void onReload();
      setBusy(false);
    }
  }

  async function createEmpty(projectName: string): Promise<boolean> {
    if (!projectName.trim() || busy) return false;
    setBusy(true);
    try {
      await api.createProject(projectName.trim());
      await onReload();
      return true;
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : "新建失败, 请再试一次");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, startWith, createEmpty };
}

export function ProjectListPage({
  me: meProp,
  onOpen,
}: {
  me: MeDTO;
  onOpen: (p: ProjectSummaryDTO) => void;
}) {
  const [me, setMe] = useState<MeDTO>(meProp);
  const usedShown = useTweenedNumber(me.quota.usedCny);
  const [items, setItems] = useState<ProjectSummaryDTO[] | null>(null);
  const [idea, setIdea] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      const r = await api.listProjects();
      setItems(r.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "加载失败, 请刷新页面重试");
    }
  }

  useEffect(() => {
    void load();
    void api.me().then(setMe).catch(() => undefined);
  }, []);

  const { busy, startWith, createEmpty } = useProjectStarter(onOpen, setError, load);

  function submitIdea() {
    const text = idea.trim();
    if (!text) return;
    void startWith(text, text.length > 16 ? `${text.slice(0, 16)}…` : text);
  }

  async function handleCreateEmpty(e: React.FormEvent) {
    e.preventDefault();
    if (await createEmpty(name)) setName("");
  }

  return (
    <main className="page">
      <PageHeader me={me} usedShown={usedShown} />
      <HeroComposer
        idea={idea}
        onIdeaChange={setIdea}
        busy={busy}
        platform={me.platform}
        onSubmitIdea={submitIdea}
        onStartExample={(req, title) => void startWith(req, title)}
      />
      {error && (
        <div className="error-bar" role="alert">
          <span className="error-text">{error}</span>
          <button type="button" className="btn-secondary" onClick={() => void load()}>重新加载</button>
        </div>
      )}
      <section aria-label="我的应用">
        <div className="section-head">
          <h2>我的应用</h2>
          <form className="create-row" onSubmit={(e) => void handleCreateEmpty(e)}>
            <input
              maxLength={80}
              placeholder="先建一个空项目, 名字随便起"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="空项目名称"
            />
            <button className="btn-secondary" type="submit" disabled={busy || !name.trim()}>新建空项目</button>
          </form>
        </div>
        <ProjectCardGrid items={items} error={error} onOpen={onOpen} />
      </section>
    </main>
  );
}
