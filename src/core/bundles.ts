// リンクの束ね(LAG。SPEC 4.3・7.1・7.3)。線は物理的な IF ごとに書き、束ねることは両端の機器の bond の members で表す。
// 選んだリンクを束ねる・束ねるのをやめる操作と、束ねた線を囲む輪の位置を求める。

import { endpointNodeId } from "./bridges";
import { ifNameKey } from "./ifname";
import {
  bondOf,
  findLogicalIf,
  logicalTypeOf,
  memberOwner,
  nextBondNumber,
  bondPrefix,
} from "./logicalIfs";
import { deviceBoxes, estimateLabelSize, type LabeledLine, type Point } from "./linkGeometry";
import type { Device, Endpoint, Link, ModelCatalog, Topology } from "./types";

// ---------------------------------------------------------------------------
// 束ねる・束ねるのをやめる(SPEC 7.1)
// ---------------------------------------------------------------------------

/** 束ねる線の、片側の機器 */
interface BundleSide {
  device: Device;
  ifaces: string[];
  /** 選んだ線の IF が既に入っている bond */
  bonds: string[];
}

function selectedLinks(t: Topology, ids: readonly string[]): Link[] {
  return t.links.filter((l) => ids.includes(l.id));
}

/** 選んだリンクの両側。束ねられないときは理由 */
function bundleSides(t: Topology, ids: readonly string[]): [BundleSide, BundleSide] | string {
  const links = selectedLinks(t, ids);
  if (links.length < 2) return "同じ 2 台の間のリンクを 2 本以上選んでください";
  const ends: [Endpoint, Endpoint][] = [];
  for (const { a, b } of links) {
    if (!a || !b) return "端の分からないリンクは束ねられません";
    if (a.device === b.device) return "自分自身へのリンクは束ねられません";
    const [first] = ends;
    ends.push(first && first[0].device !== a.device ? [b, a] : [a, b]);
  }
  const sides: BundleSide[] = [];
  for (const i of [0, 1] as const) {
    const device = t.devices.get(ends[0][i].device);
    if (!device) return `デバイス「${ends[0][i].device}」は存在しません`;
    if (ends.some((pair) => pair[i].device !== device.id)) {
      return "同じ 2 台の間のリンクだけを選んでください";
    }
    const ifaces = ends.map((pair) => pair[i].iface);
    if (new Set(ifaces.map(ifNameKey)).size < ifaces.length) {
      return `${device.id} の同じ IF につながるリンクは束ねられません`;
    }
    const bonds = new Map<string, string>();
    for (const iface of ifaces) {
      if (
        endpointNodeId(t, { device: device.id, iface }) !== device.id ||
        logicalTypeOf(device, iface) !== undefined
      ) {
        return `${device.id}:${iface} は物理的な IF ではないので、束ねられません`;
      }
      const owner = memberOwner(device, iface);
      const bond = bondOf(device, iface);
      if (owner !== undefined && bond === undefined) {
        return `${device.id}:${iface} は ${owner} に入っているので、束ねられません`;
      }
      if (bond !== undefined) bonds.set(ifNameKey(bond), bond);
    }
    if (bonds.size > 1) {
      return `${device.id} では、別々の bond(${[...bonds.values()].join("・")})に入っています`;
    }
    sides.push({ device, ifaces, bonds: [...bonds.values()] });
  }
  const [a, b] = sides;
  if (sides.every((s) => s.ifaces.every((iface) => bondOf(s.device, iface) !== undefined))) {
    return "既に束ねてあります";
  }
  return [a, b];
}

/** 選んだリンクを束ねられない理由。束ねられるなら undefined */
export function bundleProblem(t: Topology, ids: readonly string[]): string | undefined {
  const sides = bundleSides(t, ids);
  return typeof sides === "string" ? sides : undefined;
}

/**
 * 選んだリンク(同じ 2 台の間)を束ねる。両端の機器に bond(802.3ad)を作り、選んだ線の IF を members に入れる。
 * 選んだ線の IF が既に入っている bond があれば、それに足す。両端に作るときは、なるべく同じ番号にする
 */
