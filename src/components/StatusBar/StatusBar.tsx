// 下端のステータスバー: ファイル名 / 未保存の印 / 前のコミットとの差分 / エラーと警告の件数(SPEC 6章)。
// 件数をクリックすると問題パネルを開け閉めする。差分は「差分」ボタンで出し入れする(SPEC 7.8)。

import { documentName, gitDiffCommands } from "../../commands";
import { layoutChangeCount } from "../../core";
import { uiStore, useDiff, useTopology, useUi } from "../../store";
import { useKeyBindings, withKey } from "../keyCommands";
import { diffStatusView } from "./diffStatus";
import "./StatusBar.css";

export function StatusBar() {
  const issues = useTopology((s) => s.issues);
  const filePath = useTopology((s) => s.filePath);
  const dirty = useTopology((s) => s.dirty);
  const problemsOpen = useUi((s) => s.problemsOpen);
  const changesOpen = useUi((s) => s.changesOpen);
  const keys = useKeyBindings();
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.length - errors;
  // セレクタは真偽値か、ストアにある参照だけを返す(毎回新しいオブジェクトを返すと描き直しが止まらない)
  const diffEnabled = useDiff((s) => s.enabled);
  const baseline = useDiff((s) => s.baseline);
  const counts = useDiff((s) => s.counts);
  const otherSections = useDiff((s) => s.diff?.otherSections);
  const positions = useDiff((s) => (s.diff ? layoutChangeCount(s.diff.layout) : 0));
  const pinned = useDiff((s) => s.pinned !== undefined);
  const yamlBroken = useTopology((s) => s.yamlErrors.length > 0);
  const noValidDiagram = useTopology((s) => s.base === undefined);
  const view = diffStatusView({
    enabled: diffEnabled,
    baseline,
    counts,
    positions,
    otherSections,
    yamlBroken,
    noValidDiagram,
    pinned,
  });
  return (
    <footer className="statusbar">
      <span className="statusbar-file" title={filePath}>
        {documentName(filePath)}
      </span>
      {dirty && <span className="statusbar-dirty">● 未保存</span>}
      <span className="statusbar-spacer" />
      <div className="statusbar-diff" role="group" aria-label="前のコミットとの差分">
        <button
          type="button"
          className="statusbar-diff-toggle"
          aria-pressed={diffEnabled}
          title={withKey(
            diffEnabled ? "前のコミットとの差分を消す" : "前のコミットとの差分を出す",
            keys.toggleDiff,
          )}
          onClick={() => void gitDiffCommands.toggle()}
        >
          差分
        </button>
        {view &&
          // 読めた・前の版が読めないときは、押すと変更の一覧を開け閉めする(SPEC 7.8)
          (baseline.status === "ready" || baseline.status === "invalid" ? (
            <button
              type="button"
              className={`statusbar-diff-status statusbar-diff-${view.tone} statusbar-diff-open`}
              aria-expanded={changesOpen}
              title={`${view.title}\n${changesOpen ? "クリックで変更の一覧を閉じる" : "クリックで変更の一覧を開く"}`}
              onClick={() => uiStore.getState().setChangesOpen(!changesOpen)}
            >
              <span aria-hidden="true">{view.text}</span>
              <span className="statusbar-diff-sr">{view.spoken}</span>
            </button>
          ) : (
            <span
              className={`statusbar-diff-status statusbar-diff-${view.tone}`}
              title={view.title}
            >
              <span aria-hidden="true">{view.text}</span>
              <span className="statusbar-diff-sr">{view.spoken}</span>
            </span>
          ))}
      </div>
      <button
        type="button"
        className="statusbar-problems"
        aria-expanded={problemsOpen}
        title={problemsOpen ? "問題パネルを閉じる" : "問題パネルを開く"}
        onClick={() => uiStore.getState().setProblemsOpen(!problemsOpen)}
      >
        <span className={errors > 0 ? "statusbar-errors" : undefined}>エラー {errors} 件</span>
        <span className={warnings > 0 ? "statusbar-warnings" : undefined}>警告 {warnings} 件</span>
      </button>
    </footer>
  );
}
