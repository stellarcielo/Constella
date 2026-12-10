// Git の差分表示の、消えたもの(ゴースト。SPEC 7.8)。差分の結果から、前のコミットにだけある機器・ブリッジの箱・線を作る。
// 描くのは前の版の位置(座標の無かったものは、自動で並べた位置)。線の端の機器が今もあれば、今の位置に付いていく。
// 画面に頼らない関数にして、単体テストで確かめる。

import { bendKey } from "./bendKeys";
import { allBridges, bridgeKey, endpointNodeId, findBridge, resolveBridgeKey } from "./bridges";
import { diffRenames, renamedNodeId, type TopologyDiff } from "./diff";
import { groupTitle } from "./groupFrames";
import { resolveGuest } from "./hosts";
import { placeMissing } from "./layout";
import { resolveLabel } from "./topology";
import type { Group, Link, ModelCatalog, Position, Topology } from "./types";

/** 消えた機器・ブリッジの箱 */
export interface GhostNode {
  /** 前の版のノードの ID(機器 ID か、ブリッジの箱の ID) */
  id: string;
  kind: "device" | "bridge";
  /** 機器の名前(label か ID)・ブリッジの名前 */
  label: string;
  /** ゲストを隠すときに一緒に隠すもの(ゲストとブリッジの箱) */
  guest: boolean;
}

/** 線の端。node は今もあれば今の図のノードの ID、無ければゴーストの ID */
export interface GhostEnd {
  node: string;
  ghost: boolean;
}

/** 消えた線と、端が変わった線の前の線 */
export interface GhostLink {
  /** 変更の一覧の行と同じキー(link:前の版の番号) */
  key: string;
  a: GhostEnd;
  b: GhostEnd;
  /** 今の図で同じ 2 台の間に線がある(重ならないよう、少しずらして描く) */
  overlaps: boolean;
  /** 今の図で、同じ 2 台の間が飛び先表示になっている(一覧で選んだときだけ描く) */
  jump: boolean;
}

/** 消えたグループ(前の版のメンバーの位置に、枠を描く) */
export interface GhostGroup {
  /** 変更の一覧の行と同じキー(group#前の版の番号) */
  key: string;
  /** 前の版の groups の番号 */
  index: number;
  /** 枠のラベル(種類と、ラベルか ID) */
  title: string;
}

/** 消えたテキスト(前の版の位置に描く) */
export interface GhostNote {
  /** 変更の一覧の行と同じキー(note#前の版の番号) */
  key: string;
  /** 前の版の notes の番号 */
  index: number;
}

export interface DiffGhosts {
  nodes: GhostNode[];
  links: GhostLink[];
  groups: GhostGroup[];
  notes: GhostNote[];
}

/** ゴーストの変更の一覧のキー */
export const ghostLinkKey = (beforeIndex: number) => `link:${beforeIndex}`;
/** 消えたグループのキー(機器 ID・箱の ID・線のキーと重ならない) */
export const ghostGroupKey = (beforeIndex: number) => `group#${beforeIndex}`;
/** 消えたテキストのキー */
export const ghostNoteKey = (beforeIndex: number) => `note#${beforeIndex}`;
/** 動かした機器・箱の、前の位置のキー(一覧で選んだときだけ、前の位置と矢印を描く) */
export const moveGhostKey = (id: string) => `move#${id}`;

/** グループの名前(ID もラベルも無ければ「(ID なし)」) */
export function groupName(group: { id: string; label?: string; kind?: Group["kind"] }): string {
  return groupTitle({ ...group, id: group.id || "(ID なし)", uid: "", members: [], extra: {} });
}

