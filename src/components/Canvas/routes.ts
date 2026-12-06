// 直角の線(SPEC 7.3)の道筋。キャンバスの全部の線をまとめて決め、LinkEdge・UplinkEdge・EndLabels・BendHandles で
// 同じ結果を使う(React Flow のノードと線が変わるまで、計算は 1 回だけ)。
// まとめ表示では、幹にまとめた線(SPEC 7.3)の道筋も決める(まっすぐの線の図では、幹にまとめた線だけ)。
// 線と、ノードの大きさの見積もりは、SVG の書き出し(render.ts)と同じにする。

import { type InternalNode, type ReactFlowState, useStoreApi } from "@xyflow/react";
import { useSyncExternalStore } from "react";
import {
  attachEnds,
  bridgeRouteNode,
  deviceRouteNode,
  type LineRoute,
  linkPoints,
  nameDetails,
  orientBends,
  orthogonalRoutes,
  type Position,
  type RouteLine,
  type RouteNode,
  slotOffset,
  straightFanRoutes,
} from "../../core";
import { useTopology, useUi } from "../../store";
import { iconCenter } from "./geometry";
import type { LinkEdgeData } from "./LinkEdge";
import type { CanvasEdge, CanvasNode } from "./nodes";

export type Routes = ReadonlyMap<string, LineRoute>;

/** 線の道筋。orthogonal なら直角の線の図(全部の線)、そうでなければ、まとめ表示の幹にまとめた線だけ */
export interface Routing {
  orthogonal: boolean;
  routes: Routes;
}

/** ノードの大きさに効く表示オプション(デバイス名・ブリッジの箱の下の行)と、まとめ表示 */
interface Display {
  showIp: boolean;
  showVlan: boolean;
  merge: boolean;
}

const NO_LINES = { showIp: false, showVlan: false };

/** 道筋を決めるときのノードの大きさ(render.ts と同じ見積もり) */
export function routeNodeOf(
  node: InternalNode<CanvasNode>,
  display: Pick<Display, "showIp" | "showVlan"> = NO_LINES,
): RouteNode {
  const center = iconCenter(node);
  const { data } = node;
  // ブリッジの箱のデータには ip がある(デバイスには無い)
  if ("ip" in data) {
    const lines =
      (display.showVlan && data.vnet?.tag ? 1 : 0) + (display.showIp ? data.ip.length : 0);
    return bridgeRouteNode(center, lines);
  }
  const ipLines = "ipLines" in data ? (data.ipLines ?? []) : [];
  return deviceRouteNode(center, display.showIp ? nameDetails(ipLines) : undefined);
}

/** 最後に求めた道筋(同じノード・線・表示オプションなら、それを返す) */
let cache:
  | {
      nodes: CanvasNode[];
      edges: CanvasEdge[];
      display: Display;
      orthogonal: boolean;
      routing: Routing;
    }
  | undefined;

function routesOf(
  s: ReactFlowState<CanvasNode, CanvasEdge>,
  display: Display,
  orthogonal: boolean,
): Routing {
  if (
    cache &&
    cache.nodes === s.nodes &&
    cache.edges === s.edges &&
    cache.orthogonal === orthogonal &&
    cache.display.showIp === display.showIp &&
    cache.display.showVlan === display.showVlan &&
    cache.display.merge === display.merge
  ) {
    return cache.routing;
  }
  const nodes = new Map<string, RouteNode>();
  const nodeOf = (id: string) => {
    if (!nodes.has(id)) {
      const node = s.nodeLookup.get(id);
      // 隠したノード(ゲストなど)につながる線は描かない
      if (node && !node.hidden) nodes.set(id, routeNodeOf(node, display));
    }
    return nodes.get(id);
  };
  const lines: RouteLine[] = [];
  for (const edge of s.edges) {
    // 自分自身へのリンクの輪と、手で曲げた線は、自動の道筋にしない
    if (edge.source === edge.target) continue;
    if (edge.type === "link" && (edge.data?.bends.length ?? 0) > 0) continue;
    if (!nodeOf(edge.source) || !nodeOf(edge.target)) continue;
    // ブリッジの箱の側には IF 名ラベルが付かない(ブリッジとホストの間の線は、ホストの側だけ。render.ts と同じ)
    // (ブリッジとホストの間の線のデータには bridge がある)
    const data = edge.data;
    const labeled =
      data && "bridge" in data
        ? { a: false, b: !data.vnet }
        : { a: !data?.aBridge, b: !data?.bBridge };
    // まとめ表示で幹にまとめてよいのは、リンクの線だけ(飛び先表示の線は入れない)
    lines.push({
      id: edge.id,
      a: edge.source,
      b: edge.target,
      labeled,
      mergeable: edge.type === "link" && !edge.data?.jump,
    });
  }
  const routes = orthogonal
    ? orthogonalRoutes(lines, nodes, { fans: display.merge })
    : straightFanRoutes(
        lines.filter((line) => line.mergeable),
        nodes,
      );
  const routing = { orthogonal, routes };
  cache = { nodes: s.nodes, edges: s.edges, display, orthogonal, routing };
  return routing;
}

/**
 * 線の道筋(キー = 線の ID)。直角の線の図では全部の線、まっすぐの線の図では、まとめ表示の幹にまとめた線だけ。
 * まっすぐの線の図で、まとめ表示でなければ undefined
 */
export function useRoutes(): Routing | undefined {
  const store = useStoreApi<CanvasNode, CanvasEdge>();
  const orthogonal = useTopology((s) => s.topology.routing === "orthogonal");
  const showIp = useUi((s) => s.view.showIp);
  const showVlan = useUi((s) => s.view.showVlan);
  const merge = useUi((s) => s.view.mergeLinks);
  return useSyncExternalStore(store.subscribe, () =>
    orthogonal || merge
      ? routesOf(store.getState(), { showIp, showVlan, merge }, orthogonal)
      : undefined,
  );
}

/**
 * リンクの線の点(source から target の順)。直角の線の図では、曲げていない線は自動の道筋(ends も返す)、
 * 曲げた線は端をアイコンからまっすぐ出したもの。幹にまとめた線は fan も返す。
 * bends は今の曲げる点(キーの順。liveBends)
 */
export function linkLine(
  edge: { id: string; source: string; target: string; data: LinkEdgeData },
  s: InternalNode<CanvasNode>,
  t: InternalNode<CanvasNode>,
  bends: readonly Position[],
  routing: Routing | undefined,
): LineRoute {
  const route = bends.length === 0 ? routing?.routes.get(edge.id) : undefined;
  if (route) return route;
  const { source, target, data } = edge;
  const slot = { index: data.slotIndex, count: data.slotCount };
  // ずらす向きは ID の小さいデバイス → 大きいデバイスを基準にする(IF 名ラベルを分ける向きも同じ)
  const points = linkPoints(
    iconCenter(s),
    iconCenter(t),
    orientBends(bends, source, target),
    slotOffset(slot),
    source > target,
  );
  return {
    points: routing?.orthogonal ? attachEnds(points, routeNodeOf(s), routeNodeOf(t)) : points,
  };
}