export function bundleLinks(t: Topology, ids: readonly string[], catalog: ModelCatalog): boolean {
  const sides = bundleSides(t, ids);
  if (typeof sides === "string") return false;
  const missing = sides.filter((s) => s.bonds.length === 0);
  const prefixes = missing.map((s) => bondPrefix(s.device, catalog));
  // 両端が同じ付け方(どちらも Po、どちらも bond)なら、両方で空いている番号にそろえる
  const number =
    missing.length === 2 && prefixes[0] === prefixes[1]
      ? nextBondNumber(
          missing.map((s) => s.device),
          prefixes[0],
          catalog,
        )
      : undefined;
  missing.forEach((side, i) => {
    const n = number ?? nextBondNumber([side.device], prefixes[i], catalog);
    const name = `${prefixes[i]}${n}`;
    side.device.interfaces.set(name, { type: "bond", bondMode: "802.3ad", extra: {} });
    side.bonds.push(name);
  });
  for (const { device, ifaces, bonds } of sides) {
    const bond = findLogicalIf(device, bonds[0]);
    if (!bond) continue;
    const members = bond.info.members ?? [];
    const has = new Set(members.map(ifNameKey));
    bond.info.members = [...members, ...ifaces.filter((iface) => !has.has(ifNameKey(iface)))];
  }
  return true;
}

/** 選んだリンクに、束ねてあるもの(どちらかの端が bond に入っているもの)があるか */
export function hasBundledLink(t: Topology, ids: readonly string[]): boolean {
  return selectedLinks(t, ids).some((link) =>
    [link.a, link.b].some((ep) => ep && bondOf(t.devices.get(ep.device), ep.iface) !== undefined),
  );
}

/**
 * 選んだリンクを束ねるのをやめる。両端の IF を bond の members から外す。空になった bond は、ほかに設定が無く、
 * ほかの IF からも使われていなければ消す(あれば members の無い bond として残す)
 */
export function unbundleLinks(t: Topology, ids: readonly string[]): void {
  for (const link of selectedLinks(t, ids)) {
    for (const ep of [link.a, link.b]) {
      const device = ep && t.devices.get(ep.device);
      const name = ep && bondOf(device, ep.iface);
      const bond = name === undefined ? undefined : findLogicalIf(device, name);
      if (!ep || !device || !bond) continue;
      const members = (bond.info.members ?? []).filter((m) => ifNameKey(m) !== ifNameKey(ep.iface));
      if (members.length > 0) {
        bond.info.members = members;
      } else if (isBareBond(device, bond.name)) {
        device.interfaces.delete(bond.name);
      } else {
        delete bond.info.members;
        // Po1 は members が無いと名前では見分けないので、bond のままにする
        bond.info.type = "bond";
      }
    }
  }
}

/** members とモードのほかに設定が無く、ほかの IF からも使われていない bond か */
function isBareBond(device: Device, name: string): boolean {
  const info = device.interfaces.get(name);
  if (!info) return false;
  const settings = Object.entries(info).filter(
    ([key, value]) =>
      value !== undefined && !["type", "members", "bondMode", "extra"].includes(key),
  );
  if (settings.length > 0 || Object.keys(info.extra).length > 0) return false;
  const key = ifNameKey(name);
  return ![...device.interfaces].some(
    ([other, i]) =>
      ifNameKey(other) !== key &&
      (i.members?.some((m) => ifNameKey(m) === key) ||
        (i.vlanRawDevice !== undefined && ifNameKey(i.vlanRawDevice) === key) ||
        ifNameKey(other).replace(/\.\d+$/, "") === key),
  );
}

// ---------------------------------------------------------------------------
// 束ねた線を囲む輪(SPEC 7.3)
// ---------------------------------------------------------------------------

/** 線の両端のノードと、その端の IF を束ねている bond */
export interface BundleEnds {
  a: string;
  b: string;
  aBond?: string;
  bBond?: string;
}

const inOrder = ({ a, b, aBond, bBond }: BundleEnds): BundleEnds =>
  a <= b ? { a, b, aBond, bBond } : { a: b, b: a, aBond: bBond, bBond: aBond };

/** 同じ束の線で同じになるキー(同じ 2 台の間で、両端の bond が同じ線)。束ねていなければ undefined */
export function bundleKey(ends: BundleEnds): string | undefined {
  const { a, b, aBond, bBond } = inOrder(ends);
  if (a === b || (aBond === undefined && bBond === undefined)) return undefined;
  const key = (bond: string | undefined) => (bond === undefined ? "" : ifNameKey(bond));
  return [a, b, key(aBond), key(bBond)].join("\u0000");
}

/** 束の名前。両端の bond の名前が違えば「Po1 / bond0」(機器の ID の順) */
export function bundleName(
  ends: BundleEnds,
  show: (name: string) => string = (name) => name,
): string {
  const { aBond, bBond } = inOrder(ends);
  const names = [aBond, bBond].filter((name): name is string => name !== undefined);
  if (names.length === 2 && ifNameKey(names[0]) === ifNameKey(names[1])) names.pop();
  return names.map(show).join(" / ");
}