/** 差分の結果から、消えた機器・箱・線を作る */
export function diffGhosts(
  diff: TopologyDiff,
  before: Topology,
  after: Topology,
  catalog: ModelCatalog,
): DiffGhosts {
  const nodes = new Map<string, GhostNode>();
  const addBox = (host: string, bridge: string) => {
    const id = bridgeKey(host, bridge);
    if (!nodes.has(id)) nodes.set(id, { id, kind: "bridge", label: bridge, guest: true });
  };
  const removedHosts = new Set<string>();
  for (const d of diff.devices) {
    if (d.kind === "removed") {
      const device = before.devices.get(d.id);
      if (!device) continue;
      nodes.set(d.id, {
        id: d.id,
        kind: "device",
        label: resolveLabel(device),
        guest: resolveGuest(device, catalog) !== undefined,
      });
      removedHosts.add(d.id);
      continue;
    }
    if (d.kind !== "changed") continue;
    // 消えたブリッジと、ブリッジでなくなった IF の箱。ID を変えた機器は、前の ID で引き、箱も前の ID で
    // 作る(前の版の座標と線の端に合わせる)
    const oldId = d.renamedFrom ?? d.id;
    const was = before.devices.get(oldId);
    const now = after.devices.get(d.id);
    for (const i of d.interfaces) {
      const wasBridge = i.kind === "added" ? undefined : findBridge(was, i.name);
      if (wasBridge === undefined) continue;
      if (i.kind === "removed" || findBridge(now, i.name) === undefined) addBox(oldId, wasBridge);
    }
  }
  // 消えたホストの箱(ブリッジと、出していた VNet)
  for (const box of allBridges(before)) {
    if (removedHosts.has(box.host)) addBox(box.host, box.bridge);
  }
  // 今もあるホストから消えた VNet の箱(VNet を消した、最後のゲストの線を消したなど)
  const renames = diffRenames(diff);
  const afterVnetBoxes = new Set(
    allBridges(after)
      .filter((box) => box.vnet)
      .map((box) => box.key),
  );
  for (const box of allBridges(before)) {
    if (!box.vnet || removedHosts.has(box.host)) continue;
    if (!afterVnetBoxes.has(renamedNodeId(box.key, renames))) addBox(box.host, box.bridge);
  }

  // 今の図で線がある 2 台の組(ゴーストの線が重なるか)
  const livePairs = new Set<string>();
  for (const link of after.links) {
    if (!link.a || !link.b) continue;
    const key = bendKey(endpointNodeId(after, link.a), endpointNodeId(after, link.b));
    if (key !== undefined) livePairs.add(key);
  }
  /**
   * 前の版のノードを、今の図のノード(あれば。ID を変えた機器は今の ID)かゴーストにする。
   * どちらでもなければ undefined
   */
  const endOf = (oldId: string): GhostEnd | undefined => {
    if (nodes.has(oldId)) return { node: oldId, ghost: true };
    const id = renamedNodeId(oldId, renames);
    if (after.devices.has(id)) return { node: id, ghost: false };
    const box = resolveBridgeKey(after, id);
    return box === undefined ? undefined : { node: box, ghost: false };
  };

  /** 今の図のリンクの 2 台の組 */
  const pairOf = (link: Link | undefined) =>
    link?.a && link.b
      ? bendKey(endpointNodeId(after, link.a), endpointNodeId(after, link.b))
      : undefined;

  const links: GhostLink[] = [];
  for (const l of diff.links) {
    if (l.before === undefined) continue;
    // 端が変わった線(つなぎ替え・リンクID で対応させた線)は、前の線も描く
    const rewired =
      l.kind === "changed" && l.fields.some((f) => f.field === "end" || f.field === "ends");
    if (l.kind !== "removed" && !rewired) continue;
    const link = before.links[l.before];
    if (!link?.a || !link.b) continue;
    const a = endOf(endpointNodeId(before, link.a));
    const b = endOf(endpointNodeId(before, link.b));
    if (!a || !b || a.node === b.node) continue;
    const pair = bendKey(a.node, b.node) ?? "";
    // 今も同じ 2 台の間なら描かない(端の IF が変わっただけで、線は同じ所にある)
    if (rewired && l.after !== undefined && pairOf(after.links[l.after]) === pair) continue;
    links.push({
      key: ghostLinkKey(l.before),
      a,
      b,
      overlaps: !a.ghost && !b.ghost && livePairs.has(pair),
      jump: !a.ghost && !b.ghost && after.jumps.has(pair),
    });
  }
  const groups = diff.groups.flatMap((g): GhostGroup[] => {
    const group =
      g.kind === "removed" && g.before !== undefined ? before.groups[g.before] : undefined;
    return group && g.before !== undefined
      ? [{ key: ghostGroupKey(g.before), index: g.before, title: groupName(group) }]
      : [];
  });
  const notes = diff.notes.flatMap((n): GhostNote[] =>
    n.kind === "removed" && n.before !== undefined
      ? [{ key: ghostNoteKey(n.before), index: n.before }]
      : [],
  );
  return { nodes: [...nodes.values()], links, groups, notes };
}

/** ゴーストを描く位置(前の版の座標。無ければ、自動で並べた位置) */
export function ghostPosition(
  id: string,
  before: Topology,
  placed: ReadonlyMap<string, Position>,
): Position | undefined {
  return before.layout.get(id) ?? placed.get(id);
}

/** 座標が無く、まだ並べていないゴーストの ID */
export function ghostsToPlace(
  ghosts: Pick<DiffGhosts, "nodes">,
  before: Topology,
  placed: ReadonlyMap<string, Position>,
): string[] {
  return ghosts.nodes
    .map((node) => node.id)
    .filter((id) => !before.layout.has(id) && !placed.has(id));
}

/** 同じ位置に増えた機器があるとみなす距離と、そのときにずらす量 */
const NEAR = 8;
const SHIFT = 18;

/** 位置の決まったゴースト。nearAdded は、同じ位置にある増えた機器・箱(名前を変えたかもしれない、という手がかり) */
export interface PlacedGhostNode extends GhostNode {
  position: Position;
  nearAdded?: string;
}

