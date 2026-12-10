// トポロジを SVG の文字列にする(SVG / PNG の書き出し。将来の CLI の `constella render` でも使う)。
// 見た目はキャンバスに合わせ、ライトテーマ・白背景で描く(フェーズ2-4 Q2)。選択や問題の印は描かない。

import {
  allBridges,
  BRIDGE_BOX,
  endpointNodeId,
  parseBridgeKey,
  parseVnetKey,
  vnetUplinkTarget,
} from "./bridges";
import { bendKey, orientBends } from "./bendKeys";
import {
  type BundleEnds,
  bundleKey,
  bundleLabelSize,
  type BundleLine,
  bundleName,
  type BundleObstacle,
  bundleRings,
  groupBundles,
  lineObstacles,
} from "./bundles";
import { clusterIpText } from "./clusters";
import { combineDiffMarks, type DiffMarkKind } from "./diffMarks";
import { groupFrames, groupKindFilter, groupTitle, hostFrameTitle } from "./groupFrames";
import { resolveGuest } from "./hosts";
import { resolveIcon, ROLE_ICON_SVG, ROLE_ICON_VIEWBOX } from "./icons";
import { type IfLabel, ifLabel, ifLabelLines, interfaceInfo } from "./ifLabel";
import { expandIfName } from "./ifname";
import { labelKey } from "./labelLayout";
import {
  bondOf,
  bridgeIpLines,
  deviceIpLines,
  uplinkLabelLines,
  vlanSettingsOf,
} from "./logicalIfs";
import {
  estimateLabelSize,
  estimateNameWidth,
  type LabeledLine,
  type LabelEnd,
  linkPoints,
  NAME_DETAIL_LINE,
  type NameDetails,
  nameDetails,
  parallelSlots,
  placeEndLabels,
  type Point,
  polylineMidpoint,
  polylinePath,
  selfLoop,
  slotOffset,
} from "./linkGeometry";
import { fanShapes, type LineRoute, straightFanRoutes } from "./fans";
import { ifRangeText, mergeBadge, mergeLinkGroups } from "./linkMerge";
import {
  JUMP_TAG_DETAIL_FONT,
  JUMP_TAG_FONT,
  JUMP_TAG_LINE,
  type JumpLine,
  jumpLabelSlots,
  jumpLayout,
  jumpPoints,
  jumpReach,
  jumpTagCenters,
  jumpTagLines,
  jumpTagSize,
} from "./jumps";
import {
  commonLook,
  isLinkColor,
  LINE_DASHES,
  type LinkLook,
  linkColorValue,
  linkWidthPx,
  lookOf,
  mediaLine,
} from "./linkStyle";
import { linkMedia } from "./media";
import { NOTE_LINE_HEIGHT, NOTE_PADDING, noteBoxSize, noteFontSize, noteLines } from "./notes";
import {
  attachEnds,
  bridgeRouteNode,
  deviceRouteNode,
  orthogonalRoutes,
  type RouteLine,
  type RouteNode,
} from "./orthogonal";
import {
  boxOutline,
  ghostsSvg,
  kindBadge,
  legendSvg,
  linkHalo,
  movedBadge,
  type RenderDiff,
} from "./renderDiff";
import { vnetTagText } from "./sdn";
import type { MediaColors } from "./settings";
import { findModel, resolveLabel, resolveRole } from "./topology";
import type {
  Endpoint,
  GroupKind,
  GuestKind,
  LineStyle,
  Media,
  ModelCatalog,
  Position,
  Role,
  Topology,
} from "./types";

export interface RenderOptions {
  /** layout に座標の無いデバイスの位置(キャンバスの自動配置。キー = デバイスID) */
  fallbackPositions?: ReadonlyMap<string, Position>;
  /** リンク両端の IF 名を描くか(ツールバーの「IF 名」) */
  showIfLabels?: boolean;
  /** IF 名を長い形で描くか(ツールバーの「長い名前」) */
  longIfNames?: boolean;
  /** IF 名の下にトランシーバを描くか(ツールバーの「トランシーバ」) */
  showTransceiver?: boolean;
  /** IF 名の下に IP を描くか(ツールバーの「IP」) */
  showIp?: boolean;
  /** IF 名の下に VLAN を描くか(ツールバーの「VLAN」) */
  showVlan?: boolean;
  /** グループの枠を描くか(ツールバーの「グループ」) */
  showGroups?: boolean;
  /** 枠を描くグループの種類(表示レイヤー。省略すればすべて。種類なし・custom・cluster はいつも描く) */
  groupKinds?: readonly GroupKind[];
  /** ゲスト(VM・コンテナ)とホストの枠を描くか(ツールバーの「ゲスト」) */
  showGuests?: boolean;
  /** 同じ 2 台の間の 2 本以上の線を、1 本にまとめて描くか(ツールバーの「線をまとめる」) */
  mergeLinks?: boolean;
  /** リンクID(SPEC 4.3)を線の真ん中に描くか(ツールバーの「リンクID」) */
  showLinkIds?: boolean;
  /** media ごとの線の既定の色(設定の「線の色」。SPEC 6.1)。書いていない media は既定の色 */
  mediaColors?: MediaColors;
  /** モデルのアイコンの画像(アイコンのフォルダのファイル名 → data: URL。SPEC 5.1)。書き出しに埋め込む */
  iconImages?: ReadonlyMap<string, string>;
  /** 図のまわりの余白 */
  padding?: number;
  /** Git の差分の印・消えたもの・凡例(差分を出しているときの書き出し。SPEC 7.8) */
  diff?: RenderDiff;
}

export interface RenderedSvg {
  svg: string;
  width: number;
  height: number;
}

/** 書き出しの色(App.css のライトテーマと合わせる) */
const THEME = {
  background: "#ffffff",
  panel: "#f6f7f9",
  border: "#d9dce1",
  text: "#1f2328",
  textMuted: "#646b75",
  labelBg: "#ffffff",
  labelBgOpacity: 0.92,
};

const ROLE_COLORS: Record<Role, string> = {
  cloud: "#6e7781",
  router: "#2f6fde",
  firewall: "#cf3d2e",
  l3switch: "#8250df",
  l2switch: "#1a7f37",
  server: "#bf5b00",
  hypervisor: "#6b7f00",
  pc: "#0a7d8c",
  ap: "#b3368f",
  generic: "#57606a",
};

/** media ごとの線の既定の色(App.css の --media-* のライトテーマと合わせる)。線の種類は mediaLine で決まる */
const MEDIA_COLORS: Record<Media, string> = {
  copper: "#8c959f",
  fiber: "#e8822a",
  dac: "#3d7be0",
  wireless: "#8c959f",
  virtual: "#8c959f",
};

