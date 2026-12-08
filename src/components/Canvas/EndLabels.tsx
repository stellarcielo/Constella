// リンク両端の IF 名ラベル(SPEC 7.3)。線ごとではなく、全部の線のラベルをここでまとめて置いて描く
// (同じデバイスに付く、別々の線のラベルを重ねないため。placeEndLabels)。
// ブリッジとホストの間の線のホスト側のラベル(ブリッジの members。bond なら束ねた IF とモードも。
// フェーズ4-2 Q3・4-3 Q2)と、自分自身へのリンクの輪のラベルもここで描く。線は LinkEdge・UplinkEdge が描く。
// 選択モードでは、ラベルをドラッグで動かせる(位置は layout._labels に、ドロップしたときに 1 回書く)。
// ダブルクリックで自動の位置に戻し、クリックでそのリンクを選ぶ。自分自身へのリンクの輪のラベルは動かせない。
// 右クリックでは、そのリンクの右クリックのメニューを出す(SPEC 7.6)。
// 束ねた線を囲む輪(BundleRings)は、置いたラベルをよけるので、ここで位置を求めて描く。
// まとめた線(まとめ表示。SPEC 7.3)の端には、IF 名を範囲で出す(Gi0/1-4)。このラベルは動かせず、
// クリックでまとめたリンクをすべて選ぶ。まとめた線には輪を描かない。
// 幹にまとめた線は、根元の端のラベルを出さず、幹の根元に IF 名の範囲をまとめて出す(幹と点は FanTrunks が描く)。
// 飛び先表示の線(SPEC 7.3)は、置いたラベルの少し先までの両端と、相手の名前の札を JumpLinks に描かせる。
// 札を動かした端は、アイコンから札へまっすぐ向かう線にして、ラベルもそれに沿って置く(ドラッグ中も)。
// ReactFlow の子として置く(フローの座標変換と、ドラッグ中の位置を使うため)。

import {
  EdgeLabelRenderer,
  type InternalNode,
  useEdges,
  useNodes,
  useReactFlow,
} from "@xyflow/react";
import { type MouseEvent, type PointerEvent, useRef, useState } from "react";
import {
  bendKey,
  bundleKey,
  type BundleLine,
  bundleName,
  type BundleObstacle,
  bundleRings,
  combineDiffMarks,
  commonLook,
  type DiffMarkKind,
  endLabelOffset,
  estimateLabelSize,
  estimateNameWidth,
  expandIfName,
  fanShapes,
  type IfLabel,
  ifLabel,
  ifLabelLines,
  ifRangeText,
  jumpLabelSlots,
  jumpLayout,
  jumpPoints,
  jumpReach,
  jumpTagCenters,
  jumpTagLines,
  jumpTagSize,
  type LabeledLine,
  type LabelEnd,
  type LabelOffset,
  labelKey,
  lineObstacles,
  linkDiffLines,
  type LinkDiffMember,
  type LinkLook,
  type Media,
  mergeBadge,
  nameDetails,
  orientBends,
  placeEndLabels,
  type Point,
  polylineMidpoint,
  selfLoop,
  slotOffset,
  uplinkLabelLines,
} from "../../core";
import { topologyStore, useTopology, useUi } from "../../store";
import { openContextMenu } from "../ContextMenu/open";
import { BundleRings } from "./BundleRings";
import { DEVICE_NODE_WIDTH } from "./DeviceNode";
import { type FanTrunk, FanTrunks } from "./FanTrunks";
import { edgeDiffMembers } from "./diffEdge";
import { iconCenter, liveBends } from "./geometry";
import { type JumpDrag, type JumpStub, type JumpTagItem, JumpLinks } from "./JumpLinks";
import { Label } from "./LinkEdge";
import { lookClasses, lookVars } from "./linkLook";
import { linksOfEdge, openLinksMenu, selectLinks } from "./merged";
import type { CanvasEdge, CanvasNode } from "./nodes";
import { linkLine, useRoutes } from "./routes";

