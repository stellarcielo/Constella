// 線の飛び先表示(SPEC 4.3 の layout._jumps・7.3)。遠い機器への線の真ん中を描かず、両端だけを短く描いて、
// 端に相手の名前の札を出す。キーは曲げた線の点と同じ(bendKeys.ts)で、同じ 2 台の間の線はまとめて飛び先表示になる。
// 線の道筋(まっすぐ・曲げた線・直角の線)は今までどおり決め、そのうち両端の部分だけを描く。
// 端の長さは、IF 名ラベルの少し先まで(ラベルが無ければ、アイコンとデバイス名の少し先まで)。
// 札はドラッグで動かせる(SPEC 7.3)。動かした端は、アイコンから札へまっすぐ向かう線にする。札の位置は、
// アイコンの中心から見た位置で覚える(機器を動かしても、同じ向きと距離のまま付いていく)。

import { bendKey, parseBendKey } from "./bendKeys";
import { linkBendKey, movableBendKeys } from "./bends";
import { parseBridgeKey } from "./bridges";
import {
  estimateLabelSize,
  type LabelEnd,
  nodeClearance,
  type Point,
  type Slot,
} from "./linkGeometry";
import type { JumpTags, Link, Position, Topology } from "./types";

/** リンクの飛び先表示のキー(曲げる点と同じ)。端が不正なリンクと、自分自身へのリンクは undefined */
export const linkJumpKey = linkBendKey;

/** 飛び先表示にするリンクか */
export function isJumpLink(t: Topology, link: Link): boolean {
  if (t.jumps.size === 0) return false;
  const key = linkJumpKey(t, link);
  return key !== undefined && t.jumps.has(key);
}

/** リンク(ID)の、飛び先表示のキー(同じ 2 台の間の線は 1 つ) */
export function jumpKeysOf(t: Topology, links: readonly string[]): string[] {
  const ids = new Set(links);
  const keys = new Set<string>();
  for (const link of t.links) {
    if (!ids.has(link.id)) continue;
    const key = linkJumpKey(t, link);
    if (key !== undefined) keys.add(key);
  }
  return [...keys];
}

/** 飛び先表示にする(on)・やめて線でつなぐ。もう飛び先表示の線は、動かした札の位置をそのまま残す */
export function setJumps(t: Topology, keys: Iterable<string>, on: boolean): void {
  for (const key of keys) {
    if (!on) t.jumps.delete(key);
    else if (!t.jumps.has(key)) t.jumps.set(key, {});
  }
}

/** 札を動かす(位置は、node のアイコンの中心から見た札の中心。整数に丸める)。飛び先表示でない線は何もしない */
export function moveJumpTag(t: Topology, key: string, node: string, offset: Position): void {
  const tags = t.jumps.get(key);
  if (!tags || !parseBendKey(key)?.includes(node)) return;
  tags[node] = { x: Math.round(offset.x), y: Math.round(offset.y) };
}

/** 動かした札があるか(keys を省けば、どれかの線に) */
export function hasMovedJumpTags(t: Topology, keys?: Iterable<string>): boolean {
  const moved = (tags: JumpTags | undefined) => !!tags && Object.keys(tags).length > 0;
  if (keys === undefined) return [...t.jumps.values()].some(moved);
  return [...keys].some((key) => moved(t.jumps.get(key)));
}

/**
 * 札を自動の位置に戻す。ends を省けばすべて。ends の node を省けば、その線の両端
 */
export function resetJumpTags(t: Topology, ends?: Iterable<{ key: string; node?: string }>): void {
  if (ends === undefined) {
    for (const [key, tags] of t.jumps) if (Object.keys(tags).length > 0) t.jumps.set(key, {});
    return;
  }
  for (const { key, node } of ends) {
    const tags = t.jumps.get(key);
    if (!tags) continue;
    if (node === undefined) t.jumps.set(key, {});
    else if (node in tags) {
      t.jumps.set(key, Object.fromEntries(Object.entries(tags).filter(([n]) => n !== node)));
    }
  }
}

/**
 * 編集で線が無くなった 2 台の飛び先表示をやめる。before は編集の前の movableBendKeys。
 * 前から対応する線の無かったキーは残す(YAML で書いたものかもしれないので、検証で知らせる)
 */
export function dropRemovedJumps(t: Topology, before: ReadonlySet<string>): void {
  if (t.jumps.size === 0) return;
  const now = movableBendKeys(t);
  for (const key of [...t.jumps.keys()]) {
    if (before.has(key) && !now.has(key)) t.jumps.delete(key);
  }
}