/** 増えた機器・箱(kind を省けば機器) */
export interface AddedNode {
  id: string;
  kind?: "device" | "bridge";
  position: Position | undefined;
}

/**
 * ゴーストの位置を決める。同じ位置に、同じ種類(機器か箱)の増えたものがあれば、少しずらして、その ID を添える。
 * 位置の分からないゴーストは入れない
 */
export function placeGhosts(
  ghosts: Pick<DiffGhosts, "nodes">,
  positionOf: (ghost: string) => Position | undefined,
  added: readonly AddedNode[],
): PlacedGhostNode[] {
  return ghosts.nodes.flatMap((node): PlacedGhostNode[] => {
    const position = positionOf(node.id);
    if (!position) return [];
    const near = added.find(
      (d) =>
        (d.kind ?? "device") === node.kind &&
        d.position !== undefined &&
        Math.abs(d.position.x - position.x) <= NEAR &&
        Math.abs(d.position.y - position.y) <= NEAR,
    );
    return near
      ? [
          {
            ...node,
            position: { x: position.x + SHIFT, y: position.y + SHIFT },
            nearAdded: near.id,
          },
        ]
      : [{ ...node, position }];
  });
}

/** 前につながっていた機器のまわりに置くときの、ずらし方(左上の位置からの量) */
const RING: readonly Position[] = [
  { x: 0, y: 130 },
  { x: 130, y: 0 },
  { x: -130, y: 0 },
  { x: 0, y: -130 },
  { x: 130, y: 130 },
  { x: -130, y: 130 },
  { x: 130, y: -130 },
  { x: -130, y: -130 },
];

/** 重なるとみなす近さ(左上の位置の差。機器の幅と、アイコンと名前の高さ) */
const OVERLAP = { x: 96, y: 80 };

/**
 * 座標の無い消えた機器を、前の版で線がつながっていた機器(位置の分かるもの)のまわりに置く。
 * 今の機器(occupied)や、先に置いたゴーストと重ならない場所を、近い順に選ぶ。
 * つながっていた機器が無いものは入れない(ほかの置き方に任せる)
 */
export function placeNearNeighbors(
  ids: readonly string[],
  before: Topology,
  positionOf: (id: string) => Position | undefined,
  occupied: readonly Position[] = [],
): Map<string, Position> {
  const placed = new Map<string, Position>();
  const taken = [...occupied];
  const free = (p: Position) =>
    taken.every((q) => Math.abs(q.x - p.x) >= OVERLAP.x || Math.abs(q.y - p.y) >= OVERLAP.y);
  const at = (id: string) => placed.get(id) ?? positionOf(id);
  for (const id of ids) {
    if (!before.devices.has(id)) continue;
    let neighbor: string | undefined;
    for (const link of before.links) {
      if (!link.a || !link.b) continue;
      const other = link.a.device === id ? link.b : link.b.device === id ? link.a : undefined;
      if (!other || other.device === id) continue;
      const node = endpointNodeId(before, other);
      if (at(node)) {
        neighbor = node;
        break;
      }
    }
    if (neighbor === undefined) continue;
    const base = at(neighbor);
    if (!base) continue;
    // 近い輪から順に、空いている場所を探す(見つからなければ、いちばん外の輪の最初の場所)
    let spot: Position | undefined;
    for (let scale = 1; scale <= 4 && !spot; scale++) {
      spot = RING.map((r) => ({ x: base.x + r.x * scale, y: base.y + r.y * scale })).find(free);
    }
    const chosen = spot ?? { x: base.x + RING[0].x * 5, y: base.y + RING[0].y * 5 };
    placed.set(id, chosen);
    taken.push(chosen);
  }
  return placed;
}

/**
 * 座標の無いゴーストの位置を決める(アプリと CLI で同じ)。まず前の版でつながっていた機器のまわり(今の機器・箱
 * occupied と重ならない場所)、残り(消えたホストの箱やゲストなど)は自動配置と同じ placeMissing で並べる。
 * positionOf は、前の版のノードの位置(前の版の座標・並べ済みの位置・今の位置)。並べられなかったものは入れない
 */
export async function placeGhostPositions(
  ids: readonly string[],
  before: Topology,
  catalog: ModelCatalog,
  positionOf: (id: string) => Position | undefined,
  occupied: readonly Position[],
): Promise<Map<string, Position>> {
  const near = placeNearNeighbors(ids, before, positionOf, occupied);
  const rest = ids.filter((id) => !near.has(id));
  const laid =
    rest.length > 0
      ? await placeMissing(before, catalog, rest, (id) => near.get(id) ?? positionOf(id))
      : new Map<string, Position>();
  const result = new Map<string, Position>(near);
  for (const id of rest) {
    const pos = laid.get(id);
    if (pos) result.set(id, pos);
  }
  return result;
}