/**
 * グループの種類ごとの枠の見た目(Canvas.css と合わせる。フェーズ3-1 Q2)。
 * 拠点は太い実線、ラックは実線、VLAN は破線、サブネットは点線、AS は一点鎖線、
 * クラスタは青緑のやや太い実線(フェーズ4-5)、種類なしは細い実線
 */
const GROUP_STYLES: Record<GroupKind | "none", string> = {
  site: 'stroke="#57606a" stroke-width="2.5" fill="#f6f8fa"',
  rack: 'stroke="#8c959f" stroke-width="1.5" fill="#eef1f4" fill-opacity="0.7"',
  vlan: 'stroke="#8250df" stroke-width="1.5" stroke-dasharray="8 5" fill="#8250df" fill-opacity="0.05"',
  subnet:
    'stroke="#1a7f37" stroke-width="1.5" stroke-dasharray="1 4" stroke-linecap="round" fill="#1a7f37" fill-opacity="0.05"',
  as: 'stroke="#bc4c00" stroke-width="1.5" stroke-dasharray="10 4 2 4" fill="#bc4c00" fill-opacity="0.05"',
  cluster: 'stroke="#1b7c83" stroke-width="2" fill="#1b7c83" fill-opacity="0.05"',
  custom: 'stroke="#8c959f" stroke-width="1" fill="none"',
  none: 'stroke="#8c959f" stroke-width="1" fill="none"',
};

/** ホストの枠(Canvas.css と合わせる) */
const HOST_FRAME_STYLE = 'stroke="#6b7f00" stroke-width="1.5" fill="#6b7f00" fill-opacity="0.05"';
const HOST_FRAME_TEXT_COLOR = "#6b7f00";

/** ゲストの印(アイコンの右上に重ねる。Canvas.css の .device-guest-badge と合わせる) */
const GUEST_BADGE_TEXT: Record<GuestKind, string> = { vm: "VM", container: "CT" };

const GROUP_TEXT_COLORS: Record<GroupKind | "none", string> = {
  site: "#424a53",
  rack: "#57606a",
  vlan: "#8250df",
  subnet: "#1a7f37",
  as: "#bc4c00",
  cluster: "#1b7c83",
  custom: "#57606a",
  none: "#57606a",
};

const FONT = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Segoe UI", sans-serif';
const MONO_FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

// デバイスの大きさ(Canvas.css の .device-node と合わせる)。座標はノードの左上
const NODE_WIDTH = 96;
const ICON_BOX = 52;
const ICON_SIZE = 34;
const NAME_TOP = ICON_BOX + 4;
const NAME_HEIGHT = 18;
const NAME_FONT = 12;

/** 小さな印(ゲストの VM / CT、ブリッジの VLAN)。箱の右上の角(right, top)に重ねる */
function badge(right: number, top: number, text: string, bounds: Bounds): string {
  const width = Math.max(20, 8 + text.length * 6);
  const height = 13;
  const x = right - width + 9;
  const y = top - 6;
  bounds.add(x, y, x + width, y + height);
  return (
    `<rect x="${n(x)}" y="${n(y)}" width="${width}" height="${height}" rx="4" ` +
    `fill="${THEME.labelBg}" stroke="${THEME.border}"/>` +
    `<text x="${n(x + width / 2)}" y="${n(y + height / 2 + 9 * 0.35)}" text-anchor="middle" ` +
    `font-family="${escapeXml(FONT)}" font-size="9" font-weight="700" fill="${THEME.textMuted}">${text}</text>`
  );
}

/** ノードの左上の座標から、アイコンの中心へ(キャンバスのリンクの端と同じ点) */
function iconCenter(p: Position): Point {
  return { x: p.x + NODE_WIDTH / 2, y: p.y + ICON_BOX / 2 };
}

/** ブリッジの箱の中心(キャンバスと同じ点) */
function bridgeCenter(p: Position): Point {
  return { x: p.x + NODE_WIDTH / 2, y: p.y + BRIDGE_BOX.height / 2 };
}

/**
 * ブリッジ・VNet の箱。名前を中に、印(VLAN aware なら「VLAN」、VNet なら「VNet」)を右上に、
 * 下の行(ブリッジは IP、VNet は tag と subnets)を下に描く(Canvas.css の .bridge-node と合わせる)
 */
function bridgeSvg(
  name: string,
  badgeText: string | undefined,
  pos: Position,
  lines: readonly string[],
  bounds: Bounds,
): string {
  const x = pos.x + (NODE_WIDTH - BRIDGE_BOX.width) / 2;
  const center = bridgeCenter(pos);
  bounds.add(x, pos.y, x + BRIDGE_BOX.width, pos.y + BRIDGE_BOX.height);
  return (
    `<g>` +
    `<rect x="${n(x)}" y="${n(pos.y)}" width="${BRIDGE_BOX.width}" height="${BRIDGE_BOX.height}" rx="6" ` +
    `fill="${THEME.panel}" stroke="${HOST_FRAME_TEXT_COLOR}" stroke-width="1.5"/>` +
    `<text x="${n(center.x)}" y="${n(center.y + 11 * 0.35)}" text-anchor="middle" ` +
    `font-family="${escapeXml(MONO_FONT)}" font-size="11" fill="${THEME.text}">${escapeXml(name)}</text>` +
    (badgeText ? badge(x + BRIDGE_BOX.width, pos.y, badgeText, bounds) : "") +
    lines
      .map((line, i) =>
        label(
          { x: center.x, y: pos.y + BRIDGE_BOX.height + 9 + i * 14 },
          line,
          { width: estimateLabelSize(line).width, height: 14 },
          { font: MONO_FONT, fontSize: 10, color: THEME.textMuted, border: false },
          bounds,
        ),
      )
      .join("") +
    `</g>`
  );
}

/** SVG の文字や属性に入れるため、特別な意味のある文字を置き換える */
export function escapeXml(text: string): string {
  return text
    .split("&")
    .join("&amp;")
    .split("<")
    .join("&lt;")
    .split(">")
    .join("&gt;")
    .split('"')
    .join("&quot;");
}

const n = (v: number) => String(Math.round(v * 10) / 10);

/** 描いたものの範囲 */
class Bounds {
  left = Infinity;
  top = Infinity;
  right = -Infinity;
  bottom = -Infinity;

  add(x0: number, y0: number, x1: number, y1: number): void {
    this.left = Math.min(this.left, x0);
    this.top = Math.min(this.top, y0);
    this.right = Math.max(this.right, x1);
    this.bottom = Math.max(this.bottom, y1);
  }

  get empty(): boolean {
    return this.left > this.right;
  }
}

