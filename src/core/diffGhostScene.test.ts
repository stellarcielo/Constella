import { describe, expect, it } from "vitest";
import { ghostCenter, ghostFocusPoint, ghostScene } from "./diffGhostScene";
import type { DiffGhosts } from "./diffGhosts";
import { parseTopology } from "./parse";
import { testCatalog } from "./testFixtures";
import { createEmptyTopology } from "./topology";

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
  groups: [],
  notes: [],
};
const live = new Map([
  ["sw1", { position: { x: -48, y: -26 }, center: { x: 0, y: 0 }, hidden: false }],
  ["rt1", { position: { x: 52, y: -26 }, center: { x: 100, y: 0 }, hidden: false }],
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

  it("消えたグループの枠: 前の版の座標(無ければ並べた位置・今の位置)から作る。出さない種類は入れない", () => {
    const result = parseTopology(
      `constella: 1
devices:
  a: { model: generic-server-2 }
  b: { model: generic-server-2 }
  c: { model: generic-server-2 }
groups:
  - { id: r1, kind: rack, members: [a, b] }
  - { id: s1, kind: site, members: [c] }
layout:
  a: { x: 0, y: 0 }
`,
      { catalog: testCatalog },
    );
    if (!result.ok) throw new Error("parse");
    const before = result.topology;
    const withGroups: DiffGhosts = {
      nodes: [],
      links: [],
      groups: [
        { key: "group#0", index: 0, title: "ラック: r1" },
        { key: "group#1", index: 1, title: "サイト: s1" },
      ],
      notes: [],
    };
    const scene = ghostScene({
      ghosts: withGroups,
      before,
      // b は並べたゴーストの位置、c は今の位置(名前を変えて c2)
      placed: new Map([["b", { x: 200, y: 0 }]]),
      live: (id) =>
        id === "c2"
          ? { position: { x: 400, y: 0 }, center: { x: 448, y: 26 }, hidden: false }
          : undefined,
      added: [],
      showGuests: true,
      renames: new Map([["c", "c2"]]),
      groupVisible: (g) => g.kind === "rack" || g.kind === "site",
    });
    expect(scene.groups.map((g) => g.key)).toEqual(["group#0", "group#1"]);
    const rack = scene.groups[0];
    // a(0, 0)と b(200, 0)を囲む(枠の作り方はグループの枠と同じ)
    expect(rack.x).toBeLessThan(0);
    expect(rack.x + rack.width).toBeGreaterThan(200 + 96);
    expect(scene.groups[1].x).toBeLessThan(400);
    expect(ghostFocusPoint(scene, "group#0")).toEqual({
      x: rack.x + rack.width / 2,
      y: rack.y + rack.height / 2,
    });
    // 出さない種類(サイト)は入れない
    const racksOnly = ghostScene({
      ghosts: withGroups,
      before,
      placed: new Map([["b", { x: 200, y: 0 }]]),
      live: () => undefined,
      added: [],
      showGuests: true,
      groupVisible: (g) => g.kind === "rack",
    });
    expect(racksOnly.groups.map((g) => g.key)).toEqual(["group#0"]);
  });

  it("消えたテキスト: 前の版の位置と、大きさの見積もり(背景の余白を含む)。表示を合わせる点は真ん中", () => {
    const result = parseTopology(
      'constella: 1\nnotes:\n  - { text: "ab\\ncd", x: 10, y: 20, size: large }\n',
      {
        catalog: testCatalog,
      },
    );
    if (!result.ok) throw new Error("parse");
    const scene = ghostScene({
      ghosts: { nodes: [], links: [], groups: [], notes: [{ key: "note#0", index: 0 }] },
      before: result.topology,
      placed: new Map(),
      live: () => undefined,
      added: [],
      showGuests: true,
    });
    const [note] = scene.notes;
    expect(note).toMatchObject({ key: "note#0", lines: ["ab", "cd"], fontSize: 20, x: 10, y: 20 });
    expect(note.width).toBeGreaterThan(20);
    expect(note.height).toBeGreaterThan(40);
    expect(ghostFocusPoint(scene, "note#0")).toEqual({
      x: 10 + note.width / 2,
      y: 20 + note.height / 2,
    });
  });
});
