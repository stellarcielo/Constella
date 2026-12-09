import { describe, expect, it } from "vitest";
import { builtinCatalog } from "../library";
import {
  diffCounts,
  diffFromText,
  diffTopologies,
  layoutChangeCount,
  type TopologyDiff,
} from "./diff";
import { parseTopology } from "./parse";
import { specExample, testCatalog } from "./testFixtures";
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

/** 前の版と今の版の YAML を比べる */
function diffYaml(before: string, after: string): TopologyDiff {
  return diffTopologies(load(before), load(after));
}

const base = `constella: 1
devices:
  rt1:
    model: generic-router-4
    label: Edge
    interfaces:
      Gi0/0: { ip: [10.0.0.1/30, 192.0.2.1/24], description: to sw1 }
  sw1:
    model: generic-l2switch-24
    interfaces:
      Gi0/1: { mode: trunk, vlans: "10,20" }
      Gi0/2: { mode: access, vlan: 10 }
      Te0/25: { transceiver: SFP-10G-SR }
  srv1: { model: generic-server-2 }
links:
  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }
  - { a: sw1:Gi0/2, b: srv1:eth0, label: mgmt }
layout:
  rt1: { x: 0, y: 0 }
  sw1: { x: 0, y: 200 }
`;

const empty: TopologyDiff = {
  devices: [],
  links: [],
  groups: [],
  meta: [],
  sdn: [],
  notes: [],
  layout: { moved: [], labels: 0, bends: 0, jumps: 0 },
  otherSections: [],
};

