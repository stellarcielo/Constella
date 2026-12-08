// キャンバスの線の、Git の差分表示の印(SPEC 7.8)。まとめた線はメンバーの線の印を合わせる。
// 画面に頼らない関数にして、単体テストで確かめる。

import {
  combineDiffMarks,
  type DiffMarkKind,
  type LinkDiffMark,
  type LinkDiffMember,
} from "../../core";
import type { LinkEdgeData } from "./LinkEdge";

/** 線(まとめた線を含む)の印 */
export interface EdgeDiffMark {
  /** 合わせた印 */
  kind: DiffMarkKind;
  /** 線ごとの印(まとめた線は merge.links と同じ順。まとめていなければ 1 つ) */
  members: readonly (LinkDiffMark | undefined)[];
}

/** メンバーの線の印から、線の印を作る。どれにも印が無ければ undefined */
export function edgeDiff(members: readonly (LinkDiffMark | undefined)[]): EdgeDiffMark | undefined {
  const kind = combineDiffMarks(members.map((m) => m?.kind));
  return kind ? { kind, members } : undefined;
}

/** ツールチップに出す、線ごとの印と名前(「Gi0/1 ↔ Gi0/5」。IF 名は「長い名前」の設定に合わせる) */
export function edgeDiffMembers(
  data: Pick<LinkEdgeData, "diff" | "aName" | "bName" | "merge">,
  ifName: (name: string) => string,
): LinkDiffMember[] {
  return (
    data.diff?.members.map((mark, i) => ({
      mark,
      name: `${ifName(data.merge?.aNames[i] ?? data.aName)} ↔ ${ifName(data.merge?.bNames[i] ?? data.bName)}`,
    })) ?? []
  );
}
