// 2 つの版の図の差分(Git の差分表示。SPEC 7.8)。前の版(HEAD のときのファイル)と今の図を比べ、
// 増えた・消えた・変わった機器とリンクを返す。画面に頼らない形にして、CLI・MCP でも使えるようにする。
//
// - 比べるのは YAML に書いた値(モデルの定義で決まる値は比べない)。読めない値(extra に残った元の値)も
//   同じ項目として比べる。
// - 機器は ID、IF は IF 名(ifNameKey)、リンクは順番を問わない両端の組で対応させる。残ったリンクは、
//   前と今に 1 本ずつだけある同じリンクID どうしで対応させる。
// - グループ・SDN・テキスト・meta・位置などは、変わったかどうかだけを調べる(otherSections)。
// - 結果はそのまま JSON にできる形(Map やメモリ上の uid は入れない)。

import { isBridgeEndpoint, parseBridgeKey } from "./bridges";
import { parseBendKey } from "./bendKeys";
import { bendKeyNorm } from "./bends";
import { ifNameKey } from "./ifname";
import { labelKeyNorm } from "./labelLayout";
import { parseTopology } from "./parse";
import { allowsManyLinks, portTypeOf } from "./ports";
import { endpointToString } from "./topology";
import type {
  Device,
  Endpoint,
  Extra,
  InterfaceInfo,
  Issue,
  Link,
  ModelCatalog,
  Position,
  Topology,
} from "./types";
import { parseVlanList } from "./vlans";

export type DiffKind = "added" | "removed" | "changed";

/** 変わった項目の観点: 中身(つながり・設定)・説明(名前の表示)・見た目・そのほか(読めない値・知らない項目) */
export type DiffAspect = "logical" | "annotation" | "style" | "other";

/** 差分に入れる値(JSON にできる値) */
export type DiffValue =
  string | number | boolean | null | DiffValue[] | { [key: string]: DiffValue };

/** 変わった項目。field は YAML の名前。書いていなかった側は undefined */
export interface FieldChange {
  field: string;
  aspect: DiffAspect;
  before?: DiffValue;
  after?: DiffValue;
}

export interface InterfaceDiff {
  kind: DiffKind;
  /** IF 名(今の版にあれば今の書き方、無ければ前の版の書き方) */
  name: string;
  /** 変わった項目(kind が changed のときだけ) */
  fields: FieldChange[];
}

export interface DeviceDiff {
  kind: DiffKind;
  id: string;
  /** 変わった項目(kind が changed のときだけ) */
  fields: FieldChange[];
  /** IF の増えた・消えた・変わった(kind が changed のときだけ) */
  interfaces: InterfaceDiff[];
}

export type LinkMatch = "endpoints" | "link-id" | "one-end";

export interface LinkDiff {
  kind: DiffKind;
  /** 前の版の links の番号(消えた・変わったとき) */
  before?: number;
  /** 今の版の links の番号(増えた・変わったとき) */
  after?: number;
  /**
   * 対応させた決め手(変わったとき)。endpoints = 両端の組、link-id = 同じリンクID、
   * one-end = 片方の端だけが同じ(ケーブルの片側の挿し替え)
   */
  matchedBy?: LinkMatch;
  /**
   * 変わった項目(kind が changed のときだけ)。リンクID で対応させて両端が変わったときは ends、
   * 片方の端だけが変わったときは end(変わった側の端の、前と今)
   */
  fields: FieldChange[];
}

/** 機器・リンクのほかに、変わったかどうかだけを調べる節 */
export const OTHER_SECTIONS = ["groups", "sdn", "notes", "meta", "layout", "extra"] as const;
export type OtherSection = (typeof OTHER_SECTIONS)[number];

export interface TopologyDiff {
  devices: DeviceDiff[];
  links: LinkDiff[];
  /** 変わった、機器・リンクのほかの節(OTHER_SECTIONS の順) */
  otherSections: OtherSection[];
}

export interface DiffCounts {
  added: number;
  removed: number;
  changed: number;
}

// ---------------------------------------------------------------------------
// 項目の表(types.ts に項目が増えたら、ここに足すまで型エラーになる)
// ---------------------------------------------------------------------------