/** 同じ束の線が隣り合うように並べ直す(束の最初の線の所に集める。ほかの順序は保つ) */
export function groupBundles<T>(items: readonly T[], keyOf: (item: T) => string | undefined): T[] {
  const groups = new Map<string, T[]>();
  const result: T[][] = [];
  for (const item of items) {
    const key = keyOf(item);
    const group = key === undefined ? undefined : groups.get(key);
    if (group) {
      group.push(item);
      continue;
    }
    const created = [item];
    if (key !== undefined) groups.set(key, created);
    result.push(created);
  }
  return result.flat();
}

/** 束ねた線(points は描いている線の点) */
export interface BundleLine {
  id: string;
  bundle: string;
  name: string;
  points: readonly Point[];
}

/** よけたい範囲(ラベル・機器)。中心と大きさ */
export interface BundleObstacle {
  center: Point;
  width: number;
  height: number;
}

export interface BundleRing {
  bundle: string;
  links: string[];
  name: string;
  /** 輪(楕円)の中心。rx は線を横切る向き、ry は線に沿った向きの半径 */
  center: Point;
  rx: number;
  ry: number;
  /** rx の向き(度) */
  angle: number;
  /** 名前のラベルの中心 */
  label: Point;
}

/** 輪を線の外へ広げる幅と、線に沿った向きの半径 */
const RING_MARGIN = 7;
const RING_DEPTH = 5;
const RING_LABEL_GAP = 3;
/** 名前のラベルを、輪からさらに離して置いてよい距離と、その間隔 */
const RING_LABEL_REACH = 72;
const RING_LABEL_STEP = 6;
/** 線の真ん中や輪から 1px 離すことを、重なり何 px² と同じとみなすか */
const RING_AWAY_COST = 0.5;
/** 輪を置く場所を探す間隔と、機器の中心・線の角から離す距離 */
const RING_STEP = 6;
const RING_END = 36;
const RING_CORNER = 8;
/** 束の線どうしの距離の上限(1 本あたり)。これより離れた区間は、同じ所を並んで通る線とみなさない */
const RING_REACH = 30;

interface Placement {
  center: Point;
  rx: number;
  /** rx の向き(長さ 1) */
  normal: Point;
  /** 線の真ん中からの、線に沿った距離 */
  away: number;
}

/** 点 p を通る、向き normal の直線が、折れ線と交わるところ(p からの距離。向き dir に平行な区間だけ) */
function crossing(
  points: readonly Point[],
  p: Point,
  dir: Point,
  normal: Point,
): number | undefined {
  let best: number | undefined;
  for (let i = 1; i < points.length; i++) {
    const [q, r] = [points[i - 1], points[i]];
    const len = Math.hypot(r.x - q.x, r.y - q.y);
    if (len === 0) continue;
    const along = ((r.x - q.x) * dir.x + (r.y - q.y) * dir.y) / len;
    if (Math.abs(along) < 0.95) continue;
    // 区間の上で、p と dir の向きに同じ位置の点
    const s = ((p.x - q.x) * dir.x + (p.y - q.y) * dir.y) / along;
    if (s < 0 || s > len) continue;
    const at = { x: q.x + ((r.x - q.x) * s) / len, y: q.y + ((r.y - q.y) * s) / len };
    const d = (at.x - p.x) * normal.x + (at.y - p.y) * normal.y;
    if (best === undefined || Math.abs(d) < Math.abs(best)) best = d;
  }
  return best;
}

/** 輪を置ける場所(線の真ん中からの距離の近い順) */
function placements(lines: readonly BundleLine[]): Placement[] {
  const reference = lines[Math.floor((lines.length - 1) / 2)].points;
  const total = reference
    .slice(1)
    .reduce((sum, p, i) => sum + Math.hypot(p.x - reference[i].x, p.y - reference[i].y), 0);
  const found: Placement[] = [];
  let passed = 0;
  for (let i = 1; i < reference.length; i++) {
    const [q, r] = [reference[i - 1], reference[i]];
    const len = Math.hypot(r.x - q.x, r.y - q.y);
    if (len === 0) continue;
    const dir = { x: (r.x - q.x) / len, y: (r.y - q.y) / len };
    const normal = { x: -dir.y, y: dir.x };
    const from = i === 1 ? RING_END : RING_CORNER;
    const to = len - (i === reference.length - 1 ? RING_END : RING_CORNER);
    // 区間の真ん中から両側へ(区間の真ん中も必ず試す)
    const steps = Math.floor(Math.max(0, to - from) / 2 / RING_STEP);
    for (let k = -steps; k <= steps && to >= from; k++) {
      const s = (from + to) / 2 + k * RING_STEP;
      const p = { x: q.x + dir.x * s, y: q.y + dir.y * s };
      const offsets = lines.map((line) =>
        line.points === reference ? 0 : crossing(line.points, p, dir, normal),
      );
      const reach = RING_REACH * lines.length;
      if (offsets.some((d) => d === undefined || Math.abs(d) > reach)) continue;
      const values = offsets.filter((d): d is number => d !== undefined);
      const [low, high] = [Math.min(...values), Math.max(...values)];
      const mid = (low + high) / 2;
      found.push({
        center: { x: p.x + normal.x * mid, y: p.y + normal.y * mid },
        rx: (high - low) / 2 + RING_MARGIN,
        normal,
        away: Math.abs(passed + s - total / 2),
      });
    }
    passed += len;
  }
  return found.sort((p, q) => p.away - q.away);
}