/** 端のラベルと、その位置のキー(labelKey) */
interface EndText {
  label: IfLabel;
  /** 手で動かせるラベルの位置のキー。まとめた線の端には無い */
  key?: string;
}

/** 線のラベル(placeEndLabels で置く) */
interface LabeledEdge {
  id: string;
  /** リンクの線か(ブリッジとホストの間の線は選べない) */
  link: boolean;
  selected: boolean;
  line: LabeledLine;
  a?: EndText;
  b?: EndText;
  /** まとめた線・幹の根元のラベルで、クリックで選ぶリンク */
  group?: string[];
  /** 飛び先表示の線(SPEC 7.3)。描くのは両端と札だけ */
  jump?: JumpInfo;
}

/** 飛び先表示の線の、描くための情報 */
interface JumpInfo {
  /** 2 台の組のキー(layout._jumps のキー) */
  pair: string;
  /** 両端のノードの中心と、手で動かした札の中心 */
  centers: { a: Point; b: Point };
  tags: { a?: Point; b?: Point };
  /** 線(React Flow の線)のクラス */
  className: string;
  /** この線が表すリンク */
  links: string[];
  media: Media;
  problem?: string;
  /** リンクのラベル(札に添える) */
  label?: string;
  /** リンクID(「リンクID」の表示のとき、札に添える) */
  linkId?: string;
  /** 線の見た目(SPEC 4.3) */
  look: LinkLook;
  /** まとめた線の本数(まとめていなければ 1) */
  merged: number;
  /** Git の差分表示の印(SPEC 7.8)と、ツールチップに出す線ごとの印と名前 */
  diff?: DiffMarkKind;
  diffMembers: LinkDiffMember[];
}

/** 手で動かせるラベル */
interface Movable {
  key: string;
  line: LabeledLine;
  end: "a" | "b";
  /** クリックで選ぶリンク */
  link?: string;
}

/** 描くラベル */
interface EndLabelItem {
  id: string;
  at: Point;
  label: IfLabel;
  selected: boolean;
  move?: Movable;
  /** まとめた線の端・幹の根元のラベルで、クリックで選ぶリンク(すべて) */
  group?: string[];
}

/** ドラッグ中のラベル。押したときのラベルの中心と、ポインタの位置(フロー座標と画面の座標) */
interface Dragging {
  move: Movable;
  from: Point;
  start: Point;
  client: Point;
  /** 動かした位置(少し動かすまでは無い。クリックと区別する) */
  offset?: LabelOffset;
}

/** これより動かなければクリックとみなす(画面の px) */
const CLICK_SLOP = 3;

