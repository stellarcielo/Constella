// ステータスバーの「差分」の文字とツールチップ(Git の差分表示。SPEC 7.8)。画面に頼らない関数にして、
// 状態ごとの文言を単体テストで確かめる。

import {
  type DiffCounts,
  DIFF_SYMBOLS,
  lineColumn,
  type OtherSection,
  otherChangesMessage,
} from "../../core";
import type { DiffBaseline } from "../../store";
import {
  describeBase,
  INVALID_BASE_TEXT,
  NO_VALID_DIAGRAM_TEXT,
  REFRESH_STOPPED_NOTE,
  UNAVAILABLE_TEXTS,
  YAML_BROKEN_NOTE,
} from "../diffTexts";

export interface DiffStatusInput {
  enabled: boolean;
  baseline: DiffBaseline;
  counts?: DiffCounts;
  /** 位置の変更の数(件数には入れない。layoutChangeCount) */
  positions?: number;
  otherSections?: readonly OtherSection[];
  /** YAML に構文エラーがある(最後に正しく読めた図と比べている) */
  yamlBroken: boolean;
  /** 開いたときから構文エラーがあり、正しく読めた図が無い */
  noValidDiagram: boolean;
  /** 比べる相手に、過去のコミットを選んでいる */
  pinned?: boolean;
}

export interface DiffStatusView {
  /** 文字の色分け */
  tone: "counts" | "other" | "same" | "loading" | "unavailable";
  /** 見える文字 */
  text: string;
  /** ツールチップ */
  title: string;
  /** 読み上げる文(記号の代わり) */
  spoken: string;
}

/** 件数を「＋2 −1 ～3」の形にする(0 の部分は出さない) */
export function formatDiffCounts({ added, removed, changed }: DiffCounts): string {
  return [
    added > 0 ? `${DIFF_SYMBOLS.added}${added}` : "",
    removed > 0 ? `${DIFF_SYMBOLS.removed}${removed}` : "",
    changed > 0 ? `${DIFF_SYMBOLS.changed}${changed}` : "",
  ]
    .filter((part) => part !== "")
    .join(" ");
}

const spokenCounts = ({ added, removed, changed }: DiffCounts) =>
  `増えた ${added}・消えた ${removed}・変わった ${changed}`;

/** 前の版の問題の行(3 件まで。「n 行目: メッセージ」) */
function issueLines(baseline: Extract<DiffBaseline, { status: "invalid" }>): string[] {
  const lines = baseline.issues.slice(0, 3).map((issue) => {
    const start = issue.range?.start;
    return start === undefined
      ? issue.message
      : `${lineColumn(baseline.text, start).line} 行目: ${issue.message}`;
  });
  const rest = baseline.issues.length - 3;
  return rest > 0 ? [...lines, `ほか ${rest} 件`] : lines;
}

/** ステータスバーに出すもの。オフなら undefined(押していない「差分」ボタンだけを出す) */
export function diffStatusView(input: DiffStatusInput): DiffStatusView | undefined {
  const {
    enabled,
    baseline,
    counts,
    positions = 0,
    otherSections = [],
    yamlBroken,
    noValidDiagram,
    pinned = false,
  } = input;
  if (!enabled) return undefined;
  switch (baseline.status) {
    case "idle":
    case "loading":
      return {
        tone: "loading",
        text: "読み込み中…",
        title: "前のコミットの版を読み込んでいます",
        spoken: "読み込み中",
      };
    case "unavailable": {
      const text = UNAVAILABLE_TEXTS[baseline.reason];
      const notes = [
        ...(baseline.reason === "unsaved"
          ? ["保存すると、そのファイルの前のコミットと比べます"]
          : []),
        ...(baseline.detail ? [`詳しく: ${baseline.detail}`] : []),
        ...(baseline.reason === "error" ? [REFRESH_STOPPED_NOTE] : []),
      ];
      return {
        tone: "unavailable",
        text,
        title: [text, ...notes].join("\n"),
        spoken: baseline.detail ? `${text}。詳しく: ${baseline.detail}` : text,
      };
    }
    case "invalid":
      return {
        tone: "unavailable",
        text: INVALID_BASE_TEXT,
        title: [
          describeBase(baseline.base, pinned),
          INVALID_BASE_TEXT,
          ...issueLines(baseline),
        ].join("\n"),
        spoken: INVALID_BASE_TEXT,
      };
    case "ready": {
      const base = describeBase(baseline.base, pinned);
      if (noValidDiagram || counts === undefined) {
        return {
          tone: "unavailable",
          text: NO_VALID_DIAGRAM_TEXT,
          title: [
            base,
            "開いたときから YAML に構文エラーがあり、比べられる図がありません。エラーを直すと、前のコミットと比べます",
          ].join("\n"),
          spoken: NO_VALID_DIAGRAM_TEXT,
        };
      }
      const total = counts.added + counts.removed + counts.changed;
      const other = otherSections.length > 0 ? otherChangesMessage(otherSections) : undefined;
      const moved = positions > 0 ? `位置 ${positions}` : undefined;
      const view: Omit<DiffStatusView, "title"> =
        total > 0
          ? { tone: "counts", text: formatDiffCounts(counts), spoken: spokenCounts(counts) }
          : moved
            ? { tone: "other", text: moved, spoken: `位置の変更 ${positions}` }
            : other
              ? { tone: "other", text: other, spoken: other }
              : { tone: "same", text: "変更なし", spoken: "変更なし" };
      const title = [
        base,
        total > 0 ? spokenCounts(counts) : "一覧に出すものの増減・変更はありません",
        ...(moved ? [`位置の変更 ${positions}(件数には入れていません)`] : []),
        // 「…」で切れたときのために、ほかの節の変更はいつもツールチップに出す
        ...(other ? [other] : []),
        ...(yamlBroken ? [YAML_BROKEN_NOTE] : []),
      ].join("\n");
      return { ...view, title };
    }
  }
}
