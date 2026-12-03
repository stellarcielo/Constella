import { describe, expect, it } from "vitest";
import { fanShapes, planFans, straightFanRoutes } from "./fans";
import type { Point } from "./linkGeometry";
import { deviceRouteNode, orthogonalRoutes, type RouteLine, type RouteNode } from "./orthogonal";
import { parseTopology } from "./parse";
import { renderSvg } from "./render";
import { testCatalog } from "./testFixtures";

/** 上に hub、下に横一列の pc1〜pcN(200px ごと) */
function star(count: number, hubX = 200): Map<string, RouteNode> {
  const nodes = new Map<string, RouteNode>([["hub", deviceRouteNode({ x: hubX, y: 0 })]]);
  for (let i = 1; i <= count; i++) {
    nodes.set(`pc${i}`, deviceRouteNode({ x: (i - 1) * 200, y: 300 }));
  }
  return nodes;
}

const lines = (count: number, flip = new Set<number>()): RouteLine[] =>
  Array.from({ length: count }, (_, k) => {
    const i = k + 1;
    return flip.has(i)
      ? { id: `l${i}`, a: `pc${i}`, b: "hub", mergeable: true }
      : { id: `l${i}`, a: "hub", b: `pc${i}`, mergeable: true };
  });

describe("幹にまとめる線の組(SPEC 7.3)", () => {
  it("同じ辺から 3 台以上の別々のノードへ出る線を組にする。向きは問わない", () => {
    const fans = planFans(lines(4, new Set([2])), star(4));
    expect(fans).toHaveLength(1);
    expect(fans[0]).toMatchObject({ hub: "hub", side: "bottom" });
    expect(fans[0].members.map(({ id, hub }) => [id, hub])).toEqual([
      ["l1", "a"],
      ["l2", "b"],
      ["l3", "a"],
      ["l4", "a"],
    ]);
  });

  it("2 台まで、まとめてよくない線、すき間の無い線は組にしない", () => {
    expect(planFans(lines(2), star(2))).toEqual([]);
    const notMergeable = lines(3).map((line, i) =>
      i === 0 ? { ...line, mergeable: false } : line,
    );
    expect(planFans(notMergeable, star(3))).toEqual([]);
    // pc3 を hub のすぐ横に置くと、縦にも横にもすき間が無い
    const nodes = star(3);
    nodes.set("pc3", deviceRouteNode({ x: 260, y: 10 }));
    expect(planFans(lines(3), nodes)).toEqual([]);
  });

  it("両端とも組になれる線は、線の多い組に入れる", () => {
    // big の下の辺から 4 本(そのうち 1 本が hub へ)、hub の上の辺から 3 本(big・t1・t2 へ)
    const nodes = star(3);
    nodes.set("big", deviceRouteNode({ x: 200, y: -500 }));
    for (const x of [0, 400, 600]) nodes.set(`up${x}`, deviceRouteNode({ x, y: -250 }));
    nodes.set("t1", deviceRouteNode({ x: -300, y: -200 }));
    nodes.set("t2", deviceRouteNode({ x: 800, y: -200 }));
    const all: RouteLine[] = [
      ...lines(3),
      { id: "u0", a: "big", b: "up0", mergeable: true },
      { id: "u1", a: "big", b: "up400", mergeable: true },
      { id: "u2", a: "big", b: "up600", mergeable: true },
      { id: "core", a: "big", b: "hub", mergeable: true },
      { id: "t1", a: "hub", b: "t1", mergeable: true },
      { id: "t2", a: "hub", b: "t2", mergeable: true },
    ];
    // hub の上の辺は、core を big に取られて 2 本になるので、組にしない
    const fans = planFans(all, nodes);
    expect(fans.map((f) => [f.hub, f.members.map((m) => m.id)])).toEqual([
      ["big", ["u0", "u1", "u2", "core"]],
      ["hub", ["l1", "l2", "l3"]],
    ]);
  });
});

