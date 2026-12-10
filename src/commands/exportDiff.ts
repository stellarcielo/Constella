// 書き出しに入れる Git の差分(SPEC 7.8)。差分を出しているときに、今の図の印・消えたもの・凡例を集める
// (キャンバスと同じ印。消えたものの位置も、キャンバスと同じ計算)。差分を出していなければ undefined。

import {
  diffBaseLabel,
  diffCounts,
  diffGhosts,
  diffRenames,
  ghostCenter,
  ghostScene,
  groupKindFilter,
  type GroupKind,
  layoutChangeCount,
  type RenderDiff,
  resolveGuest,
} from "../core";
import type { DiffState } from "../store/diffStore";
import { nodePosition, type TopologyState } from "../store/topologyStore";

export function diffForExport(
  diff: DiffState,
  topology: Pick<TopologyState, "topology" | "catalog" | "autoPositions">,
  view: { showGuests: boolean; showGroups: boolean; groupKinds: readonly GroupKind[] },
): RenderDiff | undefined {
  const { baseline, marks } = diff;
  const result = diff.diff;
  if (!diff.enabled || baseline.status !== "ready" || !result || !marks) return undefined;
  // 差分を計算した図と違えば(計算し直す前)、印は使えない
  if (diff.forTopology !== topology.topology) return undefined;
  const t = topology.topology;
  const { catalog, autoPositions } = topology;
  /** 今の図のノードが隠れているか(ゲストを隠しているときは、ゲストと箱) */
  const hidden = (id: string) => {
    if (view.showGuests) return false;
    const device = t.devices.get(id);
    return device ? resolveGuest(device, catalog) !== undefined : true;
  };
  const ghosts = ghostScene({
    ghosts: diffGhosts(result, baseline.before, t, catalog),
    before: baseline.before,
    placed: diff.ghostPositions,
    live: (id) => {
      const position = nodePosition(t, autoPositions, id);
      const kind = t.devices.has(id) ? "device" : "bridge";
      return position && { position, center: ghostCenter(kind, position), hidden: hidden(id) };
    },
    added: [...marks.nodes]
      .filter(([, mark]) => mark.kind === "added")
      .map(([id]) => ({
        id,
        kind: t.devices.has(id) ? ("device" as const) : ("bridge" as const),
        position: nodePosition(t, autoPositions, id),
      })),
    showGuests: view.showGuests,
    renames: diffRenames(result),
    groupVisible: view.showGroups ? groupKindFilter(view.groupKinds) : () => false,
  });
  return {
    marks,
    ghosts,
    legend: {
      base: diffBaseLabel(baseline.base, diff.pinned !== undefined),
      counts: diff.counts ?? diffCounts(result),
      positions: layoutChangeCount(result.layout),
    },
  };
}
