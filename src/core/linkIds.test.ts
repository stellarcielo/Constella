import { describe, expect, it } from "vitest";
import { checkLinkId, copiedLinkId, updateLink } from "./edit";
import { extractFragment, pasteFragment } from "./fragment";
import { parseTopology } from "./parse";
import { renderSvg } from "./render";
import { serializeTopology } from "./serialize";
import { testCatalog } from "./testFixtures";
import { locateTarget, validateTopology } from "./validate";

function load(text: string) {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result;
}

const text = `constella: 1
devices:
  rt1: { model: generic-router-4 }
  sw1: { model: generic-l2switch-24 }
links:
  - { id: C001, a: rt1:Gi0/0, b: sw1:Gi0/1, label: uplink }
  - { a: rt1:Gi0/1, b: sw1:Gi0/2 }
layout:
  rt1: { x: 0, y: 0 }
  sw1: { x: 0, y: 300 }
`;

describe("リンクID の書き方(SPEC 4.3)", () => {
  it("id を読む。書いていなければ無い。数字だけの ID も文字列として読む", () => {
    const { topology } = load(text);
    expect(topology.links.map((l) => l.linkId)).toEqual(["C001", undefined]);
    const number = load(text.replace("id: C001", "id: 100"));
    expect(number.topology.links[0].linkId).toBe("100");
  });

  it("使えない文字の ID はエラーにして、値は YAML に残す", () => {
    const result = load(text.replace("id: C001", "id: 'ケーブル 1'"));
    expect(result.issues.map((i) => i.code)).toEqual(["invalid-value"]);
    expect(result.topology.links[0].linkId).toBeUndefined();
    const out = serializeTopology(result.topology, result.base).text;
    expect(out).toContain("id: 'ケーブル 1'");
  });

  it("同じ ID のリンクは、すべてエラーにする(位置は id の値)", () => {
    const yaml = text.replace("  - { a: rt1:Gi0/1", "  - { id: C001, a: rt1:Gi0/1");
    const { topology, base } = load(yaml);
    const issues = validateTopology(topology, testCatalog, base).filter(
      (i) => i.code === "duplicate-link-id",
    );
    expect(issues).toHaveLength(2);
    const range = locateTarget(base, issues[1].target);
    expect(range && yaml.slice(range.start, range.end)).toBe("C001");
  });

  it("付けた ID はいちばん前に書き、変えた ID は書き換え、外すと消す", () => {
    const { topology, base } = load(text);
    const [l1, l2] = topology.links;
    updateLink(topology, l2.id, { linkId: "C002" });
    updateLink(topology, l1.id, { linkId: "C010" });
    let out = serializeTopology(topology, base).text;
    expect(out).toContain("  - { id: C010, a: rt1:Gi0/0, b: sw1:Gi0/1, label: uplink }\n");
    expect(out).toContain("  - { id: C002, a: rt1:Gi0/1, b: sw1:Gi0/2 }\n");
    updateLink(topology, l1.id, { linkId: undefined });
    out = serializeTopology(topology, base).text;
    expect(out).toContain("  - { a: rt1:Gi0/0, b: sw1:Gi0/1, label: uplink }\n");
  });

  it("インスペクタで付けられるか: 空(外す)は使える。使えない文字と、ほかのリンクの ID は使えない", () => {
    const { topology } = load(text);
    const [l1, l2] = topology.links;
    expect(checkLinkId(topology, "", l2.id)).toBeUndefined();
    expect(checkLinkId(topology, "C002", l2.id)).toBeUndefined();
    expect(checkLinkId(topology, "C001", l1.id)).toBeUndefined();
    expect(checkLinkId(topology, "C001", l2.id)).toBe("「C001」は既に使われています");
    expect(checkLinkId(topology, "a b", l2.id)).toBe(
      "英数字で始まり、英数字と . _ - だけを使えます",
    );
  });
});

describe("リンクID のコピー&ペースト(SPEC 7.4)", () => {
  it("使われていれば、末尾の数字を今ある最大の番号 + 1 にする(桁数はそろえる)", () => {
    const taken = new Set(["C001", "C007", "uplink", "core-a"]);
    expect(copiedLinkId(taken, "C002")).toBe("C002");
    expect(copiedLinkId(taken, "C001")).toBe("C008");
    expect(copiedLinkId(taken, "uplink")).toBe("uplink2");
    expect(copiedLinkId(new Set(["L9"]), "L9")).toBe("L10");
  });

  it("貼り付けたリンクの ID を振り直す(貼り付けたもの同士も重ならない)", () => {
    const { topology } = load(text.replace("  - { a: rt1:Gi0/1", "  - { id: C002, a: rt1:Gi0/1"));
    const fragment = extractFragment(topology, ["rt1", "sw1"]);
    pasteFragment(topology, fragment, testCatalog, { x: 0, y: 400 });
    expect(topology.links.map((l) => l.linkId)).toEqual(["C001", "C002", "C003", "C004"]);
  });
});

describe("リンクID の表示(SPEC 7.3)", () => {
  it("表示するときだけ、線の真ん中(リンクのラベルの上)に描く", () => {
    const { topology } = load(text);
    const id = 'font-size="10" fill="#1f2328">C001</text>';
    expect(renderSvg(topology, testCatalog).svg).not.toContain(id);
    const { svg } = renderSvg(topology, testCatalog, { showLinkIds: true });
    expect(svg).toContain(id);
    const y = (pattern: RegExp) => Number(pattern.exec(svg)?.[1]);
    const idY = y(/y="([-\d.]+)" text-anchor="middle" [^>]*font-size="10" fill="#1f2328">C001</);
    const labelY = y(/y="([-\d.]+)" text-anchor="middle" [^>]*>uplink</);
    expect(idY).toBeLessThan(labelY);
  });

  it("飛び先表示の線は、札の名前の下に添える。まとめた線には出さない", () => {
    const jumps = load(`${text}  _jumps: [ rt1 sw1 ]\n`).topology;
    const tag = renderSvg(jumps, testCatalog, { showLinkIds: true }).svg;
    expect(tag).toContain('font-size="10" fill="#646b75">C001</text>');
    const merged = renderSvg(load(text).topology, testCatalog, {
      showLinkIds: true,
      mergeLinks: true,
    }).svg;
    expect(merged).not.toContain(">C001</text>");
  });
});
