import { describe, expect, it } from "vitest";
import {
  extractFragment,
  fragmentCenter,
  fragmentToText,
  parseFragment,
  pasteFragment,
} from "./fragment";
import { addNote, moveNotes, noteBoxSize, noteLines, removeNotes, updateNote } from "./notes";
import { parseTopology } from "./parse";
import { renderSvg } from "./render";
import { serializeTopology } from "./serialize";
import { testCatalog } from "./testFixtures";
import { locateTarget } from "./validate";

function load(text: string) {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result;
}

const text = `constella: 1
devices:
  rt1: { model: generic-router-4 }
layout:
  rt1: { x: 0, y: 0 }

notes:
  # 場所の説明
  - { text: 本社 2F サーバー室, x: 100, y: -80 }
  - text: |
      VLAN 10: 業務
      VLAN 20: 来客
    x: 600
    y: 40
    size: large
`;

describe("テキストの書き方(SPEC 4.3)", () => {
  it("text・x・y・size を読む。複数行のテキストは改行のまま(末尾の改行も残す)", () => {
    const { topology } = load(text);
    expect(topology.notes.map(({ text, x, y, size }) => ({ text, x, y, size }))).toEqual([
      { text: "本社 2F サーバー室", x: 100, y: -80, size: undefined },
      { text: "VLAN 10: 業務\nVLAN 20: 来客\n", x: 600, y: 40, size: "large" },
    ]);
    expect(noteLines(topology.notes[1].text)).toEqual(["VLAN 10: 業務", "VLAN 20: 来客"]);
  });

  it("x・y を書かなければ 0。text が無い・値が不正・配列でないものはエラー", () => {
    const parse = (notes: string) =>
      parseTopology(`constella: 1\nnotes: ${notes}\n`, { catalog: testCatalog });
    const missing = load("constella: 1\nnotes: [ { text: メモ } ]\n");
    expect(missing.topology.notes[0]).toMatchObject({ text: "メモ", x: 0, y: 0 });
    expect(missing.issues).toEqual([]);
    const codes = (notes: string) => parse(notes).issues.map((i) => [i.code, i.target]);
    expect(codes("[ { x: 1, y: 2 } ]")).toEqual([["missing-field", { kind: "note", index: 0 }]]);
    expect(codes("[ { text: a, x: right, size: huge } ]")).toEqual([
      ["invalid-value", { kind: "note", index: 0 }],
      ["invalid-value", { kind: "note", index: 0 }],
    ]);
    expect(codes("[ メモ ]")).toEqual([["invalid-type", { kind: "note", index: 0 }]]);
    expect(codes("メモ")).toEqual([["invalid-type", { kind: "document" }]]);
  });

  it("問題の位置は、そのテキストの項目(項目の指定があればその値)", () => {
    const yaml = "constella: 1\nnotes:\n  - { text: a }\n  - { text: b, size: huge }\n";
    const result = load(yaml);
    const issue = result.issues.find((i) => i.code === "invalid-value");
    expect(issue?.target).toEqual({ kind: "note", index: 1 });
    const range = locateTarget(result.base, { kind: "note", index: 1, field: "size" });
    expect(range && yaml.slice(range.start, range.end)).toBe("huge");
  });
});