/** 消したデバイス(と、そのブリッジ)に付く線の飛び先表示をやめる */
export function removeJumpsOf(t: Topology, devices: ReadonlySet<string>): void {
  for (const key of [...t.jumps.keys()]) {
    const nodes = parseBendKey(key);
    if (nodes?.some((node) => devices.has(parseBridgeKey(node)?.host ?? node))) {
      t.jumps.delete(key);
    }
  }
}

/**
 * 札の行。1 行目は相手の名前、2 行目からはリンクのラベル(同じものは 1 つ)。
 * まとめた線(merged が 2 以上)は、名前に本数を添え、リンクのラベルは出さない(SPEC 7.3)
 */
export function jumpTagLines(
  partner: string,
  labels: readonly (string | undefined)[],
  merged = 1,
): string[] {
  if (merged > 1) return [`${partner} ×${merged}`];
  const rest = [...new Set(labels.filter((label): label is string => !!label))];
  return [partner, ...rest];
}

interface Size {
  width: number;
  height: number;
}

/** 札の字の大きさ(1 行目は相手の名前、2 行目からはリンクのラベル。Canvas.css の .jump-tag と合わせる) */
export const JUMP_TAG_FONT = 11;
export const JUMP_TAG_DETAIL_FONT = 10;
/** 札の 1 行の高さと、文字のまわりの余白(枠の線を含む) */
export const JUMP_TAG_LINE = 14;
const TAG_PADDING_X = 9;
const TAG_PADDING_Y = 3;

/** 札の文字の幅の見積もり(全角は字の大きさ、半角はその 0.6 倍) */
function textWidth(text: string, size: number): number {
  let width = 0;
  for (const ch of text) width += (ch.codePointAt(0) ?? 0) >= 0x2e80 ? size : size * 0.6;
  return width;
}

/** 札の大きさの見積もり(行は jumpTagLines) */
export function jumpTagSize(lines: readonly string[]): Size {
  const widths = lines.map((line, i) =>
    textWidth(line, i === 0 ? JUMP_TAG_FONT : JUMP_TAG_DETAIL_FONT),
  );
  return {
    width: Math.max(0, ...widths) + 2 * TAG_PADDING_X,
    height: lines.length * JUMP_TAG_LINE + 2 * TAG_PADDING_Y,
  };
}

/** 端の、アイコンとデバイス名から先に描く長さの最小(IF 名ラベルが無いとき) */
const MIN_STUB = 18;
/** IF 名ラベルと札の間 */
const TAG_GAP = 6;
/** 両端の札の間に、最低あける長さ(機器どうしが近いとき) */
const MIDDLE_GAP = 8;

/**
 * start から向き dir に進んだとき、center を中心にした大きさ size の箱に入るまでの長さ。
 * 箱に当たらなければ undefined(すでに中にいれば 0)
 */
function boxEntry(start: Point, dir: Point, center: Point, size: Size): number | undefined {
  let near = 0;
  let far = Infinity;
  for (const [p, d, c, half] of [
    [start.x, dir.x, center.x, size.width / 2],
    [start.y, dir.y, center.y, size.height / 2],
  ]) {
    if (d === 0) {
      if (Math.abs(p - c) > half) return undefined;
      continue;
    }
    const t1 = (c - half - p) / d;
    const t2 = (c + half - p) / d;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
  }
  return near <= far ? near : undefined;
}

/** 向き dir に見た、大きさ size の箱の半分の長さ */
function halfAlong({ width, height }: Size, dir: Point): number {
  return (Math.abs(dir.x) * width + Math.abs(dir.y) * height) / 2;
}

function polylineLength(points: readonly Point[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return length;
}

/** 折れ線の、始まりから長さ s の点と、そこでの向き(長さ 0 の区間は飛ばす。先は最後の区間を延ばす) */
function pointAlong(points: readonly Point[], s: number): { point: Point; dir: Point } {
  let rest = s;
  let last: { from: Point; dir: Point } | undefined;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len === 0) continue;
    const dir = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
    if (rest <= len) return { point: { x: p.x + dir.x * rest, y: p.y + dir.y * rest }, dir };
    rest -= len;
    last = { from: q, dir };
  }
  if (!last) return { point: points[0], dir: { x: 0, y: 0 } };
  const { from, dir } = last;
  return { point: { x: from.x + dir.x * rest, y: from.y + dir.y * rest }, dir };
}

/** 折れ線の、始まりから長さ s までの部分 */
function polylinePrefix(points: readonly Point[], s: number): Point[] {
  const result = [points[0]];
  let rest = s;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (rest <= len) {
      const t = len === 0 ? 0 : rest / len;
      result.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      return result;
    }
    result.push(q);
    rest -= len;
  }
  return result;
}