/** 背景付きのラベル(中心が at) */
function label(
  at: Point,
  text: string,
  size: { width: number; height: number },
  style: { font: string; fontSize: number; color: string; border: boolean; bold?: boolean },
  bounds: Bounds,
): string {
  const x = at.x - size.width / 2;
  const y = at.y - size.height / 2;
  bounds.add(x, y, x + size.width, y + size.height);
  const border = style.border ? ` stroke="${THEME.border}"` : "";
  return (
    `<rect x="${n(x)}" y="${n(y)}" width="${n(size.width)}" height="${n(size.height)}" rx="3" ` +
    `fill="${THEME.labelBg}" fill-opacity="${THEME.labelBgOpacity}"${border}/>` +
    `<text x="${n(at.x)}" y="${n(at.y + style.fontSize * 0.35)}" text-anchor="middle" ` +
    `font-family="${escapeXml(style.font)}" font-size="${style.fontSize}"` +
    `${style.bold ? ' font-weight="600"' : ""} fill="${style.color}">${escapeXml(text)}</text>`
  );
}

/** IF 名ラベル。IF 名の下に IP・VLAN を 1 行ずつ、薄い色で描く(キャンバスと同じ形) */
function ifLabelSvg(at: Point, ifLabelValue: IfLabel, bounds: Bounds): string {
  const lines = ifLabelLines(ifLabelValue);
  const size = estimateLabelSize(lines);
  const x = at.x - size.width / 2;
  const y = at.y - size.height / 2;
  bounds.add(x, y, x + size.width, y + size.height);
  const lineHeight = (size.height - 2) / lines.length;
  const text = lines
    .map((line, i) => {
      const muted = ifLabelValue.name === undefined || i > 0;
      const baseline = y + 1 + lineHeight * (i + 0.5) + 10 * 0.35;
      return (
        `<text x="${n(at.x)}" y="${n(baseline)}" text-anchor="middle" ` +
        `font-family="${escapeXml(MONO_FONT)}" font-size="10" ` +
        `fill="${muted ? THEME.textMuted : THEME.text}">${escapeXml(line)}</text>`
      );
    })
    .join("");
  return (
    `<rect x="${n(x)}" y="${n(y)}" width="${n(size.width)}" height="${n(size.height)}" rx="3" ` +
    `fill="${THEME.labelBg}" fill-opacity="${THEME.labelBgOpacity}" stroke="${THEME.border}"/>` +
    text
  );
}

/** 飛び先表示の札(SPEC 7.3)。角の丸い箱に相手の名前(その下に、リンクのラベル)。枠は線の色 */
function jumpTagSvg(at: Point, lines: readonly string[], color: string, bounds: Bounds): string {
  const size = jumpTagSize(lines);
  const x = at.x - size.width / 2;
  const y = at.y - size.height / 2;
  bounds.add(x, y, x + size.width, y + size.height);
  const top = at.y - (lines.length * JUMP_TAG_LINE) / 2;
  const text = lines
    .map((line, i) => {
      const size = i === 0 ? JUMP_TAG_FONT : JUMP_TAG_DETAIL_FONT;
      const baseline = top + JUMP_TAG_LINE * (i + 0.5) + size * 0.35;
      return (
        `<text x="${n(at.x)}" y="${n(baseline)}" text-anchor="middle" ` +
        `font-family="${escapeXml(FONT)}" font-size="${size}"` +
        `${i === 0 ? ' font-weight="600"' : ""} fill="${i === 0 ? THEME.text : THEME.textMuted}">` +
        `${escapeXml(line)}</text>`
      );
    })
    .join("");
  return (
    `<rect x="${n(x)}" y="${n(y)}" width="${n(size.width)}" height="${n(size.height)}" ` +
    `rx="${n(Math.min(9, size.height / 2))}" fill="${THEME.labelBg}" stroke="${color}" stroke-width="1.5"/>` +
    text
  );
}

/** media の線の色。設定(SPEC 6.1)で変えていればその色(決まった色はライトテーマの値)、無ければ既定の色 */
function mediaColor(media: Media, colors: MediaColors): string {
  const color = colors[media];
  return color !== undefined && isLinkColor(color) ? linkColorValue(color) : MEDIA_COLORS[media];
}

/** 線の色と種類の属性 */
function colorDashAttrs(color: string, line: LineStyle): string {
  const dash = LINE_DASHES[line];
  return (
    `stroke="${color}"` +
    (dash ? ` stroke-dasharray="${dash}"` : "") +
    (line === "dotted" ? ' stroke-linecap="round"' : "")
  );
}

/** 線の色。見た目(SPEC 4.3)に色を書いていればその色、無ければ media の色 */
function lookColor(media: Media, look: LinkLook, colors: MediaColors): string {
  return look.color === undefined ? mediaColor(media, colors) : linkColorValue(look.color);
}

/** 線の太さ・色・種類の属性。見た目(SPEC 4.3)を書いていない項目は media から決める。まとめた線は太くする */
function strokeAttrs(media: Media, look: LinkLook, merged: boolean, colors: MediaColors): string {
  const width = n(linkWidthPx(look.width, merged));
  const line = look.line ?? mediaLine(media);
  return `stroke-width="${width}" ${colorDashAttrs(lookColor(media, look, colors), line)}`;
}

/** ブリッジとホストの間の線(SPEC 7.3) */
interface Uplink {
  id: string;
  /** ブリッジの箱の ID */
  key: string;
  host: string;
  bridge: string;
  target: string;
  vnet: boolean;
}

/**
 * 図全体を SVG にする。座標の無い(fallbackPositions にも無い)デバイスと、そこにつながるリンクは描かない
 */
