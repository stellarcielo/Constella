import { describe, expect, it } from "vitest";
import { renameBridge } from "./bridges";
import { removeDevices, removeLinks, renameDevice } from "./edit";
import { extractFragment, pasteFragment } from "./fragment";
import {
  dropRemovedJumps,
  isJumpLink,
  jumpKeysOf,
  jumpLayout,
  jumpReach,
  jumpTagLines,
  jumpTagSize,
  setJumps,
} from "./jumps";
import { movableBendKeys } from "./bends";
import { parseTopology } from "./parse";
import { renderSvg } from "./render";
import { serializeTopology } from "./serialize";
import { testCatalog } from "./testFixtures";
import { validateTopology } from "./validate";

function load(text: string) {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result;
}

const text = `constella: 1
devices:
  core1: { model: generic-l2switch-24 }
  dist5: { model: generic-l2switch-24 }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge, members: [ eno1 ] }
  vm1: { model: generic-vm, host: pve1 }
links:
  - { a: core1:Gi0/1, b: dist5:Gi0/1, label: uplink }
  - { a: dist5:Gi0/2, b: core1:Gi0/2 }
  - { a: vm1:net0, b: pve1:vmbr0 }
layout:
  core1: { x: 0, y: 0 }
  dist5: { x: 900, y: 0 }
  _jumps: [ dist5 core1 ]
`;

describe("飛び先表示の書き方(SPEC 4.3)", () => {
  it("読み込むと、キーを名前の順にそろえる。同じ 2 台の間の線は、どれも飛び先表示", () => {
    const { topology } = load(text);
    expect([...topology.jumps]).toEqual(["core1 dist5"]);
    const [l1, l2, l3] = topology.links;
    expect(isJumpLink(topology, l1)).toBe(true);
    expect(isJumpLink(topology, l2)).toBe(true);
    expect(isJumpLink(topology, l3)).toBe(false);
    expect(jumpKeysOf(topology, [l1.id, l2.id, l3.id])).toEqual(["core1 dist5", "pve1:vmbr0 vm1"]);
  });

  it("配列でない値・読めない項目はエラーにする", () => {
    const bad = parseTopology(text.replace("[ dist5 core1 ]", "core1"), { catalog: testCatalog });
    expect(bad.issues.map((i) => i.code)).toContain("invalid-value");
    const item = parseTopology(text.replace("[ dist5 core1 ]", "[ core1, 3 ]"), {
      catalog: testCatalog,
    });
    expect(item.issues.filter((i) => i.code === "invalid-value")).toHaveLength(2);
  });

  it("対応する線の無いキーは、警告で知らせる", () => {
    const { topology } = load(text.replace("[ dist5 core1 ]", "[ dist5 core1, core1 vm1 ]"));
    const issues = validateTopology(topology, testCatalog);
    expect(issues.filter((i) => i.code === "unknown-jump").map((i) => i.target)).toEqual([
      { kind: "jump", key: "core1 vm1" },
    ]);
  });

  it("切り替えると _jumps の項目だけを書き換え、すべてやめると _jumps ごと消す", () => {
    const { topology, base } = load(text);
    setJumps(topology, ["pve1:vmbr0 vm1"], true);
    expect(serializeTopology(topology, base).text).toContain(
      "  _jumps: [ core1 dist5, pve1:vmbr0 vm1 ]\n",
    );
    setJumps(topology, ["core1 dist5", "pve1:vmbr0 vm1"], false);
    const out = serializeTopology(topology, base).text;
    expect(out).not.toContain("_jumps");
    expect(out).toContain("layout:\n  core1: { x: 0, y: 0 }\n  dist5: { x: 900, y: 0 }\n");
  });

  it("layout が無くても書く", () => {
    const empty = load("constella: 1\nlinks:\n  - { a: r1:e0, b: r2:e0 }\n");
    setJumps(empty.topology, ["r1 r2"], true);
    expect(serializeTopology(empty.topology, empty.base).text).toContain(
      "layout:\n  _jumps: [ r1 r2 ]\n",
    );
  });
});

