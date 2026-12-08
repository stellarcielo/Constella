import { describe, expect, it } from "vitest";
import { createEmptyTopology, type DiffGhosts } from "../../core";
import { ghostCenter, ghostFocusPoint, ghostScene } from "./ghostGeometry";

const ghosts: DiffGhosts = {
  nodes: [
    { id: "old1", kind: "device", label: "old1", guest: false },
    { id: "vm9", kind: "device", label: "vm9", guest: true },
  ],
  links: [
    {
      key: "link:0",
      a: { node: "sw1", ghost: false },
      b: { node: "old1", ghost: true },
      overlaps: false,
      jump: false,
    },
    {
      key: "link:1",
      a: { node: "sw1", ghost: false },
      b: { node: "rt1", ghost: false },
      overlaps: true,
      jump: false,
    },
    {
      key: "link:2",
      a: { node: "vm9", ghost: true },
      b: { node: "sw1", ghost: false },
      overlaps: false,
      jump: false,
    },
    {
      key: "link:3",
      a: { node: "gone", ghost: false },
      b: { node: "sw1", ghost: false },
      overlaps: false,
      jump: false,
    },
  ],
};
const live = new Map([
  ["sw1", { center: { x: 0, y: 0 }, hidden: false }],
  ["rt1", { center: { x: 100, y: 0 }, hidden: false }],
]);
const positions = new Map([
  ["old1", { x: 200, y: 100 }],
  ["vm9", { x: 0, y: 300 }],
]);

function scene(showGuests = true) {
  return ghostScene({
    ghosts,
    before: createEmptyTopology(),
    placed: positions,
    live: (id) => live.get(id),
    added: [],
    showGuests,
  });
}

describe("ゴーストを描く位置(SPEC 7.8)", () => {
  it("中心は、機器はアイコンの中心、箱は箱の中心", () => {
    expect(ghostCenter("device", { x: 0, y: 0 })).toEqual({ x: 48, y: 26 });
    expect(ghostCenter("bridge", { x: 0, y: 0 })).toEqual({ x: 48, y: 13 });
  });

  it("線の端は、今のノードかゴーストの中心。端の分からない線は入れない。今の線と重なる線はずらす", () => {
    const s = scene();
    expect(s.links.map((l) => l.key)).toEqual(["link:0", "link:1", "link:2"]);
    expect(s.links[0]).toMatchObject({ from: { x: 0, y: 0 }, to: { x: 248, y: 126 } });
    // 横向きの線は、上か下に 9 だけずらす
    expect(Math.abs(s.links[1].from.y)).toBe(9);
    expect(s.links[1].from.y).toBe(s.links[1].to.y);
  });

  it("ゲストを隠しているときは、ゲストのゴーストと、そこにつながる線を隠す", () => {
    const s = scene(false);
    expect(s.nodes.find((n) => n.id === "vm9")?.hidden).toBe(true);
    expect(s.links.find((l) => l.key === "link:2")?.hidden).toBe(true);
    expect(s.links.find((l) => l.key === "link:0")?.hidden).toBe(false);
  });

  it("表示を合わせる点: 機器・箱は中心、線は真ん中", () => {
    const s = scene();
    expect(ghostFocusPoint(s, "old1")).toEqual({ x: 248, y: 126 });
    expect(ghostFocusPoint(s, "link:0")).toEqual({ x: 124, y: 63 });
    expect(ghostFocusPoint(s, "nope")).toBeUndefined();
  });
});
