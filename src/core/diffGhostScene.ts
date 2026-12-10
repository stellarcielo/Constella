// ゴースト(消えたもの。SPEC 7.8)を描く位置。キャンバスのゴーストの層と、変更の一覧(消えた行から移るとき)と、
// 書き出し(差分の印を入れるとき)で使う。
// 画面に頼らない関数にして、単体テストで確かめる。

import { BRIDGE_BOX } from "./bridges";
import { renamedNodeId } from "./diff";
import {
  type DiffGhosts,
  type GhostLink,
  ghostPosition,
  type PlacedGhostNode,
  placeGhosts,
  type AddedNode,
} from "./diffGhosts";
import { DEVICE_BOX, groupFrames } from "./groupFrames";
import { noteBoxSize, noteFontSize, noteLines } from "./notes";
import type { Group, Position, Topology } from "./types";

/** 機器の幅とアイコンの箱の大きさ(キャンバスの .device-node と書き出しと同じ) */
export const GHOST_NODE_WIDTH = DEVICE_BOX.width;
export const GHOST_ICON_BOX = 52;
const DEVICE_NODE_WIDTH = GHOST_NODE_WIDTH;
const DEVICE_ICON_BOX = GHOST_ICON_BOX;

/** 今の図のノード(線の端): 左上の位置、線をつなぐ中心と、隠しているか */
export interface LiveNode {
  position: Position;
  center: Position;
  hidden: boolean;
}

export interface SceneNode extends PlacedGhostNode {
  /** 線をつなぐ中心(機器はアイコンの中心、箱は箱の中心) */
  center: Position;
  hidden: boolean;
}

export interface SceneLink extends GhostLink {
  from: Position;
  to: Position;
  hidden: boolean;
}

/** 消えたグループの枠(前の版のメンバーの位置から、グループの枠と同じ作り方で) */
export interface SceneGroup {
  key: string;
  title: string;
  kind: Group["kind"];
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 消えたテキスト(前の版の位置と、大きさの見積もり) */
export interface SceneNote {
  key: string;
  lines: string[];
  fontSize: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 今の線と重なるゴーストの線を、横にずらす量 */
const OVERLAP_OFFSET = 9;

/** ゴーストの中心(左上の位置から。幅は機器と箱で同じ) */
export function ghostCenter(kind: "device" | "bridge", position: Position): Position {
  const height = kind === "bridge" ? BRIDGE_BOX.height : DEVICE_ICON_BOX;
  return { x: position.x + DEVICE_NODE_WIDTH / 2, y: position.y + height / 2 };
}

/** 線を横にずらす(from → to の向きの左へ) */
function shift(from: Position, to: Position, by: number): [Position, Position] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ox = (-dy / len) * by;
  const oy = (dx / len) * by;
  return [
    { x: from.x + ox, y: from.y + oy },
    { x: to.x + ox, y: to.y + oy },
  ];
}

/**
 * 描くゴーストの機器・箱・線と、消えたグループの枠。位置の分からないものは入れない。ゲストを隠しているときは、
 * ゲストと箱(と、そこにつながる線)を hidden にする。グループの枠は、groupVisible で出すものだけ(メンバーの位置は、
 * 前の版の座標、無ければ並べたゴーストの位置、無ければ今の位置。renames は名前の変更: 前の ID → 今の ID)
 */
export function ghostScene(input: {
  ghosts: DiffGhosts;
  before: Topology;
  placed: ReadonlyMap<string, Position>;
  live: (id: string) => LiveNode | undefined;
  added: readonly AddedNode[];
  showGuests: boolean;
  renames?: ReadonlyMap<string, string>;
  groupVisible?: (group: Group) => boolean;
}): Scene {
  const { ghosts, before, placed, live, added, showGuests } = input;
  const nodes = placeGhosts(ghosts, (id) => ghostPosition(id, before, placed), added).map(
    (node): SceneNode => ({
      ...node,
      center: ghostCenter(node.kind, node.position),
      hidden: node.guest && !showGuests,
    }),
  );
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const endOf = (end: GhostLink["a"]) => (end.ghost ? byId.get(end.node) : live(end.node));
  const links = ghosts.links.flatMap((link): SceneLink[] => {
    const a = endOf(link.a);
    const b = endOf(link.b);
    if (!a || !b) return [];
    const [from, to] = link.overlaps
      ? shift(a.center, b.center, OVERLAP_OFFSET)
      : [a.center, b.center];
    return [{ ...link, from, to, hidden: a.hidden || b.hidden }];
  });
  const notes = ghosts.notes.flatMap((ghost): SceneNote[] => {
    const note = before.notes[ghost.index];
    if (!note) return [];
    const lines = noteLines(note.text);
    const { width, height } = noteBoxSize(note);
    return [
      { key: ghost.key, lines, fontSize: noteFontSize(note), x: note.x, y: note.y, width, height },
    ];
  });
  return { nodes, links, groups: ghostFrames(input), notes };
}

export interface Scene {
  nodes: SceneNode[];
  links: SceneLink[];
  groups: SceneGroup[];
  notes: SceneNote[];
}

/** 消えたグループの枠 */
function ghostFrames(input: Parameters<typeof ghostScene>[0]): SceneGroup[] {
  const { ghosts, before, placed, live, renames = new Map<string, string>() } = input;
  if (ghosts.groups.length === 0) return [];
  const visible = input.groupVisible ?? (() => true);
  const byGroup = new Map(
    ghosts.groups.flatMap((g) => {
      const group = before.groups[g.index];
      return group && visible(group) ? [[group, g] as const] : [];
    }),
  );
  const positionOf = (id: string) =>
    before.layout.get(id) ?? placed.get(id) ?? live(renamedNodeId(id, renames))?.position;
  return groupFrames(before, positionOf, (group) => byGroup.has(group)).flatMap((frame) => {
    const ghost = frame.type === "group" ? byGroup.get(frame.group) : undefined;
    if (!ghost || frame.type !== "group") return [];
    const { x, y, width, height } = frame;
    return [{ key: ghost.key, title: ghost.title, kind: frame.group.kind, x, y, width, height }];
  });
}

/** ゴーストの、表示を合わせる点(機器・箱は中心、線は真ん中、グループの枠・テキストは真ん中)。見つからなければ undefined */
export function ghostFocusPoint(scene: Scene, key: string): Position | undefined {
  const node = scene.nodes.find((n) => n.id === key);
  if (node) return node.center;
  const box = scene.groups.find((g) => g.key === key) ?? scene.notes.find((n) => n.key === key);
  if (box) return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const link = scene.links.find((l) => l.key === key);
  return link && { x: (link.from.x + link.to.x) / 2, y: (link.from.y + link.to.y) / 2 };
}
