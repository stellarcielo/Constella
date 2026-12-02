// 論理的な IF(interfaces に type を書いた IF と、ループバック・SVI・Port-channel の名前の IF。SPEC 4.3・4.6)。
// bond・VLAN インターフェース・ループバックはキャンバスに箱を置かず、ラベルに出す(ブリッジの箱は bridges.ts)。

import { ifNameKey } from "./ifname";
import { findModel, resolveRole } from "./topology";
import type { Device, InterfaceInfo, LogicalIfType, ModelCatalog, Topology } from "./types";

/**
 * ループバックの名前か(SPEC 4.3): Loopback0・Lo0(Cisco など)、lo(Linux)、lo0(BSD など)、lo0.0(Junos)。
 * この名前の IF は、type を書かなくてもループバックとみなす
 */
export function isLoopbackName(name: string): boolean {
  return /^lo(\d+(\.\d+)?)?$/.test(ifNameKey(name));
}

/**
 * SVI の名前か(SPEC 4.3): Vlan10・Vl10(Cisco など)、vlan10。
 * この名前の IF は、type を書かなくても VLAN インターフェース(親が無ければ SVI)とみなす
 */
export function isSviName(name: string): boolean {
  return /^vl\d+$/.test(ifNameKey(name));
}

/** 名前だけで決まる IF の種類(ループバック・SVI の名前)。決まらなければ undefined */
function typeByName(name: string): LogicalIfType | undefined {
  return isLoopbackName(name) ? "loopback" : isSviName(name) ? "vlan" : undefined;
}

/** Port-channel の名前か(SPEC 4.3): Port-channel1・Po1 */
export function isPortChannelName(name: string): boolean {
  return /^po\d+$/.test(ifNameKey(name));
}

/**
 * IF の種類。type が無くても、名前がループバック・SVI の名前なら、ループバック・VLAN インターフェース。
 * Port-channel の名前は、members があれば bond。物理的な IF なら undefined
 */
export function ifTypeOf(name: string, info: InterfaceInfo): LogicalIfType | undefined {
  if (info.type !== undefined) return info.type;
  if (isPortChannelName(name) && (info.members?.length ?? 0) > 0) return "bond";
  return typeByName(name);
}

/** 論理的な IF の名前(YAML に書いた順) */
export function logicalIfsOf(device: Device | undefined, type: LogicalIfType): string[] {
  if (!device) return [];
  return [...device.interfaces]
    .filter(([name, info]) => ifTypeOf(name, info) === type)
    .map(([name]) => name);
}

/**
 * IF が論理的な IF なら、その表記と情報と種類。長い名前・短い名前、大文字小文字の違いは同じとみなす
 * (interfaces に書いた IF だけ。書いていないループバックの名前は logicalTypeOf で見分ける)
 */
export function findLogicalIf(
  device: Device | undefined,
  name: string,
): { name: string; info: InterfaceInfo; type: LogicalIfType } | undefined {
  if (!device) return undefined;
  const key = ifNameKey(name);
  for (const [n, info] of device.interfaces) {
    const type = ifTypeOf(n, info);
    if (type !== undefined && ifNameKey(n) === key) return { name: n, info, type };
  }
  return undefined;
}

/**
 * IF の種類。interfaces に書いた論理的な IF と、interfaces に書いていなくてもループバック・SVI の名前の IF
 * (リンクに書かれた Lo0・Vlan10 など)。物理的な IF なら undefined
 */
export function logicalTypeOf(device: Device | undefined, name: string): LogicalIfType | undefined {
  return findLogicalIf(device, name)?.type ?? typeByName(name);
}

/** 親のある VLAN インターフェース(SVI でないもの)の名前(YAML に書いた順) */
export function vlansWithParent(device: Device | undefined): string[] {
  const svis = new Set(svisOf(device));
  return logicalIfsOf(device, "vlan").filter((name) => !svis.has(name));
}

/** SVI(親の無い VLAN インターフェース。SPEC 4.3)の名前(YAML に書いた順) */
export function svisOf(device: Device | undefined): string[] {
  if (!device) return [];
  return logicalIfsOf(device, "vlan").filter((name) => {
    const info = device.interfaces.get(name);
    return info !== undefined && vlanInterface(name, info).parent === undefined;
  });
}

