import { describe, expect, it } from "vitest";
import { parseTopology } from "./parse";
import { ifRangeText, mergeBadge, mergeKey, mergeLinkGroups } from "./linkMerge";
import { renderSvg } from "./render";
import { testCatalog } from "./testFixtures";
import type { Topology } from "./types";

function load(text: string): Topology {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.topology;
}

describe("まとめる組(SPEC 7.3)", () => {
  it("同じ 2 台の間なら、向きが違っても同じキー。自分自身へのリンクはまとめない", () => {
    expect(mergeKey("a", "b")).toBe(mergeKey("b", "a"));
    expect(mergeKey("a", "b")).not.toBe(mergeKey("a", "c"));
    expect(mergeKey("a", "a")).toBeUndefined();
  });

  it("2 本以上の組を 1 つにし、順は組の最初の線の順", () => {
    const items = [
      { id: 1, a: "x", b: "y" },
      { id: 2, a: "x", b: "z" },
      { id: 3, a: "y", b: "x" },
      { id: 4, a: "x", b: "x" },
      { id: 5, a: "x", b: "x" },
    ];
    expect(mergeLinkGroups(items, (i) => i).map((g) => g.map((i) => i.id))).toEqual([
      [1, 3],
      [2],
      [4],
      [5],
    ]);
  });
});

describe("IF 名の範囲(SPEC 7.3)", () => {
  it("最後の数字が続いていれば範囲にする(順は問わない)", () => {
    expect(ifRangeText(["Gi0/3", "Gi0/1", "Gi0/2", "Gi0/4"])).toBe("Gi0/1-4");
    expect(ifRangeText(["Te1/1/1", "Te1/1/2"])).toBe("Te1/1/1-2");
    expect(ifRangeText(["GigabitEthernet0/1", "GigabitEthernet0/2"])).toBe("GigabitEthernet0/1-2");
  });

  it("続いていなければ並べ、多ければ「ほか N」にする", () => {
    expect(ifRangeText(["Gi0/1", "Gi0/3"])).toBe("Gi0/1, Gi0/3");
    expect(ifRangeText(["Te0/25", "Gi0/1", "Te0/26"])).toBe("Te0/25-26, Gi0/1");
    expect(ifRangeText(["Gi0/1", "Gi0/3", "Gi0/5", "Gi0/6"])).toBe("Gi0/1, Gi0/3 ほか 2");
    expect(ifRangeText(["eth0", "mgmt", "eth1", "wan"])).toBe("eth0-1, mgmt ほか 1");
  });

  it("数字で終わらない名前はそのまま。同じ名前は 1 つにする", () => {
    expect(ifRangeText(["mgmt", "mgmt"])).toBe("mgmt");
    expect(ifRangeText(["eth01", "eth02"])).toBe("eth01-02");
  });
});

describe("まとめた線の真ん中の文字(SPEC 7.3)", () => {
  it("本数を出し、すべての線が束ねてあれば束の名前を添える", () => {
    expect(mergeBadge([undefined, undefined, undefined])).toBe("×3");
    expect(mergeBadge(["Po1", "Po1"])).toBe("Po1 ×2");
    expect(mergeBadge(["Po1", "Po1", "Po2", "Po2"])).toBe("Po1・Po2 ×4");
    expect(mergeBadge(["Po1", undefined])).toBe("×2");
  });
});

