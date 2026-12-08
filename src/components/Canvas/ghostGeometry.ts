// ゴースト(消えたもの。SPEC 7.8)を描く位置。キャンバスのゴーストの層と、変更の一覧(消えた行から移るとき)で使う。
// 画面に頼らない関数にして、単体テストで確かめる。

import {
  BRIDGE_BOX,
  type DiffGhosts,
  type GhostLink,
  ghostPosition,
  type PlacedGhostNode,
  placeGhosts,
  type Position,
  type Topology,
} from "../../core";
import { DEVICE_ICON_BOX, DEVICE_NODE_WIDTH } from "./DeviceNode";

/** 今の図のノード(線の端): 線をつなぐ中心と、隠しているか */
export interface LiveNode {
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
 * 描くゴーストの機器・箱と線。位置の分からないものは入れない。ゲストを隠しているときは、ゲストと箱(と、そこにつながる線)を
 * hidden にする
 */
export function ghostScene(input: {
  ghosts: DiffGhosts;
  before: Topology;
  placed: ReadonlyMap<string, Position>;
  live: (id: string) => LiveNode | undefined;
  added: readonly { id: string; position: Position | undefined }[];
  showGuests: boolean;
}): { nodes: SceneNode[]; links: SceneLink[] } {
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
  return { nodes, links };
}

/** ゴーストの、表示を合わせる点(機器・箱は中心、線は真ん中)。見つからなければ undefined */
export function ghostFocusPoint(
  scene: { nodes: readonly SceneNode[]; links: readonly SceneLink[] },
  key: string,
): Position | undefined {
  const node = scene.nodes.find((n) => n.id === key);
  if (node) return node.center;
  const link = scene.links.find((l) => l.key === key);
  return link && { x: (link.from.x + link.to.x) / 2, y: (link.from.y + link.to.y) / 2 };
}
