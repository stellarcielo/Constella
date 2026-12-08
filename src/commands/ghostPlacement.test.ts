import { describe, expect, it } from "vitest";
import { diffFromText } from "../core";
import { testCatalog } from "../core/testFixtures";
import { createDiffStore } from "../store/diffStore";
import { createTopologyStore } from "../store/topologyStore";
import { createGhostPlacement } from "./ghostPlacement";

const before = `constella: 1
devices:
  sw1: { model: generic-l2switch-24 }
  old1: { model: generic-server-2 }
  old2: { model: generic-server-2 }
links:
  - { a: sw1:Gi0/24, b: old1:eth0 }
layout:
  sw1: { x: 400, y: 100 }
  old2: { x: 0, y: 0 }
`;
const after = `constella: 1
devices:
  sw1: { model: generic-l2switch-24 }
layout:
  sw1: { x: 400, y: 100 }
`;

function setup() {
  const store = createTopologyStore(testCatalog);
  store.getState().openText(after, "/lab/a.constella.yaml");
  const diff = createDiffStore();
  const placement = createGhostPlacement({ store, diff });
  const ready = (text = before) => {
    const parsed = diffFromText(text, store.getState().topology, { catalog: testCatalog });
    if (!parsed.ok) throw new Error("parse");
    diff.getState().enable({ status: "loading", path: "/lab/a.constella.yaml" });
    diff.getState().setBaseline(
      {
        status: "ready",
        path: "/lab/a.constella.yaml",
        base: { kind: "opened" },
        text,
        before: parsed.before,
      },
      { diff: parsed.diff, forTopology: store.getState().topology },
    );
  };
  return { store, diff, placement, ready };
}

describe("座標の無いゴーストの位置(SPEC 7.8)", () => {
  it("座標の無いゴーストだけを、前につながっていた機器のまわりに並べる", async () => {
    const env = setup();
    env.ready();
    await env.placement.idle();
    const positions = env.diff.getState().ghostPositions;
    // old1 は sw1 のまわり、old2 は前の版の座標があるので並べない
    expect(positions.get("old1")).toEqual({ x: 400, y: 230 });
    expect(positions.has("old2")).toBe(false);
  });

  it("比べる相手が変わったら、並べた位置は空に戻して並べ直す", async () => {
    const env = setup();
    env.ready();
    await env.placement.idle();
    const first = env.diff.getState().ghostPositions;
    expect(first.size).toBe(1);
    env.ready(before.replace("old2: { x: 0, y: 0 }", "old2: { x: 5, y: 5 }"));
    await env.placement.idle();
    // 新しい前の版のために並べ直した(前の結果を使い回していない)
    expect(env.diff.getState().ghostPositions).not.toBe(first);
    expect(env.diff.getState().ghostPositions.get("old1")).toEqual({ x: 400, y: 230 });
  });

  it("差分を切ると、並べた位置も消える", async () => {
    const env = setup();
    env.ready();
    await env.placement.idle();
    env.diff.getState().disable();
    expect(env.diff.getState().ghostPositions.size).toBe(0);
  });
});