describe("飛び先表示の書き換え(SPEC 7.3)", () => {
  it("同じ 2 台の間の線がすべて無くなったら消す。前から線の無かったキーは残す", () => {
    const { topology } = load(text.replace("[ dist5 core1 ]", "[ dist5 core1, a b ]"));
    const before = movableBendKeys(topology);
    removeLinks(topology, [topology.links[0].id]);
    dropRemovedJumps(topology, before);
    expect([...topology.jumps]).toEqual(["core1 dist5", "a b"]);
    removeLinks(topology, [topology.links[0].id]);
    dropRemovedJumps(topology, before);
    expect([...topology.jumps]).toEqual(["a b"]);
  });

  it("デバイスID・ブリッジの名前を変えるとキーも書き換え、デバイスを消すと消す", () => {
    const { topology } = load(text.replace("[ dist5 core1 ]", "[ dist5 core1, vm1 pve1:vmbr0 ]"));
    renameDevice(topology, "core1", "spine1");
    expect([...topology.jumps]).toEqual(["dist5 spine1", "pve1:vmbr0 vm1"]);
    renameBridge(topology, "pve1", "vmbr0", "vmbr9");
    expect([...topology.jumps]).toEqual(["dist5 spine1", "pve1:vmbr9 vm1"]);
    removeDevices(topology, ["pve1"]);
    expect([...topology.jumps]).toEqual(["dist5 spine1"]);
  });

  it("コピー&ペーストで、選んだ範囲の中で完結する線の飛び先表示も複製する", () => {
    const { topology } = load(text);
    const fragment = extractFragment(topology, ["core1", "dist5"]);
    expect([...fragment.jumps]).toEqual(["core1 dist5"]);
    pasteFragment(topology, fragment, testCatalog, { x: 0, y: 200 });
    expect([...topology.jumps]).toEqual(["core1 dist5", "sw1 sw2"]);
  });
});

describe("札の中身(SPEC 7.3)", () => {
  it("相手の名前と、リンクのラベル(同じものは 1 つ)。まとめた線は本数を添える", () => {
    expect(jumpTagLines("dist5", [undefined])).toEqual(["dist5"]);
    expect(jumpTagLines("dist5", ["uplink", undefined, "uplink", "mgmt"])).toEqual([
      "dist5",
      "uplink",
      "mgmt",
    ]);
    expect(jumpTagLines("dist5", ["uplink"], 3)).toEqual(["dist5 ×3"]);
  });

  it("大きさは行の数と、いちばん長い行(全角は字の大きさ)で決まる", () => {
    const one = jumpTagSize(["sw1"]);
    expect(one.height).toBe(20);
    expect(jumpTagSize(["sw1", "uplink"]).height).toBe(34);
    expect(jumpTagSize(["拠点"]).width).toBeGreaterThan(jumpTagSize(["ab"]).width);
  });
});

