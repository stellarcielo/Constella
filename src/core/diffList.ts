// 差分の一覧の項目(SPEC 7.8)。差分の結果から、並び順・名前・変わった項目の文を作る。画面の変更の一覧・CLI・MCP で
// 同じ文にする(画面は、これに「選ぶもの」「非表示」などを足す)。
// 並びは、増えた → 変わった → 消えた の順に、それぞれ機器、リンク、グループ、図の情報、ゾーン、VNet、テキストの順
// (各組の中は、差分の結果の順)。位置は件数に入れず、最後にまとめる。

import { parseBridgeKey } from "./bridges";
import {
  type DiffCounts,
  type DiffKind,
  layoutChangeCount,
  type MovedNode,
  type TopologyDiff,
} from "./diff";
import { groupName } from "./diffGhosts";
import {
  changeDetailLines,
  changeSummary,
  DIFF_SYMBOLS,
  MOVED_SYMBOL,
  movedText,
} from "./diffText";
import { noteLines } from "./notes";
import { endpointToString } from "./topology";
import type { Group, Link, Routing, Topology } from "./types";

export type DiffEntryWhat =
  "device" | "link" | "group" | "meta" | "zone" | "vnet" | "note" | "position";

/** 項目の種類の名前 */
export const DIFF_ENTRY_LABELS: Record<DiffEntryWhat, string> = {
  device: "機器",
  link: "リンク",
  group: "グループ",
  meta: "図の情報",
  zone: "ゾーン",
  vnet: "VNet",
  note: "テキスト",
  position: "位置",
};

const ROUTING_LABELS: Record<Routing, string> = {
  straight: "まっすぐな線",
  orthogonal: "直角の線",
};

/** 項目の元(画面で、選ぶもの・ゴースト・非表示を決めるため)。番号は、増えた・変わったは今の版、消えたは前の版 */
export type DiffEntrySource =
  | { what: "device"; id: string }
  | { what: "link"; index: number; link: Link }
  | { what: "group"; index: number; group: Group }
  | { what: "meta" }
  | { what: "zone" | "vnet"; id: string }
  | { what: "note"; index: number }
  /** moved が無いものは、ラベル・曲げた線・飛び先表示・線の形をまとめた行 */
  | { what: "position"; moved?: MovedNode };

export interface DiffEntry {
  /** 一覧の中で重ならないキー */
  key: string;
  /** 位置は、いつも changed(件数には入れない) */
  kind: DiffKind;
  what: DiffEntryWhat;
  /** 機器 ID、リンクの表示名(「C001: rt1:Gi0/0 ↔ sw1:Gi0/1」)、グループの名前(「ラック: R1」)など */
  name: string;
  /** 変わった項目の 1 行の要約 */
  summary: string;
  /** 変わった項目のすべての行 */
  details: string[];
  source: DiffEntrySource;
}

/** リンクの表示名(「C001: rt1:Gi0/0 ↔ sw1:Gi0/1」。リンクID があれば前に添える) */
export function describeLink(link: Link, show: (iface: string) => string): string {
  const end = (ep: Link["a"]) =>
    ep ? endpointToString({ device: ep.device, iface: show(ep.iface) }) : "?";
  const id = link.linkId === undefined ? "" : `${link.linkId}: `;
  return `${id}${end(link.a)} ↔ ${end(link.b)}`;
}

/** テキストの項目の名前(最初の行。長ければ切る) */
export function noteName(text: string): string {
  const first = noteLines(text)[0] ?? "";
  if (first === "") return "(空のテキスト)";
  return first.length > 24 ? `${first.slice(0, 23)}…` : first;
}

const KIND_ORDER: readonly DiffKind[] = ["added", "changed", "removed"];

