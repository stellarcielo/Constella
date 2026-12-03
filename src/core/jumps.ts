// 線の飛び先表示(SPEC 4.3 の layout._jumps・7.3)。遠い機器への線の真ん中を描かず、両端だけを短く描いて、
// 端に相手の名前の札を出す。キーは曲げた線の点と同じ(bendKeys.ts)で、同じ 2 台の間の線はまとめて飛び先表示になる。
// 線の道筋(まっすぐ・曲げた線・直角の線)は今までどおり決め、そのうち両端の部分だけを描く。
// 端の長さは、IF 名ラベルの少し先まで(ラベルが無ければ、アイコンとデバイス名の少し先まで)。

import { bendKey, parseBendKey } from "./bendKeys";
import { linkBendKey, movableBendKeys } from "./bends";
import { parseBridgeKey } from "./bridges";
import { estimateLabelSize, type LabelEnd, nodeClearance, type Point } from "./linkGeometry";
import type { Link, Topology } from "./types";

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

/** 飛び先表示にする(on)・やめて線でつなぐ */
export function setJumps(t: Topology, keys: Iterable<string>, on: boolean): void {
  for (const key of keys) {
    if (on) t.jumps.add(key);
    else t.jumps.delete(key);
  }
}

/**
 * 編集で線が無くなった 2 台の飛び先表示をやめる。before は編集の前の movableBendKeys。
 * 前から対応する線の無かったキーは残す(YAML で書いたものかもしれないので、検証で知らせる)
 */
export function dropRemovedJumps(t: Topology, before: ReadonlySet<string>): void {
  if (t.jumps.size === 0) return;
  const now = movableBendKeys(t);
  for (const key of [...t.jumps]) {
    if (before.has(key) && !now.has(key)) t.jumps.delete(key);
  }
}

/** 消したデバイス(と、そのブリッジ)に付く線の飛び先表示をやめる */
export function removeJumpsOf(t: Topology, devices: ReadonlySet<string>): void {
  for (const key of [...t.jumps]) {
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

/** 点 p にいちばん近い、折れ線の上の点の、始まりからの長さ */
function distanceAlong(points: readonly Point[], p: Point): number {
  let best = { distance: Infinity, along: 0 };
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const distance = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
    if (distance < best.distance) best = { distance, along: walked + Math.sqrt(len2) * t };
    walked += Math.sqrt(len2);
  }
  return best.along;
}

/**
 * 飛び先表示の線の端の、描く長さの下限(端から折れ線に沿って)。アイコンとデバイス名の少し先、
 * IF 名ラベルがあればその少し先まで。points はその端から順の線の点、end はその端(placeEndLabels に渡したもの)、
 * label は置いた IF 名ラベルの中心
 */
export function jumpReach(points: readonly Point[], end: LabelEnd, label?: Point): number {
  const start = points[0];
  const { dir } = pointAlong(points, 0);
  const origin = { x: start.x - end.center.x, y: start.y - end.center.y };
  let reach = nodeClearance(origin, dir, end.nameWidth, end.details) + MIN_STUB;
  const text = typeof end.text === "string" ? [end.text] : end.text;
  if (label && text.some((line) => line !== "")) {
    const s = distanceAlong(points, label);
    const size = estimateLabelSize(end.text);
    reach = Math.max(reach, s + halfAlong(size, pointAlong(points, s).dir) + TAG_GAP);
  }
  return reach;
}

/** 飛び先表示の線(jumpLayout に渡す) */
export interface JumpLine {
  id: string;
  /** 両端のノード(points の始まりが a) */
  a: string;
  b: string;
  /** 道筋どおりの線の点(a から b の順) */
  points: readonly Point[];
  /** 端ごとの、描く長さの下限(jumpReach) */
  reach: { a: number; b: number };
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
      const ends = group.map((line) => {
        const points = line.a === node ? line.points : [...line.points].reverse();
        // 札は線の端から先に、線の向きの大きさの分だけ伸びる
        const along = 2 * halfAlong(size, pointAlong(points, reach).dir);
        const cap = polylineLength(points) / 2 - MIDDLE_GAP / 2 - along;
        const s = Math.max(0, Math.min(reach, cap));
        const stub = polylinePrefix(points, s);
        const part = stubs.get(line.id) ?? { a: [], b: [] };
        part[line.a === node ? "a" : "b"] = stub;
        stubs.set(line.id, part);
        return pointAlong(points, s);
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
      tags.push({
        node,
        partner,
        at: { x: base.x + dir.x * half, y: base.y + dir.y * half },
        dir,
        lines: group.map((line) => line.id),
      });
    }
  }
  return { stubs, tags };
}
