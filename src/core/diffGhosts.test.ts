import { describe, expect, it } from "vitest";
import { diffTopologies } from "./diff";
import {
  diffGhosts,
  ghostPosition,
  ghostsToPlace,
  placeGhosts,
  placeNearNeighbors,
} from "./diffGhosts";
import { parseTopology } from "./parse";
import { testCatalog } from "./testFixtures";
import type { Topology } from "./types";

function load(text: string): Topology {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.topology;
}

function ghostsOf(beforeText: string, afterText: string) {
  const before = load(beforeText);
  const after = load(afterText);
  return {
    ghosts: diffGhosts(diffTopologies(before, after), before, after, testCatalog),
    before,
    after,
  };
}

const base = `constella: 1
devices:
  rt1: { model: generic-router-4 }
  sw1: { model: generic-l2switch-24 }
  old1: { model: generic-server-2, label: Old }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
      vmbr1: { type: bridge }
  vm1: { model: generic-vm, host: pve1 }
links:
  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }
  - { a: rt1:Gi0/1, b: sw1:Gi0/2 }
  - { a: sw1:Gi0/24, b: old1:eth0 }
  - { a: vm1:net0, b: pve1:vmbr1 }
layout:
  rt1: { x: 0, y: 0 }
  old1: { x: 300, y: 200 }
`;