/** 値をならして比べる方法(省けば、書いた値をそのまま比べる) */
type Compare = "unordered" | "ifNames" | "ifName" | "vlans" | "caseless";

interface FieldSpec {
  /** YAML の名前 */
  yaml: string;
  aspect: DiffAspect;
  compare?: Compare;
}

const DEVICE_FIELDS = {
  model: { yaml: "model", aspect: "logical" },
  role: { yaml: "role", aspect: "logical" },
  label: { yaml: "label", aspect: "annotation" },
  host: { yaml: "host", aspect: "logical" },
  guest: { yaml: "guest", aspect: "logical" },
  vmid: { yaml: "vmid", aspect: "logical" },
} as const satisfies Record<
  Exclude<keyof Device, "id" | "uid" | "interfaces" | "extra">,
  FieldSpec
>;

const INTERFACE_FIELDS = {
  description: { yaml: "description", aspect: "annotation" },
  ip: { yaml: "ip", aspect: "logical", compare: "unordered" },
  mode: { yaml: "mode", aspect: "logical" },
  vlan: { yaml: "vlan", aspect: "logical" },
  vlans: { yaml: "vlans", aspect: "logical", compare: "vlans" },
  transceiver: { yaml: "transceiver", aspect: "logical", compare: "caseless" },
  type: { yaml: "type", aspect: "logical" },
  members: { yaml: "members", aspect: "logical", compare: "ifNames" },
  bondMode: { yaml: "bond-mode", aspect: "logical" },
  vlanAware: { yaml: "vlan-aware", aspect: "logical" },
  vlanRawDevice: { yaml: "vlan-raw-device", aspect: "logical", compare: "ifName" },
} as const satisfies Record<Exclude<keyof InterfaceInfo, "extra">, FieldSpec>;

const LINK_FIELDS = {
  linkId: { yaml: "id", aspect: "annotation" },
  media: { yaml: "media", aspect: "logical" },
  label: { yaml: "label", aspect: "annotation" },
  color: { yaml: "color", aspect: "style" },
  width: { yaml: "width", aspect: "style" },
  line: { yaml: "line", aspect: "style" },
} as const satisfies Record<Exclude<keyof Link, "id" | "a" | "b" | "extra">, FieldSpec>;

// ---------------------------------------------------------------------------
// 値の比べ方
// ---------------------------------------------------------------------------

/**
 * キーを並べ替えた JSON(読めない値・知らない項目を、書き方の順によらず比べるため)。
 * 無限大などの数は、同じ字の文字列と区別する
 */
function stableJson(value: unknown): string {
  return JSON.stringify(toDiffValue(value, true) ?? null);
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * JSON にできる値にする(undefined は undefined のまま。オブジェクトのキーは並べ替え、集合(YAML の !!set)は
 * 並べ替えた配列にする)。tag なら、無限大などの数を { $number } にする(比べるとき)
 */
function toDiffValue(value: unknown, tag = false): DiffValue | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (Number.isFinite(value)) return value;
    return tag ? { $number: String(value) } : String(value);
  }
  if (Array.isArray(value)) return value.map((v) => toDiffValue(v, tag) ?? null);
  if (value instanceof Map) return toDiffValue(Object.fromEntries(value), tag);
  if (value instanceof Set) {
    return [...value]
      .map((v) => toDiffValue(v, tag) ?? null)
      .sort((a, b) => byText(JSON.stringify(a), JSON.stringify(b)));
  }
  if (typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => byText(a, b))
      .map(([k, v]) => [k, toDiffValue(v, tag) ?? null] as const);
    return Object.fromEntries(entries);
  }
  return String(value);
}

/** extra の項目(そのオブジェクト自身のものだけ。constructor などの組み込みの名前を読まないため) */
function own(extra: Extra, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(extra, key) ? extra[key] : undefined;
}

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

/** 比べるための形(ならし方に合わない値、つまり読めなかった値は、そのままの JSON) */
function comparable(value: unknown, compare: Compare | undefined): string {
  if (value === undefined) return "";
  switch (compare) {
    // 順は問わない(重複を消したことは変更にする)
    case "unordered":
      if (isStringArray(value)) return JSON.stringify([...value].sort());
      break;
    case "ifNames":
      if (isStringArray(value)) return JSON.stringify(value.map(ifNameKey).sort());
      break;
    case "ifName":
      if (typeof value === "string") return JSON.stringify(ifNameKey(value));
      break;
    case "vlans":
      if (typeof value === "string") {
        const ranges = parseVlanList(value);
        return ranges ? JSON.stringify(ranges) : JSON.stringify(value.trim());
      }
      break;
    case "caseless":
      if (typeof value === "string") return JSON.stringify(value.trim().toLowerCase());
      break;
  }
  return stableJson(value);
}