export function EndLabels() {
  const edges = useEdges<CanvasEdge>();
  // 機器が動いたら(ドラッグ中も)置き直す。位置は線と同じく、React Flow の中のノードから読む
  useNodes();
  const { getInternalNode, screenToFlowPosition } = useReactFlow<CanvasNode, CanvasEdge>();
  const view = useUi((s) => s.view);
  const mode = useUi((s) => s.mode);
  // 曲げる点をドラッグしている間も、端の区間に沿って置き直す(SPEC 7.3)
  const bendDrag = useUi((s) => s.bendDrag);
  // 直角の線の図では、線の道筋の端の区間に沿って置く
  const routing = useRoutes();
  const devices = useTopology((s) => s.topology.devices);
  const labelLayout = useTopology((s) => s.topology.labelLayout);
  const dragging = useRef<Dragging | undefined>(undefined);
  // ドラッグ中のラベルは、動かした位置に置いて、ほかのラベルも置き直す
  const [dragged, setDragged] = useState<{ key: string; offset: LabelOffset }>();
  // ドラッグ中の飛び先表示の札(SPEC 7.3)
  const [jumpDrag, setJumpDrag] = useState<JumpDrag>();

  const options = {
    showIfName: view.showIfLabels,
    longIfNames: view.longIfNames,
    showTransceiver: view.showTransceiver,
    showIp: view.showIp,
    showVlan: view.showVlan,
  };
  const labelEnd = (node: InternalNode<CanvasNode>, end: EndText | undefined): LabelEnd => ({
    node: node.id,
    center: iconCenter(node),
    text: end ? ifLabelLines(end.label) : [],
    // デバイス名はノードの幅で切れて表示される(Canvas.css)ので、それより広くはならない
    nameWidth:
      "label" in node.data
        ? Math.min(estimateNameWidth(node.data.label), DEVICE_NODE_WIDTH)
        : undefined,
    // ホストの名前の下の行(bond などの IP)も避ける
    details:
      view.showIp && "ipLines" in node.data ? nameDetails(node.data.ipLines ?? []) : undefined,
    offset:
      end?.key === undefined
        ? undefined
        : dragged?.key === end.key
          ? dragged.offset
          : labelLayout.get(end.key),
  });

  const labels: EndLabelItem[] = [];
  const labeled: LabeledEdge[] = [];
  const bundleLines: BundleLine[] = [];
  const obstacles: BundleObstacle[] = [];
  for (const edge of edges) {
    const s = getInternalNode(edge.source);
    const t = getInternalNode(edge.target);
    // 隠したノード(ゲストなど)につながる線は、React Flow が描かない
    if (!s || !t || s.hidden || t.hidden) continue;
    const selected = edge.selected === true;
    if (edge.type === "link" && edge.data) {
      const { data } = edge;
      const show = (n: string) => (view.longIfNames ? expandIfName(n) : n);
      // まとめた線の端には、IF 名を範囲で出す(IP などの行は出さない)
      const rangeLabel = (names: string[]): IfLabel | undefined =>
        view.showIfLabels ? { name: ifRangeText(names.map(show)), details: [] } : undefined;
      // ブリッジ側の端には IF 名を出さない(箱に名前があるため)
      const aLabel = data.aBridge
        ? undefined
        : data.merge
          ? rangeLabel(data.merge.aNames)
          : ifLabel(data.aName, data.aInfo, options, data.aBond, data.aIps, data.aVlan);
      const bLabel = data.bBridge
        ? undefined
        : data.merge
          ? rangeLabel(data.merge.bNames)
          : ifLabel(data.bName, data.bInfo, options, data.bBond, data.bIps, data.bVlan);
      if (edge.source === edge.target) {
        // 自分自身へのリンクの輪の上下(ほかの線のラベルとは比べない)
        const loop = selfLoop(iconCenter(s), data.slotIndex, data.label, {
          a: aLabel ? ifLabelLines(aLabel) : [],
          b: bLabel ? ifLabelLines(bLabel) : [],
        });
        if (aLabel) labels.push({ id: `${edge.id}:a`, at: loop.labelA, label: aLabel, selected });
        if (bLabel) labels.push({ id: `${edge.id}:b`, at: loop.labelB, label: bLabel, selected });
        continue;
      }
      const keyOf = (node: string, name: string) => (data.merge ? undefined : labelKey(node, name));
      const bends = liveBends(data, s, t, bendDrag);
      // 描く線と同じ点(LinkEdge と同じ)。幹にまとめた線は、根元の端のラベルを出さない
      const { fan, ...route } = linkLine({ ...edge, data }, s, t, bends, routing);
      // 飛び先表示の線で札を動かした端は、アイコンから札へまっすぐ向かう線にする(ドラッグ中は、その位置)
      const pair = data.bendKey ?? "";
      const centers = { a: iconCenter(s), b: iconCenter(t) };
      const tags = data.jump
        ? jumpTagCenters(
            jumpDrag?.pair === pair
              ? { ...data.jump, [jumpDrag.node]: jumpDrag.offset }
              : data.jump,
            { node: edge.source, center: centers.a },
            { node: edge.target, center: centers.b },
          )
        : {};
      const slot = { index: data.slotIndex, count: data.slotCount };
      // IF 名ラベルは、動かした端では同じ 2 台の間の何本目かで、動かしていない端は道筋の段のまま並べる
      const labelSlots = jumpLabelSlots(route.ends, tags, slot);
      const drawn =
        tags.a || tags.b
          ? {
              points: jumpPoints(route.points, centers, tags, slotOffset(slot)),
              ...(labelSlots ? { ends: labelSlots } : {}),
            }
          : route;
      const a =
        aLabel && fan?.hub !== "a"
          ? { label: aLabel, key: keyOf(edge.source, data.aName) }
          : undefined;
      const b =
        bLabel && fan?.hub !== "b"
          ? { label: bLabel, key: keyOf(edge.target, data.bName) }
          : undefined;
      const ends = { a: edge.source, b: edge.target, aBond: data.aBond, bBond: data.bBond };
      // 飛び先表示の線は、両端と札だけを描く(SPEC 7.3)
      const jump: JumpInfo | undefined = data.jump
        ? {
            pair,
            centers,
            tags,
            className: edge.className ?? "",
            links: linksOfEdge(edge),
            media: data.media,
            problem: /problem-(\w+)/.exec(edge.className ?? "")?.[1],
            label: data.label,
            linkId: view.showLinkIds ? data.linkId : undefined,
            look: data.look ?? {},
            merged: data.merge?.links.length ?? 1,
            diff: data.diff?.kind,
            diffMembers: edgeDiffMembers(data, show),
          }
        : undefined;
      // まとめた線と飛び先表示の線には輪を描かない(まとめた線は、真ん中の文字に束の名前を添える)
      const bundle = data.merge || jump ? undefined : bundleKey(ends);
      if (bundle !== undefined) {
        bundleLines.push({
          id: edge.id,
          bundle,
          name: bundleName(ends, show),
          points: drawn.points,
        });
      }
      // 真ん中の文字(まとめた線は本数、そうでなければリンクID(表示するとき)とラベル)
      const middle = data.merge
        ? [mergeBadge(data.merge.bundles.map((e) => (e ? bundleName(e, show) : undefined)))]
        : [view.showLinkIds ? data.linkId : undefined, data.label].filter(
            (line): line is string => !!line,
          );
      if (middle.length > 0 && !jump) {
        obstacles.push({
          center: polylineMidpoint(fan ? fan.branch : drawn.points),
          ...estimateLabelSize(middle),
        });
      }
      labeled.push({
        id: edge.id,
        link: true,
        selected,
        line: {
          a: labelEnd(s, a),
          b: labelEnd(t, b),
          slot: { index: data.slotIndex, count: data.slotCount },
          // ずらす向きは ID の小さいデバイス → 大きいデバイスを基準にする(LinkEdge と同じ)
          reversed: edge.source > edge.target,
          via: orientBends(bends, edge.source, edge.target),
          ...drawn,
        },
        a,
        b,
        group: data.merge?.links,
        jump,
      });
    } else if (edge.type === "uplink" && edge.data && !edge.data.vnet && view.showIfLabels) {
      // ホスト(target)側に、ブリッジの members を出す。VNet の箱からの線には出さない
      const device = devices.get(edge.target);
      const lines = device
        ? uplinkLabelLines(device, edge.data.bridge, (m) =>
            view.longIfNames ? expandIfName(m) : m,
          )
        : [];
      if (lines.length === 0) continue;
      const b = {
        label: { name: lines[0], details: lines.slice(1) },
        key: labelKey(edge.target, edge.data.bridge),
      };
      const route = routing?.routes.get(edge.id);
      labeled.push({
        id: edge.id,
        link: false,
        selected,
        line: {
          a: labelEnd(s, undefined),
          b: labelEnd(t, b),
          ...(route ? { points: route.points, ends: route.ends } : {}),
        },
        b,
      });
    }
  }
  // 幹にまとめた線(まとめ表示)の幹と、幹の根元のラベル(根元のノードの IF 名の範囲)
  const fans: FanTrunk[] = [];
  const edgeById = new Map(edges.map((edge) => [edge.id, edge]));
  for (const shape of routing ? fanShapes(routing.routes) : []) {
    const members = shape.lines.flatMap((id) => {
      const edge = edgeById.get(id);
      return edge?.type === "link" && edge.data ? [{ edge, data: edge.data }] : [];
    });
    if (members.length === 0) continue;
    const links = members.flatMap(({ edge }) => linksOfEdge(edge));
    const medias = new Set(members.map(({ data }) => data.media));
    const media: Media = medias.size === 1 ? members[0].data.media : "copper";
    const highlights = members.flatMap(({ edge }) => {
      const shared = edge.selected ? routing?.routes.get(edge.id)?.fan?.shared : undefined;
      return shared ? [shared] : [];
    });
    // 幹の見た目(SPEC 4.3)は、幹にまとめた線すべてで同じ項目だけを使う
    const look = commonLook(members.map(({ data }) => data.look ?? {}));
    fans.push({ shape, links, media, look, highlights });
    const hub = getInternalNode(shape.node);
    const names = members.flatMap(({ edge, data }) => {
      const atSource = edge.source === shape.node;
      if (atSource ? data.aBridge : data.bBridge) return [];
      return atSource ? (data.merge?.aNames ?? [data.aName]) : (data.merge?.bNames ?? [data.bName]);
    });
    if (!hub || !view.showIfLabels || names.length === 0) continue;
    const show = (n: string) => (view.longIfNames ? expandIfName(n) : n);
    const text = { label: { name: ifRangeText(names.map(show)), details: [] } };
    labeled.push({
      id: `fan:${shape.key}`,
      link: false,
      selected: members.every(({ edge }) => edge.selected === true),
      line: {
        a: labelEnd(hub, text),
        b: { node: `fan:${shape.key}`, center: shape.trunk[1], text: [] },
        points: shape.trunk,
        ...(shape.slot ? { ends: { a: shape.slot, b: { index: 0, count: 1 } } } : {}),
      },
      a: text,
      group: links,
    });
  }

  const ends = placeEndLabels(labeled.map(({ line }) => line));
  const { stubs, tags } = jumpParts(labeled, ends, (id) => {
    const node = getInternalNode(id);
    return node && "label" in node.data ? node.data.label : id;
  });
  for (const tag of tags) obstacles.push({ center: tag.at, ...jumpTagSize(tag.lines) });
  labeled.forEach(({ id, link, selected, line, a, b, group }, i) => {
    obstacles.push(...lineObstacles(line, ends[i]));
    for (const [end, text] of [
      ["a", a],
      ["b", b],
    ] as const) {
      if (!text) continue;
      labels.push({
        id: `${id}:${end}`,
        at: ends[i][end],
        label: text.label,
        selected,
        move:
          text.key === undefined
            ? undefined
            : { key: text.key, line, end, link: link ? id : undefined },
        group,
      });
    }
  });

  const onPointerDown = (e: PointerEvent<HTMLDivElement>, item: EndLabelItem) => {
    if (!item.move || e.button !== 0) return;
    // 範囲選択やキャンバスの移動を始めない
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const client = { x: e.clientX, y: e.clientY };
    dragging.current = {
      move: item.move,
      from: item.at,
      start: screenToFlowPosition(client),
      client,
    };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragging.current;
    if (!d) return;
    const moved = Math.hypot(e.clientX - d.client.x, e.clientY - d.client.y);
    if (!d.offset && moved < CLICK_SLOP) return;
    const now = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const at = { x: d.from.x + now.x - d.start.x, y: d.from.y + now.y - d.start.y };
    d.offset = endLabelOffset(d.move.line, d.move.end, at);
    setDragged({ key: d.move.key, offset: d.offset });
  };
  const onPointerUp = () => {
    const d = dragging.current;
    dragging.current = undefined;
    if (!d) return;
    if (d.offset) {
      topologyStore.getState().moveLabel(d.move.key, d.offset);
      setDragged(undefined);
    } else if (d.move.link !== undefined) {
      topologyStore.getState().setSelection({ devices: [], links: [d.move.link] });
    }
  };
  const onPointerCancel = () => {
    dragging.current = undefined;
    setDragged(undefined);
  };

  // 接続モードでは触れない(下の機器や線を触れるように)
  const movable = mode === "select";
  return (
    <>
      <BundleRings rings={bundleRings(bundleLines, obstacles)} showNames={view.showIfLabels} />
      {/* 幹と飛び先表示の線の端は、IF 名ラベルと同じ入れ物の、ラベルより前に置く(ラベルが必ず手前に来る) */}
      <EdgeLabelRenderer>
        <FanTrunks fans={fans} />
        <JumpLinks stubs={stubs} tags={tags} onDrag={setJumpDrag} />
        {labels.map((item) => {
          const { id, at, label, selected, move, group } = item;
          const classes = [
            "link-if-label",
            selected && "selected",
            movable && move && "movable nodrag nopan",
            movable && group && "clickable nodrag nopan",
            move && dragged?.key === move.key && "dragging",
          ];
          const groupHandlers =
            movable && group
              ? {
                  title: `まとめた ${group.length} 本の線。クリックで、すべて選択`,
                  onClick: () => selectLinks(group),
                  onContextMenu: (e: MouseEvent<HTMLDivElement>) => openLinksMenu(e, group),
                }
              : {};
          const handlers =
            movable && move
              ? {
                  title: "ドラッグで動かす。ダブルクリックで自動の位置に戻す",
                  onPointerDown: (e: PointerEvent<HTMLDivElement>) => onPointerDown(e, item),
                  onPointerMove,
                  onPointerUp,
                  onPointerCancel,
                  onDoubleClick: () => topologyStore.getState().resetLabels([move.key]),
                  onContextMenu: (e: MouseEvent<HTMLDivElement>) => {
                    e.preventDefault();
                    const link = move.link;
                    if (link === undefined) return;
                    const { links } = topologyStore.getState().selection;
                    openContextMenu(
                      e,
                      { kind: "links" },
                      links.includes(link) ? undefined : { devices: [], links: [link] },
                    );
                  },
                }
              : groupHandlers;
          return (
            <Label key={id} at={at} className={classes.filter(Boolean).join(" ")} {...handlers}>
              {label.name !== undefined && <div>{label.name}</div>}
              {/* IF 名の下に、IP・VLAN を 1 行ずつ小さく出す */}
              {label.details.map((line, i) => (
                <div key={i} className="link-if-detail">
                  {line}
                </div>
              ))}
            </Label>
          );
        })}
      </EdgeLabelRenderer>
    </>
  );
}