describe("消えたもの(ゴースト。SPEC 7.8)", () => {
  it("同じ図にはゴーストが無い", () => {
    const { ghosts } = ghostsOf(base, base);
    expect(ghosts).toEqual({ nodes: [], links: [], groups: [], notes: [] });
  });

  it("消えた機器と、そこにつながっていた線。今もある端は今のノード、消えた端はゴースト", () => {
    const after = base
      .replace("  old1: { model: generic-server-2, label: Old }\n", "")
      .replace("  - { a: sw1:Gi0/24, b: old1:eth0 }\n", "");
    const { ghosts } = ghostsOf(base, after);
    expect(ghosts.nodes).toEqual([{ id: "old1", kind: "device", label: "Old", guest: false }]);
    expect(ghosts.links).toEqual([
      {
        key: "link:2",
        a: { node: "sw1", ghost: false },
        b: { node: "old1", ghost: true },
        overlaps: false,
        jump: false,
      },
    ]);
  });

  it("今の線が同じ 2 台の間にあれば、重なると印を付ける。飛び先表示の 2 台なら、そのことも付ける", () => {
    const removed = base.replace("  - { a: rt1:Gi0/1, b: sw1:Gi0/2 }\n", "");
    expect(ghostsOf(base, removed).ghosts.links[0]).toMatchObject({ overlaps: true, jump: false });
    const jumped = `${removed}  _jumps: [ rt1 sw1 ]\n`;
    expect(ghostsOf(base, jumped).ghosts.links[0]).toMatchObject({ jump: true });
  });

  it("消えたブリッジと、ブリッジでなくなった IF の箱。消えたホストの箱とゲストも", () => {
    const noVmbr1 = base
      .replace("      vmbr1: { type: bridge }\n", "")
      .replace("  - { a: vm1:net0, b: pve1:vmbr1 }\n", "");
    const { ghosts } = ghostsOf(base, noVmbr1);
    expect(ghosts.nodes).toEqual([
      { id: "pve1:vmbr1", kind: "bridge", label: "vmbr1", guest: true },
    ]);
    // 線の端は、消えた箱のゴースト
    expect(ghosts.links[0]).toMatchObject({
      a: { node: "vm1", ghost: false },
      b: { node: "pve1:vmbr1", ghost: true },
    });
    const notBridge = base.replace("vmbr1: { type: bridge }", "vmbr1: { description: x }");
    expect(ghostsOf(base, notBridge).ghosts.nodes.map((n) => n.id)).toEqual(["pve1:vmbr1"]);
    const noHost = base
      .replace(/ {2}pve1:\n(?: {4}.*\n)+/, "")
      .replace("  vm1: { model: generic-vm, host: pve1 }\n", "")
      .replace("  - { a: vm1:net0, b: pve1:vmbr1 }\n", "");
    const host = ghostsOf(base, noHost).ghosts;
    expect(host.nodes.map((n) => `${n.id}:${n.kind}:${n.guest}`)).toEqual([
      "pve1:device:false",
      "vm1:device:true",
      "pve1:vmbr0:bridge:true",
      "pve1:vmbr1:bridge:true",
    ]);
    expect(host.links[0]).toMatchObject({
      a: { node: "vm1", ghost: true },
      b: { node: "pve1:vmbr1", ghost: true },
    });
  });

  it("位置: 前の版の座標を使い、無ければ並べた位置。座標も並べた位置も無いものを、並べる相手にする", () => {
    const after = base
      .replace("  old1: { model: generic-server-2, label: Old }\n", "")
      .replace("  rt1: { model: generic-router-4 }\n", "")
      .replace(/ {2}- \{ a: rt1.*\n/g, "")
      .replace("  - { a: sw1:Gi0/24, b: old1:eth0 }\n", "");
    const { ghosts, before } = ghostsOf(base, after);
    expect(ghosts.nodes.map((n) => n.id)).toEqual(["rt1", "old1"]);
    expect(ghostPosition("old1", before, new Map())).toEqual({ x: 300, y: 200 });
    expect(ghostsToPlace(ghosts, before, new Map())).toEqual([]);
    const noLayout = load(base.replace(/layout:\n(.*\n)*/, ""));
    expect(ghostsToPlace(ghosts, noLayout, new Map([["rt1", { x: 1, y: 1 }]]))).toEqual(["old1"]);
  });

  it("同じ位置に増えた機器があれば、少しずらして、その機器の ID を添える", () => {
    const ghosts = {
      nodes: [
        { id: "old1", kind: "device" as const, label: "old1", guest: false },
        { id: "pve1:vmbr1", kind: "bridge" as const, label: "vmbr1", guest: true },
      ],
      links: [],
    };
    const at = { x: 100, y: 100 };
    const placed = placeGhosts(ghosts, () => at, [{ id: "new1", position: { x: 104, y: 97 } }]);
    expect(placed[0]).toMatchObject({ position: { x: 118, y: 118 }, nearAdded: "new1" });
    // 箱はずらさない
    expect(placed[1]).toMatchObject({ position: at });
    expect(placed[1].nearAdded).toBeUndefined();
    // 離れていればずらさない
    const far = placeGhosts(ghosts, () => at, [{ id: "new1", position: { x: 200, y: 100 } }]);
    expect(far[0].nearAdded).toBeUndefined();
    // 位置の分からないゴーストは入れない
    expect(placeGhosts(ghosts, () => undefined, [])).toEqual([]);
    // 箱は、同じ位置に増えた箱があればずらす(機器とは比べない)
    const boxes = placeGhosts(ghosts, () => at, [
      { id: "pve1:vnet30", kind: "bridge", position: { x: 100, y: 100 } },
    ]);
    expect(boxes[0].nearAdded).toBeUndefined();
    expect(boxes[1]).toMatchObject({ position: { x: 118, y: 118 }, nearAdded: "pve1:vnet30" });
  });

  it("座標の無い消えた機器は、前につながっていた機器のまわりに置く。つながりが無ければ置かない", () => {
    const before = load(base.replace(/layout:\n(.*\n)*/, ""));
    const positions = new Map([["sw1", { x: 400, y: 100 }]]);
    const placed = placeNearNeighbors(["old1", "vm1"], before, (id) => positions.get(id));
    expect(placed.get("old1")).toEqual({ x: 400, y: 230 });
    // vm1 のつながる先(pve1 の箱)の位置は分からないので置かない
    expect(placed.has("vm1")).toBe(false);
    // 今の機器がいる場所には置かず、次に近い空いた場所にする
    const avoided = placeNearNeighbors(["old1"], before, (id) => positions.get(id), [
      { x: 400, y: 230 },
    ]);
    expect(avoided.get("old1")).toEqual({ x: 530, y: 100 });
  });

  it("端が変わった線は、前の線もゴーストにする。今も同じ 2 台の間なら描かない", () => {
    const withOld = base.replace(
      "  - { a: sw1:Gi0/24, b: old1:eth0 }\n",
      "  - { a: sw1:Gi0/24, b: old1:eth0 }\n  - { a: rt1:Gi0/2, b: old1:eth1 }\n",
    );
    // rt1:Gi0/2 の先を old1 から sw1 へ(つなぎ替え): 前の線 rt1 ↔ old1 を描く
    const rewired = withOld.replace("a: rt1:Gi0/2, b: old1:eth1", "a: rt1:Gi0/2, b: sw1:Gi0/3");
    const { ghosts } = ghostsOf(withOld, rewired);
    expect(ghosts.nodes).toEqual([]);
    expect(ghosts.links).toEqual([
      {
        key: "link:3",
        a: { node: "rt1", ghost: false },
        b: { node: "old1", ghost: false },
        overlaps: false,
        jump: false,
      },
    ]);
    // 同じ 2 台の間のまま、ポートだけ替えた: 描かない
    const port = withOld.replace("a: rt1:Gi0/2, b: old1:eth1", "a: rt1:Gi0/3, b: old1:eth1");
    expect(ghostsOf(withOld, port).ghosts.links).toEqual([]);
  });

  it("ID を変えた機器: ゴーストにしない。消えた線の端は今の ID、消えた箱は前の ID(前の座標に合わせる)", () => {
    // pve1 → pve-a。vmbr1 をブリッジでなくし、vm1 を vmbr0 へつなぎ替える。rt1 → edge1(座標で見分ける)、
    // rt1 ↔ sw1 の 2 本目を消す
    // pve1 はラベルで見分ける(vm1 のつながりは、IF が vmbr1 から vmbr0 に変わるので手がかりにならない)
    const labeled = base.replace(
      "    model: generic-hypervisor-4\n",
      "    model: generic-hypervisor-4\n    label: PVE\n",
    );
    const after = labeled
      .split("pve1")
      .join("pve-a")
      .replace("      vmbr1: { type: bridge }\n", "      vmbr1: { description: spare }\n")
      .replace("  - { a: vm1:net0, b: pve-a:vmbr1 }\n", "  - { a: vm1:net0, b: pve-a:vmbr0 }\n")
      .split("rt1")
      .join("edge1")
      .replace("  - { a: edge1:Gi0/1, b: sw1:Gi0/2 }\n", "");
    const { ghosts, before, after: now } = ghostsOf(labeled, after);
    const diff = diffTopologies(before, now);
    expect(
      diff.devices.filter((d) => d.renamedFrom).map((d) => `${d.renamedFrom}>${d.id}`),
    ).toEqual(["rt1>edge1", "pve1>pve-a"]);
    expect(ghosts.nodes).toEqual([
      { id: "pve1:vmbr1", kind: "bridge", label: "vmbr1", guest: true },
    ]);
    // vm1 の線はつなぎ替え(前の線は消えた箱へ)、rt1 ↔ sw1 の 2 本目は消えた線(端は今の edge1)
    expect(ghosts.links.map((l) => [l.key, l.a, l.b, l.overlaps])).toEqual([
      ["link:3", { node: "vm1", ghost: false }, { node: "pve1:vmbr1", ghost: true }, false],
      ["link:1", { node: "edge1", ghost: false }, { node: "sw1", ghost: false }, true],
    ]);
  });

  it("消えたグループ: キーは group#前の版の番号、名前は種類とラベルか ID", () => {
    const before = `${base}groups:\n  - { id: keep, members: [rt1] }\n  - { id: r1, kind: rack, label: Rack 1, members: [sw1, old1] }\n  - { kind: site, members: [rt1] }\n`;
    const after = `${base}groups:\n  - { id: keep, members: [rt1] }\n`;
    expect(ghostsOf(before, after).ghosts.groups).toEqual([
      { key: "group#1", index: 1, title: "ラック: Rack 1" },
      { key: "group#2", index: 2, title: "拠点: (ID なし)" },
    ]);
  });

  it("今もあるホストから消えた VNet の箱はゴーストにし、そこへの消えた線もゴーストの箱へ引く", () => {
    const sdn = `constella: 1
devices:
  pve1: { model: generic-hypervisor-4 }
  vm1: { model: generic-vm, host: pve1 }
links:
  - { a: vm1:net0, b: pve1:vnet10 }
sdn:
  zones:
    z1: { type: simple }
  vnets:
    vnet10: { zone: z1 }
`;
    // 最後のゲストの線を消した(VNet は残る)
    const noLink = sdn.replace("  - { a: vm1:net0, b: pve1:vnet10 }\n", "");
    expect(ghostsOf(sdn, noLink).ghosts).toMatchObject({
      nodes: [{ id: "pve1:vnet10", kind: "bridge", label: "vnet10", guest: true }],
      links: [{ a: { node: "vm1", ghost: false }, b: { node: "pve1:vnet10", ghost: true } }],
    });
    // VNet を消した(線の端は、ホストの IF になる)
    const noVnet = sdn.replace("    vnet10: { zone: z1 }\n", "    other: { zone: z1 }\n");
    expect(ghostsOf(sdn, noVnet).ghosts.nodes.map((n) => n.id)).toEqual(["pve1:vnet10"]);
  });

  it("消えたテキスト: キーは note#前の版の番号", () => {
    const before = `${base}notes:\n  - { text: a, x: 0, y: 0 }\n  - { text: gone, x: 9, y: 9 }\n`;
    const after = `${base}notes:\n  - { text: a, x: 0, y: 0 }\n`;
    expect(ghostsOf(before, after).ghosts.notes).toEqual([{ key: "note#1", index: 1 }]);
  });
});