/** 書いた値。読めなかった値は extra に YAML の名前で残っているので、それを使う */
function writtenValue(known: unknown, extra: Extra, yaml: string): unknown {
  return known !== undefined ? known : own(extra, yaml);
}

/** 項目の表に従って比べ、変わった項目を返す。表に無い extra の項目も、そのほかとして比べる */
function compareFields<T extends { extra: Extra }>(
  before: T,
  after: T,
  fields: Record<string, FieldSpec>,
): FieldChange[] {
  const changes: FieldChange[] = [];
  const read = (item: T, key: string) => (item as unknown as Record<string, unknown>)[key];
  for (const [key, spec] of Object.entries(fields)) {
    const b = writtenValue(read(before, key), before.extra, spec.yaml);
    const a = writtenValue(read(after, key), after.extra, spec.yaml);
    if (comparable(b, spec.compare) !== comparable(a, spec.compare)) {
      changes.push(change(spec.yaml, spec.aspect, b, a));
    }
  }
  const known = new Set(Object.values(fields).map((spec) => spec.yaml));
  changes.push(...compareExtra(before.extra, after.extra, known));
  return changes;
}

/** 表に無い extra の項目(知らない項目)を比べる */
function compareExtra(before: Extra, after: Extra, known: ReadonlySet<string>): FieldChange[] {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => !known.has(key),
  );
  return keys
    .filter((key) => stableJson(own(before, key)) !== stableJson(own(after, key)))
    .map((key) => change(key, "other", own(before, key), own(after, key)));
}

function change(field: string, aspect: DiffAspect, before: unknown, after: unknown): FieldChange {
  const result: FieldChange = { field, aspect };
  const b = toDiffValue(before);
  const a = toDiffValue(after);
  if (b !== undefined) result.before = b;
  if (a !== undefined) result.after = a;
  return result;
}

// ---------------------------------------------------------------------------
// 機器と IF
// ---------------------------------------------------------------------------

function diffInterfaces(before: Device, after: Device): InterfaceDiff[] {
  const byKey = new Map<string, [string, InterfaceInfo]>();
  for (const [name, info] of before.interfaces) {
    const key = ifNameKey(name);
    if (!byKey.has(key)) byKey.set(key, [name, info]);
  }
  const diffs: InterfaceDiff[] = [];
  const seen = new Set<string>();
  for (const [name, info] of after.interfaces) {
    const key = ifNameKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    const old = byKey.get(key);
    if (!old) {
      diffs.push({ kind: "added", name, fields: [] });
      continue;
    }
    const fields = compareFields(old[1], info, INTERFACE_FIELDS);
    if (fields.length > 0) diffs.push({ kind: "changed", name, fields });
  }
  for (const [key, [name]] of byKey) {
    if (!seen.has(key)) diffs.push({ kind: "removed", name, fields: [] });
  }
  return diffs;
}

function diffDevices(before: Topology, after: Topology): DeviceDiff[] {
  const diffs: DeviceDiff[] = [];
  for (const device of after.devices.values()) {
    const old = before.devices.get(device.id);
    if (!old) {
      diffs.push({ kind: "added", id: device.id, fields: [], interfaces: [] });
      continue;
    }
    const fields = compareFields(old, device, DEVICE_FIELDS);
    const interfaces = diffInterfaces(old, device);
    if (fields.length > 0 || interfaces.length > 0) {
      diffs.push({ kind: "changed", id: device.id, fields, interfaces });
    }
  }
  for (const old of before.devices.values()) {
    if (!after.devices.has(old.id)) {
      diffs.push({ kind: "removed", id: old.id, fields: [], interfaces: [] });
    }
  }
  return diffs;
}

// ---------------------------------------------------------------------------
// リンク
// ---------------------------------------------------------------------------

