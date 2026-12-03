// 線のまとめ表示の幹(SPEC 7.3)。1 台のノードの同じ辺から、3 台以上の別々のノードへ出る線を 1 本の幹にまとめ、
// 幹の先から各ノードへ枝分かれさせる。直角の線の図(orthogonal.ts)では幹の先に横の線を引いて枝を下ろし、
// まっすぐの線の図では幹の先(分かれ目)から各ノードへまっすぐ引く。
// 線が出る辺(上下に離れた 2 台は縦、横に並んだ 2 台は横)と、すき間の中の位置の決め方も、ここで共有する。
// キャンバスと SVG の書き出しで共有する。

import type { Point, Slot } from "./linkGeometry";
import type { RouteLine, RouteNode } from "./orthogonal";

export type Side = "top" | "bottom" | "left" | "right";

/** 辺から外へ向かう向き */
export const OUTWARD: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export const OPPOSITE: Record<Side, Side> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

/** 縦(横)から出すのに要る、2 台のすき間 */
export const MIN_GAP = 24;
/** 中ほどの線(幹の先)を、すき間のどこまで片方へ寄せるか(IF 名ラベルの多い端の、ラベルの場所を空ける) */
const TRACK_BIAS = 1 / 3;
/** 幹にまとめる、別々のノードの数(これより少なければまとめない) */
export const FAN_MIN = 3;

/** 縦 → 横 → 縦(縦から出す)にするか。縦のすき間を優先し、どちらのすき間も足りなければ undefined */
export function orientation(na: RouteNode, nb: RouteNode): boolean | undefined {
  const [upper, lower] = na.center.y <= nb.center.y ? [na, nb] : [nb, na];
  const gapY = lower.center.y - lower.extent.top - (upper.center.y + upper.extent.bottom);
  if (gapY >= MIN_GAP) return true;
  const [left, right] = na.center.x <= nb.center.x ? [na, nb] : [nb, na];
  const gapX = right.center.x - right.extent.left - (left.center.x + left.extent.right);
  if (gapX >= MIN_GAP) return false;
  return undefined;
}

/** 端 a の側で、線が出る辺 */
export function sideOf(vertical: boolean, na: RouteNode, nb: RouteNode): Side {
  if (vertical) return nb.center.y > na.center.y ? "bottom" : "top";
  return nb.center.x > na.center.x ? "right" : "left";
}

/**
 * すき間の中の、中ほどの線の位置の割合(小さい側の端から)。near・far は、小さい側(上か左)と大きい側の端に
 * 付く IF 名ラベルの数。ラベルの多い端から離して、そちらの端の区間(ラベルを置く)を長くする
 */
export function levelShare(near: number, far: number): number {
  if (near + far === 0) return 0.5;
  return Math.min(Math.max(near / (near + far), TRACK_BIAS), 1 - TRACK_BIAS);
}

/** 幹にまとめる線。hub は幹の根元の端、index は lines の中の番号 */
export interface FanMember {
  id: string;
  hub: "a" | "b";
  index: number;
}

/** 幹にまとめる線の組。key は幹ごとに違う(根元のノードと辺) */
export interface PlannedFan {
  key: string;
  hub: string;
  side: Side;
  members: FanMember[];
}

const SIDE_ORDER: Side[] = ["bottom", "top", "right", "left"];

/**
 * 幹にまとめる線の組。まとめてよい線(mergeable)のうち、同じノードの同じ辺から min 台以上の別々のノードへ
 * 出るものを組にする。両端とも組になれる線は、線の多い組(同じなら ID の小さいノード)に入れる。
 * 手で曲げた線は、渡さないこと
 */