describe("テキストの書き出し(SPEC 4.3)", () => {
  it("変えた項目だけを書き換え、コメントや書き方は残す", () => {
    const { topology, base } = load(text);
    updateNote(topology, topology.notes[0].uid, { text: "本社 3F" });
    moveNotes(topology, [[topology.notes[1].uid, { x: 620.4, y: 40 }]]);
    const out = serializeTopology(topology, base).text;
    expect(out).toContain("  # 場所の説明\n  - { text: 本社 3F, x: 100, y: -80 }\n");
    expect(out).toContain("    x: 620\n");
    expect(out).toContain("    size: large\n");
  });

  it("1 行のテキストは 1 行のマップで、複数行のテキストはブロックで足す。複数行にしたらブロックに直し、1 行に戻したらやめる", () => {
    const { topology, base } = load(text);
    addNote(topology, { x: 10.6, y: 20 }, "メモ");
    addNote(topology, { x: 0, y: 300 }, "1 行目\n2 行目", "small");
    updateNote(topology, topology.notes[0].uid, { text: "本社\n2F" });
    const out = serializeTopology(topology, base).text;
    expect(out).toContain("  - { text: メモ, x: 11, y: 20 }\n");
    expect(out).toContain(
      "  - text: |-\n      1 行目\n      2 行目\n    x: 0\n    y: 300\n    size: small\n",
    );
    expect(out).toContain("  - text: |-\n      本社\n      2F\n    x: 100\n    y: -80\n");
    // 1 行に戻すと、ブロックの書き方をやめる
    const back = load(text);
    updateNote(back.topology, back.topology.notes[1].uid, { text: "VLAN 10: 業務" });
    expect(serializeTopology(back.topology, back.base).text).toContain(
      '  - text: "VLAN 10: 業務"\n',
    );
  });

  it("大きさを中に戻すと size を消す。消したテキストの項目だけ取り除き、すべて消すと notes ごと消す", () => {
    const { topology, base } = load(text);
    updateNote(topology, topology.notes[1].uid, { size: "medium" });
    expect(topology.notes[1].size).toBeUndefined();
    removeNotes(topology, [topology.notes[0].uid]);
    const out = serializeTopology(topology, base).text;
    expect(out).not.toContain("本社");
    expect(out).not.toContain("size:");
    expect(out).toContain("VLAN 10");
    removeNotes(
      topology,
      topology.notes.map((n) => n.uid),
    );
    expect(serializeTopology(topology, base).text).not.toContain("notes");
  });

  it("notes が無くても、足せば最後に書く", () => {
    const empty = load("constella: 1\n");
    addNote(empty.topology, { x: 1, y: 2 }, "メモ");
    expect(serializeTopology(empty.topology, empty.base).text).toBe(
      "constella: 1\n\nnotes:\n  - { text: メモ, x: 1, y: 2 }\n",
    );
  });

  it("text の無い項目に、空の text を足さない", () => {
    const { topology, base } = load("constella: 1\nnotes:\n  - { x: 1, y: 2 }\n");
    moveNotes(topology, [[topology.notes[0].uid, { x: 5, y: 2 }]]);
    expect(serializeTopology(topology, base).text).toContain("  - { x: 5, y: 2 }\n");
  });
});

describe("テキストのコピー&ペースト(SPEC 7.4・7.7)", () => {
  it("選んだテキストを取り出し、ずらして貼り付ける。テキストだけの断片も貼れる", () => {
    const { topology } = load(text);
    const fragment = extractFragment(topology, [], [topology.notes[0].uid]);
    expect(fragment.notes.map((n) => n.text)).toEqual(["本社 2F サーバー室"]);
    expect(fragmentCenter(fragment)).toEqual({ x: 100, y: -80 });
    const back = parseFragment(fragmentToText(fragment), testCatalog);
    expect(back?.notes).toHaveLength(1);
    if (!back) return;
    const pasted = pasteFragment(topology, back, testCatalog, { x: 40, y: 40 });
    expect(pasted.devices).toEqual([]);
    expect(pasted.notes).toHaveLength(1);
    const note = topology.notes.find((n) => n.uid === pasted.notes[0]);
    expect(note).toMatchObject({ text: "本社 2F サーバー室", x: 140, y: -40 });
    expect(note?.uid).not.toBe(topology.notes[0].uid);
  });
});

describe("SVG のテキスト(SPEC 7.7)", () => {
  it("左上から 1 行ずつ、うすい背景を付けて描く(行の頭の空白も残す)。空のテキストは描かない", () => {
    const { topology } = load(
      'constella: 1\nnotes:\n  - { text: "a\\n  b", x: 100, y: 200, size: large }\n  - { x: 0, y: 0 }\n',
    );
    const { svg } = renderSvg(topology, testCatalog);
    expect(svg).toContain('xml:space="preserve" font-family=');
    expect(svg).toContain('font-size="20" fill="#1f2328">a</text>');
    expect(svg).toContain('font-size="20" fill="#1f2328">  b</text>');
    const size = noteBoxSize(topology.notes[0]);
    expect(svg).toContain(`<rect x="100" y="200" width="${size.width}" height="${size.height}"`);
    expect(svg.match(/xml:space/g)).toHaveLength(2);
  });

  it("大きさは行の数と、いちばん長い行で決まる", () => {
    const one = noteBoxSize({ text: "ab" });
    const two = noteBoxSize({ text: "ab\nabcd" });
    expect(two.height).toBeGreaterThan(one.height);
    expect(two.width).toBeGreaterThan(one.width);
    expect(noteBoxSize({ text: "ab", size: "large" }).height).toBeGreaterThan(one.height);
  });
});
