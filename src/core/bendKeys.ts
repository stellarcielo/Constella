// 曲げた線の点(SPEC 4.3 の layout._bends)と、飛び先表示(layout._jumps)のキーと、点の並び。
// キーは線の両端のノード(デバイスID。ブリッジなら「ホスト:ブリッジ名」)を名前の順に並べて空白でつないだもの、
// 点はキーの 1 つ目のノードの側から順に並べる。ほかのモジュールに頼らないので、ブリッジの名前の変更
// (bridges.ts)からも使える。

import type { Position, Topology } from "./types";

/** 2 つのノードを結ぶ線の、曲げる点のキー。同じノード(自分自身へのリンク)なら undefined */
export function bendKey(a: string, b: string): string | undefined {
  if (a === b) return undefined;
  return a < b ? `${a} ${b}` : `${b} ${a}`;
}

/** キーの 2 つのノード(書いた順)。空白で 2 つに分けられなければ undefined */
export function parseBendKey(key: string): [string, string] | undefined {
  const parts = key.split(" ");
  return parts.length === 2 && parts[0] !== "" && parts[1] !== ""
    ? [parts[0], parts[1]]
    : undefined;
}

/**
 * 点の並びを、from のノードから to のノードへの順にする(キーの順の点を、線の向きに合わせる)。
 * from から to の順の点を渡せば、キーの順(名前の小さいノードから)に戻る
 */
export function orientBends(points: readonly Position[], from: string, to: string): Position[] {
  return from < to ? [...points] : [...points].reverse();
}

/**
 * ノードの ID の付け替え(デバイスID・ブリッジの名前の変更)に合わせて、曲げた線の点と飛び先表示(SPEC 4.3)の
 * キーを書き換える。名前の順が変われば、点もキーの順に並べ直す。飛び先表示の札の位置のキーも書き換える
 */
export function renamePairNodes(t: Topology, rename: (node: string) => string): void {
  const renameKey = (key: string) => {
    const nodes = parseBendKey(key);
    const [a, b] = nodes ? [rename(nodes[0]), rename(nodes[1])] : [];
    const renamed = a !== undefined && b !== undefined ? bendKey(a, b) : undefined;
    return a === undefined || b === undefined || renamed === undefined
      ? undefined
      : { key: renamed, a, b };
  };
  if (t.bends.size > 0) {
    const next = new Map<string, Position[]>();
    for (const [key, points] of t.bends) {
      const renamed = renameKey(key);
      if (!renamed) next.set(key, points);
      else next.set(renamed.key, orientBends(points, renamed.a, renamed.b));
    }
    t.bends = next;
  }
  // 飛び先表示は、動かした札の位置のキー(ノード)も書き換える
  if (t.jumps.size > 0) {
    t.jumps = new Map(
      [...t.jumps].map(([key, tags]) => [
        renameKey(key)?.key ?? key,
        Object.fromEntries(Object.entries(tags).map(([node, at]) => [rename(node), at])),
      ]),
    );
  }
}
