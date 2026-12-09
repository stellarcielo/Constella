// 2 つの版の図の差分(Git の差分表示。SPEC 7.8)。前の版(HEAD のときのファイル)と今の図を比べ、
// 増えた・消えた・変わった機器・リンク・グループと、図の情報(meta)の変更を返す。画面に頼らない形にして、
// CLI・MCP でも使えるようにする。
//
// - 比べるのは YAML に書いた値(モデルの定義で決まる値は比べない)。読めない値(extra に残った元の値)も
//   同じ項目として比べる。
// - 機器は ID、IF は IF 名(ifNameKey)、リンクは順番を問わない両端の組で対応させる。残ったリンクは、
//   前と今に 1 本ずつだけある同じリンクID どうしで対応させる。
// - グループは ID(ID を変えたものは、種類とメンバーかラベル)で対応させる。
// - SDN のゾーン・VNet は ID で対応させる。テキストは、文字と位置で対応させる。
// - 位置は、前と今の両方にある機器・箱を比べる(件数には入れない)。
// - 知らない項目などは、変わったかどうかだけを調べる(otherSections)。
// - 結果はそのまま JSON にできる形(Map やメモリ上の uid は入れない)。

import { allBridges, bridgeKey, isBridgeEndpoint, parseBridgeKey } from "./bridges";
import { checkDeviceId, renameDevice } from "./edit";
import { parseBendKey } from "./bendKeys";
import { bendKeyNorm } from "./bends";
import { ifNameKey } from "./ifname";
import { labelKeyNorm } from "./labelLayout";
import { parseTopology } from "./parse";
import { allowsManyLinks, portTypeOf } from "./ports";
import { endpointToString, parseEndpoint, resolveRole } from "./topology";
import type {
  Device,
  Endpoint,
  Extra,
  Group,
  InterfaceInfo,
  Issue,
  Link,
  Meta,
  Note,
  ModelCatalog,
  Position,
  Routing,
  SdnVnet,
  SdnZone,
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
  /** ID を変えた機器の、前の版の ID(kind が changed のときだけ。項目 id も入る) */
  renamedFrom?: string;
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

/** グループの差分。番号は groups の中の位置(読めた項目だけの並び) */
export interface GroupDiff {
  kind: DiffKind;
  /** 前の版の groups の番号(消えた・変わったとき) */
  before?: number;
  /** 今の版の groups の番号(増えた・変わったとき) */
  after?: number;
  /** ID(今の版にあれば今の ID、無ければ前の ID。書いていなければ空) */
  id: string;
  /** 変わった項目(kind が changed のときだけ)。ID を変えたグループは、先頭に項目 id */
  fields: FieldChange[];
}

/** SDN のゾーン・VNet の差分 */
export interface SdnDiff {
  kind: DiffKind;
  what: "zone" | "vnet";
  /** ゾーンID か VNet ID */
  id: string;
  /** 変わった項目(kind が changed のときだけ) */
  fields: FieldChange[];
}

/** テキストの差分。番号は notes の中の位置(読めた項目だけの並び) */
export interface NoteDiff {
  kind: DiffKind;
  before?: number;
  after?: number;
  /** 変わった項目(kind が changed のときだけ)。動かしたときは position(前・今の { x, y }) */
  fields: FieldChange[];
}

/** 動かした機器・箱 */
export interface MovedNode {
  /** 今の版のノードの ID(機器 ID か箱の ID) */
  id: string;
  kind: "device" | "bridge";
  /** 前の版の座標(書いていなければ無い = 自動で並べていた) */
  before?: Position;
  /** 今の版の座標(書いていなければ無い) */
  after?: Position;
}

/** 位置の差分(件数には入れない)。どれも、前と今の両方にある機器・箱のものだけ */
export interface LayoutDiff {
  moved: MovedNode[];
  /** 位置の変わった IF 名ラベルの数 */
  labels: number;
  /** 形の変わった曲げた線の数 */
  bends: number;
  /** 飛び先表示を始めた・やめた・札を動かした線の数 */
  jumps: number;
  /** 線の形の変更 */
  routing?: { before: Routing; after: Routing };
}

/**
 * 一覧に出すもののほかに、変わったかどうかだけを調べる節(sdn は、ゾーン・VNet のほかの、sdn の知らない項目)
 */
export const OTHER_SECTIONS = ["sdn", "extra"] as const;
export type OtherSection = (typeof OTHER_SECTIONS)[number];

export interface TopologyDiff {
  devices: DeviceDiff[];
  links: LinkDiff[];
  groups: GroupDiff[];
  /** 図の情報(meta。タイトル・説明など)の変わった項目 */
  meta: FieldChange[];
  /** SDN のゾーン・VNet(ゾーン、VNet の順) */
  sdn: SdnDiff[];
  /** 図に置くテキスト */
  notes: NoteDiff[];
  /** 位置(件数には入れない) */
  layout: LayoutDiff;
  /** 変わった、一覧に出すもののほかの節(OTHER_SECTIONS の順) */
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

const GROUP_FIELDS = {
  kind: { yaml: "kind", aspect: "logical" },
  label: { yaml: "label", aspect: "annotation" },
  members: { yaml: "members", aspect: "logical", compare: "unordered" },
} as const satisfies Record<Exclude<keyof Group, "id" | "uid" | "networks" | "extra">, FieldSpec>;

const ZONE_FIELDS = {
  type: { yaml: "type", aspect: "logical" },
  bridge: { yaml: "bridge", aspect: "logical", compare: "ifName" },
  tag: { yaml: "tag", aspect: "logical" },
  nodes: { yaml: "nodes", aspect: "logical", compare: "unordered" },
} as const satisfies Record<Exclude<keyof SdnZone, "extra">, FieldSpec>;

const VNET_FIELDS = {
  zone: { yaml: "zone", aspect: "logical" },
  tag: { yaml: "tag", aspect: "logical" },
  subnets: { yaml: "subnets", aspect: "logical", compare: "unordered" },
} as const satisfies Record<Exclude<keyof SdnVnet, "extra">, FieldSpec>;

/** テキストの項目(位置は x と y をまとめて position として比べる) */
const NOTE_FIELDS = {
  text: { yaml: "text", aspect: "annotation" },
  size: { yaml: "size", aspect: "style" },
} as const satisfies Record<Exclude<keyof Note, "uid" | "x" | "y" | "extra">, FieldSpec>;

const META_FIELDS = {
  title: { yaml: "title", aspect: "annotation" },
  description: { yaml: "description", aspect: "annotation" },
} as const satisfies Record<Exclude<keyof Meta, "extra">, FieldSpec>;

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

/** before は、名前の変更(renames: 前の ID → 今の ID)を当てた前の版 */
function diffDevices(
  before: Topology,
  after: Topology,
  renames: ReadonlyMap<string, string>,
): DeviceDiff[] {
  const renamedFrom = new Map([...renames].map(([from, to]) => [to, from]));
  const diffs: DeviceDiff[] = [];
  for (const device of after.devices.values()) {
    const old = before.devices.get(device.id);
    if (!old) {
      diffs.push({ kind: "added", id: device.id, fields: [], interfaces: [] });
      continue;
    }
    const fields = compareFields(old, device, DEVICE_FIELDS);
    const interfaces = diffInterfaces(old, device);
    const from = renamedFrom.get(device.id);
    if (from !== undefined) {
      fields.unshift(change("id", "logical", from, device.id));
      diffs.push({ kind: "changed", id: device.id, renamedFrom: from, fields, interfaces });
    } else if (fields.length > 0 || interfaces.length > 0) {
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
// 名前(ID)の変更
// ---------------------------------------------------------------------------

/**
 * リンクの端 ep が、ほかの機器と分け合う、何本でもつなげるポートか(ブリッジ・VNet と、無線のポート)。
 * つなぎ替え・名前の変更の手がかりにしない(端末・ゲストが入れ替わったのかもしれないため)。
 * 無線のポートは、AP(role が ap)につながる線の端末側(PC の wlan0 など)だけ、その端末のポートとみなす
 * (どちらが親機か分からない線、Wi-Fi ルーターやテザリングの線は、分け合うポートとみなす)。
 * other は、同じリンクのもう一方の端
 */
function isSharedPort(
  t: Topology,
  ep: Endpoint,
  other: Endpoint | undefined,
  catalog: ModelCatalog | undefined,
): boolean {
  if (isBridgeEndpoint(t, ep)) return true;
  if (!catalog || !allowsManyLinks(portTypeOf(t, ep, catalog))) return false;
  const isAp = (id: string) => {
    const device = t.devices.get(id);
    return device !== undefined && resolveRole(device, catalog) === "ap";
  };
  return isAp(ep.device) || other === undefined || !isAp(other.device);
}

/** 機器のつながり(自分の IF・相手の機器・相手の IF) */
interface Connection {
  mine: string;
  peer: string;
  theirs: string;
}

/** 名前の変更の手がかりにする、機器の書いた値とつながり */
interface RenameProfile {
  /** 書いたモデル(読めない値も。違えば別の機器) */
  model: string | undefined;
  /** 正しい vmid(同じなら手がかり) */
  vmid: number | undefined;
  /** 書いた vmid(読めない値も。どちらにも書いてあって違えば、別の機器) */
  writtenVmid: string | undefined;
  position: string | undefined;
  label: string | undefined;
  /** 相手が分け合うポート(isSharedPort)の線は入れない */
  connections: Connection[];
}

/** ids の機器の、名前の変更の手がかり(リンクは 1 回だけ見る) */
function renameProfiles(
  t: Topology,
  ids: readonly string[],
  catalog: ModelCatalog | undefined,
): Map<string, RenameProfile> {
  const profiles = new Map<string, RenameProfile>();
  for (const id of ids) {
    const device = t.devices.get(id);
    if (!device) continue;
    const written = device.vmid ?? own(device.extra, "vmid");
    const model = device.model ?? own(device.extra, "model");
    const position = t.layout.get(id);
    profiles.set(id, {
      model: model === undefined ? undefined : stableJson(model),
      vmid: device.vmid,
      writtenVmid: written === undefined ? undefined : stableJson(written),
      position: position ? `${position.x},${position.y}` : undefined,
      label: device.label ? device.label : undefined,
      connections: [],
    });
  }
  for (const link of t.links) {
    if (!link.a || !link.b) continue;
    for (const [mine, other] of [
      [link.a, link.b],
      [link.b, link.a],
    ] as const) {
      const profile = profiles.get(mine.device);
      if (!profile || other.device === mine.device || isSharedPort(t, other, mine, catalog)) {
        continue;
      }
      profile.connections.push({
        mine: ifNameKey(mine.iface),
        peer: other.device,
        theirs: ifNameKey(other.iface),
      });
    }
  }
  return profiles;
}

const connectionKey = (c: Connection, peer = c.peer) =>
  `link\u0001${c.mine}\u0000${peer}\u0000${c.theirs}`;

/**
 * 名前(ID)の変更を見分ける(SPEC 7.8)。前の ID → 今の ID。
 * 前の版だけにある機器と今の版だけにある機器の組のうち、モデルが同じで、vmid・座標・label
 * (どちらにも書いてあるとき)・同じ IF から同じ相手へのリンクのどれかが同じ組を候補にし、
 * 候補が互いに 1 つだけの組を名前の変更にする。vmid がどちらにも書いてあって違う組は候補にしない。
 * 相手の ID は、見分けた名前の変更に合わせる(つながった機器の ID を一緒に変えても、片方が分かれば
 * もう片方も分かる)。分かるたびに、その機器につながる機器だけを調べ直す。
 * 1 対 1 は、すでに名前の変更にした組も含めて確かめ、最後に、1 対 1 でなくなった組を外す。
 * 外したあとで 1 対 1 に戻った組は、1 度だけ名前の変更に戻す(外した組が手がかりだった衝突が
 * 消えるため。戻すのは 1 回だけなので、必ず終わる)
 */
export function findRenames(
  before: Topology,
  after: Topology,
  catalog?: ModelCatalog,
): Map<string, string> {
  const renames = new Map<string, string>();
  const removed = [...before.devices.keys()].filter((id) => !after.devices.has(id));
  // 前の版で使えない ID(書き方の誤りなど)には、変えたとみなさない
  const added = [...after.devices.keys()].filter(
    (id) => !before.devices.has(id) && checkDeviceId(before, id) === undefined,
  );
  if (removed.length === 0 || added.length === 0) return renames;
  const removedProfiles = renameProfiles(before, removed, catalog);
  const addedProfiles = renameProfiles(after, added, catalog);

  // 今の版だけにある機器を、手がかりの値で引けるようにする
  const index = new Map<string, string[]>();
  for (const [to, p] of addedProfiles) {
    const keys = new Set<string>();
    if (p.vmid !== undefined) keys.add(`vmid\u0001${p.vmid}`);
    if (p.position !== undefined) keys.add(`position\u0001${p.position}`);
    if (p.label !== undefined) keys.add(`label\u0001${p.label}`);
    for (const c of p.connections) keys.add(connectionKey(c));
    for (const key of keys) pushTo(index, key, to);
  }
  // 相手の機器 → その機器につながる、前の版だけにある機器(相手の名前の変更が分かったら、調べ直す)
  const byPeer = new Map<string, string[]>();
  for (const [from, p] of removedProfiles) {
    for (const peer of new Set(p.connections.map((c) => c.peer))) pushTo(byPeer, peer, from);
  }

  const candidates = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  const evaluate = (from: string) => {
    const p = removedProfiles.get(from);
    if (!p) return;
    const found = new Set<string>();
    const look = (key: string) => {
      for (const to of index.get(key) ?? []) found.add(to);
    };
    if (p.vmid !== undefined) look(`vmid\u0001${p.vmid}`);
    if (p.position !== undefined) look(`position\u0001${p.position}`);
    if (p.label !== undefined) look(`label\u0001${p.label}`);
    for (const c of p.connections) look(connectionKey(c, renames.get(c.peer) ?? c.peer));
    const next = new Set<string>();
    for (const to of found) {
      const q = addedProfiles.get(to);
      if (!q || q.model !== p.model) continue;
      if (p.writtenVmid !== undefined && q.writtenVmid !== undefined) {
        if (p.writtenVmid !== q.writtenVmid) continue;
      }
      next.add(to);
    }
    for (const to of candidates.get(from) ?? []) reverse.get(to)?.delete(from);
    candidates.set(from, next);
    for (const to of next) {
      const froms = reverse.get(to);
      if (froms) froms.add(from);
      else reverse.set(to, new Set([from]));
    }
  };
  /** 互いに 1 つだけの候補か */
  const oneToOne = (from: string, to: string) => {
    const tos = candidates.get(from);
    return tos?.size === 1 && tos.has(to) && reverse.get(to)?.size === 1;
  };
  const recheckAround = (changed: readonly string[]) => {
    for (const from of new Set(changed.flatMap((id) => byPeer.get(id) ?? []))) evaluate(from);
  };

  for (const from of removed) evaluate(from);
  // 1 対 1 の組を名前の変更にし、その機器につながる機器を調べ直す(増えた手がかりで、次の組が分かる)
  for (;;) {
    const accepted: string[] = [];
    for (const from of removed) {
      if (renames.has(from)) continue;
      const [to] = candidates.get(from) ?? [];
      if (to === undefined || !oneToOne(from, to)) continue;
      renames.set(from, to);
      accepted.push(from);
    }
    if (accepted.length === 0) break;
    recheckAround(accepted);
  }
  // 手がかりが増えて 1 対 1 でなくなった組を外す(外すと手がかりが減るので、外す組が無くなるまで)
  const everDropped = new Set<string>();
  const prune = () => {
    for (;;) {
      const dropped = [...renames]
        .filter(([from, to]) => !oneToOne(from, to))
        .map(([from]) => from);
      if (dropped.length === 0) break;
      for (const from of dropped) {
        renames.delete(from);
        everDropped.add(from);
      }
      recheckAround(dropped);
    }
  };
  prune();
  // 外したあとで 1 対 1 に戻った組を、1 度だけ戻す(戻した組の周りは調べ直すが、新しい組は増やさない。
  // 増やすと、外した衝突がまた起きて、繰り返しになることがあるため)
  const back: string[] = [];
  for (const from of removed) {
    if (renames.has(from) || !everDropped.has(from)) continue;
    const [to] = candidates.get(from) ?? [];
    if (to === undefined || !oneToOne(from, to)) continue;
    renames.set(from, to);
    back.push(from);
  }
  if (back.length > 0) {
    recheckAround(back);
    prune();
  }
  return renames;
}

/** 前の版に名前の変更を当てた写し(リンクの並びは変えない。前の版はそのまま) */
function renamedCopy(before: Topology, renames: ReadonlyMap<string, string>): Topology {
  const copy = structuredClone(before);
  for (const [from, to] of renames) renameDevice(copy, from, to);
  return copy;
}

/** 差分の結果の名前の変更(前の ID → 今の ID) */
export function diffRenames(diff: TopologyDiff): Map<string, string> {
  return new Map(
    diff.devices.flatMap((d) =>
      d.renamedFrom === undefined ? [] : [[d.renamedFrom, d.id] as const],
    ),
  );
}

/** 前の版のノード(機器かブリッジの箱)の ID を、名前の変更に合わせて今の ID にする */
export function renamedNodeId(id: string, renames: ReadonlyMap<string, string>): string {
  const device = renames.get(id);
  if (device !== undefined) return device;
  const bridge = parseBridgeKey(id);
  const host = bridge && renames.get(bridge.host);
  return bridge && host !== undefined ? bridgeKey(host, bridge.bridge) : id;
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
  //    決まるときだけ。分け合うポート(AP の無線のポート・ブリッジ)の側が同じものは対応させない
  //    (端末が入れ替わったのであって、挿し替えではないため)
  const fixedEnds = (t: Topology, link: Link): string[] =>
    SIDES.flatMap((side) => {
      const ep = link[side];
      if (!ep || isSharedPort(t, ep, link[otherSide(side)], catalog)) return [];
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
// グループ
// ---------------------------------------------------------------------------

/** グループの書いた ID(読めない値も)。ID の無いグループは undefined */
function groupKey(group: Group): string | undefined {
  if (group.id !== "") return JSON.stringify(group.id);
  const raw = own(group.extra, "id");
  return raw === undefined ? undefined : stableJson(raw);
}

/** グループの書いた ID の値(項目 id の前・今に使う) */
function writtenGroupId(group: Group): unknown {
  return group.id !== "" ? group.id : own(group.extra, "id");
}

/**
 * ID を変えたグループとみなせるか: 書いた種類が同じで、メンバー(順は問わない)かラベルが同じ(どちらも
 * 空でないとき)
 */
function looksRenamedGroup(old: Group, now: Group): boolean {
  const kind = (g: Group) => stableJson(writtenValue(g.kind, g.extra, "kind") ?? null);
  if (kind(old) !== kind(now)) return false;
  const members = (g: Group) =>
    writtenValue(g.members.length > 0 ? g.members : undefined, g.extra, "members");
  const m = members(old);
  if (m !== undefined && comparable(m, "unordered") === comparable(members(now), "unordered")) {
    return true;
  }
  const label = (g: Group) => writtenValue(g.label, g.extra, "label");
  const l = label(old);
  return l !== undefined && l !== "" && stableJson(l) === stableJson(label(now));
}

/** クラスタのネットワーク。名前ごとに比べる(書いた順は問わない)。読めない値は、まとめて比べる */
function compareNetworks(old: Group, now: Group): FieldChange[] {
  const rawOld = own(old.extra, "networks");
  const rawNow = own(now.extra, "networks");
  if (rawOld !== undefined || rawNow !== undefined) {
    const b = old.networks ? Object.fromEntries(old.networks) : rawOld;
    const a = now.networks ? Object.fromEntries(now.networks) : rawNow;
    return stableJson(b) === stableJson(a) ? [] : [change("networks", "logical", b, a)];
  }
  const names = [...new Set([...(now.networks?.keys() ?? []), ...(old.networks?.keys() ?? [])])];
  return names.flatMap((name) => {
    const b = old.networks?.get(name);
    const a = now.networks?.get(name);
    return b === a ? [] : [change(`networks.${name}`, "logical", b, a)];
  });
}

/** 対応させた 2 つのグループの、変わった項目(ID は対応のさせ方で決めるので、ここでは比べない) */
function compareGroup(old: Group, now: Group): FieldChange[] {
  return [
    ...compareFields(old, now, GROUP_FIELDS).filter(
      (f) => f.field !== "id" && f.field !== "networks",
    ),
    ...compareNetworks(old, now),
  ];
}

/**
 * グループの差分(SPEC 7.8)。before は名前の変更を当てた前の版(メンバーの機器 ID は今の ID)。
 * 1. 書いた ID で対応させる(同じ ID が何度もあれば、出てくる順に)。
 * 2. 残りを、ID を変えたとみなせる組(looksRenamedGroup)で、互いに 1 つだけのときに対応させる。
 * 並べ替えただけなら差分にしない。増えた・変わったものは今の版の順、そのあとに消えたものを前の版の順で並べる
 */
function diffGroups(before: Topology, after: Topology): GroupDiff[] {
  const matched = new Map<number, number>();
  const usedBefore = new Set<number>();
  const queues = new Map<string, number[]>();
  before.groups.forEach((group, i) => {
    const key = groupKey(group);
    if (key !== undefined) pushTo(queues, key, i);
  });
  after.groups.forEach((group, j) => {
    const key = groupKey(group);
    const i = key === undefined ? undefined : queues.get(key)?.shift();
    if (i === undefined) return;
    matched.set(j, i);
    usedBefore.add(i);
  });

  const candidatesOfAfter = new Map<number, number[]>();
  const candidatesOfBefore = new Map<number, number[]>();
  after.groups.forEach((now, j) => {
    if (matched.has(j)) return;
    before.groups.forEach((old, i) => {
      if (usedBefore.has(i) || !looksRenamedGroup(old, now)) return;
      pushTo(candidatesOfAfter, j, i);
      pushTo(candidatesOfBefore, i, j);
    });
  });
  for (const [j, is] of candidatesOfAfter) {
    const [i] = is;
    if (is.length !== 1 || i === undefined || candidatesOfBefore.get(i)?.length !== 1) continue;
    matched.set(j, i);
    usedBefore.add(i);
  }

  const diffs: GroupDiff[] = [];
  after.groups.forEach((now, j) => {
    const i = matched.get(j);
    const old = i === undefined ? undefined : before.groups[i];
    if (i === undefined || !old) {
      diffs.push({ kind: "added", after: j, id: now.id, fields: [] });
      return;
    }
    const fields = compareGroup(old, now);
    if (groupKey(old) !== groupKey(now)) {
      fields.unshift(change("id", "logical", writtenGroupId(old), writtenGroupId(now)));
    }
    if (fields.length > 0) diffs.push({ kind: "changed", before: i, after: j, id: now.id, fields });
  });
  before.groups.forEach((old, i) => {
    if (!usedBefore.has(i)) diffs.push({ kind: "removed", before: i, id: old.id, fields: [] });
  });
  return diffs;
}

// ---------------------------------------------------------------------------
// SDN
// ---------------------------------------------------------------------------

/** ID で対応させて比べる(増えた・変わったものは今の版の順、そのあとに消えたものを前の版の順で) */
function diffById<T extends { extra: Extra }>(
  what: SdnDiff["what"],
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
  fields: Record<string, FieldSpec>,
): SdnDiff[] {
  const diffs: SdnDiff[] = [];
  for (const [id, now] of after) {
    const old = before.get(id);
    if (!old) {
      diffs.push({ kind: "added", what, id, fields: [] });
      continue;
    }
    const changes = compareFields(old, now, fields);
    if (changes.length > 0) diffs.push({ kind: "changed", what, id, fields: changes });
  }
  for (const id of before.keys()) {
    if (!after.has(id)) diffs.push({ kind: "removed", what, id, fields: [] });
  }
  return diffs;
}

/**
 * SDN のゾーン・VNet の差分(SPEC 7.8)。ID で対応させる(ID を変えたものは、消えたものと増えたもの)。
 * before は名前の変更を当てた前の版(ゾーンの nodes の機器 ID は今の ID)
 */
function diffSdn(before: Topology, after: Topology): SdnDiff[] {
  return [
    ...diffById("zone", before.sdn.zones, after.sdn.zones, ZONE_FIELDS),
    ...diffById("vnet", before.sdn.vnets, after.sdn.vnets, VNET_FIELDS),
  ];
}

// ---------------------------------------------------------------------------
// テキスト
// ---------------------------------------------------------------------------

/** テキストの書いた文字(読めない値も) */
const noteText = (note: Note) => stableJson(writtenValue(note.text, note.extra, "text") ?? null);
/** テキストの書いた位置(読めない値は、読めない値のまま。x・y は読めないと 0 になるため) */
function notePosition(note: Note): { x: unknown; y: unknown } {
  return { x: own(note.extra, "x") ?? note.x, y: own(note.extra, "y") ?? note.y };
}
const notePlace = (note: Note) => stableJson(notePosition(note));

/** 対応させた 2 つのテキストの、変わった項目(位置は position にまとめる) */
function compareNote(old: Note, now: Note): FieldChange[] {
  const fields = compareFields(old, now, NOTE_FIELDS).filter(
    (f) => f.field !== "x" && f.field !== "y",
  );
  if (notePlace(old) !== notePlace(now)) {
    fields.push(change("position", "style", notePosition(old), notePosition(now)));
  }
  return fields;
}

/**
 * テキストの差分(SPEC 7.8)。YAML に ID が無いので、まだ対応していないものどうしで、次の順に対応させる:
 * 1. 同じ文字・同じ位置 2. 同じ文字(動かした) 3. 同じ位置(書き換えた。互いに 1 つだけのとき)。
 * 同じものが何度もあれば、出てくる順に。文字も位置も変えたものは、消えたテキストと増えたテキスト。
 * 並べ替えただけなら差分にしない
 */
function diffNotes(before: Topology, after: Topology): NoteDiff[] {
  const matched = new Map<number, number>();
  const usedBefore = new Set<number>();
  const pairInOrder = (key: (note: Note) => string) => {
    const queues = new Map<string, number[]>();
    before.notes.forEach((note, i) => {
      if (!usedBefore.has(i)) pushTo(queues, key(note), i);
    });
    after.notes.forEach((note, j) => {
      if (matched.has(j)) return;
      const i = queues.get(key(note))?.shift();
      if (i === undefined) return;
      matched.set(j, i);
      usedBefore.add(i);
    });
  };
  pairInOrder((note) => `${noteText(note)}\u0000${notePlace(note)}`);
  pairInOrder(noteText);
  // 同じ位置は、互いに 1 つだけのときに対応させる
  const leftBefore = new Map<string, number[]>();
  before.notes.forEach((note, i) => {
    if (!usedBefore.has(i)) pushTo(leftBefore, notePlace(note), i);
  });
  const leftAfter = new Map<string, number[]>();
  after.notes.forEach((note, j) => {
    if (!matched.has(j)) pushTo(leftAfter, notePlace(note), j);
  });
  for (const [place, js] of leftAfter) {
    const is = leftBefore.get(place);
    const [i] = is ?? [];
    const [j] = js;
    if (js.length !== 1 || is?.length !== 1 || i === undefined || j === undefined) continue;
    matched.set(j, i);
    usedBefore.add(i);
  }

  const diffs: NoteDiff[] = [];
  after.notes.forEach((now, j) => {
    const i = matched.get(j);
    const old = i === undefined ? undefined : before.notes[i];
    if (i === undefined || !old) {
      diffs.push({ kind: "added", after: j, fields: [] });
      return;
    }
    const fields = compareNote(old, now);
    if (fields.length > 0) diffs.push({ kind: "changed", before: i, after: j, fields });
  });
  before.notes.forEach((_, i) => {
    if (!usedBefore.has(i)) diffs.push({ kind: "removed", before: i, fields: [] });
  });
  return diffs;
}

// ---------------------------------------------------------------------------
// 位置
// ---------------------------------------------------------------------------

const samePosition = (a: Position | undefined, b: Position | undefined) =>
  a?.x === b?.x && a?.y === b?.y;
const copyPosition = (p: Position): Position => ({ x: p.x, y: p.y });

/** キーをならした Map で、値の違うキーの数(keep で選んだキーだけ) */
function countChanged<V>(
  before: ReadonlyMap<string, V>,
  after: ReadonlyMap<string, V>,
  norm: (key: string, value: V) => [string, unknown],
  keep: (key: string) => boolean,
): number {
  const entries = (map: ReadonlyMap<string, V>) =>
    new Map(
      [...map]
        .filter(([key]) => keep(key))
        .map(([key, value]) => {
          const [k, v] = norm(key, value);
          return [k, stableJson(v)] as const;
        }),
    );
  const b = entries(before);
  const a = entries(after);
  return [...new Set([...b.keys(), ...a.keys()])].filter((key) => b.get(key) !== a.get(key)).length;
}

/**
 * 位置の差分(SPEC 7.8)。before は名前の変更を当てた前の版。前と今の両方にある機器・箱だけを比べる
 * (増えた・消えた機器の座標や、その機器のラベル・曲げた点は、機器の増減と一緒なので数えない)
 */
function diffLayout(before: Topology, after: Topology): LayoutDiff {
  const common = (device: string) => before.devices.has(device) && after.devices.has(device);
  /** 両方の版にある機器か、その機器の箱 */
  const live = (node: string) => common(parseBridgeKey(node)?.host ?? node);

  const moved: MovedNode[] = [];
  const push = (id: string, kind: MovedNode["kind"], b?: Position, a?: Position) => {
    if (samePosition(b, a)) return;
    moved.push({
      id,
      kind,
      ...(b && { before: copyPosition(b) }),
      ...(a && { after: copyPosition(a) }),
    });
  };
  for (const id of after.devices.keys()) {
    if (before.devices.has(id)) push(id, "device", before.layout.get(id), after.layout.get(id));
  }
  // 箱は、両方の版にある箱だけ(ブリッジ名の書き方はならす)
  const normalized = (t: Topology) =>
    new Map([...t.layout].map(([key, position]) => [layoutKeyNorm(key), position]));
  const beforeLayout = normalized(before);
  const afterLayout = normalized(after);
  const beforeBoxes = new Set(allBridges(before).map((box) => layoutKeyNorm(box.key)));
  for (const box of allBridges(after)) {
    const key = layoutKeyNorm(box.key);
    if (beforeBoxes.has(key)) push(box.key, "bridge", beforeLayout.get(key), afterLayout.get(key));
  }

  const labelLive = (key: string) => {
    const ep = parseEndpoint(key);
    return ep ? common(ep.device) : true;
  };
  const pairLive = (key: string) => {
    const nodes = parseBendKey(key);
    return nodes ? nodes.every(live) : true;
  };
  return {
    moved,
    labels: countChanged(
      before.labelLayout,
      after.labelLayout,
      (key, value) => [labelKeyNorm(key), value],
      labelLive,
    ),
    bends: countChanged(
      before.bends,
      after.bends,
      (key, points) => [bendKeyNorm(key), bendPointsNorm(key, points)],
      pairLive,
    ),
    jumps: countChanged(
      before.jumps,
      after.jumps,
      (key, tags) => [
        bendKeyNorm(key),
        Object.entries(tags)
          .map(([node, position]) => [layoutKeyNorm(node), position] as const)
          .sort(([a], [b]) => byText(a, b)),
      ],
      pairLive,
    ),
    ...(before.routing !== after.routing && {
      routing: { before: before.routing, after: after.routing },
    }),
  };
}

/** 位置の変更の数(一覧の位置の行の数: 動かした機器・箱と、ラベル・曲げた線・飛び先表示・線の形の行) */
export function layoutChangeCount(layout: LayoutDiff): number {
  const groups = [layout.labels, layout.bends, layout.jumps].filter((n) => n > 0).length;
  return layout.moved.length + groups + (layout.routing ? 1 : 0);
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

const SECTION_SNAPSHOTS: Record<OtherSection, (t: Topology) => unknown> = {
  // ゾーン・VNet は一覧に出すので、ここでは sdn の知らない項目だけ
  sdn: (t) => t.sdn.extra,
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
 * 前の版の順で並べる。catalog は、つなぎ替えを見分けるときに、何本でもつなげるポート(無線)を知るため。
 * 名前(ID)の変更を先に見分け、前の版の写しの ID を変えてから比べる(ID の変更に引きずられた参照の
 * 違いは数えない)。リンクの番号(before)は、前の版のまま
 */
export function diffTopologies(
  before: Topology,
  after: Topology,
  catalog?: ModelCatalog,
): TopologyDiff {
  const renames = findRenames(before, after, catalog);
  const base = renames.size > 0 ? renamedCopy(before, renames) : before;
  return {
    devices: diffDevices(base, after, renames),
    links: diffLinks(base, after, catalog),
    groups: diffGroups(base, after),
    meta: compareFields(base.meta, after.meta, META_FIELDS),
    sdn: diffSdn(base, after),
    notes: diffNotes(base, after),
    layout: diffLayout(base, after),
    otherSections: diffOtherSections(base, after),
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

/** 一覧に出すもの(機器・リンク・グループ・図の情報・SDN・テキスト)の、増えた・消えた・変わったの数 */
export function diffCounts(diff: TopologyDiff): DiffCounts {
  const counts: DiffCounts = { added: 0, removed: 0, changed: 0 };
  const items = [...diff.devices, ...diff.links, ...diff.groups, ...diff.sdn, ...diff.notes];
  for (const item of items) {
    counts[item.kind] += 1;
  }
  if (diff.meta.length > 0) counts.changed += 1;
  return counts;
}