describe("2 つの版の差分(SPEC 7.8)", () => {
  it("同じ図なら差分なし。examples の図も、自分自身と比べると差分なし", () => {
    expect(diffYaml(base, base)).toEqual(empty);
    expect(diffYaml(specExample, specExample)).toEqual(empty);
    const entries = Object.entries(examples);
    expect(entries.length).toBeGreaterThan(0);
    for (const [path, text] of entries) {
      const before = load(text, builtinCatalog());
      const after = load(text, builtinCatalog());
      expect(diffTopologies(before, after), path).toEqual(empty);
    }
  });

  it("書き方の違いは差分にしない(a/b の順・IF 名の書き方・vlans の書き方・ip の順・トランシーバの大文字小文字・YAML の形とコメント)", () => {
    const rewritten = `constella: 1
# コメントを足しても変わらない
devices:
  rt1:
    model: generic-router-4
    label: Edge
    interfaces:
      GigabitEthernet0/0:
        description: to sw1
        ip: [192.0.2.1/24, 10.0.0.1/30]
  sw1:
    model: generic-l2switch-24
    interfaces:
      gi0/1: { mode: trunk, vlans: "20, 10" }
      Gi0/2: { mode: access, vlan: 10 }
      TenGigabitEthernet0/25: { transceiver: sfp-10g-sr }
  srv1: { model: generic-server-2 }
links:
  - { a: sw1:GigabitEthernet0/1, b: rt1:Gi0/0 }
  - b: srv1:eth0
    a: sw1:gi0/2
    label: mgmt
layout:
  sw1: { x: 0, y: 200 }
  rt1: { x: 0, y: 0 }
`;
    expect(diffYaml(base, rewritten)).toEqual(empty);
  });

  it("members と vlan-raw-device は IF 名の書き方と順を問わない。Vlan10 と Vl10 は同じ IF", () => {
    const before = `constella: 1
devices:
  sw1:
    model: generic-l2switch-24
    interfaces:
      Po1: { type: bond, members: [Gi0/1, Gi0/2] }
      Vlan10: { type: vlan, vlan-raw-device: Po1, ip: [10.0.10.1/24] }
`;
    const after = `constella: 1
devices:
  sw1:
    model: generic-l2switch-24
    interfaces:
      Po1: { type: bond, members: [GigabitEthernet0/2, gi0/1] }
      Vl10: { type: vlan, vlan-raw-device: po1, ip: [10.0.10.1/24] }
`;
    expect(diffYaml(before, after)).toEqual(empty);
  });

  it("機器の増えた・消えた・変わった。変わった項目は YAML の名前と観点で返す", () => {
    const after = base
      .replace("    label: Edge\n", "    label: Edge Router\n")
      .replace("  srv1: { model: generic-server-2 }\n", "  srv2: { model: generic-server-2 }\n")
      .replace("  - { a: sw1:Gi0/2, b: srv1:eth0, label: mgmt }\n", "")
      .replace("sw1:\n    model: generic-l2switch-24", "sw1:\n    model: cisco-c2960-24tt-l");
    const diff = diffYaml(base, after);
    expect(diff.devices).toEqual([
      {
        kind: "changed",
        id: "rt1",
        fields: [{ field: "label", aspect: "annotation", before: "Edge", after: "Edge Router" }],
        interfaces: [],
      },
      {
        kind: "changed",
        id: "sw1",
        fields: [
          {
            field: "model",
            aspect: "logical",
            before: "generic-l2switch-24",
            after: "cisco-c2960-24tt-l",
          },
        ],
        interfaces: [],
      },
      { kind: "added", id: "srv2", fields: [], interfaces: [] },
      { kind: "removed", id: "srv1", fields: [], interfaces: [] },
    ]);
    // 端の機器が消えたリンクは、消えたリンク
    expect(diff.links).toEqual([{ kind: "removed", before: 1, fields: [] }]);
    expect(diffCounts(diff)).toEqual({ added: 1, removed: 2, changed: 2 });
  });

  it("IF の増えた・消えた・変わった", () => {
    const after = base
      .replace("Gi0/2: { mode: access, vlan: 10 }", "Gi0/2: { mode: access, vlan: 20 }")
      .replace(
        "      Te0/25: { transceiver: SFP-10G-SR }\n",
        "      Gi0/3: { description: spare }\n",
      )
      .replace("ip: [10.0.0.1/30, 192.0.2.1/24], ", "ip: [10.0.0.1/30], ");
    const diff = diffYaml(base, after);
    expect(diff.devices).toEqual([
      {
        kind: "changed",
        id: "rt1",
        fields: [],
        interfaces: [
          {
            kind: "changed",
            name: "Gi0/0",
            fields: [
              {
                field: "ip",
                aspect: "logical",
                before: ["10.0.0.1/30", "192.0.2.1/24"],
                after: ["10.0.0.1/30"],
              },
            ],
          },
        ],
      },
      {
        kind: "changed",
        id: "sw1",
        fields: [],
        interfaces: [
          {
            kind: "changed",
            name: "Gi0/2",
            fields: [{ field: "vlan", aspect: "logical", before: 10, after: 20 }],
          },
          { kind: "added", name: "Gi0/3", fields: [] },
          { kind: "removed", name: "Te0/25", fields: [] },
        ],
      },
    ]);
    expect(diff.links).toEqual([]);
  });

  it("リンクの増えた・消えた・変わった(見た目は style、ラベルは annotation)", () => {
    const after = base
      .replace(
        "  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }\n",
        "  - { a: rt1:Gi0/0, b: sw1:Gi0/1, color: red, label: uplink }\n",
      )
      .replace(
        "  - { a: sw1:Gi0/2, b: srv1:eth0, label: mgmt }\n",
        "  - { a: sw1:Gi0/3, b: srv1:eth1 }\n",
      );
    const diff = diffYaml(base, after);
    expect(diff.links).toEqual([
      {
        kind: "changed",
        before: 0,
        after: 0,
        matchedBy: "endpoints",
        fields: [
          { field: "label", aspect: "annotation", after: "uplink" },
          { field: "color", aspect: "style", after: "red" },
        ],
      },
      { kind: "added", after: 1, fields: [] },
      { kind: "removed", before: 1, fields: [] },
    ]);
  });

  it("同じ両端のリンクが 2 本あれば、先頭から順に対応させる", () => {
    const two = base.replace(
      "  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }\n",
      "  - { a: rt1:Gi0/0, b: sw1:Gi0/1, label: first }\n  - { a: sw1:Gi0/1, b: rt1:Gi0/0, label: second }\n",
    );
    const changed = two.replace("label: second", "label: SECOND");
    expect(diffYaml(two, changed).links).toEqual([
      {
        kind: "changed",
        before: 1,
        after: 1,
        matchedBy: "endpoints",
        fields: [{ field: "label", aspect: "annotation", before: "second", after: "SECOND" }],
      },
    ]);
    // 1 本消えたら、後ろの 1 本が消えたことにする
    const one = two.replace("  - { a: sw1:Gi0/1, b: rt1:Gi0/0, label: second }\n", "");
    expect(diffYaml(two, one).links).toEqual([{ kind: "removed", before: 1, fields: [] }]);
  });

  it("両端が変わっても、前と今に 1 本ずつだけある同じリンクID なら、1 本の「変わった」にする", () => {
    const before = base.replace(
      "  - { a: sw1:Gi0/2, b: srv1:eth0, label: mgmt }",
      "  - { id: C002, a: sw1:Gi0/2, b: srv1:eth0, label: mgmt }",
    );
    const moved = before.replace("a: sw1:Gi0/2, b: srv1:eth0", "a: sw1:Gi0/5, b: srv1:eth0");
    expect(diffYaml(before, moved).links).toEqual([
      {
        kind: "changed",
        before: 1,
        after: 1,
        matchedBy: "link-id",
        fields: [
          {
            field: "ends",
            aspect: "logical",
            before: ["srv1:eth0", "sw1:Gi0/2"],
            after: ["srv1:eth0", "sw1:Gi0/5"],
          },
        ],
      },
    ]);
    // リンクID が重複していれば、ID では対応させない(片方の端が同じなので、つなぎ替えにする)
    const duplicated = moved.replace(
      "  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }",
      "  - { id: C002, a: rt1:Gi0/0, b: sw1:Gi0/1 }",
    );
    const links = diffYaml(before, duplicated).links;
    expect(links.map((d) => `${d.kind}:${d.matchedBy}`)).toEqual([
      "changed:endpoints",
      "changed:one-end",
    ]);
    expect(links[1].fields[0]).toEqual({
      field: "end",
      aspect: "logical",
      before: "sw1:Gi0/2",
      after: "sw1:Gi0/5",
    });
  });

  it("端が不正なリンクは書いてある値で対応させ、変わっていなければ差分にしない。未知のモデルでも比べられる", () => {
    const bad = `constella: 1
devices:
  x1: { model: no-such-model, interfaces: { GI0/1: { vlan: 10 } } }
  rt1: { model: generic-router-4 }
links:
  - { a: bogus, b: rt1:Gi0/0 }
  - { a: x1:GI0/1, b: rt1:Gi0/1 }
`;
    expect(diffYaml(bad, bad)).toEqual(empty);
    const changed = bad.replace("{ vlan: 10 }", "{ vlan: 20 }").replace("a: bogus", "a: bogus2");
    const diff = diffYaml(bad, changed);
    expect(diff.devices).toEqual([
      {
        kind: "changed",
        id: "x1",
        fields: [],
        interfaces: [
          {
            kind: "changed",
            name: "GI0/1",
            fields: [{ field: "vlan", aspect: "logical", before: 10, after: 20 }],
          },
        ],
      },
    ]);
    // 正しい端(rt1:Gi0/0)が同じなので、つなぎ替えにする(不正な端は書いてある値)
    expect(diff.links).toEqual([
      {
        kind: "changed",
        before: 0,
        after: 0,
        matchedBy: "one-end",
        fields: [{ field: "end", aspect: "logical", before: "bogus", after: "bogus2" }],
      },
    ]);
  });

  it("片方の端だけが変わったリンクは、つなぎ替えとして 1 本の「変わった」にする。ほかの項目の変更も一緒に返す", () => {
    const withSrv2 = base.replace(
      "  srv1: { model: generic-server-2 }\n",
      "  srv1: { model: generic-server-2 }\n  srv2: { model: generic-server-2 }\n",
    );
    // 機器を替えた(sw1:Gi0/2 の先を srv1 から srv2 へ)
    const swapped = withSrv2.replace(
      "a: sw1:Gi0/2, b: srv1:eth0, label: mgmt",
      "a: srv2:eth1, b: sw1:Gi0/2, label: mgmt, media: fiber",
    );
    const diff = diffYaml(withSrv2, swapped);
    expect(diff.links).toEqual([
      {
        kind: "changed",
        before: 1,
        after: 1,
        matchedBy: "one-end",
        fields: [
          { field: "end", aspect: "logical", before: "srv1:eth0", after: "srv2:eth1" },
          { field: "media", aspect: "logical", after: "fiber" },
        ],
      },
    ]);
    expect(diffCounts(diff)).toEqual({ added: 0, removed: 0, changed: 1 });
    // 同じ機器の別のポートへ(IF 名の書き方は問わない)
    const port = base.replace(
      "a: sw1:Gi0/2, b: srv1:eth0",
      "a: sw1:GigabitEthernet0/7, b: srv1:ETH0",
    );
    expect(diffYaml(base, port).links[0]).toMatchObject({
      matchedBy: "one-end",
      // 読むときにモデルの IF 名にそろうので、今の書き方は Gi0/7
      fields: [{ field: "end", before: "sw1:Gi0/2", after: "sw1:Gi0/7" }],
    });
  });

  it("つなぎ替えは 1 対 1 に決まるときだけ。両端の組・リンクID の対応が先", () => {
    const three = base.replace(
      "  srv1: { model: generic-server-2 }\n",
      "  srv1: { model: generic-server-2 }\n  srv2: { model: generic-server-2 }\n  srv3: { model: generic-server-2 }\n",
    );
    // 消えた 1 本(sw1:Gi0/2 ↔ srv1:eth0)の両端に、それぞれ増えた線がある → 決まらない
    const split = three.replace(
      "  - { a: sw1:Gi0/2, b: srv1:eth0, label: mgmt }\n",
      "  - { a: sw1:Gi0/2, b: srv2:eth0 }\n  - { a: srv1:eth0, b: srv3:eth0 }\n",
    );
    expect(diffYaml(three, split).links.map((d) => d.kind)).toEqual(["added", "added", "removed"]);
    // 増えた 1 本の端を、消えた 2 本が共有する → 決まらない
    const merged = three.replace(
      "  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }\n",
      "  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }\n  - { a: srv2:eth0, b: srv3:eth0 }\n",
    );
    const joined = merged
      .replace("  - { a: srv2:eth0, b: srv3:eth0 }\n", "")
      .replace("a: sw1:Gi0/2, b: srv1:eth0, label: mgmt", "a: srv2:eth0, b: srv1:eth0");
    // srv2:eth0 ↔ srv1:eth0 は、消えた sw1:Gi0/2 ↔ srv1:eth0 とも srv2:eth0 ↔ srv3:eth0 とも端を共有する
    expect(diffYaml(merged, joined).links.map((d) => d.kind)).toEqual([
      "added",
      "removed",
      "removed",
    ]);
  });

  it("何本でもつなげるポート(AP の無線のポート・ブリッジ)の側が同じものは、つなぎ替えにしない", () => {
    const ap = `constella: 1
devices:
  ap1: { model: generic-ap }
  srv1: { model: generic-server-2 }
  srv2: { model: generic-server-2 }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
      vmbr1: { type: bridge }
  vm1: { model: generic-vm, host: pve1 }
  vm2: { model: generic-vm, host: pve1 }
links:
  - { a: ap1:wlan0, b: srv1:eth0 }
  - { a: vm1:net0, b: pve1:vmbr0 }
`;
    const withCatalog = (before: string, after: string) =>
      diffTopologies(load(before), load(after), testCatalog).links.map((d) => d.kind);
    // AP の wlan0 の先が srv1 から srv2 へ: 端末が入れ替わった
    const wireless = ap.replace("b: srv1:eth0", "b: srv2:eth0");
    expect(withCatalog(ap, wireless)).toEqual(["added", "removed"]);
    // ブリッジの先が vm1 から vm2 へ: ゲストが入れ替わった
    const guest = ap.replace("a: vm1:net0, b: pve1:vmbr0", "a: vm2:net0, b: pve1:vmbr0");
    expect(withCatalog(ap, guest)).toEqual(["added", "removed"]);
    // vm1 の net0 を、別のブリッジへ: vm1:net0 が同じなので、つなぎ替え
    const bridge = ap.replace("b: pve1:vmbr0", "b: pve1:vmbr1");
    expect(diffTopologies(load(ap), load(bridge), testCatalog).links[0]).toMatchObject({
      kind: "changed",
      matchedBy: "one-end",
      fields: [{ field: "end", before: "pve1:vmbr0", after: "pve1:vmbr1" }],
    });
  });

  it("ID を変えた機器は、名前の変更として 1 件の「変わった」にする。ID に引きずられた参照は数えない", () => {
    const before = `constella: 1
devices:
  sw1: { model: generic-l2switch-24 }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
  vm1: { model: generic-vm, host: pve1 }
links:
  - { a: sw1:Gi0/1, b: pve1:eno1 }
  - { a: vm1:net0, b: pve1:vmbr0 }
groups:
  - { id: r1, kind: rack, members: [ sw1, pve1 ] }
layout:
  pve1: { x: 100, y: 200 }
  pve1:vmbr0: { x: 100, y: 300 }
`;
    // アプリで ID を変えたときと同じく、すべての参照を書き換える
    const after = before.split("pve1").join("pve-a");
    const diff = diffYaml(before, after);
    expect(diff).toEqual({
      devices: [
        {
          kind: "changed",
          id: "pve-a",
          renamedFrom: "pve1",
          fields: [{ field: "id", aspect: "logical", before: "pve1", after: "pve-a" }],
          interfaces: [],
        },
      ],
      links: [],
      // グループのメンバー(pve1 → pve-a)も、ID に引きずられただけなので差分にしない
      groups: [],
      meta: [],
      sdn: [],
      notes: [],
      layout: { moved: [], labels: 0, bends: 0, jumps: 0 },
      otherSections: [],
    });
    expect(diffCounts(diff)).toEqual({ added: 0, removed: 0, changed: 1 });
    // ラベルも変えたら、id と label の 2 つの項目
    const labeled = after.replace(
      "model: generic-hypervisor-4",
      "model: generic-hypervisor-4\n    label: A",
    );
    expect(diffYaml(before, labeled).devices[0]?.fields.map((f) => f.field)).toEqual([
      "id",
      "label",
    ]);
  });

  it("名前の変更は、モデルが同じで、vmid・座標・label・同じつながりのどれかが同じときだけ", () => {
    const one = (device: string, links = "", layout = "") => `constella: 1
devices:
  sw1: { model: generic-l2switch-24 }
${device}
links:
  - { a: sw1:Gi0/24, b: sw1:Gi0/23 }
${links}layout:
  sw1: { x: 0, y: 0 }
${layout}`;
    const kinds = (b: string, a: string) =>
      diffYaml(b, a).devices.map(
        (d) => `${d.kind}:${d.id}${d.renamedFrom ? `<${d.renamedFrom}` : ""}`,
      );
    // vmid
    expect(
      kinds(
        one("  old: { model: generic-server-2, vmid: 101 }"),
        one("  new: { model: generic-server-2, vmid: 101 }"),
      ),
    ).toEqual(["changed:new<old"]);
    // 座標
    expect(
      kinds(
        one("  old: { model: generic-server-2 }", "", "  old: { x: 40, y: 80 }\n"),
        one("  new: { model: generic-server-2 }", "", "  new: { x: 40, y: 80 }\n"),
      ),
    ).toEqual(["changed:new<old"]);
    // label(どちらにも書いてあるとき)
    expect(
      kinds(
        one("  old: { model: generic-server-2, label: Web }"),
        one("  new: { model: generic-server-2, label: Web }"),
      ),
    ).toEqual(["changed:new<old"]);
    // 同じ IF から同じ相手へのリンク(IF 名の書き方は問わない)
    expect(
      kinds(
        one("  old: { model: generic-server-2 }", "  - { a: old:eth0, b: sw1:Gi0/1 }\n"),
        one(
          "  new: { model: generic-server-2 }",
          "  - { a: sw1:GigabitEthernet0/1, b: new:eth0 }\n",
        ),
      ),
    ).toEqual(["changed:new<old"]);
    // どれも同じでない・モデルが違う: 消えた機器と増えた機器
    expect(
      kinds(
        one("  old: { model: generic-server-2 }", "  - { a: old:eth0, b: sw1:Gi0/1 }\n"),
        one("  new: { model: generic-server-2 }", "  - { a: new:eth1, b: sw1:Gi0/1 }\n"),
      ),
    ).toEqual(["added:new", "removed:old"]);
    expect(
      kinds(
        one("  old: { model: generic-server-2, vmid: 101 }"),
        one("  new: { model: generic-router-4, vmid: 101 }"),
      ),
    ).toEqual(["added:new", "removed:old"]);
    // 1 対 1 に決まらない(同じラベルの機器が 2 台消えた)
    expect(
      kinds(
        one(
          "  old1: { model: generic-server-2, label: Web }\n  old2: { model: generic-server-2, label: Web }",
        ),
        one("  new: { model: generic-server-2, label: Web }"),
      ),
    ).toEqual(["added:new", "removed:old1", "removed:old2"]);
  });

  it("つながった 2 台の ID を一緒に変えたときも、片方が分かれば、もう片方もリンクで見分ける", () => {
    const before = `constella: 1
devices:
  a: { model: generic-server-2, vmid: 101 }
  b: { model: generic-server-2 }
  c: { model: generic-server-2 }
links:
  - { a: a:eth0, b: b:eth0 }
  - { a: b:eth1, b: c:eth0 }
`;
    // a → a2(vmid で分かる)、b → b2(a2 へのリンクで分かる)、c → c2(b2 へのリンクで分かる)
    const after = `constella: 1
devices:
  a2: { model: generic-server-2, vmid: 101 }
  b2: { model: generic-server-2 }
  c2: { model: generic-server-2 }
links:
  - { a: a2:eth0, b: b2:eth0 }
  - { a: b2:eth1, b: c2:eth0 }
`;
    const diff = diffYaml(before, after);
    expect(diff.devices.map((d) => `${d.renamedFrom}>${d.id}`)).toEqual(["a>a2", "b>b2", "c>c2"]);
    expect(diff.links).toEqual([]);
  });

  it("何本でもつなげるポート(ブリッジ・AP の無線のポート)への線と、違う vmid は、名前の変更の手がかりにしない", () => {
    const before = `constella: 1
devices:
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
  vm-a: { model: generic-vm, host: pve1, vmid: 101 }
  vm-b: { model: generic-vm, host: pve1 }
  ap1: { model: generic-ap }
  pc1: { model: generic-server-2 }
links:
  - { a: vm-a:net0, b: pve1:vmbr0 }
  - { a: vm-b:net0, b: pve1:vmbr0 }
  - { a: pc1:eth0, b: ap1:wlan0 }
`;
    const kinds = (after: string) =>
      diffTopologies(load(before), load(after), testCatalog).devices.map(
        (d) => `${d.kind}:${d.id}`,
      );
    // 同じブリッジにつながる別の VM に入れ替えた(vmid が違う・vmid が無い)
    expect(kinds(before.split("vm-a").join("vm-new").replace("vmid: 101", "vmid: 205"))).toEqual([
      "added:vm-new",
      "removed:vm-a",
    ]);
    expect(kinds(before.split("vm-b").join("vm-new"))).toEqual(["added:vm-new", "removed:vm-b"]);
    // AP の wlan0 につながる端末を入れ替えた
    expect(kinds(before.split("pc1").join("pc2"))).toEqual(["added:pc2", "removed:pc1"]);
    // vmid が同じなら、名前の変更
    expect(kinds(before.split("vm-a").join("vm-new"))).toEqual(["changed:vm-new"]);
  });

  it("書いた vmid が違えば、読めない値でも別の機器。1 対 1 は、名前の変更にした組も含めて確かめる", () => {
    const kinds = (b: string, a: string) =>
      diffYaml(b, a).devices.map(
        (d) => `${d.kind}:${d.id}${d.renamedFrom ? `<${d.renamedFrom}` : ""}`,
      );
    // vmid: 50 と 60 は読めない値(100 より小さい)だが、違う
    expect(
      kinds(
        "constella: 1\ndevices:\n  old: { model: generic-vm, vmid: 50, label: Web }\n",
        "constella: 1\ndevices:\n  new: { model: generic-vm, vmid: 60, label: Web }\n",
      ),
    ).toEqual(["added:new", "removed:old"]);
    // P → P2 が分かると、a1 は r1(ラベル)とも r2(P2 へのリンク)とも候補になるので、どちらとも決めない
    const before = `constella: 1
devices:
  P: { model: generic-server-2, vmid: 100 }
  r1: { model: generic-server-2, label: Web }
  r2: { model: generic-server-2 }
links:
  - { a: r2:eth0, b: P:eth0 }
`;
    const after = `constella: 1
devices:
  P2: { model: generic-server-2, vmid: 100 }
  a1: { model: generic-server-2, label: Web }
links:
  - { a: a1:eth0, b: P2:eth0 }
`;
    expect(kinds(before, after)).toEqual(["changed:P2<P", "added:a1", "removed:r1", "removed:r2"]);
  });

  it("端末の無線のポート(PC の wlan0)は分け合うポートではない。AP の名前の変更も、端末の移動も分かる", () => {
    const catalog = builtinCatalog();
    const before = `constella: 1
devices:
  ap1: { model: generic-ap }
  ap2: { model: generic-ap }
  pc1: { model: generic-pc }
links:
  - { a: pc1:wlan0, b: ap1:wlan0 }
`;
    const diff = (after: string) =>
      diffTopologies(load(before, catalog), load(after, catalog), catalog);
    // ap1 → ap9(pc1 の wlan0 からのリンクで分かる)
    expect(diff(before.split("ap1").join("ap9")).devices).toMatchObject([
      { kind: "changed", id: "ap9", renamedFrom: "ap1" },
    ]);
    // pc1 が ap2 へ移った: pc1:wlan0 が同じなので、つなぎ替え
    expect(diff(before.replace("b: ap1:wlan0", "b: ap2:wlan0")).links).toMatchObject([
      {
        kind: "changed",
        matchedBy: "one-end",
        fields: [{ field: "end", before: "ap1:wlan0", after: "ap2:wlan0" }],
      },
    ]);
  });

  it("名前の変更の見分けは、手がかりの連なりが長くても 1 つずつ確かめ直さない(リンクの連なり 400 台)", () => {
    const chain = (prefix: string) => {
      const n = 400;
      const devices = Array.from(
        { length: n },
        (_, i) => `  ${prefix}${i}: { model: generic-server-2${i === 0 ? ", vmid: 100" : ""} }`,
      );
      const links = Array.from(
        { length: n - 1 },
        (_, i) => `  - { a: ${prefix}${i}:eth1, b: ${prefix}${i + 1}:eth0 }`,
      );
      return `constella: 1\ndevices:\n${devices.join("\n")}\nlinks:\n${links.join("\n")}\n`;
    };
    const diff = diffYaml(chain("d"), chain("e"));
    expect(diff.devices.filter((d) => d.renamedFrom !== undefined)).toHaveLength(400);
    expect(diff.links).toEqual([]);
  });

  it("AP でない機器の無線のポート(Wi-Fi ルーター・テザリング)は分け合うポート。書いたモデルが違えば別の機器", () => {
    const catalog = builtinCatalog();
    const diff = (b: string, a: string) =>
      diffTopologies(load(b, catalog), load(a, catalog), catalog);
    // role を router にした AP(Wi-Fi ルーター)の端末を入れ替えた: つなぎ替えでも名前の変更でもない
    const home = `constella: 1
devices:
  home: { model: generic-ap, role: router }
  pc1: { model: generic-pc }
links:
  - { a: pc1:wlan0, b: home:wlan0 }
`;
    const swapped = diff(
      home,
      home.split("pc1").join("tab1").replace("model: generic-pc", "label: Tab"),
    );
    expect(swapped.links.map((l) => l.kind)).toEqual(["added", "removed"]);
    const phone = diff(home, home.split("pc1").join("phone"));
    expect(phone.devices.map((d) => d.kind)).toEqual(["added", "removed"]);
    // PC どうし(テザリング)
    const hot = `constella: 1
devices:
  hot: { model: generic-pc }
  ph1: { model: generic-pc }
links:
  - { a: ph1:wlan0, b: hot:wlan0 }
`;
    expect(
      diff(
        hot,
        hot.split("ph1").join("ph2").replace("ph2: { model: generic-pc }", "ph2: {}"),
      ).links.map((l) => l.kind),
    ).toEqual(["added", "removed"]);
    // 読めないモデル(123)と、別の読めないモデル・モデルなしは、座標が同じでも別の機器
    const kinds = (b: string, a: string) => diffYaml(b, a).devices.map((d) => d.kind);
    const before =
      "constella: 1\ndevices:\n  srv1: { model: 123 }\nlayout:\n  srv1: { x: 10, y: 20 }\n";
    expect(
      kinds(
        before,
        "constella: 1\ndevices:\n  web1: { model: [x] }\nlayout:\n  web1: { x: 10, y: 20 }\n",
      ),
    ).toEqual(["added", "removed"]);
    expect(
      kinds(before, "constella: 1\ndevices:\n  web1: {}\nlayout:\n  web1: { x: 10, y: 20 }\n"),
    ).toEqual(["added", "removed"]);
    expect(
      kinds(
        before,
        "constella: 1\ndevices:\n  web1: { model: 123 }\nlayout:\n  web1: { x: 10, y: 20 }\n",
      ),
    ).toEqual(["changed"]);
  });

  it("外したあとで 1 対 1 に戻った組は、名前の変更にする", () => {
    // f1 → t1(vmid)が分かると、p → q(t1 へのリンク)が分かり、f2 も t1 の候補になって衝突する。
    // 衝突は f1 → t1 が手がかりなので、外すと消える。f1 → t1 は 1 対 1 に戻る
    const before = `constella: 1
devices:
  f1: { model: generic-server-2, vmid: 100 }
  f2: { model: generic-server-2 }
  p: { model: generic-l2switch-24 }
links:
  - { a: f1:eth0, b: p:Gi0/1 }
  - { a: f2:eth1, b: p:Gi0/2 }
`;
    const after = `constella: 1
devices:
  t1: { model: generic-server-2, vmid: 100 }
  q: { model: generic-l2switch-24 }
links:
  - { a: t1:eth0, b: q:Gi0/1 }
  - { a: t1:eth1, b: q:Gi0/2 }
`;
    const renamed = diffYaml(before, after).devices.filter((d) => d.renamedFrom !== undefined);
    expect(renamed.map((d) => `${d.renamedFrom}>${d.id}`)).toEqual(["f1>t1"]);
  });

  it("名前の変更と一緒に、リンクのほかの変更やつなぎ替えも見分ける", () => {
    const before = base.replace(
      "  srv1: { model: generic-server-2 }\n",
      "  srv1: { model: generic-server-2, vmid: 7 }\n",
    );
    // srv1 → web1。リンクのラベルを変え、rt1 ↔ sw1 の sw1 側を Gi0/3 へつなぎ替え
    const after = before
      .split("srv1")
      .join("web1")
      .replace("label: mgmt", "label: svc")
      .replace("a: rt1:Gi0/0, b: sw1:Gi0/1", "a: rt1:Gi0/0, b: sw1:Gi0/3");
    const diff = diffYaml(before, after);
    expect(diff.devices.map((d) => [d.kind, d.id, d.renamedFrom])).toEqual([
      ["changed", "web1", "srv1"],
    ]);
    expect(diff.links).toEqual([
      {
        kind: "changed",
        before: 0,
        after: 0,
        matchedBy: "one-end",
        fields: [{ field: "end", aspect: "logical", before: "sw1:Gi0/1", after: "sw1:Gi0/3" }],
      },
      {
        kind: "changed",
        before: 1,
        after: 1,
        matchedBy: "endpoints",
        fields: [{ field: "label", aspect: "annotation", before: "mgmt", after: "svc" }],
      },
    ]);
  });

  it("読めない値も、同じ項目として比べる。知らない項目は「そのほか」", () => {
    const before = base.replace(
      "Gi0/2: { mode: access, vlan: 10 }",
      "Gi0/2: { mode: access, vlan: ten, cable: cat6 }",
    );
    const after = base.replace(
      "Gi0/2: { mode: access, vlan: 10 }",
      "Gi0/2: { mode: access, vlan: 10, cable: cat6a }",
    );
    const iface = diffYaml(before, after).devices[0]?.interfaces[0];
    expect(iface).toEqual({
      kind: "changed",
      name: "Gi0/2",
      fields: [
        { field: "vlan", aspect: "logical", before: "ten", after: 10 },
        { field: "cable", aspect: "other", before: "cat6", after: "cat6a" },
      ],
    });
  });

  it("位置だけの変更は、一覧に出すものの差分にせず、位置の差分に入れる。知らない項目はほかの節", () => {
    const moved = base.replace("rt1: { x: 0, y: 0 }", "rt1: { x: 40, y: 0 }");
    expect(diffYaml(base, moved)).toEqual({
      ...empty,
      layout: {
        ...empty.layout,
        moved: [{ id: "rt1", kind: "device", before: { x: 0, y: 0 }, after: { x: 40, y: 0 } }],
      },
    });
    const more = `${base}  _routing: orthogonal
groups:
  - { id: lab, kind: site, members: [rt1, sw1] }
notes:
  - { text: memo, x: 10, y: 10 }
meta: { title: Lab }
`;
    expect(diffYaml(base, more).layout.routing).toEqual({
      before: "straight",
      after: "orthogonal",
    });
    expect(diffYaml(base, `${base}extra-top: 1\n`).otherSections).toEqual(["extra"]);
    // 表示の範囲(_viewport)は比べない
    const viewport = base.replace("layout:\n", "layout:\n  _viewport: { x: 1, y: 2, zoom: 1.5 }\n");
    expect(diffYaml(base, viewport)).toEqual(empty);
  });

  it("前の版を YAML として読めなければ ok: false と問題を返す。空の図と比べると、すべて増えた", () => {
    const after = load(base);
    const broken = diffFromText("constella: 1\ndevices: [\n", after, { catalog: testCatalog });
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.issues[0]?.code).toBe("yaml-syntax");
    const noVersion = diffFromText("devices: {}\n", after, { catalog: testCatalog });
    expect(noVersion.ok).toBe(false);

    const fromEmpty = diffTopologies(createEmptyTopology(), after);
    expect(diffCounts(fromEmpty)).toEqual({ added: 5, removed: 0, changed: 0 });
    const ok = diffFromText(base, after, { catalog: testCatalog });
    expect(ok.ok && ok.diff).toEqual(empty);
  });

  it("グループ: ID で対応させ、種類・ラベル・メンバー(順は問わない)・クラスタのネットワーク(名前ごと)を比べる", () => {
    const before = `${base}groups:
  - { id: dc, kind: site, label: DC, members: [rt1, sw1] }
  - id: lab
    kind: cluster
    members: [rt1]
    networks: { corosync: 10.10.0.0/24, migration: 192.168.10.0/24 }
  - { id: old, kind: rack, members: [srv1] }
`;
    const after = `${base}groups:
  - id: lab
    kind: cluster
    members: [rt1]
    networks: { migration: 192.168.10.0/24, corosync: 10.20.0.0/24, ceph: 10.30.0.0/24 }
  - { id: dc, kind: rack, label: DC1, members: [sw1, srv1] }
  - { id: new, members: [srv1] }
`;
    expect(diffYaml(before, after).groups).toEqual([
      {
        kind: "changed",
        before: 1,
        after: 0,
        id: "lab",
        fields: [
          {
            field: "networks.corosync",
            aspect: "logical",
            before: "10.10.0.0/24",
            after: "10.20.0.0/24",
          },
          { field: "networks.ceph", aspect: "logical", after: "10.30.0.0/24" },
        ],
      },
      {
        kind: "changed",
        before: 0,
        after: 1,
        id: "dc",
        fields: [
          { field: "kind", aspect: "logical", before: "site", after: "rack" },
          { field: "label", aspect: "annotation", before: "DC", after: "DC1" },
          { field: "members", aspect: "logical", before: ["rt1", "sw1"], after: ["sw1", "srv1"] },
        ],
      },
      { kind: "added", after: 2, id: "new", fields: [] },
      { kind: "removed", before: 2, id: "old", fields: [] },
    ]);
    // 並べ替え・メンバーの順だけなら差分にしない
    const reordered = `${base}groups:
  - { id: old, kind: rack, members: [srv1] }
  - id: lab
    kind: cluster
    members: [rt1]
    networks: { migration: 192.168.10.0/24, corosync: 10.10.0.0/24 }
  - { id: dc, kind: site, label: DC, members: [sw1, rt1] }
`;
    expect(diffYaml(before, reordered)).toEqual(empty);
  });

  it("グループの ID の変更は、種類が同じで、メンバーかラベルが同じ組を 1 対 1 のときだけ見分ける", () => {
    const groups = (text: string) => `${base}groups:\n${text}`;
    const kinds = (b: string, a: string) =>
      diffYaml(groups(b), groups(a)).groups.map((g) => `${g.kind}:${g.id}`);
    // メンバーが同じ
    const renamed = diffYaml(
      groups("  - { id: r1, kind: rack, members: [rt1, sw1] }\n"),
      groups("  - { id: rack-a, kind: rack, label: A, members: [sw1, rt1] }\n"),
    ).groups;
    expect(renamed).toEqual([
      {
        kind: "changed",
        before: 0,
        after: 0,
        id: "rack-a",
        fields: [
          { field: "id", aspect: "logical", before: "r1", after: "rack-a" },
          { field: "label", aspect: "annotation", after: "A" },
        ],
      },
    ]);
    // ラベルが同じ(メンバーは変わった)
    expect(
      kinds(
        "  - { id: r1, kind: rack, label: R, members: [rt1] }\n",
        "  - { id: r2, kind: rack, label: R, members: [sw1] }\n",
      ),
    ).toEqual(["changed:r2"]);
    // 種類が違う・手がかりが無い・1 対 1 に決まらない
    expect(
      kinds(
        "  - { id: r1, kind: rack, members: [rt1] }\n",
        "  - { id: s1, kind: site, members: [rt1] }\n",
      ),
    ).toEqual(["added:s1", "removed:r1"]);
    expect(
      kinds(
        "  - { id: r1, kind: rack, members: [rt1] }\n",
        "  - { id: r2, kind: rack, members: [sw1] }\n",
      ),
    ).toEqual(["added:r2", "removed:r1"]);
    expect(
      kinds(
        "  - { id: r1, kind: rack, members: [rt1] }\n  - { id: r2, kind: rack, members: [rt1] }\n",
        "  - { id: r3, kind: rack, members: [rt1] }\n",
      ),
    ).toEqual(["added:r3", "removed:r1", "removed:r2"]);
    // 同じ ID が何度もあれば、出てくる順に対応させる
    expect(
      kinds(
        "  - { id: x, members: [rt1] }\n  - { id: x, members: [sw1] }\n",
        "  - { id: x, members: [rt1] }\n  - { id: x, members: [srv1] }\n",
      ),
    ).toEqual(["changed:x"]);
  });

  it("図の情報(meta)のタイトル・説明の変更。件数には、グループと図の情報も入る", () => {
    const before = `${base}meta: { title: Lab, description: old }\n`;
    const after = `${base}meta: { title: Lab2 }\ngroups:\n  - { id: g1, members: [rt1] }\n`;
    const diff = diffYaml(before, after);
    expect(diff.meta).toEqual([
      { field: "title", aspect: "annotation", before: "Lab", after: "Lab2" },
      { field: "description", aspect: "annotation", before: "old" },
    ]);
    expect(diffCounts(diff)).toEqual({ added: 1, removed: 0, changed: 1 });
  });

  it("SDN: ゾーン・VNet を ID で対応させ、項目を比べる(nodes・subnets の順は問わない)。sdn の知らない項目はほかの節", () => {
    const before = `constella: 1
devices:
  pve1: { model: generic-hypervisor-4, interfaces: { vmbr0: { type: bridge } } }
  pve2: { model: generic-hypervisor-4 }
sdn:
  zones:
    z1: { type: vlan, bridge: vmbr0, nodes: [pve1, pve2] }
    z2: { type: simple }
  vnets:
    vnet10: { zone: z1, tag: 10, subnets: [10.0.10.0/24, 10.1.10.0/24] }
    vnet20: { zone: z1, tag: 20 }
    old: { zone: z2 }
`;
    const after = `constella: 1
devices:
  pve1: { model: generic-hypervisor-4, interfaces: { vmbr0: { type: bridge } } }
  pve2: { model: generic-hypervisor-4 }
sdn:
  zones:
    z1: { type: qinq, bridge: vmbr0, tag: 100, nodes: [pve2, pve1] }
    z3: { type: simple }
  vnets:
    vnet10: { zone: z1, tag: 10, subnets: [10.1.10.0/24, 10.0.10.0/24] }
    vnet20: { zone: z3, tag: 20 }
    new: { zone: z3 }
  extra-key: 1
`;
    const diff = diffYaml(before, after);
    expect(diff.sdn).toEqual([
      {
        kind: "changed",
        what: "zone",
        id: "z1",
        fields: [
          { field: "type", aspect: "logical", before: "vlan", after: "qinq" },
          { field: "tag", aspect: "logical", after: 100 },
        ],
      },
      { kind: "added", what: "zone", id: "z3", fields: [] },
      { kind: "removed", what: "zone", id: "z2", fields: [] },
      {
        kind: "changed",
        what: "vnet",
        id: "vnet20",
        fields: [{ field: "zone", aspect: "logical", before: "z1", after: "z3" }],
      },
      { kind: "added", what: "vnet", id: "new", fields: [] },
      { kind: "removed", what: "vnet", id: "old", fields: [] },
    ]);
    expect(diff.otherSections).toEqual(["sdn"]);
    expect(diffCounts(diff)).toEqual({ added: 2, removed: 2, changed: 2 });
    // ゾーンの nodes の機器 ID は、名前の変更に合わせる(pve2 → pve9 はラベルで見分ける)
    const labeled = before.replace(
      "pve2: { model: generic-hypervisor-4 }",
      "pve2: { model: generic-hypervisor-4, label: P2 }",
    );
    const renamed = labeled.split("pve2").join("pve9");
    expect(diffYaml(labeled, renamed).sdn).toEqual([]);
  });

  it("テキスト: 同じ文字・同じ位置 → 同じ文字(動かした)→ 同じ位置(書き換えた)の順に対応させる", () => {
    const before = `${base}notes:
  - { text: keep, x: 0, y: 0 }
  - { text: moved, x: 10, y: 10 }
  - { text: edited, x: 50, y: 50, size: small }
  - { text: gone, x: 90, y: 90 }
  - { text: dup, x: 0, y: 100 }
  - { text: dup, x: 0, y: 120 }
`;
    const after = `${base}notes:
  - { text: dup, x: 0, y: 120 }
  - { text: moved, x: 40, y: 10 }
  - { text: keep, x: 0, y: 0 }
  - { text: edited 2, x: 50, y: 50, size: large }
  - { text: brand new, x: 300, y: 300 }
  - { text: dup, x: 0, y: 100 }
`;
    expect(diffYaml(before, after).notes).toEqual([
      {
        kind: "changed",
        before: 1,
        after: 1,
        fields: [
          {
            field: "position",
            aspect: "style",
            before: { x: 10, y: 10 },
            after: { x: 40, y: 10 },
          },
        ],
      },
      {
        kind: "changed",
        before: 2,
        after: 3,
        fields: [
          { field: "text", aspect: "annotation", before: "edited", after: "edited 2" },
          { field: "size", aspect: "style", before: "small", after: "large" },
        ],
      },
      { kind: "added", after: 4, fields: [] },
      { kind: "removed", before: 3, fields: [] },
    ]);
    // 並べ替えただけなら差分にしない。文字も位置も変えたら、消えた＋増えた
    const shuffled = `${base}notes:\n  - { text: b, x: 1, y: 1 }\n  - { text: a, x: 0, y: 0 }\n`;
    expect(
      diffYaml(
        `${base}notes:\n  - { text: a, x: 0, y: 0 }\n  - { text: b, x: 1, y: 1 }\n`,
        shuffled,
      ),
    ).toEqual(empty);
    expect(
      diffYaml(
        `${base}notes:\n  - { text: a, x: 0, y: 0 }\n`,
        `${base}notes:\n  - { text: z, x: 5, y: 5 }\n`,
      ).notes.map((n) => n.kind),
    ).toEqual(["added", "removed"]);
  });

  it("位置: 両方の版にある機器・箱の座標を比べる。増えた・消えた機器の座標・ラベル・曲げた点は数えない", () => {
    const before = `constella: 1
devices:
  rt1: { model: generic-router-4 }
  sw1: { model: generic-l2switch-24 }
  auto: { model: generic-server-2 }
  gone: { model: generic-server-2 }
  pve1: { model: generic-hypervisor-4, interfaces: { vmbr0: { type: bridge } } }
links:
  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }
  - { a: sw1:Gi0/2, b: gone:eth0 }
layout:
  rt1: { x: 0, y: 0 }
  sw1: { x: 0, y: 200 }
  gone: { x: 400, y: 0 }
  pve1:vmbr0: { x: 10, y: 10 }
  _labels:
    rt1:Gi0/0: { along: 30, side: 4 }
    gone:eth0: { along: 20, side: 2 }
  _bends:
    rt1 sw1: [{ x: 5, y: 100 }]
`;
    const after = `constella: 1
devices:
  rt1: { model: generic-router-4 }
  sw1: { model: generic-l2switch-24 }
  auto: { model: generic-server-2 }
  new: { model: generic-server-2 }
  pve1: { model: generic-hypervisor-4, interfaces: { VMBR0: { type: bridge } } }
links:
  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }
layout:
  rt1: { x: 40, y: 0 }
  auto: { x: 100, y: 300 }
  new: { x: 500, y: 0 }
  pve1:VMBR0: { x: 10, y: 50 }
  _routing: orthogonal
  _labels:
    rt1:Gi0/0: { along: 40, side: 4 }
  _bends:
    rt1 sw1: [{ x: 5, y: 120 }]
  _jumps:
    rt1 sw1: {}
`;
    const { layout } = diffYaml(before, after);
    expect(layout).toEqual({
      moved: [
        { id: "rt1", kind: "device", before: { x: 0, y: 0 }, after: { x: 40, y: 0 } },
        // 座標を消した(自動で並べる)
        { id: "sw1", kind: "device", before: { x: 0, y: 200 } },
        // 自動で並べていた機器に、座標を書いた
        { id: "auto", kind: "device", after: { x: 100, y: 300 } },
        // ブリッジ名の書き方が違っても、同じ箱
        { id: "pve1:VMBR0", kind: "bridge", before: { x: 10, y: 10 }, after: { x: 10, y: 50 } },
      ],
      labels: 1,
      bends: 1,
      jumps: 1,
      routing: { before: "straight", after: "orthogonal" },
    });
    expect(layoutChangeCount(layout)).toBe(4 + 3 + 1);
    // 名前を変えて動かした機器は、今の ID
    const renamedBefore =
      "constella: 1\ndevices:\n  a: { model: generic-server-2, vmid: 101 }\nlayout:\n  a: { x: 0, y: 0 }\n";
    const renamedAfter =
      "constella: 1\ndevices:\n  b: { model: generic-server-2, vmid: 101 }\nlayout:\n  b: { x: 9, y: 0 }\n";
    expect(diffYaml(renamedBefore, renamedAfter).layout.moved.map((m) => m.id)).toEqual(["b"]);
  });

  it("結果は JSON にして戻しても同じ", () => {
    const after = base.replace("vlan: 10 }", "vlan: 20, extra: { a: [1, 2] } }");
    const diff = diffYaml(base, after);
    expect(JSON.parse(JSON.stringify(diff))).toEqual(diff);
  });

  describe("レビューで見つかった場合", () => {
    it("同じ両端のリンクが何本かあれば、同じリンクID どうしを先に対応させる", () => {
      const head = `constella: 1\ndevices:\n  ap1: { model: generic-ap }\n  ap2: { model: generic-ap }\nlinks:\n`;
      const c1 = "  - { id: C001, a: ap1:wlan0, b: ap2:wlan0, label: first }\n";
      const c2 = "  - { id: C002, a: ap1:wlan0, b: ap2:wlan0, label: second }\n";
      // C001 を消した
      expect(diffYaml(head + c1 + c2, head + c2).links).toEqual([
        { kind: "removed", before: 0, fields: [] },
      ]);
      // 順を入れ替えただけ
      expect(diffYaml(head + c1 + c2, head + c2 + c1).links).toEqual([]);
      // ID の無いリンクはそのまま、C001 はつなぎ替え
      const before = `${head}  - { id: C001, a: ap1:wlan0, b: ap2:wlan0 }\n  - { a: ap1:wlan0, b: ap2:wlan0 }\n`;
      const after = `${head}  - { a: ap1:wlan0, b: ap2:wlan0 }\n  - { id: C001, a: ap1:eth0, b: ap2:eth0 }\n`;
      expect(diffYaml(before, after).links).toEqual([
        {
          kind: "changed",
          before: 0,
          after: 1,
          matchedBy: "link-id",
          fields: [
            {
              field: "ends",
              aspect: "logical",
              before: ["ap1:wlan0", "ap2:wlan0"],
              after: ["ap1:eth0", "ap2:eth0"],
            },
          ],
        },
      ]);
    });

    it("Object の組み込みと同じ名前の知らない項目も、無い側は書いていない値として比べる", () => {
      const before = "constella: 1\ndevices:\n  rt1: { model: generic-router-4 }\n";
      const after = "constella: 1\ndevices:\n  rt1: { model: generic-router-4, constructor: x }\n";
      expect(diffYaml(before, after).devices).toEqual([
        {
          kind: "changed",
          id: "rt1",
          fields: [{ field: "constructor", aspect: "other", after: "x" }],
          interfaces: [],
        },
      ]);
      expect(diffYaml(after, before).devices[0]?.fields).toEqual([
        { field: "constructor", aspect: "other", before: "x" },
      ]);
    });

    it("ip・members は順だけを問わず、重複の増減は変わったにする", () => {
      const ip = "ip: [10.0.0.1/30, 192.0.2.1/24]";
      const d = diffYaml(
        base.replace(ip, "ip: [10.0.0.1/30, 10.0.0.1/30]"),
        base.replace(ip, "ip: [10.0.0.1/30]"),
      );
      expect(d.devices[0]?.interfaces[0]?.fields).toEqual([
        {
          field: "ip",
          aspect: "logical",
          before: ["10.0.0.1/30", "10.0.0.1/30"],
          after: ["10.0.0.1/30"],
        },
      ]);
      const po = (m: string) =>
        base.replace("Te0/25: { transceiver: SFP-10G-SR }", `Po1: { type: bond, members: [${m}] }`);
      expect(
        diffYaml(po("Gi0/1, Gi0/1"), po("Gi0/1")).devices[0]?.interfaces[0]?.fields.map(
          (f) => f.field,
        ),
      ).toEqual(["members"]);
      expect(diffYaml(po("Gi0/1, Gi0/2"), po("Gi0/2, Gi0/1"))).toEqual(empty);
    });

    it("値の種類(無限大と文字)や、書いていない端と ~ の端の違いも変わったにする", () => {
      const v = (x: string) => base.replace("vlan: 10 }", `vlan: ${x} }`);
      expect(diffYaml(v(".inf"), v("Infinity")).devices).toHaveLength(1);
      const l = (x: string) =>
        base.replace(
          "- { a: sw1:Gi0/2, b: srv1:eth0, label: mgmt }",
          `- { ${x}b: srv1:eth0, label: mgmt }`,
        );
      expect(diffYaml(l(""), l("a: ~, "))).not.toEqual(empty);
    });

    it("!!set の値も比べ、中身を並べ替えた配列で返す(要素の順は問わない)", () => {
      const before = base.replace(
        "srv1: { model: generic-server-2 }",
        "srv1: { model: generic-server-2, tags: !!set { a, b } }",
      );
      expect(diffYaml(before, before.replace("!!set { a, b }", "!!set { b, a }"))).toEqual(empty);
      expect(diffYaml(before, before.replace("!!set { a, b }", "!!set { x }")).devices).toEqual([
        {
          kind: "changed",
          id: "srv1",
          fields: [{ field: "tags", aspect: "other", before: ["a", "b"], after: ["x"] }],
          interfaces: [],
        },
      ]);
    });

    it("SDN のゾーンの bridge は IF 名の書き方を問わない", () => {
      const before = `constella: 1
devices:
  pve1: { model: generic-hypervisor-4, interfaces: { vmbr0: { type: bridge }, vmbr1: { type: bridge } } }
sdn:
  zones:
    z1: { type: vlan, bridge: vmbr0 }
`;
      expect(diffYaml(before, before.replace("bridge: vmbr0 }", "bridge: VMBR0 }"))).toEqual(empty);
      expect(diffYaml(before, before.replace("bridge: vmbr0 }", "bridge: vmbr1 }")).sdn).toEqual([
        {
          kind: "changed",
          what: "zone",
          id: "z1",
          fields: [{ field: "bridge", aspect: "logical", before: "vmbr0", after: "vmbr1" }],
        },
      ]);
    });

    it("同じホストの 2 つのブリッジの間の曲げた点は、ブリッジ名の書き方で向きが変わっても同じ", () => {
      const before = `constella: 1
devices:
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
      vmbr1: { type: bridge }
links:
  - { a: pve1:vmbr0, b: pve1:vmbr1 }
layout:
  _bends:
    pve1:vmbr0 pve1:vmbr1: [{ x: 1, y: 1 }, { x: 2, y: 2 }]
`;
      const respelled = before.replace(
        "      vmbr1: { type: bridge }",
        "      Vmbr1: { type: bridge }",
      );
      expect(diffYaml(before, respelled)).toEqual(empty);
      // 点の向きを逆にしたのは、本当の変更
      const reversed = respelled.replace(
        "[{ x: 1, y: 1 }, { x: 2, y: 2 }]",
        "[{ x: 2, y: 2 }, { x: 1, y: 1 }]",
      );
      expect(diffYaml(before, reversed).layout.bends).toBe(1);
    });
  });
});
