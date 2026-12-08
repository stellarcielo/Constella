import { describe, expect, it } from "vitest";
import { diffTopologies, parseTopology, type Topology } from "../core";
import { specExample, testCatalog } from "../core/testFixtures";
import { createDiffStore, type DiffBaseline, marksFor } from "./diffStore";

function load(text: string): Topology {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error("parse");
  return result.topology;
}

const before = load(specExample);
const ready: DiffBaseline = {
  status: "ready",
  path: "/a.yaml",
  base: { kind: "opened" },
  text: specExample,
  before,
};

describe("差分の状態(SPEC 7.8)", () => {
  it("最初はオフで、比べる相手も差分も無い", () => {
    const s = createDiffStore().getState();
    expect(s).toMatchObject({ enabled: false, baseline: { status: "idle" } });
    expect(s.diff).toBeUndefined();
    expect(s.counts).toBeUndefined();
    expect(s.forTopology).toBeUndefined();
  });

  it("オン・オフ。オフにすると比べる相手と差分も消える", () => {
    const store = createDiffStore();
    store.getState().enable({ status: "loading", path: "/a.yaml" });
    expect(store.getState()).toMatchObject({ enabled: true, baseline: { status: "loading" } });
    const after = load(specExample.replace("Edge Router", "Edge"));
    store
      .getState()
      .setBaseline(ready, { diff: diffTopologies(before, after), forTopology: after });
    store.getState().disable();
    expect(store.getState()).toMatchObject({ enabled: false, baseline: { status: "idle" } });
    expect(store.getState().diff).toBeUndefined();
    expect(store.getState().forTopology).toBeUndefined();
  });

  it("差分を入れると件数も入る。差分なしで入れ替えると、差分と件数は消える", () => {
    const store = createDiffStore();
    const after = load(specExample.replace("Edge Router", "Edge"));
    store
      .getState()
      .setBaseline(ready, { diff: diffTopologies(before, after), forTopology: after });
    expect(store.getState().counts).toEqual({ added: 0, removed: 0, changed: 1 });
    expect(store.getState().forTopology).toBe(after);
    store.getState().setBaseline({ status: "unavailable", path: "/a.yaml", reason: "no-git" });
    expect(store.getState().diff).toBeUndefined();
    expect(store.getState().counts).toBeUndefined();
  });

  it("同じ図で計算し直しても何もしない。違う図なら計算し直し、比べられる図が無ければ消す", () => {
    const store = createDiffStore();
    store.getState().setBaseline(ready);
    const t1 = load(specExample);
    store.getState().recompute(t1);
    const first = store.getState();
    expect(first.counts).toEqual({ added: 0, removed: 0, changed: 0 });
    store.getState().recompute(t1);
    expect(store.getState()).toBe(first);
    const t2 = load(specExample.replace("label: mgmt", "label: x"));
    store.getState().recompute(t2);
    expect(store.getState().counts).toEqual({ added: 0, removed: 0, changed: 1 });
    store.getState().recompute(undefined);
    expect(store.getState().diff).toBeUndefined();
  });

  it("比べる相手が読めていなければ、計算しない", () => {
    const store = createDiffStore();
    store.getState().enable({ status: "loading", path: "/a.yaml" });
    store.getState().recompute(load(specExample));
    expect(store.getState().diff).toBeUndefined();
  });

  it("図の印は差分と一緒に作り、同じ図なら同じ参照。差分を消すと印も消える", () => {
    const store = createDiffStore();
    store.getState().setBaseline(ready);
    const t1 = load(specExample.replace("Edge Router", "Edge"));
    store.getState().recompute(t1);
    const marks = store.getState().marks;
    expect(marks?.nodes.get("rt1")?.kind).toBe("changed");
    store.getState().recompute(t1);
    expect(store.getState().marks).toBe(marks);
    // 線の印のキーは、その図の Link.id
    const t2 = load(specExample.replace("label: mgmt", "label: x"));
    store.getState().recompute(t2);
    for (const key of store.getState().marks?.links.keys() ?? []) {
      expect(t2.links.some((l) => l.id === key)).toBe(true);
    }
    store.getState().recompute(undefined);
    expect(store.getState().marks).toBeUndefined();
    store.getState().recompute(t1);
    store.getState().disable();
    expect(store.getState().marks).toBeUndefined();
  });

  it("marksFor は、差分を計算した図のときだけ印を返す(古い図の印は使わない)", () => {
    const store = createDiffStore();
    store.getState().setBaseline(ready);
    const t1 = load(specExample.replace("Edge Router", "Edge"));
    store.getState().recompute(t1);
    expect(marksFor(store.getState(), t1)).toBe(store.getState().marks);
    // 同じ中身でも、別に読んだ図(Link.id が違う)には返さない
    expect(
      marksFor(store.getState(), load(specExample.replace("Edge Router", "Edge"))),
    ).toBeUndefined();
  });
});