export function renderSvg(
  t: Topology,
  catalog: ModelCatalog,
  options: RenderOptions = {},
): RenderedSvg {
  const labelOptions = {
    showIfName: options.showIfLabels ?? true,
    longIfNames: options.longIfNames ?? false,
    showTransceiver: options.showTransceiver ?? true,
    showIp: options.showIp ?? true,
    showVlan: options.showVlan ?? true,
  };
  const padding = options.padding ?? 24;
  const bounds = new Bounds();
  const diff = options.diff;
  // 線の既定の色(設定。SPEC 6.1)
  const colors = options.mediaColors ?? {};
  const stroke = (media: Media, look: LinkLook = {}, merged = false) =>
    strokeAttrs(media, look, merged, colors);

  // ゲストを隠すときは、ゲストとそこにつながるリンクを描かない(SPEC 7.3)
  const showGuests = options.showGuests ?? true;
  const positions = new Map<string, Position>();
  for (const [id, device] of t.devices) {
    if (!showGuests && resolveGuest(device, catalog) !== undefined) continue;
    const pos = t.layout.get(id) ?? options.fallbackPositions?.get(id);
    if (pos) positions.set(id, pos);
  }
  // ブリッジ(箱の ID がキー)。ゲストを隠すときは描かない(SPEC 7.3)
  if (showGuests) {
    for (const { key, host } of allBridges(t)) {
      const pos = t.layout.get(key) ?? options.fallbackPositions?.get(key);
      if (pos && positions.has(host)) positions.set(key, pos);
    }
  }
  const centerOf = (id: string) => {
    const pos = positions.get(id) as Position;
    return parseBridgeKey(id) ? bridgeCenter(pos) : iconCenter(pos);
  };

  // グループとホストの枠(いちばん下。外側の枠から描く)。ラベルは背景を付けて線より手前に描く(キャンバスと同じ)。
  // ホストの枠は「グループ」の表示に関係なく、ゲストを描くときに描く
  const frames: string[] = [];
  const frameLabels: string[] = [];
  const kindFilter = options.groupKinds ? groupKindFilter(options.groupKinds) : undefined;
  const visible = (options.showGroups ?? true) ? kindFilter : () => false;
  for (const frame of groupFrames(t, (id) => positions.get(id), visible)) {
    const kind = frame.type === "host" ? undefined : (frame.group.kind ?? "none");
    bounds.add(frame.x, frame.y, frame.x + frame.width, frame.y + frame.height);
    frames.push(
      `<rect x="${n(frame.x)}" y="${n(frame.y)}" width="${n(frame.width)}" height="${n(frame.height)}" ` +
        `rx="10" ${kind ? GROUP_STYLES[kind] : HOST_FRAME_STYLE}/>`,
    );
    // 差分の印(SPEC 7.8): 枠の線とは別の、太い半透明の線と、ラベルの左上の「＋」「～」
    const groupMark = frame.type === "group" ? diff?.marks.groups.get(frame.group.uid) : undefined;
    if (groupMark) {
      const path =
        `M${n(frame.x + 10)} ${n(frame.y)}H${n(frame.x + frame.width - 10)}` +
        `A10 10 0 0 1 ${n(frame.x + frame.width)} ${n(frame.y + 10)}V${n(frame.y + frame.height - 10)}` +
        `A10 10 0 0 1 ${n(frame.x + frame.width - 10)} ${n(frame.y + frame.height)}H${n(frame.x + 10)}` +
        `A10 10 0 0 1 ${n(frame.x)} ${n(frame.y + frame.height - 10)}V${n(frame.y + 10)}` +
        `A10 10 0 0 1 ${n(frame.x + 10)} ${n(frame.y)}Z`;
      frames.push(linkHalo(path, groupMark.kind, 8));
    }
    const title =
      frame.type === "host" ? hostFrameTitle(t, catalog, frame) : groupTitle(frame.group);
    const size = { width: estimateNameWidth(title), height: 16 };
    const color = kind ? GROUP_TEXT_COLORS[kind] : HOST_FRAME_TEXT_COLOR;
    frameLabels.push(
      label(
        { x: frame.x + 8 + size.width / 2, y: frame.y + 4 + size.height / 2 },
        title,
        size,
        { font: FONT, fontSize: 11, color, border: false, bold: true },
        bounds,
      ),
    );
    if (groupMark) frameLabels.push(kindBadge(frame.x - 2, frame.y - 3, groupMark.kind, bounds));
  }

  // リンク(線は下、ラベルはデバイスより上に描く。キャンバスと同じ重なり)。
  // ブリッジへのリンクはブリッジの箱につなぎ、ブリッジ側の端には IF 名を出さない(SPEC 7.3)
  // 束ねた線(SPEC 7.3)は隣り合うように並べる
  const drawable = groupBundles(
    t.links.flatMap((link) => {
      if (!link.a || !link.b) return [];
      const na = endpointNodeId(t, link.a);
      const nb = endpointNodeId(t, link.b);
      if (!positions.has(na) || !positions.has(nb)) return [];
      const bundle: BundleEnds = {
        a: na,
        b: nb,
        aBond: bondOf(t.devices.get(link.a.device), link.a.iface),
        bBond: bondOf(t.devices.get(link.b.device), link.b.iface),
      };
      return [{ link, a: link.a, b: link.b, na, nb, bundle }];
    }),
    ({ bundle }) => bundleKey(bundle),
  );
  // まとめ表示(SPEC 7.3)では、同じ 2 台の間の 2 本以上の線を 1 本にする(組の最初の線で描く)
  const items = (
    options.mergeLinks
      ? mergeLinkGroups(drawable, ({ na, nb }) => ({ a: na, b: nb }))
      : drawable.map((d) => [d])
  ).map((members) => ({ ...members[0], members }));
  const slots = parallelSlots(
    items.map(({ link, na, nb }) => ({ id: link.id, source: na, target: nb })),
  );
  const lines: string[] = [];
  const linkLabels: string[] = [];
  const nameWidthOf = (id: string) => {
    const device = t.devices.get(id);
    return device ? estimateNameWidth(resolveLabel(device)) : undefined;
  };
  // IP の行には、クラスタのネットワークの名前を添える(SPEC 4.6・フェーズ4-5)
  const ipText = clusterIpText(t);
  // ホストの名前の下に出す行(bond などの IP。フェーズ4-3 Q1)。リンクのラベルはこの行も避ける
  const ipLinesOf = (id: string) => {
    const device = t.devices.get(id);
    return labelOptions.showIp && device ? deviceIpLines(device, ipText(id)) : [];
  };
  const detailsOf = (id: string): NameDetails | undefined => nameDetails(ipLinesOf(id));
  // ブリッジの箱の下の行(ブリッジは IP、VNet は tag と subnets)
  const bridgeLinesOf = (id: string): string[] => {
    const vnet = parseVnetKey(t, id);
    if (vnet) {
      const tag = labelOptions.showVlan ? vnetTagText(t, vnet.vnet) : undefined;
      const subnets = labelOptions.showIp ? (t.sdn.vnets.get(vnet.vnet)?.subnets ?? []) : [];
      return [...(tag ? [tag] : []), ...subnets];
    }
    const bridge = parseBridgeKey(id);
    const host = bridge && t.devices.get(bridge.host);
    return labelOptions.showIp && bridge && host
      ? bridgeIpLines(host, bridge.bridge, ipText(bridge.host))
      : [];
  };
  // 直角の線(SPEC 7.3)の道筋は、全部の線をまとめて決める(キャンバスと同じ線を同じ順に渡す)
  const routeNodes = new Map<string, RouteNode>();
  for (const [id, pos] of positions) {
    routeNodes.set(
      id,
      parseBridgeKey(id)
        ? bridgeRouteNode(bridgeCenter(pos), bridgeLinesOf(id).length)
        : deviceRouteNode(iconCenter(pos), detailsOf(id)),
    );
  }
  const orthogonal = t.routing === "orthogonal";
  const bentKey = (na: string, nb: string) => {
    const key = bendKey(na, nb);
    return key !== undefined && t.bends.has(key);
  };
  // 飛び先表示にする線(SPEC 7.3)。道筋は今までどおり決め、両端だけを描く
  const jumpKey = (na: string, nb: string) => {
    const key = bendKey(na, nb);
    return key !== undefined && t.jumps.has(key);
  };
  // 札に出す名前(デバイスは名前、ブリッジの箱は「ホスト:ブリッジ名」)
  const nodeName = (id: string): string => {
    const device = t.devices.get(id);
    return device ? resolveLabel(device) : id;
  };
  // ブリッジとホストの間の線(target はホスト。VNet の箱からは、ゾーンのブリッジの箱かホスト)
  const uplinks = allBridges(t).flatMap(({ key, host, bridge, vnet }): Uplink[] => {
    if (!positions.has(key)) return [];
    if (vnet) {
      const target = vnetUplinkTarget(t, host, bridge);
      return target !== undefined && positions.has(target)
        ? [{ id: `uplink:${key}`, key, host, bridge, target, vnet }]
        : [];
    }
    const members = t.devices.get(host)?.interfaces.get(bridge)?.members ?? [];
    return members.length > 0 && positions.has(host)
      ? [{ id: `uplink:${key}`, key, host, bridge, target: host, vnet }]
      : [];
  });
  // ブリッジの箱の側には IF 名ラベルが付かない(ブリッジとホストの間の線は、ホストの側だけ)。
  // まとめ表示では、リンクの線を幹にまとめる(SPEC 7.3。まっすぐの線の図では、幹にまとめた線だけ道筋がある)
  const linkRouteLines = items.flatMap(({ link, a, b, na, nb }): RouteLine[] =>
    na === nb || bentKey(na, nb)
      ? []
      : [
          {
            id: link.id,
            a: na,
            b: nb,
            labeled: { a: na === a.device, b: nb === b.device },
            // 飛び先表示の線は、幹にまとめない
            mergeable: !jumpKey(na, nb),
          },
        ],
  );
  const mergeLinks = options.mergeLinks ?? false;
  const routes: ReadonlyMap<string, LineRoute> = orthogonal
    ? orthogonalRoutes(
        [
          ...linkRouteLines,
          ...uplinks.map(({ id, key, target, vnet }) => ({
            id,
            a: key,
            b: target,
            labeled: { a: false, b: !vnet },
          })),
        ],
        routeNodes,
        { fans: mergeLinks },
      )
    : mergeLinks
      ? straightFanRoutes(linkRouteLines, routeNodes)
      : new Map();
  // 両端の IF 名ラベルは、線を全部集めてから置く(同じデバイスに付くラベルを重ねない。SPEC 7.3)。
  // 手で動かしたラベルは、その位置に置く(key はラベルの位置のキー。ブリッジ側の端には無い)
  const labeled: { line: LabeledLine; a?: IfLabel; b?: IfLabel }[] = [];
  const labelEnd = (
    node: string,
    center: Point,
    text: readonly string[],
    key?: string,
  ): LabelEnd => ({
    node,
    center,
    text,
    nameWidth: nameWidthOf(node),
    details: detailsOf(node),
    offset: key === undefined ? undefined : t.labelLayout.get(key),
  });
  const linkEndKey = (ep: Endpoint, node: string) =>
    node === ep.device ? labelKey(ep.device, ep.iface) : undefined;
  const show = (name: string) => (labelOptions.longIfNames ? expandIfName(name) : name);
  const bundleLines: BundleLine[] = [];
  const obstacles: BundleObstacle[] = [];
  // 飛び先表示の線(labeled の何番目か)と、2 台の組ごとの札の中身(リンクのラベルと、まとめた本数)
  const jumpItems: {
    index: number;
    id: string;
    a: string;
    b: string;
    points: Point[];
    tags: { a?: Point; b?: Point };
    media: Media;
    look: LinkLook;
    merged: boolean;
    diff: DiffMarkKind | undefined;
  }[] = [];
  const jumpGroups = new Map<string, { labels: (string | undefined)[]; merged: number }>();
  for (const { link, a, b, na, nb, bundle, members } of items) {
    const slot = slots.get(link.id) ?? { index: 0, count: 1 };
    const ca = centerOf(na);
    const cb = centerOf(nb);
    const merged = members.length > 1;
    const jump = na !== nb && jumpKey(na, nb);
    // 差分の印(SPEC 7.8)。まとめた線・飛び先表示は、メンバーの印をまとめる
    const linkMark = diff
      ? combineDiffMarks(members.map((m) => diff.marks.links.get(m.link.id)?.kind))
      : undefined;
    const route = na === nb ? undefined : routes.get(link.id);
    // 幹にまとめた線(SPEC 7.3)。根元の端のラベルは、幹の根元にまとめて出す
    const fan = route?.fan;
    // 束ねている bond があれば、IF 名の下に添える(フェーズ4-3 Q2)。
    // まとめた線の端には、IF 名を範囲で出す(Gi0/1-4。IP などの行は出さない)
    const endLabel = (ep: typeof a, node: string, end: "a" | "b"): IfLabel | undefined => {
      if (node !== ep.device || fan?.hub === end) return undefined;
      if (merged) {
        if (!labelOptions.showIfName) return undefined;
        const names = members.map((m) => (m.na === node ? m.a.iface : m.b.iface));
        return { name: ifRangeText(names.map(show)), details: [] };
      }
      const device = t.devices.get(ep.device);
      const info = interfaceInfo(device, ep.iface);
      return ifLabel(
        ep.iface,
        info,
        labelOptions,
        bondOf(device, ep.iface),
        info?.ip?.map(ipText(ep.device)),
        vlanSettingsOf(device, ep.iface)?.info,
      );
    };
    const aLabel = endLabel(a, na, "a");
    const bLabel = endLabel(b, nb, "b");
    const aLines = aLabel ? ifLabelLines(aLabel) : [];
    const bLines = bLabel ? ifLabelLines(bLabel) : [];
    let path: string;
    let center: Point;
    if (na === nb) {
      const loop = selfLoop(ca, slot.index, link.label, { a: aLines, b: bLines });
      path = loop.path;
      center = loop.label;
      if (aLabel) linkLabels.push(ifLabelSvg(loop.labelA, aLabel, bounds));
      if (bLabel) linkLabels.push(ifLabelSvg(loop.labelB, bLabel, bounds));
      // 輪の制御点の範囲(曲線はこの内側に収まる)
      const width = 46 + slot.index * 22;
      const height = 12 + slot.index * 18 + 18 + slot.index * 14;
      bounds.add(ca.x, ca.y - height, ca.x + 26 + width, ca.y + height);
    } else {
      const reversed = na > nb;
      // 曲げた線は、曲げる点を順に通る折れ線(SPEC 7.3)。同じ 2 台の間の線は同じ点を通り、平行にずらす。
      // 直角の線の図では、曲げていない線は自動の道筋にし、曲げた線の端はアイコンからまっすぐ出す
      const key = bendKey(na, nb);
      const via = key === undefined ? [] : orientBends(t.bends.get(key) ?? [], na, nb);
      const bent = linkPoints(ca, cb, via, slotOffset(slot), reversed);
      const points =
        route?.points ??
        (orthogonal
          ? attachEnds(bent, routeNodes.get(na) as RouteNode, routeNodes.get(nb) as RouteNode)
          : bent);
      // 幹にまとめた線は、枝だけを描く(幹と横の線は、あとでまとめて 1 回描く)
      const drawn = fan ? fan.branch : points;
      path = polylinePath(drawn, n);
      center = polylineMidpoint(drawn);
      // 飛び先表示の線は、描く両端だけを図の範囲に入れる(あとで)
      if (!jump) for (const p of points) bounds.add(p.x, p.y, p.x, p.y);
      // まとめた線と飛び先表示の線には、束ねた線の輪を描かない(まとめた線は、真ん中の文字に束の名前を添える)
      const inBundle = merged || jump ? undefined : bundleKey(bundle);
      if (inBundle !== undefined) {
        bundleLines.push({ id: link.id, bundle: inBundle, name: bundleName(bundle, show), points });
      }
      // 飛び先表示の線で札を動かした端は、アイコンから札へまっすぐ向かう線にして、ラベルもそれに沿って置く
      const tags = jump
        ? jumpTagCenters(t.jumps.get(key ?? ""), { node: na, center: ca }, { node: nb, center: cb })
        : {};
      const moved = tags.a !== undefined || tags.b !== undefined;
      const jumpLine = moved
        ? jumpPoints(points, { a: ca, b: cb }, tags, slotOffset(slot))
        : points;
      labeled.push({
        line: {
          // まとめた線の端のラベルは、手で動かせない(1 本ずつのラベルの位置は使わない)
          a: labelEnd(na, ca, aLines, merged ? undefined : linkEndKey(a, na)),
          b: labelEnd(nb, cb, bLines, merged ? undefined : linkEndKey(b, nb)),
          slot,
          reversed,
          via,
          ...(orthogonal || fan || moved ? { points: jumpLine } : {}),
          ...(route?.ends ? { ends: jumpLabelSlots(route.ends, tags, slot) ?? route.ends } : {}),
        },
        a: aLabel,
        b: bLabel,
      });
      if (jump) {
        const medias = new Set(members.map((m) => linkMedia(m.link, t, catalog)));
        jumpItems.push({
          index: labeled.length - 1,
          id: link.id,
          a: na,
          b: nb,
          points: jumpLine,
          tags,
          // まとめた線は太くする。線の種類が混ざっていれば、銅線の色の実線。
          // 見た目は、まとめた線すべてで同じ項目だけを使う
          media: medias.size === 1 ? [...medias][0] : "copper",
          look: commonLook(members.map((m) => lookOf(m.link))),
          merged,
          diff: linkMark,
        });
        const pair = key ?? "";
        const group = jumpGroups.get(pair) ?? { labels: [], merged: 1 };
        if (merged) group.merged = members.length;
        else {
          // 札には、リンクID(表示するとき)とリンクのラベルを添える
          if (options.showLinkIds) group.labels.push(link.linkId);
          group.labels.push(link.label);
        }
        jumpGroups.set(pair, group);
        continue;
      }
    }
    if (linkMark) lines.push(linkHalo(path, linkMark, merged ? 13 : 10));
    if (merged) {
      // まとめた線は太くする。線の種類が混ざっていれば、銅線と同じ灰色の実線
      const medias = new Set(members.map((m) => linkMedia(m.link, t, catalog)));
      const media = medias.size === 1 ? [...medias][0] : "copper";
      const look = commonLook(members.map((m) => lookOf(m.link)));
      lines.push(`<path d="${path}" fill="none" ${stroke(media, look, true)}/>`);
      const text = mergeBadge(
        members.map((m) =>
          bundleKey(m.bundle) === undefined ? undefined : bundleName(m.bundle, show),
        ),
      );
      const size = estimateLabelSize(text);
      const style = { font: FONT, fontSize: 11, color: THEME.text, border: true, bold: true };
      linkLabels.push(label(center, text, size, style, bounds));
      obstacles.push({ center, ...size });
      continue;
    }
    lines.push(
      `<path d="${path}" fill="none" ${stroke(linkMedia(link, t, catalog), lookOf(link))}/>`,
    );
    // 線の真ん中に、リンクID(表示するとき)とリンクのラベルを縦に並べる(ID が上)
    const linkId = options.showLinkIds ? link.linkId : undefined;
    const idSize = linkId === undefined ? undefined : estimateLabelSize(linkId);
    const labelSize = link.label ? estimateLabelSize(link.label) : undefined;
    if (linkId !== undefined && idSize) {
      const at = labelSize ? { x: center.x, y: center.y - labelSize.height / 2 } : center;
      const style = { font: MONO_FONT, fontSize: 10, color: THEME.text, border: false };
      linkLabels.push(label(at, linkId, idSize, style, bounds));
      obstacles.push({ center: at, ...idSize });
    }
    if (link.label && labelSize) {
      const at = idSize ? { x: center.x, y: center.y + idSize.height / 2 } : center;
      const style = { font: FONT, fontSize: 11, color: THEME.textMuted, border: false };
      linkLabels.push(label(at, link.label, labelSize, style, bounds));
      obstacles.push({ center: at, ...labelSize });
    }
  }

  // ブリッジとホストの間の線(点線)。ホスト側に、ブリッジの members(bond なら束ねた IF とモードも)を出す
  // (SPEC 7.3・フェーズ4-3 Q2)
  for (const { id, key, host, bridge, target, vnet } of uplinks) {
    const from = centerOf(key);
    const to = centerOf(target);
    const route = routes.get(id);
    const points = route?.points ?? [from, to];
    for (const p of points) bounds.add(p.x, p.y, p.x, p.y);
    lines.push(
      `<path d="${polylinePath(points, n)}" fill="none" stroke-width="2" ${colorDashAttrs(mediaColor("virtual", colors), "dotted")}/>`,
    );
    // VNet の箱からは、ゾーンのブリッジの箱かホストへ、ラベル無しで引く(フェーズ4-6 Q2)
    if (vnet) continue;
    const device = t.devices.get(host);
    const text = device ? uplinkLabelLines(device, bridge, show) : [];
    if (labelOptions.showIfName && text.length > 0) {
      labeled.push({
        line: {
          a: labelEnd(key, from, []),
          b: labelEnd(host, to, text, labelKey(host, bridge)),
          ...(route ? { points, ends: route.ends } : {}),
        },
        b: { name: text[0], details: text.slice(1) },
      });
    }
  }
  // 幹と横の線(まとめ表示。SPEC 7.3)。線の種類が混ざっていれば、銅線と同じ灰色の実線。
  // 分かれ目に点を打ち、幹の根元に、根元のノードの IF 名を範囲で出す
  const itemById = new Map(items.map((item) => [item.link.id, item]));
  for (const shape of fanShapes(routes)) {
    const fanItems = shape.lines.flatMap((id) => itemById.get(id) ?? []);
    const links = fanItems.flatMap((item) => item.members);
    const medias = new Set(links.map((m) => linkMedia(m.link, t, catalog)));
    const media = medias.size === 1 ? [...medias][0] : "copper";
    // 幹の見た目は、幹にまとめた線すべてで同じ項目だけを使う(太さは 1 本ずつの線と同じ)
    const look = commonLook(links.map((m) => lookOf(m.link)));
    const color = lookColor(media, look, colors);
    for (const part of [shape.trunk, shape.bus]) {
      if (!part) continue;
      for (const p of part) bounds.add(p.x, p.y, p.x, p.y);
      lines.push(`<path d="${polylinePath(part, n)}" fill="none" ${stroke(media, look)}/>`);
    }
    for (const dot of shape.dots) {
      lines.push(`<circle cx="${n(dot.x)}" cy="${n(dot.y)}" r="3.5" fill="${color}"/>`);
    }
    const names = links.flatMap((m) => {
      const ep = m.na === shape.node ? m.a : m.b;
      return ep.device === shape.node ? [ep.iface] : [];
    });
    if (!labelOptions.showIfName || names.length === 0) continue;
    const text = ifRangeText(names.map(show));
    labeled.push({
      line: {
        a: labelEnd(shape.node, centerOf(shape.node), [text]),
        b: { node: `fan:${shape.key}`, center: shape.trunk[1], text: [] },
        points: shape.trunk,
        ...(shape.slot ? { ends: { a: shape.slot, b: { index: 0, count: 1 } } } : {}),
      },
      a: { name: text, details: [] },
    });
  }

  const ends = placeEndLabels(labeled.map(({ line }) => line));
  labeled.forEach(({ line, a, b }, i) => {
    if (a) linkLabels.push(ifLabelSvg(ends[i].a, a, bounds));
    if (b) linkLabels.push(ifLabelSvg(ends[i].b, b, bounds));
    obstacles.push(...lineObstacles(line, ends[i]));
  });

  // 飛び先表示の線(SPEC 7.3)。両端を IF 名ラベルの少し先まで描き、その先に相手の名前の札を出す
  const jumpLines = jumpItems.map(({ index, id, a, b, points, tags }): JumpLine => {
    const { line } = labeled[index];
    return {
      id,
      a,
      b,
      points,
      tags,
      reach: {
        a: jumpReach(points, line.a, ends[index].a),
        b: jumpReach([...points].reverse(), line.b, ends[index].b),
      },
    };
  });
  const tagLines = (node: string, partner: string) => {
    const group = jumpGroups.get(bendKey(node, partner) ?? "");
    return jumpTagLines(nodeName(partner), group?.labels ?? [], group?.merged);
  };
  const jumps = jumpLayout(jumpLines, (node, partner) => jumpTagSize(tagLines(node, partner)));
  for (const { id, media, look, merged, diff: mark } of jumpItems) {
    for (const part of Object.values(jumps.stubs.get(id) ?? {})) {
      for (const p of part) bounds.add(p.x, p.y, p.x, p.y);
      const path = polylinePath(part, n);
      if (mark) lines.push(linkHalo(path, mark, merged ? 13 : 10));
      lines.push(`<path d="${path}" fill="none" ${stroke(media, look, merged)}/>`);
    }
  }
  // 札の枠は、札にまとめた線の色(線の種類が混ざっていれば銅線の色。色は、すべての線で同じときだけ)
  const jumpById = new Map(jumpItems.map((item) => [item.id, item]));
  for (const tag of jumps.tags) {
    const text = tagLines(tag.node, tag.partner);
    const members = tag.lines.flatMap((id) => jumpById.get(id) ?? []);
    const medias = new Set(members.map((item) => item.media));
    const media = medias.size === 1 ? [...medias][0] : "copper";
    const look = commonLook(members.map((item) => item.look));
    linkLabels.push(jumpTagSvg(tag.at, text, lookColor(media, look, colors), bounds));
    obstacles.push({ center: tag.at, ...jumpTagSize(text) });
  }

  // 束ねた線を囲む輪と、その名前(名前は「IF 名」の表示に従う。SPEC 7.3)
  for (const ring of bundleRings(bundleLines, obstacles)) {
    const { center, rx, ry } = ring;
    lines.push(
      `<ellipse cx="${n(center.x)}" cy="${n(center.y)}" rx="${n(rx)}" ry="${n(ry)}" ` +
        `transform="rotate(${n(ring.angle)} ${n(center.x)} ${n(center.y)})" ` +
        `fill="none" stroke="${THEME.textMuted}" stroke-width="1.5"/>`,
    );
    bounds.add(center.x - rx, center.y - rx, center.x + rx, center.y + rx);
    if (!labelOptions.showIfName) continue;
    const style = { font: FONT, fontSize: 10, color: THEME.textMuted, border: false };
    linkLabels.push(label(ring.label, ring.name, bundleLabelSize(ring.name), style, bounds));
  }

  // テキスト(SPEC 7.7)。線の上・機器の下に、うすい背景を付けて描く(行の頭の空白も残す)
  const notes = t.notes.flatMap((note) => {
    if (note.text === "") return [];
    const box = noteBoxSize(note);
    const font = noteFontSize(note);
    const lineHeight = font * NOTE_LINE_HEIGHT;
    bounds.add(note.x, note.y, note.x + box.width, note.y + box.height);
    const text = noteLines(note.text)
      .map(
        (line, i) =>
          `<text x="${n(note.x + NOTE_PADDING.x)}" ` +
          `y="${n(note.y + NOTE_PADDING.y + lineHeight * (i + 0.5) + font * 0.35)}" ` +
          `xml:space="preserve" font-family="${escapeXml(FONT)}" font-size="${font}" ` +
          `fill="${THEME.text}">${escapeXml(line)}</text>`,
      )
      .join("");
    const noteMark = diff?.marks.notes.get(note.uid);
    return [
      `<rect x="${n(note.x)}" y="${n(note.y)}" width="${n(box.width)}" height="${n(box.height)}" ` +
        `rx="3" fill="${THEME.labelBg}" fill-opacity="${THEME.labelBgOpacity}"/>` +
        text +
        (noteMark
          ? boxOutline({ x: note.x, y: note.y, ...box, rx: 3 }, noteMark.kind, 6, bounds) +
            kindBadge(note.x - 14, note.y - 12, noteMark.kind, bounds)
          : ""),
    ];
  });

  /** 機器・箱の差分の印(SPEC 7.8): 外側の枠と左上の「＋」「～」、動かしたものは左下に「↗」 */
  const nodeMarks = (id: string, pos: Position, isBox: boolean): string => {
    if (!diff) return "";
    const box = isBox
      ? { x: pos.x + (NODE_WIDTH - BRIDGE_BOX.width) / 2, y: pos.y, ...BRIDGE_BOX, rx: 6 }
      : {
          x: pos.x + (NODE_WIDTH - ICON_BOX) / 2,
          y: pos.y,
          width: ICON_BOX,
          height: ICON_BOX,
          rx: 12,
        };
    const mark = diff.marks.nodes.get(id);
    const moved = diff.marks.moved.has(id);
    return (
      (mark
        ? boxOutline(box, mark.kind, 4, bounds) + kindBadge(box.x - 9, box.y - 6, mark.kind, bounds)
        : "") + (moved ? movedBadge(box.x - 9, box.y + box.height - 8, bounds) : "")
    );
  };

  // デバイス(角丸の箱の中のアイコンと、その下の名前)とブリッジの箱
  const nodes: string[] = [];
  const iconScale = ICON_SIZE / ROLE_ICON_VIEWBOX;
  for (const [id, pos] of positions) {
    const bridge = parseBridgeKey(id);
    // VNet の箱(フェーズ4-6 Q2): 下に tag(「VLAN」の表示)と subnets(「IP」の表示)
    const vnet = bridge && parseVnetKey(t, id);
    if (vnet) {
      nodes.push(
        bridgeSvg(vnet.vnet, "VNet", pos, bridgeLinesOf(id), bounds) + nodeMarks(id, pos, true),
      );
      continue;
    }
    if (bridge) {
      const info = t.devices.get(bridge.host)?.interfaces.get(bridge.bridge);
      const badgeText = info?.vlanAware ? "VLAN" : undefined;
      nodes.push(
        bridgeSvg(bridge.bridge, badgeText, pos, bridgeLinesOf(id), bounds) +
          nodeMarks(id, pos, true),
      );
      continue;
    }
    const device = t.devices.get(id);
    if (!device) continue;
    const role = resolveRole(device, catalog);
    // モデルのアイコン(SPEC 7.3)。組み込みのアイコンは role の色で、画像は色を付けずにそのまま埋め込む
    const images = options.iconImages;
    const icon = resolveIcon(role, findModel(device, catalog)?.icon, (file) => !!images?.has(file));
    const boxX = pos.x + (NODE_WIDTH - ICON_BOX) / 2;
    const iconX = pos.x + (NODE_WIDTH - ICON_SIZE) / 2;
    const iconY = pos.y + (ICON_BOX - ICON_SIZE) / 2;
    const name = resolveLabel(device);
    const nameCenter = { x: pos.x + NODE_WIDTH / 2, y: pos.y + NAME_TOP + NAME_HEIGHT / 2 };
    bounds.add(boxX, pos.y, boxX + ICON_BOX, pos.y + ICON_BOX);
    const guest = resolveGuest(device, catalog);
    nodes.push(
      `<g>` +
        `<rect x="${n(boxX)}" y="${n(pos.y)}" width="${ICON_BOX}" height="${ICON_BOX}" rx="12" ` +
        `fill="${THEME.panel}" stroke="${THEME.border}"/>` +
        (icon.kind === "image"
          ? `<image href="${images?.get(icon.file) ?? ""}" x="${n(iconX)}" y="${n(iconY)}" ` +
            `width="${ICON_SIZE}" height="${ICON_SIZE}" preserveAspectRatio="xMidYMid meet"/>`
          : `<g transform="translate(${n(iconX)} ${n(iconY)}) scale(${iconScale.toFixed(4)})" ` +
            `fill="none" stroke="${ROLE_COLORS[role]}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">` +
            `${ROLE_ICON_SVG[icon.role]}</g>`) +
        (guest ? badge(boxX + ICON_BOX, pos.y, GUEST_BADGE_TEXT[guest], bounds) : "") +
        nodeMarks(id, pos, false) +
        label(
          nameCenter,
          name,
          { width: estimateNameWidth(name), height: NAME_HEIGHT },
          { font: FONT, fontSize: NAME_FONT, color: THEME.text, border: false },
          bounds,
        ) +
        // 名前の下に、ホストの bond などの IP(フェーズ4-3 Q1)
        ipLinesOf(id)
          .map((text, i) =>
            label(
              {
                x: nameCenter.x,
                y: pos.y + NAME_TOP + NAME_HEIGHT + 2 + NAME_DETAIL_LINE / 2 + i * NAME_DETAIL_LINE,
              },
              text,
              { width: estimateLabelSize(text).width, height: NAME_DETAIL_LINE },
              { font: MONO_FONT, fontSize: 10, color: THEME.textMuted, border: false },
              bounds,
            ),
          )
          .join("") +
        `</g>`,
    );
  }

  // 消えたもの(前の版の位置。グループの枠と同じく、線より後ろに描く)と、図の下の凡例
  const ghosts = diff ? ghostsSvg(diff.ghosts, bounds) : "";
  if (bounds.empty) bounds.add(0, 0, 0, 0);
  const legend = diff ? legendSvg(diff.legend, bounds.left, bounds.bottom + 20, bounds) : "";
  const x = Math.floor(bounds.left - padding);
  const y = Math.floor(bounds.top - padding);
  const width = Math.ceil(bounds.right + padding) - x;
  const height = Math.ceil(bounds.bottom + padding) - y;
  const title = t.meta.title ? `<title>${escapeXml(t.meta.title)}</title>` : "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="${x} ${y} ${width} ${height}">` +
    title +
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${THEME.background}"/>` +
    `<g>${frames.join("")}</g>` +
    (ghosts ? `<g>${ghosts}</g>` : "") +
    `<g>${lines.join("")}</g>` +
    `<g>${frameLabels.join("")}</g>` +
    `<g>${notes.join("")}</g>` +
    `<g>${nodes.join("")}</g>` +
    `<g>${linkLabels.join("")}</g>` +
    legend +
    `</svg>\n`;
  return { svg, width, height };
}
