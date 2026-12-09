// Git の差分表示の図の印(SPEC 7.8)。差分の結果から、機器・ブリッジの箱と線に付ける印を作る。
// - ブリッジの IF の変更は、ホストではなく箱に付ける(問題の色と同じ)。ブリッジの上の VLAN の IF の変更はホストに付ける。
// - 増えたホストの箱(ブリッジ・VNet)も、増えた箱にする。前の版に無かった VNet の箱も、増えた箱にする。
// - VNet・ゾーンの変更は、その VNet の箱に付ける(ゾーンは図に無いので)。
// - 消えたものは印に入れない(消えたものは、前の位置に薄い破線で描く)。
// 消えた IF がブリッジだったかは前の版にしか無いので、前の版(before)も受け取る。

import { allBridges, bridgeKey, findBridge } from "./bridges";
import {
  type DiffKind,
  diffRenames,
  type FieldChange,
  type InterfaceDiff,
  type MovedNode,
  renamedNodeId,
  type TopologyDiff,
} from "./diff";
import type { Topology } from "./types";

export type DiffMarkKind = "added" | "changed";

/**
 * 機器・箱の印。機器: fields は機器の項目、interfaces はブリッジでない IF の変更。箱: fields はそのブリッジの IF の
 * 項目(IF の type が bridge になって増えた箱は、type を含む)、interfaces は空
 */
export interface NodeDiffMark {
  kind: DiffMarkKind;
  fields: readonly FieldChange[];
  interfaces: readonly InterfaceDiff[];
  /** VNet の箱: その VNet のゾーンの、変わった項目 */
  zone?: { id: string; fields: readonly FieldChange[] };
}

export interface LinkDiffMark {
  kind: DiffMarkKind;
  fields: readonly FieldChange[];
}

/** グループ・テキストの印。fields は変わった項目(増えたものは空) */
export interface GroupDiffMark {
  kind: DiffMarkKind;
  fields: readonly FieldChange[];
}

export interface DiffMarks {
  /** 機器 ID か箱の ID(bridgeKey。IF 名は書いたとおり) → 印 */
  nodes: ReadonlyMap<string, NodeDiffMark>;
  /** 今の版の Link.id(その図の中だけで使える) → 印 */
  links: ReadonlyMap<string, LinkDiffMark>;
  /** 今の版の Group.uid(その図の中だけで使える) → 印 */
  groups: ReadonlyMap<string, GroupDiffMark>;
  /** 今の版の Note.uid(その図の中だけで使える) → 印 */
  notes: ReadonlyMap<string, GroupDiffMark>;
  /** 動かした機器・箱(今の版のノードの ID → 前・今の座標)。変わった印とは別に付ける */
  moved: ReadonlyMap<string, MovedNode>;
}

const ADDED: NodeDiffMark = Object.freeze({ kind: "added", fields: [], interfaces: [] });