/** IF を members に書いている論理的な IF(bond・ブリッジ)。except は数えない */
export function memberOwner(
  device: Device | undefined,
  name: string,
  except?: string,
): string | undefined {
  if (!device) return undefined;
  const key = ifNameKey(name);
  for (const [n, info] of device.interfaces) {
    if (except !== undefined && ifNameKey(n) === ifNameKey(except)) continue;
    if (info.members?.some((m) => ifNameKey(m) === key)) return n;
  }
  return undefined;
}

/** IF を束ねている bond(SPEC 7.3 の、物理的な線のラベルに添える) */
export function bondOf(device: Device | undefined, name: string): string | undefined {
  const owner = memberOwner(device, name);
  const info = owner === undefined ? undefined : device?.interfaces.get(owner);
  return owner !== undefined && info && ifTypeOf(owner, info) === "bond" ? owner : undefined;
}

/**
 * ポートの VLAN の設定(mode・vlan・vlans)を書いた IF。ポートに書いていなければ、束ねている bond。
 * どちらにも無ければポート自身
 */
export function vlanSettingsOf(
  device: Device | undefined,
  name: string,
): { name: string; info: InterfaceInfo } | undefined {
  if (!device) return undefined;
  const key = ifNameKey(name);
  const own = [...device.interfaces].find(([n]) => ifNameKey(n) === key);
  const bond = bondOf(device, name);
  const bondInfo = bond === undefined ? undefined : device.interfaces.get(bond);
  const has = (info: InterfaceInfo | undefined) =>
    info?.mode !== undefined || info?.vlan !== undefined || info?.vlans !== undefined;
  if (bond !== undefined && bondInfo && !has(own?.[1]) && has(bondInfo)) {
    return { name: bond, info: bondInfo };
  }
  return own && { name: own[0], info: own[1] };
}

/**
 * VLAN インターフェースの親と VLAN ID(SPEC 4.3)。vlan-raw-device と vlan が無ければ、名前から決める
 * (`親.VLAN ID` なら両方、`vlan10`・`Vlan10`・`Vl10` の形なら VLAN ID)。決められなければ undefined。
 * 親が無ければ SVI
 */
export function vlanInterface(
  name: string,
  info: InterfaceInfo,
): { parent?: string; vid?: number } {
  const dotted = /^(.+)\.(\d+)$/.exec(name);
  const named = /^(?:vlan|vl)(\d+)$/i.exec(name);
  const fromName = dotted ? Number(dotted[2]) : named ? Number(named[1]) : undefined;
  return { parent: info.vlanRawDevice ?? dotted?.[1], vid: info.vlan ?? fromName };
}

/** デバイスで使われている IF 名(モデルのポートと interfaces) */
function usedNames(device: Device, catalog: ModelCatalog): Set<string> {
  return new Set(
    [
      ...(findModel(device, catalog)?.ports.map((p) => p.name) ?? []),
      ...device.interfaces.keys(),
    ].map(ifNameKey),
  );
}

/** prefix + 使われていない最小の番号(bond0、vmbr0 …) */
export function nextLogicalIfName(device: Device, prefix: string, catalog: ModelCatalog): string {
  const used = usedNames(device, catalog);
  for (let n = 0; ; n++) {
    const name = `${prefix}${n}`;
    if (!used.has(ifNameKey(name))) return name;
  }
}

/** 論理的な IF の名前として使えるか。使えなければ理由を返す(current は今の自分の名前) */
export function checkLogicalIfName(
  device: Device,
  name: string,
  catalog: ModelCatalog,
  current?: string,
): string | undefined {
  if (name === "") return "名前を入力してください";
  if (/[\s:]/.test(name)) return "名前に空白と : は使えません";
  const key = ifNameKey(name);
  if (current !== undefined && ifNameKey(current) === key) return undefined;
  if (usedNames(device, catalog).has(key)) return `「${name}」は既に使われています`;
  return undefined;
}

/**
 * 論理的な IF の名前を変える。IF の順序は保ち、リンクと、ほかの IF の members・vlan-raw-device も
 * 書き換える。変えたあとの名前を返す(ブリッジの位置のキーは bridges.ts の renameBridge で書き換える)
 */