/** 端を比べるための形。不正な端は書いてある元の値で比べ、書いていない端とは区別する */
function endKey(link: Link, side: "a" | "b"): string {
  const ep: Endpoint | undefined = link[side];
  if (ep) return `${ep.device}\u0000${ifNameKey(ep.iface)}`;
  return Object.prototype.hasOwnProperty.call(link.extra, side)
    ? `\u0001${stableJson(link.extra[side])}`
    : "\u0003";
}

/** 両端の組(a と b の順は問わない) */
function pairKey(link: Link): string {
  return [endKey(link, "a"), endKey(link, "b")].sort().join("\u0002");
}

/** 画面に出す端(不正な端は、書いてある元の値) */
function endText(link: Link, side: "a" | "b"): string {
  const ep = link[side];
  if (ep) return endpointToString(ep);
  const raw = own(link.extra, side);
  if (raw === undefined) return "";
  return typeof raw === "string" ? raw : stableJson(raw);
}

/** 両端(a と b の順は問わないので、並べ替える) */
function endsOf(link: Link): string[] {
  return [endText(link, "a"), endText(link, "b")].sort();
}

const SIDES = ["a", "b"] as const;
const otherSide = (side: "a" | "b") => (side === "a" ? "b" : "a");

/** 片方の端だけが同じ 2 本の、変わった側の端(前・今)。同じ端が無ければ undefined */
function changedEnd(old: Link, now: Link): [string, string] | undefined {
  for (const so of SIDES) {
    for (const sn of SIDES) {
      if (old[so] && now[sn] && endKey(old, so) === endKey(now, sn)) {
        return [endText(old, otherSide(so)), endText(now, otherSide(sn))];
      }
    }
  }
  return undefined;
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** 1 つの版の中で、ちょうど 1 本だけが使うリンクID */
function uniqueLinkIds(links: readonly Link[]): Set<string> {
  const counts = new Map<string, number>();
  for (const link of links) {
    if (link.linkId !== undefined) counts.set(link.linkId, (counts.get(link.linkId) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, n]) => n === 1).map(([id]) => id));
}