/** 2 つの範囲が重なる面積 */
function overlapArea(a: BundleObstacle, b: BundleObstacle): number {
  const w = (a.width + b.width) / 2 - Math.abs(a.center.x - b.center.x);
  const h = (a.height + b.height) / 2 - Math.abs(a.center.y - b.center.y);
  if (w <= 0 || h <= 0) return 0;
  return Math.min(w, a.width, b.width) * Math.min(h, a.height, b.height);
}

/** 線の両端の機器と、置いた IF 名ラベル(at)の範囲 */
export function lineObstacles(line: LabeledLine, at: { a: Point; b: Point }): BundleObstacle[] {
  return (["a", "b"] as const).flatMap((end) => {
    const { center, text, nameWidth, details } = line[end];
    const label = text.length > 0 ? [{ center: at[end], ...estimateLabelSize(text) }] : [];
    return [...deviceBoxes(center, nameWidth, details), ...label];
  });
}

/** 名前のラベルの大きさ */
export function bundleLabelSize(name: string): { width: number; height: number } {
  return estimateLabelSize(name);
}

/**
 * 束ねた線(2 本以上)を囲む輪の位置。線の真ん中に近く、obstacles(機器・名前・IF 名ラベルなど)と重ならない
 * ところに置く(無ければ、重なりの少ないところ)。並んで通る区間が無い束には、輪を出さない
 */
export function bundleRings(
  lines: readonly BundleLine[],
  obstacles: readonly BundleObstacle[],
): BundleRing[] {
  const bundles = new Map<string, BundleLine[]>();
  for (const line of lines) {
    const bundle = bundles.get(line.bundle);
    if (bundle) bundle.push(line);
    else bundles.set(line.bundle, [line]);
  }
  const taken = [...obstacles];
  const rings: BundleRing[] = [];
  for (const [bundle, members] of bundles) {
    if (members.length < 2) continue;
    const { name } = members[0];
    const size = bundleLabelSize(name);
    let best:
      { placement: Placement; label: Point; boxes: BundleObstacle[]; cost: number } | undefined;
    for (const placement of placements(members)) {
      const { center, rx, normal, away } = placement;
      if (best && away * RING_AWAY_COST >= best.cost) break;
      const ring: BundleObstacle = {
        center,
        width: 2 * Math.hypot(rx * normal.x, RING_DEPTH * normal.y),
        height: 2 * Math.hypot(rx * normal.y, RING_DEPTH * normal.x),
      };
      const area = (box: BundleObstacle) =>
        taken.reduce((sum, other) => sum + overlapArea(box, other), 0);
      const ringCost = area(ring) + away * RING_AWAY_COST;
      const reach =
        rx +
        RING_LABEL_GAP +
        (Math.abs(normal.x) * size.width) / 2 +
        (Math.abs(normal.y) * size.height) / 2;
      // ラベルは、縦の線なら右、横の線なら上を先に試し、重なるなら線から離していく
      const first =
        Math.abs(normal.x) > Math.abs(normal.y) ? Math.sign(normal.x) : -Math.sign(normal.y);
      for (let extra = 0; extra <= RING_LABEL_REACH; extra += RING_LABEL_STEP) {
        for (const side of [first, -first]) {
          const at = {
            x: center.x + normal.x * (reach + extra) * side,
            y: center.y + normal.y * (reach + extra) * side,
          };
          const box = { center: at, ...size };
          const cost = ringCost + area(box) + extra * RING_AWAY_COST;
          if (!best || cost < best.cost) best = { placement, label: at, boxes: [ring, box], cost };
        }
      }
    }
    if (!best) continue;
    taken.push(...best.boxes);
    rings.push({
      bundle,
      links: members.map((line) => line.id),
      name,
      center: best.placement.center,
      rx: best.placement.rx,
      ry: RING_DEPTH,
      angle: (Math.atan2(best.placement.normal.y, best.placement.normal.x) * 180) / Math.PI,
      label: best.label,
    });
  }
  return rings;
}
