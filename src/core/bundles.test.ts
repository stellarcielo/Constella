import { describe, expect, it } from "vitest";
import {
  bundleKey,
  bundleLinks,
  bundleName,
  bundleProblem,
  bundleRings,
  groupBundles,
  hasBundledLink,
  unbundleLinks,
} from "./bundles";
import { parseTopology } from "./parse";
import { renderSvg } from "./render";
import { serializeTopology } from "./serialize";
import { testCatalog } from "./testFixtures";
import type { Topology } from "./types";

function load(text: string): Topology {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.topology;
}

const base = `constella: 1
devices:
  sw1: { model: generic-l2switch-24 }
  sw2: { model: generic-l2switch-24 }
  srv1: { model: generic-server-2 }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge, members: [ eno1 ] }
links:
  - { a: sw1:Te0/25, b: sw2:Te0/25 }
  - { a: sw2:Te0/26, b: sw1:Te0/26 }
  - { a: sw1:Te0/27, b: sw2:Te0/27 }
  - { a: sw1:Gi0/1, b: srv1:eth0 }
  - { a: srv1:eth1, b: sw1:Gi0/2 }
  - { a: sw1:Gi0/3, b: pve1:eno1 }
  - { a: sw1:Gi0/4, b: pve1:eno2 }
`;
const ids = (t: Topology, ...at: number[]) => at.map((i) => t.links[i].id);
const info = (t: Topology, device: string, name: string) =>
  t.devices.get(device)?.interfaces.get(name);

describe("リンクを束ねる(SPEC 7.1)", () => {
  it("両端に 802.3ad の bond を作る。ネットワーク機器は Po1 から(両端でそろえる)、ほかは bond0 から", () => {
    const t = load(base);
    expect(bundleLinks(t, ids(t, 3, 4), testCatalog)).toBe(true);
    expect(info(t, "sw1", "Po1")).toMatchObject({
      type: "bond",
      bondMode: "802.3ad",
      members: ["Gi0/1", "Gi0/2"],
    });
    expect(info(t, "srv1", "bond0")).toMatchObject({ members: ["eth0", "eth1"] });
    // sw1 は Po1 を使っているので、sw2 も Po2 にする。線の向きは問わない
    bundleLinks(t, ids(t, 0, 1), testCatalog);
    expect(info(t, "sw1", "Po2")?.members).toEqual(["Te0/25", "Te0/26"]);
    expect(info(t, "sw2", "Po2")?.members).toEqual(["Te0/25", "Te0/26"]);
    expect(serializeTopology(t).text).toContain("members: [ Te0/25, Te0/26 ]");
  });

  it("既にある bond に足す。片側だけ束ねてあれば、足りない側を作る", () => {
    const t = load(base);
    bundleLinks(t, ids(t, 0, 1), testCatalog);
    bundleLinks(t, ids(t, 1, 2), testCatalog);
    expect(info(t, "sw2", "Po1")?.members).toEqual(["Te0/25", "Te0/26", "Te0/27"]);
    t.devices.get("sw1")?.interfaces.delete("Po1");
    bundleLinks(t, ids(t, 0, 2), testCatalog);
    expect(info(t, "sw1", "Po1")?.members).toEqual(["Te0/25", "Te0/27"]);
    expect(info(t, "sw2", "Po1")?.members).toHaveLength(3);
  });

  it("束ねられないときは理由を返し、図を変えない", () => {
    const t = load(base);
    expect(bundleProblem(t, ids(t, 0))).toContain("2 本以上");
    expect(bundleProblem(t, ids(t, 0, 3))).toContain("同じ 2 台の間");
    expect(bundleProblem(t, ids(t, 5, 6))).toBe(
      "pve1:eno1 は vmbr0 に入っているので、束ねられません",
    );
    expect(bundleLinks(t, ids(t, 5, 6), testCatalog)).toBe(false);
    expect(info(t, "sw1", "Po1")).toBeUndefined();
    bundleLinks(t, ids(t, 0, 1), testCatalog);
    expect(bundleProblem(t, ids(t, 0, 1))).toBe("既に束ねてあります");
  });

  it("束ねるのをやめると members から外す。空の bond は、ほかに設定が無ければ消し、あれば残す", () => {
    const t = load(base);
    bundleLinks(t, ids(t, 0, 1, 2), testCatalog);
    expect(hasBundledLink(t, ids(t, 0))).toBe(true);
    unbundleLinks(t, ids(t, 2));
    expect(info(t, "sw1", "Po1")?.members).toEqual(["Te0/25", "Te0/26"]);
    const po1 = info(t, "sw2", "Po1");
    if (po1) po1.vlans = "10,20";
    unbundleLinks(t, ids(t, 0, 1));
    expect(info(t, "sw1", "Po1")).toBeUndefined();
    expect(info(t, "sw2", "Po1")).toEqual({
      type: "bond",
      bondMode: "802.3ad",
      vlans: "10,20",
      extra: {},
    });
    expect(hasBundledLink(t, ids(t, 0, 1, 2))).toBe(false);
  });
});

