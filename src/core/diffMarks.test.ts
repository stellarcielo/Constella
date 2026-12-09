import { describe, expect, it } from "vitest";
import { builtinCatalog } from "../library";
import { diffTopologies } from "./diff";
import { combineDiffMarks, diffMarks, type DiffMarks } from "./diffMarks";
import { nodeDiffLines } from "./diffText";
import { parseTopology } from "./parse";
import { testCatalog } from "./testFixtures";
import { createEmptyTopology } from "./topology";
import type { Topology } from "./types";

const examples = import.meta.glob<string>("../../examples/*.constella.yaml", {
  query: "?raw",
  import: "default",
  eager: true,
});

function load(text: string, catalog = testCatalog): Topology {
  const result = parseTopology(text, { catalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.topology;
}

function marksOf(beforeText: string, afterText: string): { marks: DiffMarks; after: Topology } {
  const before = load(beforeText);
  const after = load(afterText);
  return { marks: diffMarks(diffTopologies(before, after), before, after), after };
}

/** 印の種類だけを、キー → 種類の形にする */
const kinds = (map: ReadonlyMap<string, { kind: string }>) =>
  Object.fromEntries([...map].map(([key, mark]) => [key, mark.kind]));

const base = `constella: 1
devices:
  rt1: { model: generic-router-4, label: Edge }
  sw1:
    model: generic-l2switch-24
    interfaces:
      Gi0/2: { mode: access, vlan: 10 }
      Te0/25: { transceiver: SFP-10G-SR }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge, members: [eno1] }
      vmbr1: { type: bridge }
      vmbr0.10: { type: vlan, ip: [10.0.10.2/24] }
links:
  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }
  - { a: sw1:Gi0/2, b: pve1:eno1 }
`;

describe("差分の図の印(SPEC 7.8)", () => {
  it("同じ図には印が無い。examples の図も、自分自身と比べると印が無い", () => {
    const same = marksOf(base, base);
    expect(same.marks.nodes.size).toBe(0);
    expect(same.marks.links.size).toBe(0);
    for (const [path, text] of Object.entries(examples)) {
      const before = load(text, builtinCatalog());
      const after = load(text, builtinCatalog());
      const marks = diffMarks(diffTopologies(before, after), before, after);
      expect(marks.nodes.size + marks.links.size, path).toBe(0);
    }
  });

  it("増えた機器は added、変わった機器は changed(項目つき)。消えた機器には印を付けない", () => {
    const after = base
      .replace("label: Edge }", "label: Core }")
      .replace("  rt1:", "  rt2: { model: generic-router-4 }\n  rt1:");
    const { marks } = marksOf(base, after);
    expect(kinds(marks.nodes)).toEqual({ rt1: "changed", rt2: "added" });
    expect(marks.nodes.get("rt1")?.fields).toEqual([
      { field: "label", aspect: "annotation", before: "Edge", after: "Core" },
    ]);
    const removed = marksOf(
      base,
      base.replace("  rt1: { model: generic-router-4, label: Edge }\n", ""),
    );
    expect(removed.marks.nodes.has("rt1")).toBe(false);
  });

  it("ブリッジの IF の変更は箱に付け、ホストには付けない。ホストの項目と一緒なら両方に付ける", () => {
    const only = marksOf(
      base,
      base.replace(
        "vmbr0: { type: bridge, members: [eno1] }",
        "vmbr0: { type: bridge, members: [eno1], vlan-aware: true }",
      ),
    );
    expect(kinds(only.marks.nodes)).toEqual({ "pve1:vmbr0": "changed" });
    expect(only.marks.nodes.get("pve1:vmbr0")?.fields.map((f) => f.field)).toEqual(["vlan-aware"]);
    const both = marksOf(
      base,
      base
        .replace(
          "vmbr0: { type: bridge, members: [eno1] }",
          "vmbr0: { type: bridge, members: [eno1], vlan-aware: true }",
        )
        .replace(
          "    model: generic-hypervisor-4\n",
          "    model: generic-hypervisor-4\n    label: PVE\n",
        ),
    );
    expect(kinds(both.marks.nodes)).toEqual({ pve1: "changed", "pve1:vmbr0": "changed" });
    expect(both.marks.nodes.get("pve1")?.interfaces).toEqual([]);
  });

  it("ID を変えた機器には変わった印(項目 id つき)。ブリッジの印も、前の ID の機器と比べて付ける", () => {
    // pve1 → pve-a(sw1 の Gi0/2 へのつながりが同じ)。vmbr0 の vlan-aware を入れ、vmbr1 はブリッジでなくす
    const after = base
      .split("pve1")
      .join("pve-a")
      .replace(
        "vmbr0: { type: bridge, members: [eno1] }",
        "vmbr0: { type: bridge, members: [eno1], vlan-aware: true }",
      )
      .replace("vmbr1: { type: bridge }", "vmbr1: { description: spare }");
    const { marks } = marksOf(base, after);
    expect(kinds(marks.nodes)).toEqual({ "pve-a": "changed", "pve-a:vmbr0": "changed" });
    expect(marks.nodes.get("pve-a")?.fields.map((f) => f.field)).toEqual(["id"]);
    // ブリッジでなくなった vmbr1 は、ホストの IF の変更
    expect(marks.nodes.get("pve-a")?.interfaces.map((i) => i.name)).toEqual(["vmbr1"]);
    expect(marks.links.size).toBe(0);
  });

  it("ブリッジでない IF の変更・増減と、ブリッジの上の VLAN の IF の変更は、ホストに付ける", () => {
    const vlan = marksOf(
      base,
      base.replace("Gi0/2: { mode: access, vlan: 10 }", "Gi0/2: { mode: access, vlan: 20 }"),
    );
    expect(kinds(vlan.marks.nodes)).toEqual({ sw1: "changed" });
    expect(vlan.marks.nodes.get("sw1")?.interfaces.map((i) => i.name)).toEqual(["Gi0/2"]);
    const removedIf = marksOf(
      base,
      base.replace("      Te0/25: { transceiver: SFP-10G-SR }\n", ""),
    );
    expect(kinds(removedIf.marks.nodes)).toEqual({ sw1: "changed" });
    const onBridge = marksOf(base, base.replace("ip: [10.0.10.2/24]", "ip: [10.0.10.3/24]"));
    expect(kinds(onBridge.marks.nodes)).toEqual({ pve1: "changed" });
  });

  it("ブリッジが増えたら増えた箱。消えたブリッジはホストにも箱にも付けない(箱は前の位置に薄く描く)", () => {
    const added = marksOf(
      base,
      base.replace(
        "      vmbr1: { type: bridge }\n",
        "      vmbr1: { type: bridge }\n      vmbr2: { type: bridge }\n",
      ),
    );
    expect(kinds(added.marks.nodes)).toEqual({ "pve1:vmbr2": "added" });
    const removed = marksOf(base, base.replace("      vmbr1: { type: bridge }\n", ""));
    expect(kinds(removed.marks.nodes)).toEqual({});
    // ほかのブリッジの変更と一緒でも、ホストには付けない
    const mixed = marksOf(
      base,
      base
        .replace("      vmbr1: { type: bridge }\n", "")
        .replace(
          "vmbr0: { type: bridge, members: [eno1] }",
          "vmbr0: { type: bridge, members: [eno1], vlan-aware: true }",
        ),
    );
    expect(kinds(mixed.marks.nodes)).toEqual({ "pve1:vmbr0": "changed" });
  });

  it("IF の type が bridge になったら増えた箱(type の変更つき)。bridge でなくなったら、ホストの変更", () => {
    const plain = base.replace(
      "      vmbr1: { type: bridge }\n",
      "      vmbr1: { description: spare }\n",
    );
    const toBridge = marksOf(plain, base);
    expect(kinds(toBridge.marks.nodes)).toEqual({ "pve1:vmbr1": "added" });
    expect(toBridge.marks.nodes.get("pve1:vmbr1")?.fields.map((f) => f.field)).toContain("type");
    const fromBridge = marksOf(base, plain);
    expect(kinds(fromBridge.marks.nodes)).toEqual({ pve1: "changed" });
  });

  it("増えたホストの箱(ブリッジ)は、すべて増えた箱", () => {
    const after = `${base.replace(
      "links:\n",
      `  pve2:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
      vmbr1: { type: bridge }
links:
`,
    )}`;
    const { marks } = marksOf(base, after);
    expect(kinds(marks.nodes)).toEqual({
      pve2: "added",
      "pve2:vmbr0": "added",
      "pve2:vmbr1": "added",
    });
  });

  it("書き方だけの違い(ブリッジ名・IF 名の大文字小文字)には印を付けない", () => {
    const respelled = base.replace(
      "Gi0/2: { mode: access, vlan: 10 }",
      "GigabitEthernet0/2: { mode: access, vlan: 10 }",
    );
    expect(kinds(marksOf(base, respelled).marks.nodes)).toEqual({});
  });

  it("線: 増えた線と変わった線に、今の Link.id で印を付ける。消えた線には付けない", () => {
    const after = base
      .replace(
        "  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }\n",
        "  - { a: rt1:Gi0/0, b: sw1:Gi0/1, label: up }\n  - { a: rt1:Gi0/1, b: sw1:Gi0/3 }\n",
      )
      .replace("  - { a: sw1:Gi0/2, b: pve1:eno1 }\n", "");
    const { marks, after: t } = marksOf(base, after);
    expect(kinds(marks.links)).toEqual({ [t.links[0].id]: "changed", [t.links[1].id]: "added" });
    expect(marks.links.get(t.links[0].id)?.fields.map((f) => f.field)).toEqual(["label"]);
    // 今の図の Link.id だけを使う
    for (const key of marks.links.keys()) expect(t.links.some((l) => l.id === key)).toBe(true);
  });

  it("グループ: 増えた・変わったグループに、今の Group.uid で印を付ける。消えたグループには付けない", () => {
    const before = `${base}groups:\n  - { id: g1, kind: rack, members: [rt1] }\n  - { id: g2, members: [sw1] }\n`;
    const after = `${base}groups:\n  - { id: g1, kind: rack, label: R1, members: [rt1] }\n  - { id: g3, members: [pve1] }\n`;
    const { marks, after: now } = marksOf(before, after);
    const [g1, g3] = now.groups;
    expect(
      [...marks.groups].map(([uid, m]) => [uid, m.kind, m.fields.map((f) => f.field)]),
    ).toEqual([
      [g1.uid, "changed", ["label"]],
      [g3.uid, "added", []],
    ]);
  });

  it("VNet の箱: VNet とそのゾーンの変更は箱に付け、前の版に無かった箱は増えた箱。増えたホストの箱は増えた箱のまま", () => {
    const sdn = `constella: 1
devices:
  pve1: { model: generic-hypervisor-4 }
  vm1: { model: generic-vm, host: pve1 }
  vm2: { model: generic-vm, host: pve1 }
links:
  - { a: vm1:net0, b: pve1:vnet10 }
sdn:
  zones:
    z1: { type: vlan, bridge: vmbr0 }
  vnets:
    vnet10: { zone: z1, tag: 10 }
    vnet20: { zone: z1, tag: 20 }
`;
    const changed = sdn
      .replace("vnet10: { zone: z1, tag: 10 }", "vnet10: { zone: z1, tag: 11 }")
      .replace("z1: { type: vlan, bridge: vmbr0 }", "z1: { type: qinq, bridge: vmbr0 }")
      .replace(
        "  - { a: vm1:net0, b: pve1:vnet10 }\n",
        "  - { a: vm1:net0, b: pve1:vnet10 }\n  - { a: vm2:net0, b: pve1:vnet20 }\n",
      )
      .replace(
        "  pve1: { model: generic-hypervisor-4 }\n",
        "  pve1: { model: generic-hypervisor-4 }\n  pve2: { model: generic-hypervisor-4 }\n  vm3: { model: generic-vm, host: pve2 }\n",
      )
      .replace("links:\n", "links:\n  - { a: vm3:net0, b: pve2:vnet10 }\n");
    const { marks } = marksOf(sdn, changed);
    expect(kinds(marks.nodes)).toMatchObject({
      "pve1:vnet10": "changed",
      // 線が増えて出た箱
      "pve1:vnet20": "added",
      // 増えたホストの箱
      "pve2:vnet10": "added",
    });
    const box = marks.nodes.get("pve1:vnet10");
    expect(box?.fields.map((f) => f.field)).toEqual(["tag"]);
    expect(box?.zone).toEqual({
      id: "z1",
      fields: [{ field: "type", aspect: "logical", before: "vlan", after: "qinq" }],
    });
    expect(nodeDiffLines(box, "vnet")).toEqual([
      "前のコミットから:",
      "tag: 10 → 11",
      "ゾーン z1 の type: vlan → qinq",
    ]);
  });

  it("テキスト: 増えた・変わったテキストに、今の Note.uid で印を付ける", () => {
    const { marks, after } = marksOf(
      `${base}notes:\n  - { text: a, x: 0, y: 0 }\n  - { text: gone, x: 9, y: 9 }\n`,
      `${base}notes:\n  - { text: a, x: 5, y: 0 }\n  - { text: new, x: 50, y: 50 }\n`,
    );
    expect([...marks.notes].map(([uid, m]) => [uid, m.kind])).toEqual([
      [after.notes[0].uid, "changed"],
      [after.notes[1].uid, "added"],
    ]);
  });

  it("動かした機器は、変わった印とは別に moved に入れる", () => {
    const before = `${base}layout:\n  rt1: { x: 0, y: 0 }\n`;
    const { marks } = marksOf(before, `${base}layout:\n  rt1: { x: 30, y: 0 }\n`);
    expect(marks.nodes.size).toBe(0);
    expect(marks.moved.get("rt1")).toEqual({
      id: "rt1",
      kind: "device",
      before: { x: 0, y: 0 },
      after: { x: 30, y: 0 },
    });
  });

  it("空の図と比べると、すべての機器・箱・線が増えた", () => {
    const after = load(base);
    const marks = diffMarks(
      diffTopologies(createEmptyTopology(), after),
      createEmptyTopology(),
      after,
    );
    expect(kinds(marks.nodes)).toEqual({
      rt1: "added",
      sw1: "added",
      pve1: "added",
      "pve1:vmbr0": "added",
      "pve1:vmbr1": "added",
    });
    expect(marks.links.size).toBe(after.links.length);
  });
});

describe("まとめた線の印の合わせ方(SPEC 7.8)", () => {
  it("すべて増えたなら増えた、印の無い線が混ざるとき・変わった線があるときは変わった。印が無ければ undefined", () => {
    expect(combineDiffMarks([])).toBeUndefined();
    expect(combineDiffMarks([undefined, undefined])).toBeUndefined();
    expect(combineDiffMarks(["added"])).toBe("added");
    expect(combineDiffMarks(["added", "added"])).toBe("added");
    expect(combineDiffMarks(["added", undefined])).toBe("changed");
    expect(combineDiffMarks(["changed", undefined])).toBe("changed");
    expect(combineDiffMarks(["added", "changed"])).toBe("changed");
    expect(combineDiffMarks(["removed", undefined])).toBe("changed");
  });
});