export function renameLogicalIf(
  t: Topology,
  host: string,
  oldName: string,
  newName: string,
): string | undefined {
  const device = t.devices.get(host);
  const found = findLogicalIf(device, oldName);
  if (!device || !found) return undefined;
  const name = newName.trim();
  const { info } = found;
  // 名前で見分けていたループバック・SVI は、その名前でなくなっても、同じ種類のままにする
  if (info.type === undefined && typeByName(name) !== found.type) info.type = found.type;
  // VLAN インターフェースの親と VLAN ID を名前から決めていて、新しい名前から決まらなければ、項目に書いて残す
  if (found.type === "vlan") {
    const before = vlanInterface(found.name, info);
    const after = vlanInterface(name, info);
    if (before.parent !== undefined && after.parent === undefined)
      info.vlanRawDevice = before.parent;
    if (before.vid !== undefined && after.vid === undefined) info.vlan = before.vid;
  }
  const oldKey = ifNameKey(found.name);
  const rename = (n: string) => (ifNameKey(n) === oldKey ? name : n);
  device.interfaces = new Map([...device.interfaces].map(([n, info]) => [rename(n), info]));
  for (const info of device.interfaces.values()) {
    if (info.members?.some((m) => ifNameKey(m) === oldKey)) info.members = info.members.map(rename);
    if (info.vlanRawDevice !== undefined) info.vlanRawDevice = rename(info.vlanRawDevice);
  }
  for (const link of t.links) {
    for (const end of ["a", "b"] as const) {
      const ep = link[end];
      if (ep?.device === host && ifNameKey(ep.iface) === oldKey) {
        link[end] = { device: host, iface: name };
      }
    }
  }
  return name;
}

/**
 * 論理的な IF を消す。つながっていたリンクと、ほかの IF の members からも取り除く
 * (ブリッジの位置は bridges.ts の removeBridges で消す)
 */
export function removeLogicalIf(t: Topology, host: string, name: string): void {
  const device = t.devices.get(host);
  const found = findLogicalIf(device, name);
  if (!device || !found) return;
  const key = ifNameKey(found.name);
  const at = (ep: { device: string; iface: string } | undefined) =>
    ep?.device === host && ifNameKey(ep.iface) === key;
  t.links = t.links.filter((l) => !at(l.a) && !at(l.b));
  device.interfaces.delete(found.name);
  for (const info of device.interfaces.values()) {
    if (info.members?.some((m) => ifNameKey(m) === key)) {
      const members = info.members.filter((m) => ifNameKey(m) !== key);
      if (members.length > 0) info.members = members;
      else delete info.members;
    }
  }
}

/** bond の名前の付け方。ネットワーク機器は Po(1 から)、ほかは bond(0 から) */
export function bondPrefix(device: Device, catalog: ModelCatalog): "Po" | "bond" {
  const role = resolveRole(device, catalog);
  return role === "router" || role === "l2switch" || role === "l3switch" || role === "firewall"
    ? "Po"
    : "bond";
}

/** どの機器でも使われていない、bond の最小の番号 */
export function nextBondNumber(
  devices: readonly Device[],
  prefix: "Po" | "bond",
  catalog: ModelCatalog,
): number {
  const used = devices.map((device) => usedNames(device, catalog));
  let n = prefix === "Po" ? 1 : 0;
  while (used.some((names) => names.has(ifNameKey(`${prefix}${n}`)))) n++;
  return n;
}

/** bond を足し、その名前を返す(bond0, bond1 …。ネットワーク機器なら Po1, Po2 …) */
export function addBond(t: Topology, host: string, catalog: ModelCatalog): string | undefined {
  const device = t.devices.get(host);
  if (!device) return undefined;
  const prefix = bondPrefix(device, catalog);
  const name = `${prefix}${nextBondNumber([device], prefix, catalog)}`;
  device.interfaces.set(name, { type: "bond", extra: {} });
  return name;
}

/** ループバックを足し、その名前を返す(Lo0, Lo1 …。名前を変えてもループバックのままにするため type も書く) */
export function addLoopback(
  t: Topology,
  device: string,
  catalog: ModelCatalog,
): string | undefined {
  const d = t.devices.get(device);
  if (!d) return undefined;
  const name = nextLogicalIfName(d, "Lo", catalog);
  d.interfaces.set(name, { type: "loopback", extra: {} });
  return name;
}

/**
 * SVI(親の無い VLAN インターフェース)を足し、その名前(`Vlan10` など)を返す。VLAN ID は名前で表し、
 * 名前を変えても VLAN インターフェースのままにするため type も書く。名前が使われていれば undefined
 */