/**
 * 飛び先表示の線(SPEC 7.3)の、描く両端と札。端は、置いた IF 名ラベル(ends)の少し先まで。
 * 札には相手の名前(nameOf)と、リンクのラベルを出す。札の色は線の種類(混ざっていれば銅線)と、いちばん重い問題
 */
function jumpParts(
  labeled: readonly LabeledEdge[],
  ends: readonly { a: Point; b: Point }[],
  nameOf: (node: string) => string,
): { stubs: JumpStub[]; tags: JumpTagItem[] } {
  const items = labeled.flatMap((item, i) =>
    item.jump && item.line.points ? [{ item, jump: item.jump, points: item.line.points, i }] : [],
  );
  if (items.length === 0) return { stubs: [], tags: [] };
  // 2 台の組ごとの、札に出すリンクのラベルと、まとめた本数
  const groups = new Map<string, { labels: (string | undefined)[]; merged: number }>();
  for (const { item, jump } of items) {
    const key = bendKey(item.line.a.node, item.line.b.node) ?? "";
    const group = groups.get(key) ?? { labels: [], merged: 1 };
    group.labels.push(jump.linkId, jump.label);
    group.merged = Math.max(group.merged, jump.merged);
    groups.set(key, group);
  }
  const tagLines = (node: string, partner: string) => {
    const group = groups.get(bendKey(node, partner) ?? "");
    return jumpTagLines(nameOf(partner), group?.labels ?? [], group?.merged);
  };
  const layout = jumpLayout(
    items.map(({ item, jump, points, i }) => ({
      id: item.id,
      a: item.line.a.node,
      b: item.line.b.node,
      points,
      tags: jump.tags,
      reach: {
        a: jumpReach(points, item.line.a, ends[i].a),
        b: jumpReach([...points].reverse(), item.line.b, ends[i].b),
      },
    })),
    (node, partner) => jumpTagSize(tagLines(node, partner)),
  );
  const byId = new Map(items.map((entry) => [entry.item.id, entry]));
  const tagOf = (node: string, partner: string) =>
    layout.tags.find((t) => t.node === node && t.partner === partner);
  const stubs = items.map(({ item, jump, points }): JumpStub => {
    const parts = layout.stubs.get(item.id);
    // 札を動かした線では、選んでいる間の点線は札どうしを結ぶ
    const { a, b } = item.line;
    const ends = [tagOf(a.node, b.node), tagOf(b.node, a.node)];
    const moved = ends.some((tag) => tag?.moved);
    return {
      id: item.id,
      className: jump.className,
      style: lookVars(jump.look, jump.merged > 1),
      selected: item.selected,
      links: jump.links,
      parts: parts ? [parts.a, parts.b] : [],
      points: moved ? ends.flatMap((tag) => (tag ? [tag.at] : [])) : points,
      diff: jump.diff,
      title: linkDiffLines(jump.diffMembers).join("\n") || undefined,
    };
  });
  const tags = layout.tags.map((tag): JumpTagItem => {
    const members = tag.lines.flatMap((id) => byId.get(id) ?? []);
    const medias = new Set(members.map(({ jump }) => jump.media));
    const media = medias.size === 1 ? [...medias][0] : "copper";
    const problems = new Set(members.map(({ jump }) => jump.problem));
    const problem = problems.has("error")
      ? "error"
      : problems.has("warning")
        ? "warning"
        : undefined;
    const other = tagOf(tag.partner, tag.node);
    // 札の枠は、札にまとめた線すべてで同じ色(SPEC 4.3)のときだけ、その色にする
    const look = commonLook(members.map(({ jump }) => jump.look));
    const first = members[0];
    // 差分の印は、札にまとめた線の印を合わせる(SPEC 7.8)
    const diff = combineDiffMarks(members.map(({ jump }) => jump.diff));
    const center =
      first.item.line.a.node === tag.node ? first.jump.centers.a : first.jump.centers.b;
    return {
      key: `${tag.node} ${tag.partner}`,
      pair: first.jump.pair,
      node: tag.node,
      center,
      moved: tag.moved,
      at: tag.at,
      lines: tagLines(tag.node, tag.partner),
      className: [
        `media-${media}`,
        ...lookClasses({ color: look.color }),
        ...(problem ? [`problem-${problem}`] : []),
        ...(diff ? [`diff-${diff}`] : []),
      ].join(" "),
      style: lookVars({ color: look.color }),
      title: linkDiffLines(members.flatMap(({ jump }) => jump.diffMembers)).join("\n") || undefined,
      selected: members.some(({ item }) => item.selected),
      links: members.flatMap(({ jump }) => jump.links),
      target: other?.at ?? tag.at,
    };
  });
  return { stubs, tags };
}
