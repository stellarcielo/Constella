import { describe, expect, it } from "vitest";
import { diffTopologies, expandIfName, parseTopology, type Topology } from "../../core";
import { testCatalog } from "../../core/testFixtures";
import { changeRows, type ChangeRowOptions } from "./changeRows";

function load(text: string): Topology {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.topology;
}

const same = (name: string) => name;
const options = (patch: Partial<ChangeRowOptions> = {}): ChangeRowOptions => ({
  catalog: testCatalog,
  showGuests: true,
  showGroups: true,
  groupKinds: ["site", "rack", "vlan", "subnet", "as"],
  ifName: same,
  ...patch,
});

const before = `constella: 1
devices:
  rt1: { model: generic-router-4, label: Edge }
  sw1:
    model: generic-l2switch-24
    interfaces:
      Gi0/2: { mode: access, vlan: 10 }
  old1: { model: generic-server-2 }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
  vm1: { model: generic-vm, host: pve1 }
links:
  - { id: C001, a: rt1:Gi0/0, b: sw1:Gi0/1 }
  - { a: sw1:Gi0/24, b: old1:eth0 }
  - { a: vm1:net0, b: pve1:vmbr0 }
`;

const after = `constella: 1
devices:
  rt1: { model: generic-router-4, label: Core }
  sw1:
    model: generic-l2switch-24
    interfaces:
      Gi0/2: { mode: access, vlan: 20 }
      Gi0/3: { description: spare }
  srv4: { model: generic-server-2 }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
  vm1: { model: generic-vm, host: pve1 }
  vm2: { model: generic-vm, host: pve1 }
links:
  - { id: C001, a: rt1:Gi0/0, b: sw1:Gi0/1, label: up }
  - { a: sw1:Gi0/6, b: srv4:eth0 }
  - { a: vm1:net0, b: pve1:vmbr0 }
  - { a: vm2:net0, b: pve1:vmbr0 }
`;

function rows(opts = options()) {
  const b = load(before);
  const a = load(after);
  return { rows: changeRows(diffTopologies(b, a), b, a, opts), after: a };
}

