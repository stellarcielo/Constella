// 変更の一覧(Git の差分表示。SPEC 7.8)の行。差分の結果から、並び順・名前・要約・非表示・クリックで選ぶものを作る。
// 画面に頼らない関数にして、単体テストで確かめる。
// 並びは、増えた → 変わった → 消えた の順に、それぞれ機器、リンク、グループ、図の情報、ゾーン、VNet、テキストの順
// (各組の中は、差分の結果の順)。

import {
  allBridges,
  changeDetailLines,
  changeSummary,
  type DiffKind,
  ghostGroupKey,
  ghostLinkKey,
  ghostNoteKey,
  type GroupKind,
  groupKindFilter,
  groupName,
  type IssueTarget,
  isBridgeEndpoint,
  type Link,
  type ModelCatalog,
  noteLines,
  resolveGuest,
  type Topology,
  type TopologyDiff,
} from "../../core";
import { describeLink } from "../ProblemsPanel/targets";

export interface ChangeRow {
  /** React の key(種類と、機器 ID かリンクの番号) */
  key: string;
  kind: DiffKind;
  /** meta は図の情報(タイトル・説明など。クリックで、図全体のインスペクタを出す) */
  what: ChangeWhat;
  /** 機器 ID、リンクの表示名(「C001: rt1:Gi0/0 ↔ sw1:Gi0/1」)、グループの名前(「ラック: R1」) */
  name: string;
  /** 変わった項目の 1 行の要約(変わったものだけ) */
  summary: string;
  /** 変わった項目のすべての行(マウスを載せると出す) */
  details: string[];
  /** 図に出ていない(隠したゲストと、そこにつながるリンク・ブリッジへのリンク) */
  hidden: boolean;
  /** クリックで選ぶもの(今あるものだけ。消えたものは undefined) */
  target?: IssueTarget;
  /** 消えたもののゴーストのキー(クリックで、その位置へ移って目立たせる) */
  ghost?: string;
}

export type ChangeWhat = "device" | "link" | "group" | "meta" | "zone" | "vnet" | "note";

/** 行の種類の名前 */
export const CHANGE_WHAT_LABELS: Record<ChangeWhat, string> = {
  device: "機器",
  link: "リンク",
  group: "グループ",
  meta: "図の情報",
  zone: "ゾーン",
  vnet: "VNet",
  note: "テキスト",
};

/** テキストの行の名前(最初の行。長ければ切る) */
function noteName(text: string): string {
  const first = noteLines(text)[0] ?? "";
  if (first === "") return "(空のテキスト)";
  return first.length > 24 ? `${first.slice(0, 23)}…` : first;
}

export interface ChangeRowOptions {
  catalog: ModelCatalog;
  /** ゲストを表示しているか(隠しているときは、ゲストとブリッジの行に「非表示」と添える) */
  showGuests: boolean;
  /** グループの枠を出しているか(隠しているときは、グループの行に「非表示」と添える) */
  showGroups: boolean;
  /** 表示レイヤーで出すグループの種類 */
  groupKinds: readonly GroupKind[];
  /** IF 名の書き方(「長い名前」の設定に合わせる) */
  ifName: (name: string) => string;
}

const KIND_ORDER: readonly DiffKind[] = ["added", "changed", "removed"];

/** 隠しているゲストか */
function hiddenDevice(t: Topology, id: string | undefined, o: ChangeRowOptions): boolean {
  if (o.showGuests || id === undefined) return false;
  const device = t.devices.get(id);
  return device !== undefined && resolveGuest(device, o.catalog) !== undefined;
}

/** 隠しているゲストにつながるリンクか、ブリッジ(ゲストと一緒に隠す箱)へのリンクか */
function hiddenLink(t: Topology, link: Link, o: ChangeRowOptions): boolean {
  if (o.showGuests) return false;
  return [link.a, link.b].some(
    (ep) => ep !== undefined && (hiddenDevice(t, ep.device, o) || isBridgeEndpoint(t, ep)),
  );
}

