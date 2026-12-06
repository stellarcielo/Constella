import { describe, expect, it } from "vitest";
import { renameBridge } from "./bridges";
import { removeDevices, removeLinks, renameDevice } from "./edit";
import { extractFragment, pasteFragment } from "./fragment";
import {
  dropRemovedJumps,
  hasMovedJumpTags,
  isJumpLink,
  jumpKeysOf,
  jumpLayout,
  jumpPoints,
  jumpReach,
  jumpTagCenters,
  jumpTagLines,
  jumpTagSize,
  moveJumpTag,
  resetJumpTags,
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
    expect([...topology.jumps.keys()]).toEqual(["core1 dist5"]);
    const [l1, l2, l3] = topology.links;
    expect(isJumpLink(topology, l1)).toBe(true);
    expect(isJumpLink(topology, l2)).toBe(true);
    expect(isJumpLink(topology, l3)).toBe(false);
    expect(jumpKeysOf(topology, [l1.id, l2.id, l3.id])).toEqual(["core1 dist5", "pve1:vmbr0 vm1"]);
  });

  it("マップの値は、手で動かした札の位置(札の付くノードごと)。値が空なら自動の位置", () => {
    const { topology } = load(
      text.replace(
        "  _jumps: [ dist5 core1 ]\n",
        "  _jumps:\n    dist5 core1: { core1: { x: 0, y: -110 } }\n    pve1:VMBR0 vm1:\n",
      ),
    );
    expect([...topology.jumps]).toEqual([
      ["core1 dist5", { core1: { x: 0, y: -110 } }],
      ["pve1:vmbr0 vm1", {}],
    ]);
  });

  it("配列・マップでない値、読めないキー、線の両端でない札のキーはエラーにする", () => {
    const parse = (jumps: string) =>
      parseTopology(text.replace("[ dist5 core1 ]", jumps), { catalog: testCatalog }).issues.filter(
        (i) => i.code === "invalid-value",
      );
    expect(parse("core1")).toHaveLength(1);
    expect(parse("[ core1, 3 ]")).toHaveLength(2);
    expect(parse("{ core1 dist5: { vm1: { x: 1, y: 2 } } }")).toHaveLength(1);
    expect(parse("{ core1 dist5: 3 }")).toHaveLength(1);
    expect(parse("{ core1 dist5: { core1: { x: 1 } } }")).toHaveLength(1);
  });

  it("対応する線の無いキーは、警告で知らせる", () => {
    const { topology } = load(text.replace("[ dist5 core1 ]", "[ dist5 core1, core1 vm1 ]"));
    const issues = validateTopology(topology, testCatalog);
    expect(issues.filter((i) => i.code === "unknown-jump").map((i) => i.target)).toEqual([
      { kind: "jump", key: "core1 vm1" },
    ]);
  });

  it("配列の書き方は、変えなければそのまま残す。変えたらマップに書き直し、すべてやめると _jumps ごと消す", () => {
    const { topology, base } = load(text);
    topology.layout.set("core1", { x: 10, y: 0 });
    expect(serializeTopology(topology, base).text).toContain("  _jumps: [ dist5 core1 ]\n");
    setJumps(topology, ["pve1:vmbr0 vm1"], true);
    expect(serializeTopology(topology, base).text).toContain(
      "  _jumps:\n    core1 dist5:\n    pve1:vmbr0 vm1:\n",
    );
    setJumps(topology, ["core1 dist5", "pve1:vmbr0 vm1"], false);
    const out = serializeTopology(topology, base).text;
    expect(out).not.toContain("_jumps");
    expect(out).toContain("layout:\n  core1: { x: 10, y: 0 }\n  dist5: { x: 900, y: 0 }\n");
  });

  it("札を動かした項目だけ、値を 1 行のマップで書き換える(コメントは残す)", () => {
    const { topology, base } = load(
      text.replace(
        "  _jumps: [ dist5 core1 ]\n",
        "  _jumps:\n    # 遠い拠点\n    core1 dist5:\n    pve1:vmbr0 vm1: { vm1: { x: 5, y: 6 } }\n",
      ),
    );
    moveJumpTag(topology, "core1 dist5", "dist5", { x: -120.4, y: 30 });
    moveJumpTag(topology, "core1 dist5", "core1", { x: 0, y: -110 });
    // 線の両端でないノードや、飛び先表示でない線は何もしない
    moveJumpTag(topology, "core1 dist5", "vm1", { x: 1, y: 1 });
    moveJumpTag(topology, "a b", "a", { x: 1, y: 1 });
    expect(serializeTopology(topology, base).text).toContain(
      "  _jumps:\n    # 遠い拠点\n" +
        "    core1 dist5: { core1: { x: 0, y: -110 }, dist5: { x: -120, y: 30 } }\n" +
        "    pve1:vmbr0 vm1: { vm1: { x: 5, y: 6 } }\n",
    );
    resetJumpTags(topology, [{ key: "core1 dist5", node: "core1" }]);
    expect(topology.jumps.get("core1 dist5")).toEqual({ dist5: { x: -120, y: 30 } });
    resetJumpTags(topology);
    expect(hasMovedJumpTags(topology)).toBe(false);
    expect(serializeTopology(topology, base).text).toContain(
      "  _jumps:\n    # 遠い拠点\n    core1 dist5:\n    pve1:vmbr0 vm1:\n",
    );
  });

  it("layout が無くても書く", () => {
    const empty = load("constella: 1\nlinks:\n  - { a: r1:e0, b: r2:e0 }\n");
    setJumps(empty.topology, ["r1 r2"], true);
    expect(serializeTopology(empty.topology, empty.base).text).toContain(
      "layout:\n  _jumps:\n    r1 r2:\n",
    );
  });
});