describe("変更の一覧の行(SPEC 7.8)", () => {
  it("増えた → 変わった → 消えた の順に、それぞれ機器、リンクの順で並べる", () => {
    expect(rows().rows.map((r) => `${r.kind}:${r.what}:${r.name}`)).toEqual([
      "added:device:srv4",
      "added:device:vm2",
      "added:link:sw1:Gi0/6 ↔ srv4:eth0",
      "added:link:vm2:net0 ↔ pve1:vmbr0",
      "changed:device:rt1",
      "changed:device:sw1",
      "changed:link:C001: rt1:Gi0/0 ↔ sw1:Gi0/1",
      "removed:device:old1",
      "removed:link:sw1:Gi0/24 ↔ old1:eth0",
    ]);
  });

  it("変わったものには、変わった項目の要約とすべての行を付ける", () => {
    const r = rows().rows;
    const sw1 = r.find((x) => x.name === "sw1");
    expect(sw1?.summary).toBe("Gi0/2 の vlan: 10 → 20、IF Gi0/3 が増えた");
    expect(sw1?.details).toEqual(["Gi0/2 の vlan: 10 → 20", "IF Gi0/3 が増えた"]);
    expect(r.find((x) => x.name === "rt1")?.summary).toBe("label: Edge → Core");
    expect(r.find((x) => x.name.startsWith("C001"))?.summary).toBe("label: (なし) → up");
    // 増えた・消えたものには要約が無い
    expect(r.find((x) => x.name === "srv4")?.summary).toBe("");
  });

  it("IF 名は「長い名前」の設定に合わせる", () => {
    const r = rows(options({ ifName: expandIfName })).rows;
    expect(r.find((x) => x.name === "sw1")?.summary).toBe(
      "GigabitEthernet0/2 の vlan: 10 → 20、IF GigabitEthernet0/3 が増えた",
    );
    expect(r.map((x) => x.name)).toContain("C001: rt1:GigabitEthernet0/0 ↔ sw1:GigabitEthernet0/1");
  });

  it("今あるものはクリックで選べる(リンクは今の Link.id)。消えたものは選べない", () => {
    const { rows: r, after: a } = rows();
    expect(r.find((x) => x.name === "srv4")?.target).toEqual({ kind: "device", id: "srv4" });
    expect(r.find((x) => x.name.startsWith("C001"))?.target).toEqual({
      kind: "link",
      id: a.links[0].id,
    });
    for (const row of r.filter((x) => x.kind === "removed")) expect(row.target).toBeUndefined();
  });

  it("ゲストを隠しているときは、ゲストとブリッジへのリンクの行に「非表示」と添える", () => {
    expect(rows().rows.some((x) => x.hidden)).toBe(false);
    const hidden = rows(options({ showGuests: false }))
      .rows.filter((x) => x.hidden)
      .map((x) => x.name);
    expect(hidden).toEqual(["vm2", "vm2:net0 ↔ pve1:vmbr0"]);
  });

  it("差分が無ければ行も無い。キーは重ならない", () => {
    const a = load(after);
    expect(changeRows(diffTopologies(a, load(after)), a, load(after), options())).toEqual([]);
    const keys = rows().rows.map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("消えたものの行には、ゴーストのキーを付ける(機器は ID、リンクは前の版の番号)", () => {
    const r = rows().rows.filter((x) => x.kind === "removed");
    expect(r.map((x) => x.ghost)).toEqual(["old1", "link:1"]);
    for (const row of rows().rows.filter((x) => x.kind !== "removed"))
      expect(row.ghost).toBeUndefined();
  });

  it("グループと図の情報の行: グループは今の番号で選び、消えたグループはゴーストへ。隠した種類には「非表示」", () => {
    const b = load(
      `${before}groups:\n  - { id: g1, kind: rack, members: [rt1] }\n  - { id: g2, kind: site, members: [sw1] }\nmeta: { title: A }\n`,
    );
    const a = load(
      `${after}groups:\n  - { id: g1, kind: rack, label: R, members: [rt1] }\n  - { id: g3, members: [sw1] }\nmeta: { title: B }\n`,
    );
    const groupRows = (opts = options()) =>
      changeRows(diffTopologies(b, a), b, a, opts).filter(
        (r) => r.what === "group" || r.what === "meta",
      );
    expect(
      groupRows().map((r) => [r.kind, r.what, r.name, r.summary, r.target, r.ghost, r.hidden]),
    ).toEqual([
      ["added", "group", "g3", "", { kind: "group", index: 1 }, undefined, false],
      [
        "changed",
        "group",
        "ラック: R",
        "label: (なし) → R",
        { kind: "group", index: 0 },
        undefined,
        false,
      ],
      ["changed", "meta", "タイトル・説明", "title: A → B", undefined, undefined, false],
      ["removed", "group", "拠点: g2", "", undefined, "group#1", false],
    ]);
    // ラックを出さない表示レイヤー・グループを隠したとき
    expect(
      groupRows(options({ groupKinds: ["site"] })).find((r) => r.name === "ラック: R")?.hidden,
    ).toBe(true);
    expect(
      groupRows(options({ showGroups: false }))
        .filter((r) => r.what === "group")
        .every((r) => r.hidden),
    ).toBe(true);
  });

  it("ゾーン・VNet の行: VNet は箱を選び、消えた VNet はゴーストへ。箱が無い・ゲストを隠しているときは「非表示」", () => {
    const sdn = (vnets: string, links: string) => `constella: 1
devices:
  pve1: { model: generic-hypervisor-4 }
  vm1: { model: generic-vm, host: pve1 }
links:
${links}sdn:
  zones:
    z1: { type: simple }
  vnets:
${vnets}`;
    const b = load(
      sdn(
        "    vnet10: { zone: z1 }\n    gone: { zone: z1 }\n",
        "  - { a: vm1:net0, b: pve1:gone }\n",
      ),
    );
    const a = load(sdn("    vnet10: { zone: z1, tag: 5 }\n    unused: { zone: z1 }\n", ""));
    const sdnRows = (opts = options()) =>
      changeRows(diffTopologies(b, a), b, a, opts).filter(
        (r) => r.what === "zone" || r.what === "vnet",
      );
    expect(sdnRows().map((r) => [r.kind, r.what, r.name, r.target, r.ghost, r.hidden])).toEqual([
      ["added", "vnet", "unused", { kind: "sdn", section: "vnets", id: "unused" }, undefined, true],
      [
        "changed",
        "vnet",
        "vnet10",
        { kind: "sdn", section: "vnets", id: "vnet10" },
        undefined,
        true,
      ],
      ["removed", "vnet", "gone", undefined, "pve1:gone", false],
    ]);
    expect(sdnRows(options({ showGuests: false })).every((r) => r.hidden)).toBe(true);
  });

  it("テキストの行: 名前は最初の行(長ければ切る)。今あるものは選べ、消えたものはゴーストへ", () => {
    const b = load(
      `${before}notes:\n  - { text: memo, x: 0, y: 0 }\n  - { text: "old\\nline", x: 9, y: 9 }\n`,
    );
    const a = load(
      `${after}notes:\n  - { text: memo, x: 40, y: 0 }\n  - { text: "a very long note text that goes on and on", x: 90, y: 90 }\n`,
    );
    const noteRows = changeRows(diffTopologies(b, a), b, a, options()).filter(
      (r) => r.what === "note",
    );
    expect(noteRows.map((r) => [r.kind, r.name, r.summary, r.target, r.ghost])).toEqual([
      ["added", "a very long note text t…", "", { kind: "note", index: 1 }, undefined],
      ["changed", "memo", "位置: (0, 0) → (40, 0)", { kind: "note", index: 0 }, undefined],
      ["removed", "old", "", undefined, "note#1"],
    ]);
  });

  it("位置の行は最後にまとめる: 動かした機器・箱は 1 つずつ(前の座標があれば矢印を出す)、ほかはまとめて 1 行", () => {
    const b = load(
      `${before}layout:\n  rt1: { x: 0, y: 0 }\n  pve1:vmbr0: { x: 5, y: 5 }\n  _labels:\n    rt1:Gi0/0: { along: 30, side: 4 }\n`,
    );
    const a = load(
      `${after}layout:\n  rt1: { x: 40, y: 0 }\n  sw1: { x: 0, y: 200 }\n  pve1:vmbr0: { x: 5, y: 50 }\n  _routing: orthogonal\n  _labels:\n    rt1:Gi0/0: { along: 40, side: 4 }\n`,
    );
    const all = changeRows(diffTopologies(b, a), b, a, options());
    const positions = all.filter((r) => r.what === "position");
    expect(all.slice(-positions.length)).toEqual(positions);
    expect(positions.map((r) => [r.name, r.summary, r.target, r.ghost])).toEqual([
      ["rt1", "位置: (0, 0) → (40, 0)", { kind: "layout", id: "rt1" }, "move#rt1"],
      ["sw1", "位置: 自動 → (0, 200)", { kind: "layout", id: "sw1" }, undefined],
      [
        "pve1 の vmbr0",
        "位置: (5, 5) → (5, 50)",
        { kind: "layout", id: "pve1:vmbr0" },
        "move#pve1:vmbr0",
      ],
      ["IF 名ラベル", "1 か所の位置", undefined, undefined],
      ["線の形", "まっすぐな線 → 直角の線", undefined, undefined],
    ]);
    // 箱はゲストと一緒に隠す
    const hidden = changeRows(diffTopologies(b, a), b, a, options({ showGuests: false })).filter(
      (r) => r.what === "position" && r.name === "pve1 の vmbr0",
    );
    expect(hidden[0]?.hidden).toBe(true);
  });
});