/**
 * 飛び先表示の線の端の、描く長さの下限(端から折れ線に沿って)。アイコンとデバイス名の少し先、
 * IF 名ラベルがあればその少し先まで。points はその端から順の線の点、end はその端(placeEndLabels に渡したもの)、
 * label は置いた IF 名ラベルの中心。
 * ラベルは端の区間(最初の区間)に沿って置くので、ラベルの位置はその向きに沿った距離で測る
 * (線全体から近い所を探すと、札を動かした線の、道筋へ折り返す部分で測ってしまうことがある)
 */
export function jumpReach(points: readonly Point[], end: LabelEnd, label?: Point): number {
  const start = points[0];
  const { dir } = pointAlong(points, 0);
  const origin = { x: start.x - end.center.x, y: start.y - end.center.y };
  let reach = nodeClearance(origin, dir, end.nameWidth, end.details) + MIN_STUB;
  const text = typeof end.text === "string" ? [end.text] : end.text;
  if (label && text.some((line) => line !== "")) {
    const s = Math.max(0, (label.x - start.x) * dir.x + (label.y - start.y) * dir.y);
    reach = Math.max(reach, s + halfAlong(estimateLabelSize(end.text), dir) + TAG_GAP);
  }
  return reach;
}

/** 手で動かした札の中心(ノードの中心 + 覚えた位置)。a・b は線の両端のノードと、その中心 */
export function jumpTagCenters(
  tags: JumpTags | undefined,
  a: { node: string; center: Point },
  b: { node: string; center: Point },
): { a?: Point; b?: Point } {
  const at = ({ node, center }: { node: string; center: Point }) => {
    const offset = tags?.[node];
    return offset && { x: center.x + offset.x, y: center.y + offset.y };
  };
  return { a: at(a), b: at(b) };
}

/**
 * 札を動かした端の、ラベルを置くための線の長さの最小。札を近づけても、IF 名ラベルをアイコンの方へ押し込まず、
 * 札の距離でラベルの並びが変わらないようにする(札は、ラベルの先まで押し出す)
 */
const LABEL_ROOM = 1000;

/**
 * 飛び先表示の線の点(a から b の順)。札を動かした端(tagAt は札の中心)は、アイコンの中心から札の向きへまっすぐ
 * 伸ばした線にする(長さは札の所か LABEL_ROOM の長いほう。同じ 2 台の間の線は、向きに垂直に offset だけずらす)。
 * 動かしていない端は、道筋(route)どおり。IF 名ラベルを置くのにも使う(動かした端のラベルは、札へ向かう線に沿って置く)
 */
export function jumpPoints(
  route: readonly Point[],
  centers: { a: Point; b: Point },
  tagAt: { a?: Point; b?: Point },
  offset = 0,
): Point[] {
  if (!tagAt.a && !tagAt.b) return [...route];
  const straight = (center: Point, tag: Point): Point[] => {
    const len = Math.hypot(tag.x - center.x, tag.y - center.y);
    if (len === 0) return [center, tag];
    const ux = (tag.x - center.x) / len;
    const uy = (tag.y - center.y) / len;
    const start = { x: center.x - uy * offset, y: center.y + ux * offset };
    const reach = Math.max(len, LABEL_ROOM);
    return [start, { x: start.x + ux * reach, y: start.y + uy * reach }];
  };
  const head = tagAt.a ? straight(centers.a, tagAt.a) : [];
  const tail = tagAt.b ? straight(centers.b, tagAt.b).reverse() : [];
  // 片方だけ動かした線は、動かしていない端の道筋を残す(真ん中は描かないので、つなぎ方は問わない)
  return [...head, ...(tagAt.a && tagAt.b ? [] : route), ...tail];
}

/**
 * 札を動かした線の、IF 名ラベルを並べる段(placeEndLabels に渡す ends)。動かした端は、同じ 2 台の間の何本目か
 * (slot。jumpPoints で平行にずらした分)、動かしていない端は道筋の段(直角の線の、辺の何本目か)のまま。
 * 道筋の段が無ければ undefined
 */
export function jumpLabelSlots(
  ends: { a: Slot; b: Slot } | undefined,
  tagAt: { a?: Point; b?: Point },
  slot: Slot,
): { a: Slot; b: Slot } | undefined {
  return ends && { a: tagAt.a ? slot : ends.a, b: tagAt.b ? slot : ends.b };
}

/** 飛び先表示の線(jumpLayout に渡す) */
export interface JumpLine {
  id: string;
  /** 両端のノード(points の始まりが a) */
  a: string;
  b: string;
  /** 線の点(a から b の順。札を動かした端があれば jumpPoints) */
  points: readonly Point[];
  /** 端ごとの、描く長さの下限(jumpReach) */
  reach: { a: number; b: number };
  /** 手で動かした札の中心(jumpTagCenters。同じ 2 台の間の線は同じ) */
  tags?: { a?: Point; b?: Point };
}

