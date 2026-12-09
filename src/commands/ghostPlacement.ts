// Git の差分表示の、座標の無いゴースト(消えたもの)の位置(SPEC 7.8)。差分の状態を見て、まだ位置の無いゴーストだけを
// 非同期で並べ、diffStore に足す。並べ方は、まず前の版でつながっていた機器のまわり、残り(消えたホストの箱やゲストなど)は
// 今の自動配置と同じ placeMissing。並べている間に比べる相手が変わったら、その結果は捨てる。

import {
  allBridges,
  diffGhosts,
  diffRenames,
  ghostsToPlace,
  placeMissing,
  placeNearNeighbors,
  type Position,
  renamedNodeId,
  resolveBridgeKey,
  type Topology,
} from "../core";
import type { DiffStore } from "../store/diffStore";
import { nodePosition, type TopologyStore } from "../store/topologyStore";

export interface GhostPlacementDeps {
  store: TopologyStore;
  diff: DiffStore;
}

export function createGhostPlacement({ store, diff }: GhostPlacementDeps): {
  /** 並べ終わるのを待つ(テスト用) */
  idle(): Promise<void>;
} {
  let running: Promise<void> | undefined;
  let again = false;

  /** 前の版のノードの、今の図での位置(今もあれば。ID を変えた機器は今の ID で引く) */
  const currentPosition = (oldId: string): Position | undefined => {
    const { topology, autoPositions } = store.getState();
    const result = diff.getState().diff;
    const id = result ? renamedNodeId(oldId, diffRenames(result)) : oldId;
    const live = topology.devices.has(id) ? id : resolveBridgeKey(topology, id);
    return live === undefined ? undefined : nodePosition(topology, autoPositions, live);
  };

  /** まだ位置の無いゴーストと、そのときの前の版 */
  const pending = (): { before: Topology; ids: string[] } | undefined => {
    const s = diff.getState();
    if (s.baseline.status !== "ready" || !s.diff || !s.forTopology) return undefined;
    const ghosts = diffGhosts(s.diff, s.baseline.before, s.forTopology, store.getState().catalog);
    const ids = ghostsToPlace(ghosts, s.baseline.before, s.ghostPositions);
    return ids.length > 0 ? { before: s.baseline.before, ids } : undefined;
  };

  const run = async () => {
    do {
      again = false;
      const work = pending();
      if (!work) break;
      const { before, ids } = work;
      const placed = diff.getState().ghostPositions;
      const positionOf = (id: string) =>
        before.layout.get(id) ?? placed.get(id) ?? currentPosition(id);
      // 今の機器・箱と、並べ済みのゴーストに重ならないように置く
      const { topology, autoPositions } = store.getState();
      const occupied = [
        ...[...topology.devices.keys(), ...allBridges(topology).map((b) => b.key)].flatMap((id) => {
          const pos = nodePosition(topology, autoPositions, id);
          return pos ? [pos] : [];
        }),
        ...placed.values(),
      ];
      const near = placeNearNeighbors(ids, before, positionOf, occupied);
      const rest = ids.filter((id) => !near.has(id));
      const laid =
        rest.length > 0
          ? await placeMissing(
              before,
              store.getState().catalog,
              rest,
              (id) => near.get(id) ?? positionOf(id),
            )
          : new Map<string, Position>();
      const result = new Map<string, Position>(near);
      for (const id of rest) {
        const pos = laid.get(id);
        if (pos) result.set(id, pos);
      }
      // 並べている間に比べる相手が変わったら、addGhostPositions が捨てる
      diff.getState().addGhostPositions(before, result);
      // 並べられなかったものがあっても、くり返さない(同じ結果になるため)
      if (result.size < ids.length) break;
    } while (again);
  };

  const schedule = () => {
    if (running) {
      again = true;
      return;
    }
    if (!pending()) return;
    running = run()
      .catch((e: unknown) => console.error("消えたものの位置を決められませんでした", e))
      .finally(() => {
        running = undefined;
      });
  };

  diff.subscribe((s, p) => {
    if (s.diff !== p.diff || s.baseline !== p.baseline || s.ghostPositions !== p.ghostPositions) {
      schedule();
    }
  });

  return {
    async idle() {
      while (running) await running;
    },
  };
}