export function planFans(
  lines: readonly RouteLine[],
  nodes: ReadonlyMap<string, RouteNode>,
  min = FAN_MIN,
): PlannedFan[] {
  const groups = new Map<
    string,
    { node: string; side: Side; ends: (FanMember & { other: string })[] }
  >();
  lines.forEach((line, index) => {
    if (!line.mergeable || line.a === line.b) return;
    const na = nodes.get(line.a);
    const nb = nodes.get(line.b);
    if (!na || !nb) return;
    const vertical = orientation(na, nb);
    if (vertical === undefined) return;
    const sideA = sideOf(vertical, na, nb);
    for (const [node, side, hub, other] of [
      [line.a, sideA, "a", line.b],
      [line.b, OPPOSITE[sideA], "b", line.a],
    ] as const) {
      const key = `${node}\u0000${side}`;
      const group = groups.get(key) ?? { node, side, ends: [] };
      group.ends.push({ id: line.id, hub, index, other });
      groups.set(key, group);
    }
  });
  const ordered = [...groups.entries()].sort(
    ([, p], [, q]) =>
      q.ends.length - p.ends.length ||
      (p.node === q.node ? 0 : p.node < q.node ? -1 : 1) ||
      SIDE_ORDER.indexOf(p.side) - SIDE_ORDER.indexOf(q.side),
  );
  const claimed = new Set<string>();
  const fans: PlannedFan[] = [];
  for (const [key, { node, side, ends }] of ordered) {
    const free = ends.filter((end) => !claimed.has(end.id));
    if (new Set(free.map((end) => end.other)).size < min) continue;
    for (const end of free) claimed.add(end.id);
    fans.push({
      key,
      hub: node,
      side,
      members: free.map(({ id, hub, index }) => ({ id, hub, index })),
    });
  }
  return fans;
}

/**
 * 幹の先を置いてよい範囲(根元のノードと、いちばん近い枝の先のノードの間のすき間)。
 * hubFirst は、根元のノードが小さい側(上か左)にあるか
 */
export function fanGap(
  hub: RouteNode,
  fars: readonly RouteNode[],
  side: Side,
): { min: number; max: number; hubFirst: boolean } {
  const vertical = side === "top" || side === "bottom";
  const main = (n: RouteNode) => (vertical ? n.center.y : n.center.x);
  const before = (n: RouteNode) => (vertical ? n.extent.top : n.extent.left);
  const after = (n: RouteNode) => (vertical ? n.extent.bottom : n.extent.right);
  const hubFirst = side === "bottom" || side === "right";
  if (hubFirst) {
    return {
      min: main(hub) + after(hub),
      max: Math.min(...fars.map((n) => main(n) - before(n))),
      hubFirst,
    };
  }
  return {
    min: Math.max(...fars.map((n) => main(n) + after(n))),
    max: main(hub) - before(hub),
    hubFirst,
  };
}

/** 幹にまとめた線の、幹と枝 */
export interface FanPart {
  /** 幹ごとに違うキー */
  key: string;
  /** 幹の根元の端と、そのノード */
  hub: "a" | "b";
  node: string;
  /** 幹の根元から、枝の始まる点まで(幹と横の線のうち、この線が通る部分) */
  shared: Point[];
  /** 枝(枝の始まる点から、反対の端まで) */
  branch: Point[];
}

/** 線の道筋(端 a から端 b の順)。直角の線なら ends もある。幹にまとめた線には fan がある */
export interface LineRoute {
  points: Point[];
  ends?: { a: Slot; b: Slot };
  fan?: FanPart;
}

/** 続けて同じ点を除く */
export function dedupePoints(points: readonly Point[]): Point[] {
  return points.filter(
    (p, i) =>
      i === 0 || Math.abs(p.x - points[i - 1].x) > 0.01 || Math.abs(p.y - points[i - 1].y) > 0.01,
  );
}

/** 幹の根元から反対の端まで(shared + branch)を、端 a から端 b の順にする */
export function fanPoints(fan: Pick<FanPart, "hub" | "shared" | "branch">): Point[] {
  const points = dedupePoints([...fan.shared, ...fan.branch]);
  return fan.hub === "a" ? points : points.reverse();
}

/**
 * まっすぐの線の図の、幹にまとめた線の道筋(キー = 線の ID。まとめた線だけ)。
 * 幹は根元のノードの中心から、辺の外へまっすぐ、すき間の中ほど(分かれ目)まで伸ばし、分かれ目から各ノードの中心へ引く。
 * 手で曲げた線と、自分自身へのリンクは渡さないこと
 */
