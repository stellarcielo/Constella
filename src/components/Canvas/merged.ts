// まとめた線と、幹にまとめた線(まとめ表示。SPEC 7.3)の操作。まとめた線は、まとめたリンクすべてを表す。

import type { MouseEvent } from "react";
import { topologyStore } from "../../store";
import { openContextMenu } from "../ContextMenu/open";
import type { CanvasEdge } from "./nodes";

/** まとめた線の ID(組の最初のリンクの ID から作る。リンクの ID とは重ならない) */
export const mergedEdgeId = (firstLink: string) => `merge:${firstLink}`;

/** 線が表すリンクの ID(まとめた線なら、まとめたリンクすべて) */
export function linksOfEdge(edge: CanvasEdge): string[] {
  if (edge.type !== "link") return [];
  return edge.data?.merge?.links ?? [edge.id];
}

/** まとめた線・幹にまとめた線のリンクを、すべて選ぶ(線の中央の文字・端のラベル・幹のクリック) */
export function selectLinks(links: string[]): void {
  topologyStore.getState().setSelection({ devices: [], links });
}

/** まとめた線のリンクの右クリック。どれかを選んでいれば今の選択のまま、選んでいなければすべてを選ぶ */
export function openLinksMenu(e: MouseEvent, links: string[]): void {
  e.preventDefault();
  const selected = topologyStore.getState().selection.links;
  openContextMenu(
    e,
    { kind: "links" },
    links.some((id) => selected.includes(id)) ? undefined : { devices: [], links },
  );
}
