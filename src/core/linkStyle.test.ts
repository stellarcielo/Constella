import { describe, expect, it } from "vitest";
import { updateLinks } from "./edit";
import { commonLook, isLinkColor, linkColorValue, linkWidthPx, lookOf } from "./linkStyle";
import { parseTopology } from "./parse";
import { renderSvg } from "./render";
import { serializeTopology } from "./serialize";
import { testCatalog } from "./testFixtures";

function load(text: string) {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result;
}

const text = `constella: 1
devices:
  rt1: { model: generic-router-4 }
  sw1: { model: generic-l2switch-24 }
  sw2: { model: generic-l2switch-24 }
links:
  - { a: rt1:Gi0/0, b: sw1:Gi0/1, color: red }
  - { a: rt1:Gi0/1, b: sw2:Gi0/1, color: "#2f81f7", width: thick, line: dashed }
  - { a: rt1:Gi0/2, b: sw2:Gi0/2 }
layout:
  rt1: { x: 0, y: 0 }
  sw1: { x: -300, y: 300 }
  sw2: { x: 300, y: 300 }
`;

describe("線の見た目の書き方(SPEC 4.3)", () => {
  it("color・width・line を読む。書いていなければ無い", () => {
    const { topology } = load(text);
    expect(topology.links.map(lookOf)).toEqual([
      { color: "red" },
      { color: "#2f81f7", width: "thick", line: "dashed" },
      {},
    ]);
  });

  it("決まった色の名前か #rrggbb でなければ、エラーにして値を YAML に残す", () => {
    expect(isLinkColor("red")).toBe(true);
    expect(isLinkColor("#A0b1C2")).toBe(true);
    expect(isLinkColor("crimson")).toBe(false);
    expect(isLinkColor("#abc")).toBe(false);
    const result = load(
      text.replace("color: red", "color: crimson").replace("line: dashed", "line: wavy"),
    );
    expect(result.issues.map((i) => i.code)).toEqual(["invalid-value", "invalid-value"]);
    expect(result.topology.links[0].color).toBeUndefined();
    expect(serializeTopology(result.topology, result.base).text).toContain("color: crimson");
  });

  it("まとめて付け、自動に戻すと YAML から消す", () => {
    const { topology, base } = load(text);
    const [l1, , l3] = topology.links;
    updateLinks(topology, [l1.id, l3.id], { color: "green", line: "dotted" });
    let out = serializeTopology(topology, base).text;
    expect(out).toContain("  - { a: rt1:Gi0/0, b: sw1:Gi0/1, color: green, line: dotted }\n");
    expect(out).toContain("  - { a: rt1:Gi0/2, b: sw2:Gi0/2, color: green, line: dotted }\n");
    updateLinks(topology, [l1.id], { color: undefined, line: undefined });
    out = serializeTopology(topology, base).text;
    expect(out).toContain("  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }\n");
  });
});

describe("線の見た目の決め方(SPEC 7.3)", () => {
  it("決まった色はライトの色、#rrggbb はそのまま。太さは 3 段階で、まとめた線は 2px 足す", () => {
    expect(linkColorValue("red")).toBe("#d1242f");
    expect(linkColorValue("#2f81f7")).toBe("#2f81f7");
    expect([linkWidthPx("thin"), linkWidthPx(undefined), linkWidthPx("thick")]).toEqual([
      1.25, 2, 3.5,
    ]);
    expect(linkWidthPx(undefined, true)).toBe(4);
  });

  it("まとめた線は、すべての線で同じ項目だけを使う", () => {
    expect(commonLook([{ color: "red", width: "thick" }, { color: "red" }])).toEqual({
      color: "red",
    });
    expect(commonLook([{ line: "dashed" }, { line: "dashed" }])).toEqual({ line: "dashed" });
    expect(commonLook([{ color: "red" }, { color: "blue" }])).toEqual({});
    expect(commonLook([])).toEqual({});
  });
});

describe("SVG の線の見た目(SPEC 7.3)", () => {
  const paths = (svg: string) =>
    [...svg.matchAll(/<path d="M [^"]*" fill="none" ([^/]*)\/>/g)].map((m) => m[1].trim());

  it("書いた項目を media の見た目の代わりに使う。書いていない線は今までどおり", () => {
    const { svg } = renderSvg(load(text).topology, testCatalog);
    expect(paths(svg)).toEqual([
      'stroke-width="2" stroke="#d1242f"',
      'stroke-width="3.5" stroke="#2f81f7" stroke-dasharray="8 5"',
      'stroke-width="2" stroke="#8c959f"',
    ]);
  });

  it("点線は端を丸め、実線を書けば無線でも実線にする", () => {
    const wireless = text
      .replace("color: red }", "color: red, line: dotted }")
      .replace(
        "  - { a: rt1:Gi0/2, b: sw2:Gi0/2 }",
        "  - { a: rt1:Gi0/2, b: sw2:Gi0/2, media: wireless, line: solid }",
      );
    const { svg } = renderSvg(load(wireless).topology, testCatalog);
    const [dotted, , solid] = paths(svg);
    expect(dotted).toBe(
      'stroke-width="2" stroke="#d1242f" stroke-dasharray="2 4" stroke-linecap="round"',
    );
    expect(solid).toBe('stroke-width="2" stroke="#8c959f"');
  });

  it("まとめた線は、同じ項目だけを使って太くする。飛び先表示の札の枠は線の色", () => {
    const same = text.replace(
      'color: "#2f81f7", width: thick, line: dashed',
      "color: green, width: thick",
    );
    const merged = renderSvg(
      load(
        same.replace(
          "  - { a: rt1:Gi0/2, b: sw2:Gi0/2 }",
          "  - { a: rt1:Gi0/2, b: sw2:Gi0/2, color: green }",
        ),
      ).topology,
      testCatalog,
      { mergeLinks: true },
    ).svg;
    // rt1 と sw2 の間の 2 本は、色だけが同じ(太さは違う)
    expect(paths(merged)).toContain('stroke-width="4" stroke="#1a7f37"');
    const jumps = renderSvg(load(`${text}  _jumps: [ rt1 sw1 ]\n`).topology, testCatalog).svg;
    expect(jumps).toContain('fill="#ffffff" stroke="#d1242f" stroke-width="1.5"/>');
  });
});
