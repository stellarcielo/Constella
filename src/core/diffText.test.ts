import { describe, expect, it } from "vitest";
import { OTHER_SECTIONS } from "./diff";
import {
  DIFF_SYMBOLS,
  diffValueText,
  fieldChangeText,
  linkDiffLines,
  nodeDiffLines,
  OTHER_SECTION_LABELS,
  otherChangesMessage,
  otherSectionNames,
} from "./diffText";
import { expandIfName } from "./ifname";

describe("差分の文言(SPEC 7.8)", () => {
  it("一覧に出すもののほかの節に、すべて名前がある", () => {
    for (const section of OTHER_SECTIONS) expect(OTHER_SECTION_LABELS[section]).not.toBe("");
  });

  it("節の名前は OTHER_SECTIONS の順に「・」でつなぎ、知らせは SPEC 7.8 の文にする", () => {
    expect(otherSectionNames(["extra", "sdn"])).toBe("SDN・そのほかの項目");
    expect(otherChangesMessage(["extra"])).toBe("一覧のほかにも変更があります(そのほかの項目)");
    expect(otherChangesMessage(["sdn", "extra"])).toBe(
      "一覧のほかにも変更があります(SDN・そのほかの項目)",
    );
  });

  it("記号は全角のプラス・マイナス記号・全角のチルダ", () => {
    expect(DIFF_SYMBOLS).toEqual({ added: "\uff0b", removed: "\u2212", changed: "\uff5e" });
  });

  it("値の書き方: 書いていない値は「(なし)」、配列は「, 」でつなぎ、長い値は「…」で切る", () => {
    expect(diffValueText(undefined)).toBe("(なし)");
    expect(diffValueText(null)).toBe("null");
    expect(diffValueText("")).toBe('""');
    expect(diffValueText([])).toBe("[]");
    expect(diffValueText(["10.0.0.1/30", "192.0.2.1/24"])).toBe("10.0.0.1/30, 192.0.2.1/24");
    expect(diffValueText({ a: 1 })).toBe('{"a":1}');
    expect(diffValueText(10)).toBe("10");
    expect(diffValueText(true)).toBe("true");
    expect(diffValueText("x".repeat(50))).toBe(`${"x".repeat(39)}…`);
  });

  it("変わった項目の行。IF の名前を前に付け、両端は「a ↔ b」。書き方だけの違いは分かるように書く", () => {
    expect(
      fieldChangeText({ field: "model", aspect: "logical", before: "c1111", after: "c8200" }),
    ).toBe("model: c1111 → c8200");
    expect(
      fieldChangeText(
        { field: "vlan", aspect: "logical", before: 10, after: 20 },
        { prefix: "Gi0/2" },
      ),
    ).toBe("Gi0/2 の vlan: 10 → 20");
    expect(fieldChangeText({ field: "label", aspect: "annotation", after: "uplink" })).toBe(
      "label: (なし) → uplink",
    );
    const ends = {
      field: "ends",
      aspect: "logical" as const,
      before: ["rt1:Gi0/0", "sw1:Gi0/1"],
      after: ["rt1:Gi0/0", "sw1:Gi0/2"],
    };
    expect(fieldChangeText(ends)).toBe("両端: rt1:Gi0/0 ↔ sw1:Gi0/1 → rt1:Gi0/0 ↔ sw1:Gi0/2");
    expect(fieldChangeText(ends, { ifName: expandIfName })).toBe(
      "両端: rt1:GigabitEthernet0/0 ↔ sw1:GigabitEthernet0/1 → rt1:GigabitEthernet0/0 ↔ sw1:GigabitEthernet0/2",
    );
    // つなぎ替え(片方の端だけが変わった)は、変わった側の端
    const end = {
      field: "end",
      aspect: "logical" as const,
      before: "srv1:eth0",
      after: "sw1:Gi0/7",
    };
    expect(fieldChangeText(end)).toBe("つなぎ替え: srv1:eth0 → sw1:Gi0/7");
    expect(fieldChangeText(end, { ifName: expandIfName })).toBe(
      "つなぎ替え: srv1:eth0 → sw1:GigabitEthernet0/7",
    );
    expect(fieldChangeText({ field: "vlan", aspect: "other", before: 10, after: "10" })).toBe(
      'vlan: 10 → "10"',
    );
  });

  it("機器・箱のツールチップの行", () => {
    expect(nodeDiffLines(undefined, "device")).toEqual([]);
    const added = { kind: "added" as const, fields: [], interfaces: [] };
    expect(nodeDiffLines(added, "device")).toEqual(["前のコミットから: 増えた機器"]);
    expect(nodeDiffLines(added, "bridge")).toEqual(["前のコミットから: 増えたブリッジ"]);
    expect(nodeDiffLines(added, "vnet")).toEqual(["前のコミットから: 増えた VNet"]);
    expect(
      nodeDiffLines(
        {
          kind: "added",
          fields: [{ field: "type", aspect: "logical", after: "bridge" }],
          interfaces: [],
        },
        "bridge",
      ),
    ).toEqual(["前のコミットから: 増えたブリッジ", "type: (なし) → bridge"]);
    const changed = {
      kind: "changed" as const,
      fields: [{ field: "label", aspect: "annotation" as const, after: "DB" }],
      interfaces: [
        { kind: "added" as const, name: "eth1", fields: [] },
        { kind: "removed" as const, name: "Te0/25", fields: [] },
        {
          kind: "changed" as const,
          name: "Gi0/2",
          fields: [{ field: "vlan", aspect: "logical" as const, before: 10, after: 20 }],
        },
      ],
    };
    expect(nodeDiffLines(changed, "device")).toEqual([
      "前のコミットから:",
      "label: (なし) → DB",
      "IF eth1 が増えた",
      "IF Te0/25 が消えた",
      "Gi0/2 の vlan: 10 → 20",
    ]);
    expect(nodeDiffLines(changed, "device", { ifName: expandIfName })).toContain(
      "GigabitEthernet0/2 の vlan: 10 → 20",
    );
    // 多すぎる行は「ほか N 件」にまとめる
    const many = {
      kind: "changed" as const,
      fields: Array.from({ length: 12 }, (_, i) => ({
        field: `f${i}`,
        aspect: "other" as const,
        after: i,
      })),
      interfaces: [],
    };
    const lines = nodeDiffLines(many, "device");
    expect(lines).toHaveLength(11);
    expect(lines[10]).toBe("ほか 3 件");
  });

  it("線のツールチップの行。まとめた線は線ごとに名前を付ける", () => {
    expect(linkDiffLines([{ name: "Gi0/1 ↔ Gi0/5" }])).toEqual([]);
    expect(linkDiffLines([{ name: "a", mark: { kind: "added", fields: [] } }])).toEqual([
      "前のコミットから: 増えた線",
    ]);
    expect(
      linkDiffLines([
        {
          name: "a",
          mark: { kind: "changed", fields: [{ field: "color", aspect: "style", after: "pink" }] },
        },
      ]),
    ).toEqual(["前のコミットから:", "color: (なし) → pink"]);
    expect(
      linkDiffLines([
        { name: "Gi0/1 ↔ Gi0/5", mark: { kind: "added", fields: [] } },
        { name: "Gi0/2 ↔ Gi0/6" },
        {
          name: "Gi0/8 ↔ eth1",
          mark: {
            kind: "changed",
            fields: [{ field: "label", aspect: "annotation", after: "wifi" }],
          },
        },
      ]),
    ).toEqual([
      "前のコミットから:",
      "Gi0/1 ↔ Gi0/5: 増えた線",
      "Gi0/8 ↔ eth1 の label: (なし) → wifi",
    ]);
  });

  it("メンバーは、増えた・消えたメンバーだけを出す。IF の members(名前の付く行)は今までどおり", () => {
    expect(
      fieldChangeText({
        field: "members",
        aspect: "logical",
        before: ["rt1", "sw1", "sw1"],
        after: ["sw1", "srv1"],
      }),
    ).toBe("members: ＋srv1 −rt1 −sw1");
    expect(fieldChangeText({ field: "members", aspect: "logical", after: ["a"] })).toBe(
      "members: ＋a",
    );
    expect(
      fieldChangeText(
        { field: "members", aspect: "logical", before: ["eno1"], after: ["eno1", "eno2"] },
        { prefix: "vmbr0" },
      ),
    ).toBe("vmbr0 の members: eno1 → eno1, eno2");
    // 読めない値(文字の配列でない)は、そのまま
    expect(fieldChangeText({ field: "members", aspect: "other", before: "x", after: ["a"] })).toBe(
      "members: x → a",
    );
  });

  it("位置は「位置: (x, y) → (x, y)」(書いていなければ「自動」)。改行は「↵」にして 1 行にする", () => {
    expect(
      fieldChangeText({
        field: "position",
        aspect: "style",
        before: { x: 10, y: 10 },
        after: { x: 40, y: 10 },
      }),
    ).toBe("位置: (10, 10) → (40, 10)");
    expect(fieldChangeText({ field: "position", aspect: "style", after: { x: 1, y: 2 } })).toBe(
      "位置: 自動 → (1, 2)",
    );
    expect(
      fieldChangeText({ field: "text", aspect: "annotation", before: "a\nb", after: "a" }),
    ).toBe("text: a↵b → a");
  });

  it("動かした機器・箱のツールチップ: 印が無ければ見出しと位置、変わった印があれば、その行のあとに位置", () => {
    const moved = {
      id: "rt1",
      kind: "device" as const,
      before: { x: 0, y: 0 },
      after: { x: 40, y: 0 },
    };
    expect(nodeDiffLines(undefined, "device", { moved })).toEqual([
      "前のコミットから:",
      "位置: (0, 0) → (40, 0)",
    ]);
    const mark = {
      kind: "changed" as const,
      fields: [{ field: "label", aspect: "annotation" as const, before: "A", after: "B" }],
      interfaces: [],
    };
    expect(nodeDiffLines(mark, "device", { moved: { ...moved, before: undefined } })).toEqual([
      "前のコミットから:",
      "label: A → B",
      "位置: 自動 → (40, 0)",
    ]);
  });
});
