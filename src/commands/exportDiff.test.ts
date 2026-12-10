import { describe, expect, it } from "vitest";
import { diffFromText, type GroupKind } from "../core";
import { testCatalog } from "../core/testFixtures";
import { createDiffStore } from "../store/diffStore";
import { createTopologyStore } from "../store/topologyStore";
import { diffForExport } from "./exportDiff";

const before = `constella: 1
devices:
  rt1: { model: generic-router-4 }
  old1: { model: generic-server-2 }
links:
  - { a: rt1:Gi0/0, b: old1:eth0 }
layout:
  rt1: { x: 0, y: 0 }
  old1: { x: 200, y: 0 }
`;
const after = `constella: 1
devices:
  rt1: { model: generic-router-4, label: Edge }
layout:
  rt1: { x: 0, y: 0 }
`;
const view = { showGuests: true, showGroups: true, groupKinds: ["rack"] as GroupKind[] };

function setup() {
  const store = createTopologyStore(testCatalog);
  store.getState().openText(after, "/lab/a.constella.yaml");
  const diff = createDiffStore();
  const parsed = diffFromText(before, store.getState().topology, { catalog: testCatalog });
  if (!parsed.ok) throw new Error("parse");
  diff.getState().enable({ status: "loading", path: "/lab/a.constella.yaml" });
  diff.getState().setBaseline(
    {
      status: "ready",
      path: "/lab/a.constella.yaml",
      base: {
        kind: "commit",
        sha: "1".repeat(40),
        shortSha: "1111111",
        date: "2026-12-07T10:00:00+09:00",
        author: "t",
        subject: "機器を足す",
      },
      text: before,
      before: parsed.before,
    },
    { diff: parsed.diff, forTopology: store.getState().topology },
  );
  return { store, diff };
}

describe("書き出しに入れる Git の差分(SPEC 7.8)", () => {
  it("差分を出しているときは、今の図の印・消えたもの・凡例を集める", () => {
    const { store, diff } = setup();
    const result = diffForExport(diff.getState(), store.getState(), view);
    expect(result?.legend).toEqual({
      base: "最後のコミット 1111111 2026-12-07 10:00 機器を足す",
      counts: { added: 0, removed: 2, changed: 1 },
      positions: 0,
    });
    expect(result?.marks.nodes.get("rt1")?.kind).toBe("changed");
    expect(result?.ghosts.nodes.map((n) => [n.id, n.position])).toEqual([
      ["old1", { x: 200, y: 0 }],
    ]);
    expect(result?.ghosts.links).toHaveLength(1);
    // 過去のコミットを選んでいるとき
    diff.getState().setPinned("1".repeat(40));
    expect(diffForExport(diff.getState(), store.getState(), view)?.legend.base).toBe(
      "選んだコミット 1111111 2026-12-07 10:00 機器を足す",
    );
  });

  it("差分を出していない・計算し直す前の図なら undefined", () => {
    const { store, diff } = setup();
    store.getState().openText(`${after}# edited\n`, "/lab/a.constella.yaml");
    expect(diffForExport(diff.getState(), store.getState(), view)).toBeUndefined();
    diff.getState().disable();
    expect(diffForExport(diff.getState(), store.getState(), view)).toBeUndefined();
  });
});