describe("SVG のまとめ表示(SPEC 7.3)", () => {
  const t = load(`constella: 1
devices:
  sw1:
    model: generic-l2switch-24
    interfaces:
      Po1: { members: [ Te0/25, Te0/26 ] }
  sw2: { model: generic-l2switch-24 }
  r1: { model: generic-router-4 }
links:
  - { a: sw1:Te0/25, b: sw2:Te0/25, media: fiber }
  - { a: sw2:Te0/26, b: sw1:Te0/26, media: fiber }
  - { a: sw1:Gi0/1, b: r1:Gi0/0 }
  - { a: sw1:Gi0/2, b: r1:Gi0/1, label: backup }
  - { a: sw1:Gi0/5, b: r1:Gi0/2, media: fiber }
  - { a: sw1:Gi0/9, b: sw2:Gi0/9 }
layout:
  sw1: { x: 0, y: 0 }
  sw2: { x: 0, y: 320 }
  r1: { x: 400, y: 0 }
`);
  const thick = /<path d="M [^"]*" fill="none" stroke-width="4"/g;

  it("同じ 2 台の間の線を太い 1 本にし、端に IF 名の範囲、真ん中に本数を出す", () => {
    const { svg } = renderSvg(t, testCatalog, { mergeLinks: true });
    expect(svg.match(thick)).toHaveLength(2);
    expect(svg).not.toMatch(/stroke-width="2" stroke="#8c959f"/);
    // sw1–sw2 は 3 本(束ねた 2 本と、もう 1 本)。向きが逆の線も、同じ側の IF 名にする
    expect(svg).toContain(">Te0/25-26, Gi0/9</text>");
    expect(svg.match(/>Te0\/25-26, Gi0\/9<\/text>/g)).toHaveLength(2);
    expect(svg).toContain(">×3</text>");
    // sw1–r1 は続いていない IF と、種類の混ざった線(灰色の実線)
    expect(svg).toContain(">Gi0/1-2, Gi0/5</text>");
    expect(svg).toContain(">Gi0/0-2</text>");
    expect(svg).toMatch(/stroke-width="4" stroke="#8c959f"\/>/);
    // まとめた線には、束ねた線の輪も、1 本ずつのラベルも出さない
    expect(svg).not.toContain("<ellipse ");
    expect(svg).not.toContain(">backup</text>");
    expect(svg).not.toContain(">Po1</text>");
  });

  it("すべての線が束ねてあれば、真ん中に束の名前を添える。IF 名を隠すと端のラベルも出さない", () => {
    const lag = load(`constella: 1
devices:
  sw1:
    model: generic-l2switch-24
    interfaces: { Po1: { members: [ Te0/25, Te0/26 ] } }
  sw2:
    model: generic-l2switch-24
    interfaces: { Po1: { members: [ Te0/25, Te0/26 ] } }
links:
  - { a: sw1:Te0/25, b: sw2:Te0/25, media: fiber }
  - { a: sw1:Te0/26, b: sw2:Te0/26, media: fiber }
layout:
  sw1: { x: 0, y: 0 }
  sw2: { x: 0, y: 320 }
`);
    const { svg } = renderSvg(lag, testCatalog, { mergeLinks: true });
    expect(svg).toContain(">Po1 ×2</text>");
    expect(svg).toMatch(/stroke-width="4" stroke="#e8822a"\/>/);
    const long = renderSvg(lag, testCatalog, { mergeLinks: true, longIfNames: true }).svg;
    expect(long).toContain(">Port-channel1 ×2</text>");
    expect(long).toContain(">TenGigabitEthernet0/25-26</text>");
    const hidden = renderSvg(lag, testCatalog, { mergeLinks: true, showIfLabels: false }).svg;
    expect(hidden).not.toContain(">Te0/25-26</text>");
    expect(hidden).toContain(">Po1 ×2</text>");
  });

  it("まとめないときは、今までどおり 1 本ずつ描く", () => {
    const { svg } = renderSvg(t, testCatalog);
    expect(svg).not.toMatch(thick);
    expect(svg).toContain("<ellipse ");
    expect(svg).toContain(">backup</text>");
  });

  it("直角の線の図でもまとめる", () => {
    const { svg } = renderSvg({ ...t, routing: "orthogonal" }, testCatalog, { mergeLinks: true });
    expect(svg.match(thick)).toHaveLength(2);
    expect(svg).toContain(">×3</text>");
  });
});