describe("直角の線の幹(SPEC 7.3)", () => {
  it("幹は 1 か所から出て、横の線から各ノードへ枝を下ろす", () => {
    const routes = orthogonalRoutes(lines(4, new Set([3])), star(4), { fans: true });
    const root = routes.get("l1")?.fan?.shared[0];
    const level = routes.get("l1")?.fan?.shared[1].y ?? 0;
    expect(root).toEqual({ x: 200, y: 0 });
    expect(level).toBeGreaterThan(50);
    expect(level).toBeLessThan(270);
    for (const id of ["l1", "l2", "l3", "l4"]) {
      const route = routes.get(id);
      const fan = route?.fan;
      expect(fan?.shared[0]).toEqual(root);
      // 枝は横の線から、まっすぐ下りる
      expect(fan?.branch[0].y).toBeCloseTo(level);
      expect(fan?.branch[0].x).toBeCloseTo(fan?.branch[1].x ?? NaN);
      // 根元の端の出る位置は、組で 1 つ
      expect(route?.ends[fan?.hub ?? "a"]).toEqual({ index: 0, count: 1, gap: 0 });
    }
    // 根元が端 b の線は、点の並びが逆になる
    const flipped = routes.get("l3");
    expect(flipped?.fan?.hub).toBe("b");
    expect(flipped?.points[flipped.points.length - 1]).toEqual(root);
  });

  it("組に入らない線は、幹とは別の位置から出す。fans が無ければ今までどおり", () => {
    const nodes = star(3);
    nodes.set("bridge", deviceRouteNode({ x: 900, y: 300 }));
    const all = [...lines(3), { id: "up", a: "hub", b: "bridge" }];
    const routes = orthogonalRoutes(all, nodes, { fans: true });
    expect(routes.get("up")?.fan).toBeUndefined();
    expect(routes.get("up")?.ends.a.count).toBe(2);
    expect(routes.get("l1")?.ends.a).toMatchObject({ count: 2 });
    expect([...orthogonalRoutes(all, nodes).values()].some((r) => r.fan)).toBe(false);
  });

  it("幹の形: 横の線の両端、分かれ目の点、根元の出る位置", () => {
    const [shape] = fanShapes(orthogonalRoutes(lines(4), star(4, 300), { fans: true }));
    expect(shape.node).toBe("hub");
    expect(shape.lines).toEqual(["l1", "l2", "l3", "l4"]);
    const level = shape.trunk[1].y;
    expect(shape.trunk[0]).toEqual({ x: 300, y: 0 });
    expect(shape.bus?.map((p) => p.x)).toEqual([0, 600]);
    // 枝の分かれ目(pc2・pc3)と、幹の先(横の線の途中)に点を打つ。両端の角には打たない
    const xs = (points: Point[]) => points.map((p) => Math.round(p.x)).sort((a, b) => a - b);
    expect(xs(shape.dots)).toEqual([200, 300, 400]);
    expect(shape.dots.every((p) => Math.abs(p.y - level) < 0.01)).toBe(true);
    expect(shape.slot).toEqual({ index: 0, count: 1, gap: 0 });
  });
});

describe("まっすぐの線の幹(SPEC 7.3)", () => {
  it("幹は根元の中心から辺の外へまっすぐ伸ばし、分かれ目から各ノードの中心へ引く", () => {
    const nodes = star(3);
    const routes = straightFanRoutes(lines(3, new Set([2])), nodes);
    expect([...routes.keys()]).toEqual(["l1", "l2", "l3"]);
    const split = routes.get("l1")?.fan?.shared[1];
    expect(split?.x).toBe(200);
    expect(routes.get("l1")?.points).toEqual([{ x: 200, y: 0 }, split, { x: 0, y: 300 }]);
    expect(routes.get("l2")?.points).toEqual([{ x: 200, y: 300 }, split, { x: 200, y: 0 }]);
    const [shape] = fanShapes(routes);
    expect(shape.bus).toBeUndefined();
    expect(shape.dots).toEqual([split]);
  });

  it("組にならない線は、道筋を返さない", () => {
    expect(straightFanRoutes(lines(2), star(2)).size).toBe(0);
  });
});

describe("SVG の幹(SPEC 7.3)", () => {
  const pcs = [1, 2, 3, 4];
  const text = (routing: string) => `constella: 1
devices:
  sw1: { model: generic-l2switch-24 }
${pcs.map((i) => `  pc${i}: { model: generic-pc }`).join("\n")}
links:
${pcs.map((i) => `  - { a: sw1:Gi0/${i}, b: pc${i}:eth0 }`).join("\n")}
layout:
  _routing: ${routing}
  sw1: { x: 300, y: 0 }
${pcs.map((i) => `  pc${i}: { x: ${(i - 1) * 200}, y: 320 }`).join("\n")}
`;
  const load = (routing: string) => {
    const result = parseTopology(text(routing), { catalog: testCatalog });
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    return result.topology;
  };

  it("幹と横の線を 1 回描き、枝は線ごと。根元に IF 名の範囲、分かれ目に点", () => {
    for (const routing of ["orthogonal", "straight"]) {
      const { svg } = renderSvg(load(routing), testCatalog, { mergeLinks: true });
      expect(svg).toContain(">Gi0/1-4</text>");
      expect(svg).not.toContain(">Gi0/1</text>");
      expect(svg.match(/>eth0<\/text>/g)).toHaveLength(4);
      expect(svg).toContain("<circle ");
      // 枝 4 本と、幹(直角の線の図では横の線も)
      const paths = svg.match(/<path d="M [^"]*" fill="none" stroke-width="2"/g) ?? [];
      expect(paths).toHaveLength(routing === "orthogonal" ? 6 : 5);
    }
  });

  it("まとめないときは、今までどおり 1 本ずつ描く", () => {
    const { svg } = renderSvg(load("orthogonal"), testCatalog);
    expect(svg).not.toContain("<circle ");
    expect(svg).toContain(">Gi0/1</text>");
    expect(svg).not.toContain(">Gi0/1-4</text>");
  });
});