/** 差分の結果から、今の図(after)に付ける印を作る */
export function diffMarks(diff: TopologyDiff, before: Topology, after: Topology): DiffMarks {
  const nodes = new Map<string, NodeDiffMark>();
  const links = new Map<string, LinkDiffMark>();
  const addedHosts = new Set<string>();

  for (const d of diff.devices) {
    if (d.kind === "removed") continue;
    if (d.kind === "added") {
      nodes.set(d.id, ADDED);
      addedHosts.add(d.id);
      continue;
    }
    // ID を変えた機器は、前の ID で引く
    const was = before.devices.get(d.renamedFrom ?? d.id);
    const now = after.devices.get(d.id);
    const hostInterfaces: InterfaceDiff[] = [];
    for (const i of d.interfaces) {
      const nowBridge = i.kind === "removed" ? undefined : findBridge(now, i.name);
      const wasBridge = i.kind === "added" ? undefined : findBridge(was, i.name);
      if (nowBridge !== undefined) {
        // ブリッジの IF の変更は箱に付ける。type が bridge になったときは、増えた箱
        const key = bridgeKey(d.id, nowBridge);
        if (i.kind === "added") nodes.set(key, ADDED);
        else if (wasBridge === undefined)
          nodes.set(key, { kind: "added", fields: i.fields, interfaces: [] });
        else nodes.set(key, { kind: "changed", fields: i.fields, interfaces: [] });
      } else if (i.kind === "removed" && wasBridge !== undefined) {
        // 消えたブリッジは、箱のゴーストで描く(ホストには付けない)
      } else {
        // ブリッジでなくなった IF・ブリッジの上の VLAN の IF なども、ホストの変更
        hostInterfaces.push(i);
      }
    }
    if (d.fields.length > 0 || hostInterfaces.length > 0) {
      nodes.set(d.id, { kind: "changed", fields: d.fields, interfaces: hostInterfaces });
    }
  }

  // 増えたホストの箱(ブリッジ・VNet)は、すべて増えた箱
  if (addedHosts.size > 0) {
    for (const box of allBridges(after)) {
      if (addedHosts.has(box.host)) nodes.set(box.key, ADDED);
    }
  }

  // VNet の箱: 前の版に無かった箱は増えた箱。VNet の変更と、そのゾーンの変更は、変わった箱
  const renames = diffRenames(diff);
  const beforeVnetBoxes = new Set(
    allBridges(before)
      .filter((box) => box.vnet)
      .map((box) => renamedNodeId(box.key, renames)),
  );
  const changedOf = (what: "zone" | "vnet") =>
    new Map(
      diff.sdn.filter((d) => d.what === what && d.kind === "changed").map((d) => [d.id, d.fields]),
    );
  const vnetFields = changedOf("vnet");
  const zoneFields = changedOf("zone");
  for (const box of allBridges(after)) {
    if (!box.vnet || nodes.has(box.key)) continue;
    if (!beforeVnetBoxes.has(box.key)) {
      nodes.set(box.key, ADDED);
      continue;
    }
    const fields = vnetFields.get(box.bridge) ?? [];
    const zoneId = after.sdn.vnets.get(box.bridge)?.zone;
    const zone = zoneId === undefined ? undefined : zoneFields.get(zoneId);
    if (fields.length === 0 && !zone) continue;
    nodes.set(box.key, {
      kind: "changed",
      fields,
      interfaces: [],
      ...(zone && zoneId !== undefined && { zone: { id: zoneId, fields: zone } }),
    });
  }

  for (const l of diff.links) {
    if (l.kind === "removed" || l.after === undefined) continue;
    const link = after.links[l.after];
    if (link) links.set(link.id, { kind: l.kind, fields: l.fields });
  }

  const groups = new Map<string, GroupDiffMark>();
  for (const g of diff.groups) {
    if (g.kind === "removed" || g.after === undefined) continue;
    const group = after.groups[g.after];
    if (group) groups.set(group.uid, { kind: g.kind, fields: g.fields });
  }
  const notes = new Map<string, GroupDiffMark>();
  for (const n of diff.notes) {
    if (n.kind === "removed" || n.after === undefined) continue;
    const note = after.notes[n.after];
    if (note) notes.set(note.uid, { kind: n.kind, fields: n.fields });
  }
  const moved = new Map(diff.layout.moved.map((m) => [m.id, m]));
  return { nodes, links, groups, notes, moved };
}

/**
 * まとめた線・飛び先表示の札の印。すべて増えたなら増えた、ほかに印があれば(印の無い線が混ざるときも)変わった。
 * どれにも印が無ければ undefined
 */
export function combineDiffMarks(kinds: Iterable<DiffKind | undefined>): DiffMarkKind | undefined {
  let any = false;
  let allAdded = true;
  for (const kind of kinds) {
    if (kind === undefined) {
      allAdded = false;
      continue;
    }
    any = true;
    if (kind !== "added") allAdded = false;
  }
  if (!any) return undefined;
  return allAdded ? "added" : "changed";
}