describe("飛び先表示の書き換え(SPEC 7.3)", () => {
  it("同じ 2 台の間の線がすべて無くなったら消す。前から線の無かったキーは残す", () => {
    const { topology } = load(text.replace("[ dist5 core1 ]", "[ dist5 core1, a b ]"));
    const before = movableBendKeys(topology);
    removeLinks(topology, [topology.links[0].id]);
    dropRemovedJumps(topology, before);
    expect([...topology.jumps.keys()]).toEqual(["core1 dist5", "a b"]);
    removeLinks(topology, [topology.links[0].id]);
    dropRemovedJumps(topology, before);
    expect([...topology.jumps.keys()]).toEqual(["a b"]);
  });

  it("デバイスID・ブリッジの名前を変えるとキーも書き換え、デバイスを消すと消す", () => {
    const { topology } = load(text.replace("[ dist5 core1 ]", "[ dist5 core1, vm1 pve1:vmbr0 ]"));
    moveJumpTag(topology, "core1 dist5", "core1", { x: 0, y: -110 });
    renameDevice(topology, "core1", "spine1");
    expect([...topology.jumps.keys()]).toEqual(["dist5 spine1", "pve1:vmbr0 vm1"]);
    // 札の位置のキーも書き換える
    expect(topology.jumps.get("dist5 spine1")).toEqual({ spine1: { x: 0, y: -110 } });
    renameBridge(topology, "pve1", "vmbr0", "vmbr9");
    expect([...topology.jumps.keys()]).toEqual(["dist5 spine1", "pve1:vmbr9 vm1"]);
    removeDevices(topology, ["pve1"]);
    expect([...topology.jumps.keys()]).toEqual(["dist5 spine1"]);
  });

  it("コピー&ペーストで、選んだ範囲の中で完結する線の飛び先表示も複製する", () => {
    const { topology } = load(text);
    moveJumpTag(topology, "core1 dist5", "dist5", { x: -100, y: 0 });
    const fragment = extractFragment(topology, ["core1", "dist5"]);
    expect([...fragment.jumps.keys()]).toEqual(["core1 dist5"]);
    pasteFragment(topology, fragment, testCatalog, { x: 0, y: 200 });
    expect([...topology.jumps.keys()]).toEqual(["core1 dist5", "sw1 sw2"]);
    // 札の位置は、ノードから見た位置なのでそのまま(dist5 → sw2)
    expect(topology.jumps.get("sw1 sw2")).toEqual({ sw2: { x: -100, y: 0 } });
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

  it("ラベルの位置は端の区間に沿って測る(道筋へ折り返す線に近くても、長くしない)", () => {
    // 札を下へ動かした端(x = -9)。計算用の線は、その先で道筋の始まり(x = -30)へ折り返す
    const points = [
      { x: -9, y: 0 },
      { x: -9, y: 1000 },
      { x: -30, y: 0 },
      { x: -30, y: 300 },
    ];
    // 折り返す線のほうが近い所に置いたラベル(中心が端から 60)
    const reach = jumpReach(points, end(0, ["Gi0/23"]), { x: -24, y: 60 });
    // ラベルの下の縁(60 + 7.5)の少し先(+6)まで
    expect(reach).toBeCloseTo(73.5);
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

  it("札を動かした端は、アイコンから札へまっすぐ。同じ 2 台の間の線は平行にずらし、短すぎれば押し出す", () => {
    const centers = { a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } };
    const route = [centers.a, centers.b];
    const at = (offset: { x: number; y: number }) =>
      jumpTagCenters(
        { core1: offset },
        { node: "core1", center: centers.a },
        { node: "dist5", center: centers.b },
      );
    expect(at({ x: 0, y: -200 })).toEqual({ a: { x: 0, y: -200 }, b: undefined });
    // 動かした端はアイコンから札の向きへ(ラベルを置くため、札より先まで伸ばす)。動かしていない端は道筋のまま
    expect(jumpPoints(route, centers, at({ x: 0, y: -200 }), -9)).toEqual([
      { x: -9, y: 0 },
      { x: -9, y: -1000 },
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
    ]);
    expect(jumpPoints(route, centers, at({ x: 0, y: -1500 }))[1]).toEqual({ x: 0, y: -1500 });
    expect(jumpPoints(route, centers, {})).toEqual(route);
    const layout = (offset: { x: number; y: number }) => {
      const tags = at(offset);
      return jumpLayout(
        [-9, 9].map((shift, i) => ({
          id: `l${i + 1}`,
          a: "core1",
          b: "dist5",
          points: jumpPoints(route, centers, tags, shift),
          reach: { a: 60, b: 50 },
          tags,
        })),
        () => ({ width: 40, height: 20 }),
      );
    };
    const { stubs, tags } = layout({ x: 0, y: -200 });
    expect(stubs.get("l1")?.a).toEqual([
      { x: -9, y: 0 },
      { x: -9, y: -190 },
    ]);
    expect(stubs.get("l2")?.a).toEqual([
      { x: 9, y: 0 },
      { x: 9, y: -190 },
    ]);
    expect(stubs.get("l1")?.b).toEqual([
      { x: 1000, y: 0 },
      { x: 950, y: 0 },
    ]);
    const core = tags.find((t) => t.node === "core1");
    expect(core?.moved).toBe(true);
    expect(core?.at.x).toBeCloseTo(0);
    expect(core?.at.y).toBeCloseTo(-200);
    expect(tags.find((t) => t.node === "dist5")?.moved).toBe(false);
    // 自動の長さ(60)より近づけると、押し出す
    const near = layout({ x: 0, y: -50 }).tags.find((t) => t.node === "core1");
    expect(near?.at.y).toBeCloseTo(-70);
  });

  it("斜めの線は、札の縁まで伸ばす", () => {
    const { stubs, tags } = jumpLayout(
      [
        {
          id: "l1",
          a: "a",
          b: "b",
          points: [
            { x: 0, y: 0 },
            { x: 1000, y: 1000 },
          ],
          reach: { a: 100, b: 100 },
        },
      ],
      () => ({ width: 40, height: 20 }),
    );
    const tag = tags.find((t) => t.node === "a");
    const end = stubs.get("l1")?.a[1];
    // 札の下の縁(札の中心の 10 上)まで
    expect(end?.y).toBeCloseTo((tag?.at.y ?? 0) - 10);
    expect(end?.x).toBeCloseTo(end?.y ?? NaN);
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

  it("札を動かした端は、札へまっすぐ描く", () => {
    const { topology } = load(
      text.replace("[ dist5 core1 ]", "{ core1 dist5: { core1: { x: 0, y: -150 } } }"),
    );
    const { svg } = renderSvg(topology, testCatalog);
    const y = Number(
      /y="([-\d.]+)" text-anchor="middle" [^>]*font-weight="600" fill="#1f2328">dist5<\/text>/.exec(
        svg,
      )?.[1],
    );
    // core1 のアイコンの中心(y = 26)から 150 上
    expect(y).toBeLessThan(-110);
    expect(y).toBeGreaterThan(-140);
    // 線の端は縦(x がそろう)
    const up = lines(svg).filter(({ xs }) => xs.length === 2 && xs[0] === xs[1]);
    expect(up).toHaveLength(2);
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