function diffLinks(before: Topology, after: Topology, catalog?: ModelCatalog): LinkDiff[] {
  // 1. 両端の組で対応させる。同じ両端のリンクが何本かあれば、同じリンクID どうしを先に対応させ、
  //    残りは先頭から順に(今の版で使っているリンクID のリンクは、なるべく後に回す)
  const queues = new Map<string, number[]>();
  before.links.forEach((link, i) => {
    const key = pairKey(link);
    const queue = queues.get(key);
    if (queue) queue.push(i);
    else queues.set(key, [i]);
  });
  const matched = new Map<number, { before: number; by: LinkMatch }>();
  const usedBefore = new Set<number>();
  const take = (i: number, queue: number[], at: number) => {
    const [old] = queue.splice(at, 1);
    if (old === undefined) return;
    matched.set(i, { before: old, by: "endpoints" });
    usedBefore.add(old);
  };
  after.links.forEach((link, i) => {
    if (link.linkId === undefined) return;
    const queue = queues.get(pairKey(link));
    const at = queue?.findIndex((j) => before.links[j]?.linkId === link.linkId) ?? -1;
    if (queue && at >= 0) take(i, queue, at);
  });
  const afterIds = new Set(after.links.flatMap((l) => (l.linkId === undefined ? [] : [l.linkId])));
  after.links.forEach((link, i) => {
    if (matched.has(i)) return;
    const queue = queues.get(pairKey(link));
    if (!queue || queue.length === 0) return;
    const free = queue.findIndex((j) => {
      const id = before.links[j]?.linkId;
      return id === undefined || !afterIds.has(id);
    });
    take(i, queue, free >= 0 ? free : 0);
  });

  // 2. 残りを、前と今に 1 本ずつだけある同じリンクID で対応させる
  const uniqueBefore = uniqueLinkIds(before.links);
  const uniqueAfter = uniqueLinkIds(after.links);
  const leftByLinkId = new Map<string, number>();
  before.links.forEach((link, i) => {
    if (!usedBefore.has(i) && link.linkId !== undefined && uniqueBefore.has(link.linkId)) {
      leftByLinkId.set(link.linkId, i);
    }
  });
  after.links.forEach((link, i) => {
    if (matched.has(i) || link.linkId === undefined || !uniqueAfter.has(link.linkId)) return;
    const old = leftByLinkId.get(link.linkId);
    if (old === undefined) return;
    matched.set(i, { before: old, by: "link-id" });
    usedBefore.add(old);
  });

  // 3. 残りを、片方の端だけが同じリンクで対応させる(ケーブルの片側の挿し替え)。前と今で 1 対 1 に
  //    決まるときだけ。何本でもつなげるポート(AP の無線のポート・ブリッジ)の側が同じものは対応させない
  //    (端末が入れ替わったのであって、挿し替えではないため)
  const fixedEnds = (t: Topology, link: Link): string[] =>
    SIDES.flatMap((side) => {
      const ep = link[side];
      if (!ep || isBridgeEndpoint(t, ep)) return [];
      if (catalog && allowsManyLinks(portTypeOf(t, ep, catalog))) return [];
      return [endKey(link, side)];
    });
  const leftBeforeByEnd = new Map<string, number[]>();
  before.links.forEach((link, j) => {
    if (usedBefore.has(j)) return;
    for (const end of fixedEnds(before, link)) pushTo(leftBeforeByEnd, end, j);
  });
  const candidatesOfAfter = new Map<number, Set<number>>();
  const candidatesOfBefore = new Map<number, Set<number>>();
  after.links.forEach((link, i) => {
    if (matched.has(i)) return;
    for (const end of fixedEnds(after, link)) {
      for (const j of leftBeforeByEnd.get(end) ?? []) {
        candidatesOfAfter.set(i, (candidatesOfAfter.get(i) ?? new Set()).add(j));
        candidatesOfBefore.set(j, (candidatesOfBefore.get(j) ?? new Set()).add(i));
      }
    }
  });
  for (const [i, js] of candidatesOfAfter) {
    const [j] = js;
    if (js.size !== 1 || j === undefined || candidatesOfBefore.get(j)?.size !== 1) continue;
    matched.set(i, { before: j, by: "one-end" });
    usedBefore.add(j);
  }

  const diffs: LinkDiff[] = [];
  after.links.forEach((link, i) => {
    const m = matched.get(i);
    if (!m) {
      diffs.push({ kind: "added", after: i, fields: [] });
      return;
    }
    const old = before.links[m.before];
    const fields = compareFields(old, link, LINK_FIELDS).filter(
      // 不正な端の元の値は、両端として比べる
      (f) => f.field !== "a" && f.field !== "b",
    );
    const ends = [endsOf(old), endsOf(link)];
    if (JSON.stringify(ends[0]) !== JSON.stringify(ends[1]) && m.by === "link-id") {
      fields.unshift(change("ends", "logical", ends[0], ends[1]));
    }
    if (m.by === "one-end") {
      const end = changedEnd(old, link);
      if (end) fields.unshift(change("end", "logical", end[0], end[1]));
    }
    if (fields.length > 0) {
      diffs.push({ kind: "changed", before: m.before, after: i, matchedBy: m.by, fields });
    }
  });
  before.links.forEach((_, i) => {
    if (!usedBefore.has(i)) diffs.push({ kind: "removed", before: i, fields: [] });
  });
  return diffs;
}

// ---------------------------------------------------------------------------
// 機器・リンクのほかの節(変わったかどうかだけ)
// ---------------------------------------------------------------------------

/** layout のキー(ブリッジの箱のキーは、IF 名の書き方の違いをならす) */
function layoutKeyNorm(key: string): string {
  const bridge = parseBridgeKey(key);
  return bridge ? `${bridge.host}\u0000${ifNameKey(bridge.bridge)}` : key;
}

/** ブリッジのノードの名前(bendKeyNorm と同じならし方) */
function bridgeNodeNorm(node: string): string {
  const bridge = parseBridgeKey(node);
  return bridge ? `${bridge.host}:${ifNameKey(bridge.bridge)}` : node;
}

/**
 * 曲げた点を、ならしたキーのノードの順に並べ直す(点はキーの 1 つ目のノードの側から順なので、
 * ブリッジの名前の書き方でノードの順が変わると、点の向きも変わる)
 */