describe("描く両端と札の位置(SPEC 7.3)", () => {
  const end = (x: number, text: string[] = []) => ({ node: "n", center: { x, y: 0 }, text });

  it("端は、アイコンとデバイス名の少し先まで。IF 名ラベルがあれば、その少し先まで", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
    ];
    const bare = jumpReach(points, end(0));
    expect(bare).toBeGreaterThan(30);
    expect(bare).toBeLessThan(60);
    // ラベル(幅 4 文字ほど)の中心が 60px の所にあれば、その右端の少し先まで
    expect(jumpReach(points, end(0, ["Gi0/1"]), { x: 60, y: 0 })).toBeGreaterThan(80);
  });

  it("同じ 2 台の間の線は端の長さをそろえ、札は端ごとに 1 つ。札は線の端の先に置く", () => {
    const line = (id: string, y: number, a = "core1", b = "dist5") => ({
      id,
      a,
      b,
      points:
        a === "core1"
          ? [
              { x: 0, y },
              { x: 1000, y },
            ]
          : [
              { x: 1000, y },
              { x: 0, y },
            ],
      reach: { a: id === "l1" ? 100 : 60, b: 50 },
    });
    const size = { width: 40, height: 20 };
    const { stubs, tags } = jumpLayout(
      [line("l1", -9), line("l2", 9, "dist5", "core1")],
      () => size,
    );
    // l1 の core1 側は 100、l2 の core1 側(端 b)も 100 にそろえる
    expect(stubs.get("l1")?.a).toEqual([
      { x: 0, y: -9 },
      { x: 100, y: -9 },
    ]);
    expect(stubs.get("l2")?.b).toEqual([
      { x: 0, y: 9 },
      { x: 100, y: 9 },
    ]);
    // dist5 側は 60(l2 の端 a)
    expect(stubs.get("l1")?.b[1]).toEqual({ x: 940, y: -9 });
    expect(tags).toHaveLength(2);
    const core = tags.find((t) => t.node === "core1");
    expect(core).toMatchObject({ partner: "dist5", lines: ["l1", "l2"] });
    expect(core?.at.x).toBeCloseTo(120);
    expect(core?.at.y).toBeCloseTo(0);
    expect(tags.find((t) => t.node === "dist5")?.at.x).toBeCloseTo(920);
  });

  it("機器どうしが近ければ、両端の札が重ならないよう端を短くする", () => {
    const { stubs, tags } = jumpLayout(
      [
        {
          id: "l1",
          a: "a",
          b: "b",
          points: [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
          ],
          reach: { a: 120, b: 120 },
        },
      ],
      () => ({ width: 40, height: 20 }),
    );
    const a = stubs.get("l1")?.a ?? [];
    expect(a[a.length - 1].x).toBeCloseTo(56);
    const [ta, tb] = tags;
    expect(tb.at.x - ta.at.x).toBeGreaterThanOrEqual(40);
  });

  it("直角の線は、角を曲がった先まで描く", () => {
    const { stubs } = jumpLayout(
      [
        {
          id: "l1",
          a: "a",
          b: "b",
          points: [
            { x: 0, y: 0 },
            { x: 0, y: 50 },
            { x: 800, y: 50 },
            { x: 800, y: 400 },
          ],
          reach: { a: 80, b: 60 },
        },
      ],
      () => ({ width: 40, height: 20 }),
    );
    expect(stubs.get("l1")?.a).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 50 },
      { x: 30, y: 50 },
    ]);
    expect(stubs.get("l1")?.b).toEqual([
      { x: 800, y: 400 },
      { x: 800, y: 340 },
    ]);
  });
});

describe("SVG の飛び先表示(SPEC 7.3)", () => {
  /** 札の 1 行目(相手の名前) */
  const tag = (name: string) => `font-size="11" font-weight="600" fill="#1f2328">${name}</text>`;
  const lines = (svg: string) =>
    [...svg.matchAll(/<path d="(M [^"]*)" fill="none" stroke-width="(\d)"/g)].map((m) => ({
      xs: m[1].split(" L ").map((p) => Number(p.replace("M ", "").split(",")[0])),
      width: m[2],
    }));

  it("線の真ん中を描かず、両端に相手の名前の札を出す。リンクのラベルは札に添える", () => {
    const { topology } = load(text);
    const { svg } = renderSvg(topology, testCatalog);
    expect(svg).toContain(tag("dist5"));
    expect(svg).toContain(tag("core1"));
    // 札の下にリンクのラベル(札は 2 つ。線の真ん中には出さない)
    expect(svg.match(/>uplink<\/text>/g)).toHaveLength(2);
    expect(svg).toContain(">Gi0/1</text>");
    // 2 本の線の両端(4 本)。900px 離れた機器の間(x が 300〜600)は通らない
    const drawn = lines(svg);
    expect(drawn).toHaveLength(4);
    expect(drawn.some(({ xs }) => xs.some((x) => x > 300 && x < 600))).toBe(false);
  });

  it("まとめ表示では、太い両端 1 本ずつと、本数を添えた札", () => {
    const { topology } = load(text);
    const { svg } = renderSvg(topology, testCatalog, { mergeLinks: true });
    expect(svg).toContain(tag("dist5 ×2"));
    expect(svg).not.toContain(">uplink</text>");
    expect(lines(svg).map(({ width }) => width)).toEqual(["4", "4"]);
  });

  it("飛び先表示でなければ、今までどおり線を引く", () => {
    const { topology } = load(text.replace("  _jumps: [ dist5 core1 ]\n", ""));
    const { svg } = renderSvg(topology, testCatalog);
    expect(svg).not.toContain(tag("dist5"));
    expect(svg.match(/>uplink<\/text>/g)).toHaveLength(1);
    expect(lines(svg).some(({ xs }) => xs.some((x) => x < 300) && xs.some((x) => x > 600))).toBe(
      true,
    );
  });
});