/** 札。端ごとに 1 つ(同じ 2 台の間の線は 1 つにまとめる) */
export interface JumpTag {
  /** 札の付くノード。札には相手(partner)の名前を出す */
  node: string;
  partner: string;
  /** 札の中心 */
  at: Point;
  /** 線の向き(ノードから離れる向き) */
  dir: Point;
  /** この札にまとめた線 */
  lines: string[];
  /** 手で動かした札か */
  moved: boolean;
}

export interface JumpLayout {
  /** 線ごとの、描く両端の部分(a は a の端から、b は b の端から順) */
  stubs: Map<string, { a: Point[]; b: Point[] }>;
  tags: JumpTag[];
}

/**
 * 飛び先表示の線の、描く両端の部分と札の位置。同じ 2 台の間の線は、端の長さをいちばん長いものにそろえて、
 * 札を 1 つにする(線の端の真ん中から、線の向きに札の半分だけ先に置く)。
 * 機器どうしが近いときは、両端の札が重ならないよう、端を線の半分までにする。
 * 札を動かした端は、札の中心へまっすぐ伸ばす。ただし自動の長さ(reach)より短くはしない(札を外へ押し出す)。
 * tagSize は札の付くノードと相手から、札の大きさ(jumpTagSize)を返す
 */
export function jumpLayout(
  lines: readonly JumpLine[],
  tagSize: (node: string, partner: string) => Size,
): JumpLayout {
  const groups = new Map<string, JumpLine[]>();
  for (const line of lines) {
    const key = bendKey(line.a, line.b);
    if (key === undefined || line.points.length < 2) continue;
    const group = groups.get(key);
    if (group) group.push(line);
    else groups.set(key, [line]);
  }
  const stubs = new Map<string, { a: Point[]; b: Point[] }>();
  const tags: JumpTag[] = [];
  for (const group of groups.values()) {
    const { a, b } = group[0];
    for (const [node, partner] of [
      [a, b],
      [b, a],
    ]) {
      const size = tagSize(node, partner);
      const reach = Math.max(
        ...group.map((line) => (line.a === node ? line.reach.a : line.reach.b)),
      );
      const moved = group
        .map((line) => line.tags?.[line.a === node ? "a" : "b"])
        .find((at) => at !== undefined);
      const ends = group.map((line) => {
        const points = line.a === node ? line.points : [...line.points].reverse();
        const part = stubs.get(line.id) ?? { a: [], b: [] };
        stubs.set(line.id, part);
        if (moved) {
          // 札の手前(線の向きに札の半分)まで。自動の長さより短くはしない
          const start = points[0];
          const { dir } = pointAlong(points, 0);
          const toTag = (moved.x - start.x) * dir.x + (moved.y - start.y) * dir.y;
          const s = Math.max(reach, toTag - halfAlong(size, dir), 0);
          const end = { x: start.x + dir.x * s, y: start.y + dir.y * s };
          part[line.a === node ? "a" : "b"] = [start, end];
          return { point: end, dir, part: part[line.a === node ? "a" : "b"] };
        }
        // 札は線の端から先に、線の向きの大きさの分だけ伸びる
        const along = 2 * halfAlong(size, pointAlong(points, reach).dir);
        const cap = polylineLength(points) / 2 - MIDDLE_GAP / 2 - along;
        const s = Math.max(0, Math.min(reach, cap));
        part[line.a === node ? "a" : "b"] = polylinePrefix(points, s);
        return { ...pointAlong(points, s), part: part[line.a === node ? "a" : "b"] };
      });
      const base = {
        x: ends.reduce((sum, e) => sum + e.point.x, 0) / ends.length,
        y: ends.reduce((sum, e) => sum + e.point.y, 0) / ends.length,
      };
      const sum = ends.reduce((acc, e) => ({ x: acc.x + e.dir.x, y: acc.y + e.dir.y }), {
        x: 0,
        y: 0,
      });
      const len = Math.hypot(sum.x, sum.y);
      const dir = len === 0 ? ends[0].dir : { x: sum.x / len, y: sum.y / len };
      const half = halfAlong(size, dir);
      const at = { x: base.x + dir.x * half, y: base.y + dir.y * half };
      // 斜めの線は、札の縁まで伸ばす(札の大きさを線の向きで見積もった分、手前で途切れないように)
      for (const { point, dir: d, part } of ends) {
        const entry = boxEntry(point, d, at, size);
        if (entry !== undefined && entry > 0) {
          part[part.length - 1] = { x: point.x + d.x * entry, y: point.y + d.y * entry };
        }
      }
      tags.push({
        node,
        partner,
        at,
        dir,
        lines: group.map((line) => line.id),
        moved: moved !== undefined,
      });
    }
  }
  return { stubs, tags };
}