describe("束ねた線の輪(SPEC 7.3)", () => {
  it("同じ 2 台の間で、両端の bond が同じ線が 1 つの束(向きは問わない)。名前が違えば並べる", () => {
    const ends = { a: "sw1", b: "srv1", aBond: "Po1", bBond: "bond0" };
    const turned = { a: "srv1", b: "sw1", aBond: "bond0", bBond: "Po1" };
    expect(bundleKey(ends)).toBe(bundleKey(turned));
    expect(bundleKey({ ...ends, aBond: "Po2" })).not.toBe(bundleKey(ends));
    expect(bundleKey({ a: "sw1", b: "srv1" })).toBeUndefined();
    expect(bundleName(ends)).toBe("bond0 / Po1");
    expect(bundleName({ ...ends, bBond: "Port-channel1" })).toBe("Port-channel1");
  });

  it("同じ束の線を隣り合わせる", () => {
    expect(
      groupBundles(["a1", "b1", "x", "a2", "b2"], (s) => (s.length > 1 ? s[0] : undefined)),
    ).toEqual(["a1", "a2", "b1", "b2", "x"]);
  });

  const vertical = (x: number) => [
    { x, y: 0 },
    { x, y: 200 },
  ];

  it("線の真ん中に、線を横切る向きに囲む。1 本だけの束には出さない", () => {
    const line = (id: string, x: number, bundle = "k") => ({
      id,
      bundle,
      name: "Po1",
      points: vertical(x),
    });
    const [ring, ...rest] = bundleRings([line("1", -9), line("2", 9), line("3", 40, "other")], []);
    expect(rest).toEqual([]);
    expect(ring).toMatchObject({ links: ["1", "2"], name: "Po1", rx: 16, ry: 5 });
    expect(ring.center.x).toBeCloseTo(0);
    expect(ring.center.y).toBeCloseTo(100);
    expect(Math.abs(ring.angle) % 180).toBeCloseTo(0);
    // 名前は右
    expect(ring.label.x).toBeGreaterThan(16);
  });

  it("ラベルなどと重ならないところへずらす", () => {
    const lines = [-9, 9].map((x, i) => ({
      id: String(i),
      bundle: "k",
      name: "Po1",
      points: vertical(x),
    }));
    const [ring] = bundleRings(lines, [{ center: { x: 0, y: 100 }, width: 60, height: 30 }]);
    expect(Math.abs(ring.center.y - 100)).toBeGreaterThanOrEqual(20);
  });

  it("直角に折れる線は、並んで通る区間で囲む", () => {
    const route = (x: number, y: number) => [
      { x, y: 0 },
      { x, y },
      { x: 300 + x, y },
      { x: 300 + x, y: 200 },
    ];
    const [ring] = bundleRings(
      [
        { id: "1", bundle: "k", name: "Po1", points: route(0, 110) },
        { id: "2", bundle: "k", name: "Po1", points: route(18, 92) },
      ],
      [],
    );
    expect(ring.center.y).toBeCloseTo(101);
    expect(Math.abs(Math.abs(ring.angle) - 90)).toBeCloseTo(0);
  });

  it("SVG に輪と名前を出し、ポートに VLAN が無ければ bond の VLAN をラベルに書く", () => {
    const t = load(`constella: 1
devices:
  sw1:
    model: generic-l2switch-24
    interfaces:
      Po1: { members: [ Te0/25, Te0/26 ], mode: trunk, vlans: "10,20" }
  sw2: { model: generic-l2switch-24 }
links:
  - { a: sw1:Te0/25, b: sw2:Te0/25 }
  - { a: sw1:Gi0/1, b: sw2:Gi0/1 }
  - { a: sw1:Te0/26, b: sw2:Te0/26 }
layout:
  sw1: { x: 0, y: 0 }
  sw2: { x: 0, y: 320 }
`);
    const { svg } = renderSvg(t, testCatalog);
    expect(svg.match(/<ellipse /g)).toHaveLength(1);
    // 束ねた 2 本は隣り合う(18px 間隔の 2 本を囲む)
    expect(svg).toMatch(/<ellipse [^>]*rx="16"/);
    // 両端のラベル 2 つと、輪の名前
    expect(svg.match(/>Po1<\/text>/g)).toHaveLength(3);
    expect(svg.match(/>trunk 10,20<\/text>/g)).toHaveLength(2);
    const long = renderSvg(t, testCatalog, { longIfNames: true }).svg;
    expect(long).toContain(">Port-channel1</text>");
    const hidden = renderSvg(t, testCatalog, { showIfLabels: false }).svg;
    expect(hidden).toContain("<ellipse ");
    expect(hidden).not.toContain(">Po1</text>");
  });
});
