// 変更の一覧(Git の差分表示。SPEC 7.8)。ステータスバーの件数をクリックすると開く。問題パネルと同じ場所に出す。
// 増えた → 変わった → 消えた の順に、機器、リンクの順で並べる。今ある機器・リンクの行をクリックすると、
// それを選んで表示を合わせ、YAML エディタを出していれば該当行へ移る。消えたものの行はクリックできない。

import { useMemo } from "react";
import {
  diffCounts,
  DIFF_SYMBOLS,
  type DiffKind,
  type IssueTarget,
  lineColumn,
  type TopologyDiff,
  locateTarget,
  otherChangesMessage,
} from "../../core";
import { gitDiffCommands } from "../../commands";
import {
  type DiffBaseline,
  topologyStore,
  uiStore,
  useDiff,
  useTopology,
  useUi,
} from "../../store";
import { issueFocus } from "../ProblemsPanel/targets";
import {
  describeBase,
  INVALID_BASE_TEXT,
  NO_VALID_DIAGRAM_TEXT,
  UNAVAILABLE_TEXTS,
  YAML_BROKEN_NOTE,
} from "../diffTexts";
import { useIfNameFormatter } from "../ifNames";
import { type ChangeRow, changeRows } from "./changeRows";
import "../ProblemsPanel/ProblemsPanel.css";
import "./ChangesPanel.css";

const KIND_LABELS: Record<DiffKind, string> = {
  added: "増えた",
  removed: "消えた",
  changed: "変わった",
};

/** 今ある機器・リンクを選んで、表示を合わせる(YAML エディタを出していれば、該当行にも移る) */
function select(target: IssueTarget): void {
  const { topology, base } = topologyStore.getState();
  const ui = uiStore.getState();
  if (base && ui.view.showYaml) {
    const range = locateTarget(base, target);
    if (range) ui.jumpToYaml(range);
  }
  const focus = issueFocus(target, topology);
  if (!focus) return;
  ui.setMode("select");
  topologyStore.getState().setSelection(focus.selection);
  if (focus.devices.length > 0) ui.requestView({ focus: focus.devices });
}

export function ChangesPanel() {
  const baseline = useDiff((s) => s.baseline);
  const diff = useDiff((s) => s.diff);
  const forTopology = useDiff((s) => s.forTopology);
  const topology = useTopology((s) => s.topology);
  const catalog = useTopology((s) => s.catalog);
  const yamlBroken = useTopology((s) => s.yamlErrors.length > 0);
  const showGuests = useUi((s) => s.view.showGuests);
  const ifName = useIfNameFormatter();

  const rows = useMemo(
    () =>
      baseline.status === "ready" && diff && forTopology
        ? changeRows(diff, baseline.before, forTopology, { catalog, showGuests, ifName })
        : [],
    [baseline, diff, forTopology, catalog, showGuests, ifName],
  );
  const counts = diff ? diffCounts(diff) : undefined;

  const header =
    baseline.status === "ready" || baseline.status === "invalid"
      ? describeBase(baseline.base)
      : undefined;

  return (
    <section className="problems changes" aria-label="変更">
      <header className="problems-header">
        <h2>変更</h2>
        <span className="problems-counts changes-base" title={header}>
          {counts && `増えた ${counts.added}・消えた ${counts.removed}・変わった ${counts.changed}`}
          {counts && header && "　"}
          {header}
        </span>
        <button
          type="button"
          className="changes-refresh"
          title="前のコミットの版を、Git から読み直す"
          onClick={() => void gitDiffCommands.refresh({ manual: true })}
        >
          再読み込み
        </button>
        <button
          type="button"
          className="problems-close"
          aria-label="変更の一覧を閉じる"
          title="閉じる"
          onClick={() => uiStore.getState().setChangesOpen(false)}
        >
          ×
        </button>
      </header>
      {yamlBroken && baseline.status === "ready" && diff && (
        <p className="changes-note">{YAML_BROKEN_NOTE}</p>
      )}
      <ChangesBody
        baseline={baseline}
        diff={diff}
        rows={rows}
        topologyMatches={forTopology === topology}
      />
    </section>
  );
}

/** 一覧の中身(比べる相手の状態ごと) */
function ChangesBody({
  baseline,
  diff,
  rows,
  topologyMatches,
}: {
  baseline: DiffBaseline;
  diff: TopologyDiff | undefined;
  rows: ChangeRow[];
  topologyMatches: boolean;
}) {
  if (baseline.status === "idle" || baseline.status === "loading") {
    return <p className="problems-empty">読み込み中…</p>;
  }
  if (baseline.status === "unavailable") {
    return <p className="problems-empty">{UNAVAILABLE_TEXTS[baseline.reason]}</p>;
  }
  if (baseline.status === "invalid") {
    return (
      <>
        <p className="changes-note">{INVALID_BASE_TEXT}</p>
        <ul className="problems-list">
          {baseline.issues.map((issue, i) => {
            const line =
              issue.range === undefined
                ? undefined
                : lineColumn(baseline.text, issue.range.start).line;
            return (
              <li key={i} className="problem problem-error changes-static">
                <span className="problem-icon" aria-label="エラー">
                  ✕
                </span>
                <span className="problem-message">{issue.message}</span>
                {line !== undefined && (
                  <span className="problem-line" title="前のコミットの YAML の行">
                    {line} 行目
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </>
    );
  }
  if (!diff || !topologyMatches) return <p className="problems-empty">{NO_VALID_DIAGRAM_TEXT}</p>;
  const other = diff.otherSections.length > 0 ? otherChangesMessage(diff.otherSections) : undefined;
  if (rows.length === 0) {
    return (
      <>
        <p className="problems-empty">機器とリンクに変更はありません</p>
        {other && <p className="changes-note">{other}</p>}
      </>
    );
  }
  return (
    <ul className="problems-list">
      {rows.map((row) => {
        const content = (
          <>
            <span className={`change-symbol change-${row.kind}`} aria-label={KIND_LABELS[row.kind]}>
              {DIFF_SYMBOLS[row.kind]}
            </span>
            <span className="change-what">{row.what === "device" ? "機器" : "リンク"}</span>
            <span className="change-name">{row.name}</span>
            {row.summary && <span className="change-summary">{row.summary}</span>}
            {row.hidden && <span className="change-hidden">非表示</span>}
          </>
        );
        const title = [
          `${KIND_LABELS[row.kind]}${row.what === "device" ? "機器" : "リンク"}: ${row.name}`,
          ...row.details,
        ].join("\n");
        const target = row.target;
        return (
          <li key={row.key}>
            {target ? (
              <button
                type="button"
                className={`problem change change-${row.kind}`}
                title={title}
                onClick={() => select(target)}
              >
                {content}
              </button>
            ) : (
              <div
                className={`problem change change-${row.kind} changes-static`}
                title={`${title}\n(前のコミットにだけあるので、図では選べません)`}
              >
                {content}
              </div>
            )}
          </li>
        );
      })}
      {other && <li className="changes-note">{other}</li>}
    </ul>
  );
}
