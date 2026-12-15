import { agentInfo } from "../lib/humanize.js";
import { useTweenedNumber } from "../lib/useTweenedNumber.js";

/** 发布成功徽记 (DESIGN 发布成功反馈序 / UI-02):
 * onAnimationEnd 仅认自身 badge-pop 结束, 避免子 <path> 冒泡提前截断 550ms 动画。 */
export function PublishBadge({ celebrate, onDone }: { celebrate: boolean; onDone: () => void }) {
  return (
    <span
      className={`live-badge${celebrate ? " celebrate" : ""}`}
      aria-hidden="true"
      onAnimationEnd={celebrate ? (e) => { if (e.target === e.currentTarget) onDone(); } : undefined}
    >
      <svg width="17" height="17" viewBox="0 0 24 24">
        <path
          className="badge-check-stroke"
          d="M4.5 12.5 9.5 17.5 19.5 6.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={100}
        />
        <path
          className="badge-check-fill"
          d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

/** 流式进度句: 字数以 ola 律补间平滑跟随目标值 */
export function ProgressText({ base, chars }: { base: string; chars: number }) {
  const shown = useTweenedNumber(chars);
  return <>{base}，已生成约 <span className="mono">{Math.round(shown).toLocaleString("zh-CN")}</span> 字</>;
}

export function CheckGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 6.5 4.8 9 10 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CrossGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Avatar({ agentKey, size = 28 }: { agentKey: string | null; size?: number }) {
  const info = agentInfo(agentKey);
  if (!info) return null;
  return (
    <span className="avatar" style={{ background: info.colorVar, width: size, height: size }} aria-hidden="true">
      {info.name[0]}
    </span>
  );
}