function bendPointsNorm(key: string, points: readonly Position[]): readonly Position[] {
  const nodes = parseBendKey(key);
  const flip = nodes !== undefined && bridgeNodeNorm(nodes[0]) > bridgeNodeNorm(nodes[1]);
  return flip ? [...points].reverse() : points;
}

/** Map を、キーをならして並べ替えたエントリーにする */
function normalizedEntries<V>(map: ReadonlyMap<string, V>, norm: (key: string) => string) {
  return [...map]
    .map(([key, value]) => [norm(key), value] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

const SECTION_SNAPSHOTS: Record<OtherSection, (t: Topology) => unknown> = {
  groups: (t) =>
    t.groups.map((g) => ({
      id: g.id,
      kind: g.kind,
      label: g.label,
      members: [...g.members].sort(),
      networks: g.networks ? [...g.networks] : undefined,
      extra: g.extra,
    })),
  sdn: (t) => ({
    // ゾーンのブリッジは、IF 名の書き方の違いをならす(findBridge と同じ)
    zones: normalizedEntries(t.sdn.zones, (k) => k).map(([id, z]) => [
      id,
      {
        ...z,
        bridge: z.bridge === undefined ? undefined : ifNameKey(z.bridge),
        nodes: z.nodes ? [...z.nodes].sort() : undefined,
      },
    ]),
    vnets: normalizedEntries(t.sdn.vnets, (k) => k).map(([id, v]) => [
      id,
      { ...v, subnets: v.subnets ? [...v.subnets].sort() : undefined },
    ]),
    extra: t.sdn.extra,
  }),
  notes: (t) => t.notes.map(({ text, x, y, size, extra }) => ({ text, x, y, size, extra })),
  meta: (t) => t.meta,
  layout: (t) => ({
    positions: normalizedEntries(t.layout, layoutKeyNorm),
    labels: normalizedEntries(t.labelLayout, labelKeyNorm),
    bends: [...t.bends]
      .map(([key, points]) => [bendKeyNorm(key), bendPointsNorm(key, points)] as const)
      .sort(([a], [b]) => byText(a, b)),
    jumps: normalizedEntries(t.jumps, bendKeyNorm).map(([key, tags]) => [
      key,
      Object.entries(tags)
        .map(([node, position]) => [layoutKeyNorm(node), position] as const)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ]),
    routing: t.routing,
  }),
  extra: (t) => t.extra,
};

function diffOtherSections(before: Topology, after: Topology): OtherSection[] {
  return OTHER_SECTIONS.filter(
    (section) =>
      stableJson(SECTION_SNAPSHOTS[section](before)) !==
      stableJson(SECTION_SNAPSHOTS[section](after)),
  );
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

/**
 * 前の版(before)と今の版(after)の差分。増えた・変わったものは今の版の順、そのあとに消えたものを
 * 前の版の順で並べる。catalog は、つなぎ替えを見分けるときに、何本でもつなげるポート(無線)を知るため
 */
export function diffTopologies(
  before: Topology,
  after: Topology,
  catalog?: ModelCatalog,
): TopologyDiff {
  return {
    devices: diffDevices(before, after),
    links: diffLinks(before, after, catalog),
    otherSections: diffOtherSections(before, after),
  };
}

/**
 * 前の版の YAML を読んで、今の図と比べる。前の版は今の図と同じカタログで読む(IF 名の書き方をそろえるため)。
 * YAML として読めない(構文エラー・版の無いファイルなど)ときは ok: false と、その問題を返す
 */
export function diffFromText(
  oldText: string,
  after: Topology,
  options: { catalog?: ModelCatalog } = {},
):
  | { ok: true; diff: TopologyDiff; before: Topology; issues: Issue[] }
  | { ok: false; issues: Issue[] } {
  const parsed = parseTopology(oldText, { catalog: options.catalog });
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  return {
    ok: true,
    diff: diffTopologies(parsed.topology, after, options.catalog),
    before: parsed.topology,
    issues: parsed.issues,
  };
}

/** 機器とリンクの、増えた・消えた・変わったの数 */
export function diffCounts(diff: TopologyDiff): DiffCounts {
  const counts: DiffCounts = { added: 0, removed: 0, changed: 0 };
  for (const item of [...diff.devices, ...diff.links]) counts[item.kind] += 1;
  return counts;
}
