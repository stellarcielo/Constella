// 変更の一覧(Git の差分表示。SPEC 7.8)。ステータスバーの件数をクリックすると開く。問題パネルと同じ場所に出す。
// 増えた → 変わった → 消えた の順に、機器、リンク、グループ、図の情報の順で並べる。今ある機器・リンク・グループの
// 行をクリックすると、それを選んで表示を合わせ、YAML エディタを出していれば該当行へ移る。消えたものの行をクリックすると、
// 前のコミットの位置(ゴースト)へ表示を動かして、目立たせる。図の情報の行は、図全体のインスペクタを出す。

import { useEffect, useMemo } from "react";
import {
  diffCounts,
  diffGhosts,
  diffRenames,
  DIFF_SYMBOLS,
  type DiffKind,
  type IssueTarget,
  lineColumn,
  type TopologyDiff,
  layoutChangeCount,
  locateTarget,
  MOVED_SYMBOL,
  otherChangesMessage,
  parseBridgeKey,
} from "../../core";
import { gitDiffCommands } from "../../commands";
import {
  type DiffBaseline,
  marksFor,
  nodePosition,
  topologyStore,
  uiStore,
  useDiff,
  useTopology,
  useUi,
} from "../../store";
import { ghostCenter, ghostFocusPoint, ghostScene } from "../Canvas/ghostGeometry";
import { issueFocus } from "../ProblemsPanel/targets";
import { type GitBase, type GitCommitInfo, HISTORY_LIMIT } from "../../platform/git";
import {
  commitLine,
  describeBase,
  INVALID_BASE_TEXT,
  NO_VALID_DIAGRAM_TEXT,
  UNAVAILABLE_TEXTS,
  YAML_BROKEN_NOTE,
} from "../diffTexts";
import { useIfNameFormatter } from "../ifNames";
import { CHANGE_WHAT_LABELS, type ChangeRow, changeRows } from "./changeRows";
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

/** 同じ位置に増えた機器・箱の知らせ(箱は「ホスト:ブリッジ」の ID なので、ブリッジの名前を出す) */
function nearAddedText(id: string): string {
  const box = parseBridgeKey(id);
  return box ? `同じ位置に増えた箱 ${box.bridge}` : `同じ位置に増えた機器 ${id}`;
}

/** 図の情報(タイトル・説明)を出す: 選択を外して、図全体のインスペクタにする */
function showDiagramInfo(): void {
  uiStore.getState().setMode("select");
  topologyStore.getState().setSelection({ devices: [], links: [] });
}

/** ゴースト(消えたもの)の位置へ表示を動かして、目立たせる */
function focusGhost(key: string, point: { x: number; y: number } | undefined): void {
  const ui = uiStore.getState();
  if (point) ui.requestView({ center: point });
  ui.focusGhost(key);
}

export function ChangesPanel() {
  const baseline = useDiff((s) => s.baseline);
  const diff = useDiff((s) => s.diff);
  const forTopology = useDiff((s) => s.forTopology);
  const topology = useTopology((s) => s.topology);
  const catalog = useTopology((s) => s.catalog);
  const yamlBroken = useTopology((s) => s.yamlErrors.length > 0);
  const showGuests = useUi((s) => s.view.showGuests);
  const showGroups = useUi((s) => s.view.showGroups);
  const groupKinds = useUi((s) => s.view.groupKinds);
  const autoPositions = useTopology((s) => s.autoPositions);
  const placed = useDiff((s) => s.ghostPositions);
  const marks = useDiff((s) => marksFor(s, topology));
  const ifName = useIfNameFormatter();

  const rows = useMemo(
    () =>
      baseline.status === "ready" && diff && forTopology
        ? changeRows(diff, baseline.before, forTopology, {
            catalog,
            showGuests,
            showGroups,
            groupKinds,
            ifName,
          })
        : [],
    [baseline, diff, forTopology, catalog, showGuests, showGroups, groupKinds, ifName],
  );
  const counts = diff ? diffCounts(diff) : undefined;
  const positions = diff ? layoutChangeCount(diff.layout) : 0;
  // ゴーストの位置(消えた行から移る先と、同じ位置に増えた機器)。今の図の位置はストアから読む
  const scene = useMemo(() => {
    if (baseline.status !== "ready" || !diff || forTopology !== topology) return undefined;
    const ghosts = diffGhosts(diff, baseline.before, topology, catalog);
    return ghostScene({
      ghosts,
      before: baseline.before,
      placed,
      live: (id) => {
        const position = nodePosition(topology, autoPositions, id);
        const kind = topology.devices.has(id) ? "device" : "bridge";
        return position && { position, center: ghostCenter(kind, position), hidden: false };
      },
      added: [...(marks?.nodes ?? [])]
        .filter(([, mark]) => mark.kind === "added")
        .map(([id]) => ({
          id,
          kind: topology.devices.has(id) ? ("device" as const) : ("bridge" as const),
          position: nodePosition(topology, autoPositions, id),
        })),
      showGuests: true,
      renames: diffRenames(diff),
    });
  }, [baseline, diff, forTopology, topology, catalog, placed, autoPositions, marks]);
  const nearAdded = new Map(
    (scene?.nodes ?? []).flatMap((n) => (n.nearAdded ? [[n.id, n.nearAdded] as const] : [])),
  );

  const pinned = useDiff((s) => s.pinned);
  const history = useDiff((s) => s.history);
  const filePath = useTopology((s) => s.filePath);
  // 変更の一覧を開いたら、比べる相手を選ぶためのコミットの一覧を読む(Git のときだけ。ブラウザ版は空)
  useEffect(() => {
    if (history.status === "idle" || (history.status !== "loading" && history.path !== filePath)) {
      void gitDiffCommands.loadHistory();
    }
  }, [history, filePath]);
  const commits = history.status === "ready" && history.path === filePath ? history.commits : [];
  const header =
    baseline.status === "ready" || baseline.status === "invalid"
      ? describeBase(baseline.base, pinned !== undefined)
      : undefined;
  // 選べるのは、コミットの一覧があるとき(ブラウザ版・Git の無いときは、説明の文だけ)
  const picker = commits.length > 0 || pinned !== undefined;

  return (
    <section className="problems changes" aria-label="変更">
      <header className="problems-header">
        <h2>変更</h2>
        <span className="problems-counts changes-base" title={header}>
          {counts && `増えた ${counts.added}・消えた ${counts.removed}・変わった ${counts.changed}`}
          {positions > 0 && `・位置 ${positions}`}
          {!picker && counts && header && "　"}
          {!picker && header}
        </span>
        {picker && (
          <BasePicker
            commits={commits}
            pinned={pinned}
            base={
              baseline.status === "ready" || baseline.status === "invalid"
                ? baseline.base
                : undefined
            }
          />
        )}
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
        nearAdded={nearAdded}
        onGhost={(key) => focusGhost(key, scene && ghostFocusPoint(scene, key))}
      />
    </section>
  );
}

