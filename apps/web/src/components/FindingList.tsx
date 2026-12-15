import type { ScanFindingDTO } from "@atoms/shared";
import { scanRuleWord, scanSeverityWord } from "../lib/humanize.js";

/** 安全扫描发现清单 (UI-10): 结构化 flex 分段展示, 消除中点拼接串并按严重级别着色 */
export function FindingList({ items }: { items: ScanFindingDTO[] }) {
  return (
    <ul className="small findings">
      {items.map((f, i) => {
        const basename = f.file.split("/").pop() ?? f.file;
        return (
          <li key={`${f.hash || f.file}-${i}`}>
            <div className="finding-row">
              <span className={`finding-sev sev-${f.severity}`}>{scanSeverityWord(f.severity)}</span>
              <span className="finding-rule">{scanRuleWord(f.rule)}</span>
              <span className="finding-file mono">{basename}</span>
            </div>
            <details className="finding-tech">
              <summary className="small muted">技术细节</summary>
              <span className="mono small muted">{f.file} — {f.snippet}</span>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