/** 差分の一覧の項目。ifName は IF 名の書き方(「長い名前」の設定) */
export function diffEntries(
  diff: TopologyDiff,
  before: Topology,
  after: Topology,
  options: { ifName?: (name: string) => string } = {},
): DiffEntry[] {
  const ifName = options.ifName ?? ((name: string) => name);
  const entries: DiffEntry[] = [];
  const push = (
    key: string,
    kind: DiffKind,
    name: string,
    details: string[],
    source: DiffEntrySource,
  ) =>
    entries.push({
      key,
      kind,
      what: source.what,
      name,
      summary: changeSummary(details),
      details,
      source,
    });
  for (const kind of KIND_ORDER) {
    const t = kind === "removed" ? before : after;
    for (const d of diff.devices) {
      if (d.kind !== kind) continue;
      const details =
        kind === "changed" ? changeDetailLines(d.fields, d.interfaces, { ifName }) : [];
      push(`device:${kind}:${d.id}`, kind, d.id, details, { what: "device", id: d.id });
    }
    for (const l of diff.links) {
      if (l.kind !== kind) continue;
      const index = kind === "removed" ? l.before : l.after;
      const link = index === undefined ? undefined : t.links[index];
      if (!link || index === undefined) continue;
      const details = kind === "changed" ? changeDetailLines(l.fields, [], { ifName }) : [];
      push(`link:${kind}:${index}`, kind, describeLink(link, ifName), details, {
        what: "link",
        index,
        link,
      });
    }
    for (const g of diff.groups) {
      if (g.kind !== kind) continue;
      const index = kind === "removed" ? g.before : g.after;
      const group = index === undefined ? undefined : t.groups[index];
      if (!group || index === undefined) continue;
      const details = kind === "changed" ? changeDetailLines(g.fields) : [];
      push(`group:${kind}:${index}`, kind, groupName(group), details, {
        what: "group",
        index,
        group,
      });
    }
    if (kind === "changed" && diff.meta.length > 0) {
      push("meta", kind, "タイトル・説明", changeDetailLines(diff.meta), { what: "meta" });
    }
    for (const d of diff.sdn) {
      if (d.kind !== kind) continue;
      const details = kind === "changed" ? changeDetailLines(d.fields) : [];
      push(`${d.what}:${kind}:${d.id}`, kind, d.id, details, { what: d.what, id: d.id });
    }
    for (const n of diff.notes) {
      if (n.kind !== kind) continue;
      const index = kind === "removed" ? n.before : n.after;
      const note = index === undefined ? undefined : t.notes[index];
      if (!note || index === undefined) continue;
      const details = kind === "changed" ? changeDetailLines(n.fields) : [];
      push(`note:${kind}:${index}`, kind, noteName(note.text), details, { what: "note", index });
    }
  }
  // 位置(動かした機器・箱は 1 つずつ、ほかはまとめて 1 行ずつ)
  const { layout } = diff;
  for (const m of layout.moved) {
    const box = parseBridgeKey(m.id);
    const name = box ? `${box.host} の ${box.bridge}` : m.id;
    push(`position:${m.id}`, "changed", name, [movedText(m)], { what: "position", moved: m });
  }
  const group = (key: string, name: string, detail: string) =>
    push(`position:${key}`, "changed", name, [detail], { what: "position" });
  if (layout.labels > 0) group("labels", "IF 名ラベル", `${layout.labels} か所の位置`);
  if (layout.bends > 0) group("bends", "曲げた線", `${layout.bends} 本の形`);
  if (layout.jumps > 0) group("jumps", "飛び先表示", `${layout.jumps} 本`);
  if (layout.routing) {
    const { before: was, after: now } = layout.routing;
    group("routing", "線の形", `${ROUTING_LABELS[was]} → ${ROUTING_LABELS[now]}`);
  }
  return entries;
}

/** 項目の記号(位置は「↗」) */
export function diffEntrySymbol(entry: Pick<DiffEntry, "kind" | "what">): string {
  return entry.what === "position" ? MOVED_SYMBOL : DIFF_SYMBOLS[entry.kind];
}

/** 項目の 1 行(「～ 機器 rt1  label: Edge → Core、…」。CLI・MCP で出す) */
export function diffEntryLine(entry: DiffEntry): string {
  const head = `${diffEntrySymbol(entry)} ${DIFF_ENTRY_LABELS[entry.what]} ${entry.name}`;
  return entry.details.length > 0 ? `${head}  ${entry.details.join("、")}` : head;
}

/** 件数の行(「増えた 1・消えた 2・変わった 3・位置 4」。位置は 0 なら出さない) */
export function diffCountsLine(counts: DiffCounts, diff: Pick<TopologyDiff, "layout">): string {
  const positions = layoutChangeCount(diff.layout);
  return (
    `増えた ${counts.added}・消えた ${counts.removed}・変わった ${counts.changed}` +
    (positions > 0 ? `・位置 ${positions}` : "")
  );
}