/** 比べる相手の選択欄(最後のコミットと、このファイルを変えたコミット) */
function BasePicker({
  commits,
  pinned,
  base,
}: {
  commits: readonly GitCommitInfo[];
  pinned: string | undefined;
  base: GitBase | undefined;
}) {
  const head = !pinned && base?.kind === "commit" ? `(${commitLine(base)})` : "";
  // 選んだコミットが一覧に無いとき(一覧を読み直している途中など)も、選べるように足す
  const listed =
    pinned !== undefined && !commits.some((c) => c.sha === pinned) && base?.kind === "commit"
      ? [base, ...commits]
      : commits;
  return (
    <label
      className="changes-picker"
      title={`比べる相手(このファイルを変えた最近の ${HISTORY_LIMIT} 件)`}
    >
      <span className="changes-picker-label">比べる相手</span>
      <select
        value={pinned ?? ""}
        onChange={(e) => void gitDiffCommands.choose(e.target.value || undefined)}
      >
        <option value="">最後のコミット{head}</option>
        {listed.map((commit) => (
          <option key={commit.sha} value={commit.sha}>
            {commitLine(commit)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** 一覧の中身(比べる相手の状態ごと) */
function ChangesBody({
  baseline,
  diff,
  rows,
  topologyMatches,
  nearAdded,
  onGhost,
}: {
  baseline: DiffBaseline;
  diff: TopologyDiff | undefined;
  rows: ChangeRow[];
  topologyMatches: boolean;
  /** 消えた機器・箱の ID → 同じ位置に増えた機器・箱の ID */
  nearAdded: ReadonlyMap<string, string>;
  /** 消えた行をクリックした(ゴーストのキー) */
  onGhost(key: string): void;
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
        <p className="problems-empty">一覧に出す変更はありません</p>
        {other && <p className="changes-note">{other}</p>}
      </>
    );
  }
  return (
    <ul className="problems-list">
      {rows.map((row) => {
        const near = row.ghost === undefined ? undefined : nearAdded.get(row.ghost);
        const content = (
          <>
            {row.what === "position" ? (
              <span className="change-symbol change-moved" aria-label="位置">
                {MOVED_SYMBOL}
              </span>
            ) : (
              <span
                className={`change-symbol change-${row.kind}`}
                aria-label={KIND_LABELS[row.kind]}
              >
                {DIFF_SYMBOLS[row.kind]}
              </span>
            )}
            <span className="change-what">{CHANGE_WHAT_LABELS[row.what]}</span>
            <span className="change-name">{row.name}</span>
            {row.summary && <span className="change-summary">{row.summary}</span>}
            {near && <span className="change-summary">{nearAddedText(near)}</span>}
            {row.hidden && <span className="change-hidden">非表示</span>}
          </>
        );
        const title = [
          row.what === "position"
            ? `位置: ${row.name}`
            : `${KIND_LABELS[row.kind]}${CHANGE_WHAT_LABELS[row.what]}: ${row.name}`,
          ...row.details,
        ].join("\n");
        const { target, ghost } = row;
        return (
          <li key={row.key}>
            {target ? (
              <button
                type="button"
                className={`problem change change-${row.kind}`}
                title={ghost ? `${title}\nクリックで選び、前の位置(薄い破線)から矢印を出す` : title}
                onClick={() => {
                  select(target);
                  // 動かした機器・箱は、前の位置と矢印も出す(表示は今の位置に合わせる)。ほかの行では消す
                  const ui = uiStore.getState();
                  if (ghost) ui.focusGhost(ghost);
                  else ui.clearGhostFocus();
                }}
              >
                {content}
              </button>
            ) : row.what === "meta" ? (
              <button
                type="button"
                className={`problem change change-${row.kind}`}
                title={`${title}\nクリックで、図全体のインスペクタ(タイトル・説明)を出す`}
                onClick={showDiagramInfo}
              >
                {content}
              </button>
            ) : ghost ? (
              <button
                type="button"
                className={`problem change change-${row.kind}`}
                title={`${title}\nクリックで、前のコミットの位置(薄い破線)へ移る`}
                onClick={() => onGhost(ghost)}
              >
                {content}
              </button>
            ) : (
              <div className={`problem change change-${row.kind} changes-static`} title={title}>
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