export function straightFanRoutes(
  lines: readonly RouteLine[],
  nodes: ReadonlyMap<string, RouteNode>,
): Map<string, LineRoute> {
  const routes = new Map<string, LineRoute>();
  for (const fan of planFans(lines, nodes)) {
    const hub = nodes.get(fan.hub) as RouteNode;
    const members = fan.members.map((m) => {
      const line = lines[m.index];
      return { m, line, far: nodes.get(m.hub === "a" ? line.b : line.a) as RouteNode };
    });
    const { min, max, hubFirst } = fanGap(
      hub,
      members.map(({ far }) => far),
      fan.side,
    );
    const labeled = (line: RouteLine, end: "a" | "b") => line.labeled?.[end] ?? true;
    const hubLabels = members.some(({ m, line }) => labeled(line, m.hub)) ? 1 : 0;
    const farLabels = members.some(({ m, line }) => labeled(line, m.hub === "a" ? "b" : "a"))
      ? 1
      : 0;
    const [near, far] = hubFirst ? [hubLabels, farLabels] : [farLabels, hubLabels];
    const level = min + (max - min) * levelShare(near, far);
    const vertical = fan.side === "top" || fan.side === "bottom";
    const split = vertical ? { x: hub.center.x, y: level } : { x: level, y: hub.center.y };
    for (const { m, far: node } of members) {
      const part: FanPart = {
        key: fan.key,
        hub: m.hub,
        node: fan.hub,
        shared: [hub.center, split],
        branch: [split, node.center],
      };
      routes.set(m.id, { points: fanPoints(part), fan: part });
    }
  }
  return routes;
}

/** 幹(と横の線)の形。キャンバスと SVG の書き出しで、まとめて 1 回描く */
export interface FanShape {
  key: string;
  /** 幹の根元のノード */
  node: string;
  /** 幹にまとめた線の ID(routes の順) */
  lines: string[];
  /** 幹(根元から、幹の先まで) */
  trunk: [Point, Point];
  /** 横の線(直角の線の図だけ。枝が 1 か所からしか出なければ無い) */
  bus?: [Point, Point];
  /** 分かれ目の点(3 方向以上に線が出る所) */
  dots: Point[];
  /** 根元の端が、その辺から出る線のうち何本目か(直角の線の図だけ) */
  slot?: Slot;
}

const sameAt = (p: Point, q: Point) => Math.abs(p.x - q.x) < 0.5 && Math.abs(p.y - q.y) < 0.5;

/** 道筋から、幹の形を求める(幹ごと。最初の線の順) */
export function fanShapes(routes: ReadonlyMap<string, LineRoute>): FanShape[] {
  const groups = new Map<string, { id: string; route: LineRoute; fan: FanPart }[]>();
  for (const [id, route] of routes) {
    const { fan } = route;
    if (!fan) continue;
    const group = groups.get(fan.key);
    if (group) group.push({ id, route, fan });
    else groups.set(fan.key, [{ id, route, fan }]);
  }
  const shapes: FanShape[] = [];
  for (const [key, members] of groups) {
    const first = members[0];
    const root = first.fan.shared[0];
    const end = first.fan.shared[1] ?? root;
    const trunk: [Point, Point] = [root, end];
    // 枝の始まる点(横の線の上)。幹の先も含める
    const splits = [end, ...members.map(({ fan }) => fan.shared[fan.shared.length - 1] ?? end)];
    const vertical = Math.abs(root.x - end.x) < 0.5;
    const along = (p: Point) => (vertical ? p.x : p.y);
    const lo = splits.reduce((p, q) => (along(q) < along(p) ? q : p));
    const hi = splits.reduce((p, q) => (along(q) > along(p) ? q : p));
    const bus: [Point, Point] | undefined = along(hi) - along(lo) > 0.5 ? [lo, hi] : undefined;
    // 分かれ目の点: 幹・横の線・枝のうち、3 方向以上に線が出る所
    const dots: Point[] = [];
    const seen: Point[] = [];
    for (const p of splits) {
      if (seen.some((q) => sameAt(p, q))) continue;
      seen.push(p);
      const dirs = new Set<string>();
      const add = (to: Point) => {
        const len = Math.hypot(to.x - p.x, to.y - p.y);
        if (len < 0.5) return;
        dirs.add(
          `${Math.round(((to.x - p.x) / len) * 100)},${Math.round(((to.y - p.y) / len) * 100)}`,
        );
      };
      if (sameAt(p, end)) add(root);
      if (bus) {
        add(bus[0]);
        add(bus[1]);
      }
      for (const { fan } of members) {
        if (sameAt(fan.branch[0], p) && fan.branch.length > 1) add(fan.branch[1]);
      }
      if (dirs.size >= 3) dots.push(p);
    }
    const ends = first.route.ends;
    shapes.push({
      key,
      node: first.fan.node,
      lines: members.map(({ id }) => id),
      trunk,
      bus,
      dots,
      slot: ends ? ends[first.fan.hub] : undefined,
    });
  }
  return shapes;
}