export function addSvi(
  t: Topology,
  device: string,
  vid: number,
  catalog: ModelCatalog,
): string | undefined {
  const d = t.devices.get(device);
  if (!d) return undefined;
  const name = `Vlan${vid}`;
  if (usedNames(d, catalog).has(ifNameKey(name))) return undefined;
  d.interfaces.set(name, { type: "vlan", extra: {} });
  return name;
}

/**
 * VLAN インターフェースを足し、その名前(`親.VLAN ID`)を返す。VLAN ID は 10 から、
 * 名前が使われていない番号にする
 */
export function addVlanInterface(
  t: Topology,
  host: string,
  parent: string,
  catalog: ModelCatalog,
): string | undefined {
  const device = t.devices.get(host);
  if (!device) return undefined;
  const used = usedNames(device, catalog);
  let vid = 10;
  while (used.has(ifNameKey(`${parent}.${vid}`)) && vid < 4094) vid++;
  // 論理的な IF の名前は書いたとおりに保つ(SPEC 4.4)ので、略称にそろえない
  const name = `${parent}.${vid}`;
  device.interfaces.set(name, { type: "vlan", extra: {} });
  return name;
}

// ---------------------------------------------------------------------------
// ラベル(SPEC 7.3・フェーズ4-3 Q1・Q2)
// ---------------------------------------------------------------------------

/** IP の行の書き方。クラスタのネットワークの名前を添えるときに渡す(clusterIpText。フェーズ4-5) */
type IpText = (ip: string) => string;
const plainIp: IpText = (ip) => ip;

/** VLAN インターフェースの IP の行(「vmbr0.10 192.168.10.2/24」) */
function vlanIpLines(
  device: Device,
  onParent: (parent: string | undefined) => boolean,
  ipText: IpText,
): string[] {
  return logicalIfsOf(device, "vlan").flatMap((name) => {
    const info = device.interfaces.get(name);
    if (!info || !onParent(vlanInterface(name, info).parent)) return [];
    return (info.ip ?? []).map((ip) => `${name} ${ipText(ip)}`);
  });
}

/** ブリッジの箱の下に出す行。ブリッジの IP と、ブリッジの上の VLAN インターフェースの IP */
export function bridgeIpLines(device: Device, bridge: string, ipText = plainIp): string[] {
  const key = ifNameKey(bridge);
  return [
    ...(device.interfaces.get(bridge)?.ip ?? []).map(ipText),
    ...vlanIpLines(device, (parent) => parent !== undefined && ifNameKey(parent) === key, ipText),
  ];
}

/**
 * 機器の名前の下に出す行(「Lo0 10.255.0.1/32」の形)。ループバックの IP、bond の IP と、
 * ブリッジ以外(bond・物理的な IF など)の上の VLAN インターフェースの IP
 */
export function deviceIpLines(device: Device, ipText = plainIp): string[] {
  const named = (type: "loopback" | "bond") =>
    logicalIfsOf(device, type).flatMap((name) =>
      (device.interfaces.get(name)?.ip ?? []).map((ip) => `${name} ${ipText(ip)}`),
    );
  const onBridge = (parent: string | undefined) =>
    parent !== undefined && findLogicalIf(device, parent)?.type === "bridge";
  return [
    ...named("loopback"),
    ...named("bond"),
    ...vlanIpLines(device, (parent) => !onBridge(parent), ipText),
  ];
}

/**
 * ブリッジとホストの間の線のラベル(ホスト側)。1 行目にブリッジの members、
 * bond があれば、その下に束ねた IF とモード(「eno1 + eno2(802.3ad)」)。members が無ければ空
 */
export function uplinkLabelLines(
  device: Device,
  bridge: string,
  show: (name: string) => string = (name) => name,
): string[] {
  const members = device.interfaces.get(bridge)?.members ?? [];
  if (members.length === 0) return [];
  const bonds = members.flatMap((member) => {
    const bond = findLogicalIf(device, member);
    if (bond?.type !== "bond" || !bond.info.members?.length) return [];
    const mode = bond.info.bondMode ? `(${bond.info.bondMode})` : "";
    return [`${bond.info.members.map(show).join(" + ")}${mode}`];
  });
  return [members.map(show).join(", "), ...bonds];
}