/** 変更の一覧の行 */
export function changeRows(
  diff: TopologyDiff,
  before: Topology,
  after: Topology,
  options: ChangeRowOptions,
): ChangeRow[] {
  const rows: ChangeRow[] = [];
  for (const kind of KIND_ORDER) {
    for (const d of diff.devices) {
      if (d.kind !== kind) continue;
      const t = kind === "removed" ? before : after;
      const details =
        kind === "changed"
          ? changeDetailLines(d.fields, d.interfaces, { ifName: options.ifName })
          : [];
      rows.push({
        key: `device:${kind}:${d.id}`,
        kind,
        what: "device",
        name: d.id,
        summary: changeSummary(details),
        details,
        hidden: hiddenDevice(t, d.id, options),
        target: kind === "removed" ? undefined : { kind: "device", id: d.id },
        ghost: kind === "removed" ? d.id : undefined,
      });
    }
    for (const l of diff.links) {
      if (l.kind !== kind) continue;
      const t = kind === "removed" ? before : after;
      const index = kind === "removed" ? l.before : l.after;
      const link = index === undefined ? undefined : t.links[index];
      if (!link) continue;
      const details =
        kind === "changed" ? changeDetailLines(l.fields, [], { ifName: options.ifName }) : [];
      rows.push({
        key: `link:${kind}:${index}`,
        kind,
        what: "link",
        name: describeLink(link, options.ifName),
        summary: changeSummary(details),
        details,
        hidden: hiddenLink(t, link, options),
        target: kind === "removed" ? undefined : { kind: "link", id: link.id },
        ghost: kind === "removed" && index !== undefined ? ghostLinkKey(index) : undefined,
      });
    }
    const groupShown = options.showGroups ? groupKindFilter(options.groupKinds) : () => false;
    for (const g of diff.groups) {
      if (g.kind !== kind) continue;
      const t = kind === "removed" ? before : after;
      const index = kind === "removed" ? g.before : g.after;
      const group = index === undefined ? undefined : t.groups[index];
      if (!group || index === undefined) continue;
      const details = kind === "changed" ? changeDetailLines(g.fields) : [];
      rows.push({
        key: `group:${kind}:${index}`,
        kind,
        what: "group",
        name: groupName(group),
        summary: changeSummary(details),
        details,
        hidden: !groupShown(group),
        target: kind === "removed" ? undefined : { kind: "group", index },
        ghost: kind === "removed" ? ghostGroupKey(index) : undefined,
      });
    }
    if (kind === "changed" && diff.meta.length > 0) {
      const details = changeDetailLines(diff.meta);
      rows.push({
        key: "meta",
        kind,
        what: "meta",
        name: "タイトル・説明",
        summary: changeSummary(details),
        details,
        hidden: false,
      });
    }
    for (const d of diff.sdn) {
      if (d.kind !== kind) continue;
      const t = kind === "removed" ? before : after;
      // 図に出ている VNet の箱(ゾーンは、そのゾーンの VNet の箱)。ゲストと一緒に隠す
      const boxes = allBridges(t).filter(
        (box) =>
          box.vnet &&
          (d.what === "vnet" ? box.bridge === d.id : t.sdn.vnets.get(box.bridge)?.zone === d.id),
      );
      const details = kind === "changed" ? changeDetailLines(d.fields) : [];
      rows.push({
        key: `${d.what}:${kind}:${d.id}`,
        kind,
        what: d.what,
        name: d.id,
        summary: changeSummary(details),
        details,
        hidden: !options.showGuests || boxes.length === 0,
        target:
          kind === "removed"
            ? undefined
            : { kind: "sdn", section: d.what === "vnet" ? "vnets" : "zones", id: d.id },
        ghost: kind === "removed" && d.what === "vnet" ? boxes[0]?.key : undefined,
      });
    }
    for (const n of diff.notes) {
      if (n.kind !== kind) continue;
      const t = kind === "removed" ? before : after;
      const index = kind === "removed" ? n.before : n.after;
      const note = index === undefined ? undefined : t.notes[index];
      if (!note || index === undefined) continue;
      const details = kind === "changed" ? changeDetailLines(n.fields) : [];
      rows.push({
        key: `note:${kind}:${index}`,
        kind,
        what: "note",
        name: noteName(note.text),
        summary: changeSummary(details),
        details,
        hidden: false,
        target: kind === "removed" ? undefined : { kind: "note", index },
        ghost: kind === "removed" ? ghostNoteKey(index) : undefined,
      });
    }
  }
  return rows;
}
