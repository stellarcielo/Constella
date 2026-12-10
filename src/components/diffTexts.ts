// Git の差分表示(SPEC 7.8)の画面の文言。ステータスバーと、変更の一覧(7-5)の見出しで使う。

import type { GitBase } from "../platform/git";
import type { DiffUnavailableReason } from "../store";

/** 使えない理由(SPEC 7.8 の「使えないとき」の文のまま) */
export const UNAVAILABLE_TEXTS = {
  unsaved: "保存していない図は比べられません",
  "no-git": "Git が見つかりません(ターミナルで xcode-select --install を実行すると入ります)",
  "not-repo": "Git のリポジトリの中のファイルではありません",
  "no-commits": "まだコミットがありません",
  "not-in-commit": "前のコミットにこのファイルはありません",
  lfs: "Git LFS のファイルは比べられません",
  error: "Git の読み出しに失敗しました",
} as const satisfies Record<DiffUnavailableReason, string>;

/** HEAD の版が YAML として読めないとき */
export const INVALID_BASE_TEXT = "前のコミットの図を読めません";

/** 開いたときから YAML に構文エラーがあり、正しく読めた図が無いとき */
export const NO_VALID_DIAGRAM_TEXT = "YAML のエラーを直すと比べられます";

/** YAML に構文エラーがある間(最後に正しく読めた図と比べている) */
export const YAML_BROKEN_NOTE = "YAML にエラーがあるため、最後に正しく読めた図と比べています";

/** 読み出しに失敗したあと(ウィンドウに戻っても読み直さない) */
export const REFRESH_STOPPED_NOTE =
  "ウィンドウに戻っても読み直しません。「差分」を押し直すと読み直します";

/** コミットの日時を「2026-12-05 14:03」の形にする(作者の時刻のまま。形が合わなければそのまま) */
export function formatCommitDate(date: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(date);
  return m ? `${m[1]} ${m[2]}` : date;
}

/** コミットの 1 行(「a1b2c3d 2026-12-05 14:03 件名」) */
export function commitLine(commit: { shortSha: string; date: string; subject: string }): string {
  return `${commit.shortSha} ${formatCommitDate(commit.date)} ${commit.subject}`;
}

/** 比べている相手の説明。pinned は、過去のコミットを選んでいるか */
export function describeBase(base: GitBase, pinned = false): string {
  if (base.kind === "opened") return "開いたときの内容(ブラウザ版)と比べています";
  return `${pinned ? "選んだコミット" : "最後のコミット"}と比べています: ${commitLine(base)}`;
}
