import { describe, expect, it } from "vitest";
import { parseTopology, type ParseResult } from "./parse";
import { specExample, testCatalog } from "./testFixtures";
import type { Issue, Topology } from "./types";

function parseOk(text: string): { topology: Topology; issues: Issue[] } {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(`パースエラー: ${JSON.stringify(result.issues)}`);
  return result;
}

function codes(issues: Issue[]): string[] {
  return issues.map((i) => i.code);
}

function failCodes(result: ParseResult): string[] {
  expect(result.ok).toBe(false);
  return codes(result.issues);
}

describe("parseTopology: SPEC 4.2 の例", () => {
  const { topology, issues } = parseOk(specExample);

  it("問題なく読める", () => {
    expect(issues).toEqual([]);
  });

  it("meta", () => {
    expect(topology.meta.title).toBe("自宅ラボ DC 区画");
    expect(topology.meta.description).toBe("学習用ルーティング網");
  });

  it("devices は書かれた順に読む", () => {
    expect([...topology.devices.keys()]).toEqual(["rt1", "core-sw1", "srv1", "isp"]);
    const rt1 = topology.devices.get("rt1");
    expect(rt1?.model).toBe("generic-router-4");
    expect(rt1?.label).toBe("Edge Router");
    expect(topology.devices.get("isp")?.role).toBe("cloud");
    expect(topology.devices.get("isp")?.model).toBeUndefined();
    expect(topology.devices.get("core-sw1")?.interfaces.get("Gi0/1")?.description).toBe("to rt1");
  });

  it("links", () => {
    expect(topology.links.map((l) => [l.a, l.b, l.label])).toEqual([
      [{ device: "rt1", iface: "Gi0/0" }, { device: "isp", iface: "wan" }, undefined],
      [{ device: "rt1", iface: "Gi0/1" }, { device: "core-sw1", iface: "Gi0/1" }, undefined],
      [{ device: "core-sw1", iface: "Fa0/1" }, { device: "srv1", iface: "eth0" }, "mgmt"],
    ]);
    const ids = new Set(topology.links.map((l) => l.id));
    expect(ids.size).toBe(3);
  });

  it("layout", () => {
    expect([...topology.layout]).toEqual([
      ["rt1", { x: 300, y: 80 }],
      ["core-sw1", { x: 300, y: 240 }],
    ]);
  });
});

describe("parseTopology: パースエラー", () => {
  it("YAML の構文エラーは位置付きで返す", () => {
    const result = parseTopology("constella: 1\ndevices: [\n");
    expect(failCodes(result)).toContain("yaml-syntax");
    if (!result.ok) expect(result.issues[0].range).toBeDefined();
  });

  it("constella が無い", () => {
    expect(failCodes(parseTopology("devices: {}\n"))).toEqual(["missing-version"]);
  });

  it("constella のバージョンが違う", () => {
    expect(failCodes(parseTopology("constella: 2\n"))).toEqual(["unsupported-version"]);
    expect(failCodes(parseTopology('constella: "1"\n'))).toEqual(["unsupported-version"]);
  });

  it("最上位がマップでない", () => {
    expect(failCodes(parseTopology("- a\n- b\n"))).toEqual(["invalid-root"]);
  });

  it("空のファイル", () => {
    expect(failCodes(parseTopology(""))).toEqual(["invalid-root"]);
  });
});

describe("parseTopology: 最小構成と既定値", () => {
  it("constella だけでも読める", () => {
    const { topology, issues } = parseOk("constella: 1\n");
    expect(issues).toEqual([]);
    expect(topology.devices.size).toBe(0);
    expect(topology.links).toEqual([]);
  });

  it("中身が空のデバイスを許す", () => {
    const { topology, issues } = parseOk("constella: 1\ndevices:\n  pc1:\n");
    expect(issues).toEqual([]);
    expect(topology.devices.get("pc1")).toEqual({
      id: "pc1",
      uid: expect.any(String),
      interfaces: new Map(),
      extra: {},
    });
  });

  it("_viewport", () => {
    const { topology } = parseOk("constella: 1\nlayout:\n  _viewport: { x: 1, y: 2, zoom: 1.5 }\n");
    expect(topology.viewport).toEqual({ x: 1, y: 2, zoom: 1.5 });
    expect(topology.layout.size).toBe(0);
  });

  it("groups", () => {
    const { topology, issues } = parseOk(
      "constella: 1\ngroups:\n  - id: rack1\n    kind: rack\n    label: Rack 1\n    members: [rt1, sw1]\n",
    );
    expect(issues).toEqual([]);
    expect(topology.groups).toEqual([
      {
        id: "rack1",
        uid: expect.any(String),
        kind: "rack",
        label: "Rack 1",
        members: ["rt1", "sw1"],
        extra: {},
      },
    ]);
  });

  it("クラスタの networks を、書いた順に読む(SPEC 4.6)", () => {
    const { topology, issues } = parseOk(`constella: 1
groups:
  - id: lab
    kind: cluster
    members: [ pve1 ]
    networks:
      migration: 10.30.0.0/24
      corosync: 10.10.0.0/24
      10: "fd00:10::/64"
`);
    expect(issues).toEqual([]);
    expect(topology.groups[0].kind).toBe("cluster");
    expect([...(topology.groups[0].networks ?? [])]).toEqual([
      ["migration", "10.30.0.0/24"],
      ["corosync", "10.10.0.0/24"],
      ["10", "fd00:10::/64"],
    ]);
  });

  it("文字列でないサブネットや、マップでない networks はエラーにして値を残す", () => {
    const { topology, issues } = parseOk(`constella: 1
groups:
  - { id: a, kind: cluster, networks: { corosync: 10 } }
  - { id: b, kind: cluster, networks: [ 10.10.0.0/24 ] }
  - { id: c, kind: cluster, networks: { corosync: 10.10.0.0/24, corosync: 10.11.0.0/24 } }
`);
    expect(codes(issues)).toEqual(["invalid-value", "invalid-value", "duplicate-key"]);
    expect(issues[0].message).toBe(
      "groups[0].networks の値が不正です(ネットワークの名前: サブネット のマップ)",
    );
    expect(topology.groups[0].networks).toBeUndefined();
    expect(topology.groups[0].extra).toEqual({ networks: { corosync: 10 } });
    expect(topology.groups[1].extra).toEqual({ networks: ["10.10.0.0/24"] });
    // 重なった名前は最初のものを使う
    expect(issues[2].message).toBe("groups[2].networks.corosync が重複しています");
    expect([...(topology.groups[2].networks ?? [])]).toEqual([["corosync", "10.10.0.0/24"]]);
  });

  it("interfaces の各項目", () => {
    const { topology, issues } = parseOk(`constella: 1
devices:
  sw1:
    interfaces:
      Gi0/1: { mode: access, vlan: 10 }
      Gi0/2: { mode: trunk, vlans: "10,20,100-110" }
      Gi0/3: { mode: routed, ip: ["192.0.2.1/30", "2001:db8::1/64"] }
`);
    expect(issues).toEqual([]);
    const ifs = topology.devices.get("sw1")?.interfaces;
    expect(ifs?.get("Gi0/1")).toEqual({ mode: "access", vlan: 10, extra: {} });
    expect(ifs?.get("Gi0/2")).toEqual({ mode: "trunk", vlans: "10,20,100-110", extra: {} });
    expect(ifs?.get("Gi0/3")?.ip).toEqual(["192.0.2.1/30", "2001:db8::1/64"]);
  });

  it("数字だけのラベルも文字列として読む", () => {
    const { topology, issues } = parseOk("constella: 1\ndevices:\n  sw1:\n    label: 2960\n");
    expect(issues).toEqual([]);
    expect(topology.devices.get("sw1")?.label).toBe("2960");
  });
});

describe("parseTopology: エンドポイントと IF 名", () => {
  it("最初の : で分割する", () => {
    const { topology } = parseOk("constella: 1\nlinks:\n  - a: r1:Eth1/1:1\n    b: r2:x\n");
    expect(topology.links[0].a).toEqual({ device: "r1", iface: "Eth1/1:1" });
  });

  it("長い IF 名は短い形にする", () => {
    const { topology } = parseOk(`constella: 1
devices:
  rt1: { model: generic-router-4 }
  rt2: { model: generic-router-4 }
links:
  - a: rt1:GigabitEthernet0/0
    b: rt2:gigabitethernet 0/0
`);
    expect(topology.links[0].a?.iface).toBe("Gi0/0");
    expect(topology.links[0].b?.iface).toBe("Gi0/0");
  });

  it("モデルのあるデバイスはモデル側の表記にそろえる", () => {
    const { topology } = parseOk(`constella: 1
devices:
  srv1:
    model: generic-server-2
    interfaces:
      ETH1: { description: x }
links:
  - a: srv1:ETH0
    b: x:y
`);
    expect([...(topology.devices.get("srv1")?.interfaces.keys() ?? [])]).toEqual(["eth1"]);
    expect(topology.links[0].a?.iface).toBe("eth0");
  });

  it("フレキシブルデバイスは最初に書かれた表記にそろえる", () => {
    const { topology } = parseOk(`constella: 1
devices:
  isp: { role: cloud }
links:
  - a: isp:WAN
    b: x:a
  - a: isp:wan
    b: x:b
`);
    expect(topology.links.map((l) => l.a?.iface)).toEqual(["WAN", "WAN"]);
  });

  it("不正なエンドポイント", () => {
    const { topology, issues } = parseOk("constella: 1\nlinks:\n  - a: rt1\n    b: ':x'\n");
    expect(codes(issues)).toEqual(["invalid-endpoint", "invalid-endpoint"]);
    expect(topology.links[0].a).toBeUndefined();
    expect(topology.links[0].extra).toEqual({ a: "rt1", b: ":x" });
  });

  it("a / b が無いリンク", () => {
    const { issues } = parseOk("constella: 1\nlinks:\n  - a: r1:x\n");
    expect(codes(issues)).toEqual(["missing-field"]);
  });
});

describe("parseTopology: 意味のエラー・警告", () => {
  it("デバイスIDの重複は 2 つ目を無視してエラー(Q5)", () => {
    const { topology, issues } = parseOk(
      "constella: 1\ndevices:\n  rt1:\n    label: first\n  rt1:\n    label: second\n",
    );
    expect(codes(issues)).toEqual(["duplicate-device-id"]);
    expect(topology.devices.get("rt1")?.label).toBe("first");
    expect(issues[0].range).toBeDefined();
  });

  it("デバイスIDの規則違反", () => {
    const { topology, issues } = parseOk('constella: 1\ndevices:\n  "-bad": {}\n  "a b": {}\n');
    expect(codes(issues)).toEqual(["invalid-device-id", "invalid-device-id"]);
    expect(topology.devices.size).toBe(2);
  });

  it("数字で始まるデバイスIDは書かれたとおりに扱う", () => {
    const { topology, issues } = parseOk("constella: 1\ndevices:\n  01: {}\n  2: {}\n");
    expect(issues).toEqual([]);
    expect([...topology.devices.keys()]).toEqual(["01", "2"]);
  });

  it("同じ IF の重複はエラー(Q6)", () => {
    const { topology, issues } = parseOk(`constella: 1
devices:
  sw1:
    interfaces:
      Gi0/1: { description: a }
      GigabitEthernet0/1: { description: b }
`);
    expect(codes(issues)).toEqual(["duplicate-interface"]);
    expect(topology.devices.get("sw1")?.interfaces.get("Gi0/1")?.description).toBe("a");
  });

  it("未知のキーは警告にして値を残す(Q4)", () => {
    const { topology, issues } = parseOk(`constella: 1
owner: me
devices:
  rt1:
    vendor: acme
links:
  - a: r:a
    b: s:b
    cable: cat6
`);
    expect(codes(issues)).toEqual(["unknown-key", "unknown-key", "unknown-key"]);
    expect(issues.every((i) => i.severity === "warning")).toBe(true);
    expect(topology.extra).toEqual({ owner: "me" });
    expect(topology.devices.get("rt1")?.extra).toEqual({ vendor: "acme" });
    expect(topology.links[0].extra).toEqual({ cable: "cat6" });
  });

  it("不正な値はエラーにして値を残す", () => {
    const { topology, issues } = parseOk(`constella: 1
devices:
  rt1:
    role: toaster
    interfaces:
      Gi0/1: { vlan: 5000, mode: hybrid }
links:
  - a: r:a
    b: s:b
    media: laser
`);
    expect(codes(issues)).toEqual([
      "invalid-value",
      "invalid-value",
      "invalid-value",
      "invalid-value",
    ]);
    expect(topology.devices.get("rt1")?.role).toBeUndefined();
    expect(topology.devices.get("rt1")?.extra).toEqual({ role: "toaster" });
    expect(topology.devices.get("rt1")?.interfaces.get("Gi0/1")?.extra).toEqual({
      vlan: 5000,
      mode: "hybrid",
    });
    expect(topology.links[0].extra).toEqual({ media: "laser" });
  });

  it("セクションの型が違う", () => {
    const { issues } = parseOk("constella: 1\ndevices: [a]\nlinks: {}\nlayout:\n  rt1: here\n");
    expect(codes(issues)).toEqual(["invalid-type", "invalid-type", "invalid-value"]);
  });

  it("重複したキー", () => {
    const { topology, issues } = parseOk(
      "constella: 1\ndevices:\n  rt1:\n    label: a\n    label: b\n",
    );
    expect(codes(issues)).toEqual(["duplicate-key"]);
    expect(topology.devices.get("rt1")?.label).toBe("a");
  });

  it("問題には YAML 上の位置が付く", () => {
    const text = "constella: 1\ndevices:\n  rt1:\n    role: toaster\n";
    const { issues } = parseOk(text);
    const range = issues[0].range;
    expect(range && text.slice(range.start, range.end)).toBe("toaster");
  });
});

describe("parseTopology: ゲスト(SPEC 4.6)", () => {
  it("host・guest・vmid を読む", () => {
    const { topology, issues } = parseOk(`constella: 1
devices:
  pve1: { model: generic-hypervisor-4 }
  web01: { model: generic-vm, host: pve1, guest: container, vmid: 100 }
`);
    expect(issues).toEqual([]);
    const web01 = topology.devices.get("web01");
    expect([web01?.host, web01?.guest, web01?.vmid]).toEqual(["pve1", "container", 100]);
  });

  it("不正な値はエラーにして値を残す", () => {
    const { topology, issues } = parseOk(`constella: 1
devices:
  a: { host: 1, guest: lxc, vmid: 99 }
  b: { vmid: 1000000000 }
  c: { vmid: abc, host: "" }
`);
    expect(codes(issues)).toEqual(Array(6).fill("invalid-value"));
    expect(topology.devices.get("a")?.extra).toEqual({ host: 1, guest: "lxc", vmid: 99 });
    expect(topology.devices.get("b")?.vmid).toBeUndefined();
    expect(topology.devices.get("c")?.extra).toEqual({ vmid: "abc", host: "" });
  });

  it("未知のキーの警告に、使えるキーとして載せる", () => {
    const { issues } = parseOk("constella: 1\ndevices:\n  a: { vendor: acme }\n");
    expect(issues[0].message).toContain("host, guest, vmid");
  });
});

describe("parseTopology: 論理的な IF(SPEC 4.3・4.6)", () => {
  it("type・members・bond-mode・vlan-aware・vlan-raw-device を読み、IF 名の表記をそろえる", () => {
    const { topology, issues } = parseOk(`constella: 1
devices:
  pve1:
    model: generic-hypervisor-4
    interfaces:
      bond0: { type: bond, members: [ ENO1, eno2 ], bond-mode: 802.3ad }
      vmbr0: { type: bridge, members: [ bond0 ], vlan-aware: true }
      vlan10: { type: vlan, vlan-raw-device: vmbr0, vlan: 10 }
layout:
  pve1:VMBR0: { x: 1, y: 2 }
`);
    expect(issues).toEqual([]);
    const ifs = topology.devices.get("pve1")?.interfaces;
    expect(ifs?.get("bond0")).toEqual({
      type: "bond",
      members: ["eno1", "eno2"],
      bondMode: "802.3ad",
      extra: {},
    });
    expect(ifs?.get("vmbr0")).toEqual({
      type: "bridge",
      members: ["bond0"],
      vlanAware: true,
      extra: {},
    });
    // type を書いた IF の名前は、Cisco の略称にしない(vlan10 を Vl10 にしない)
    expect(ifs?.get("vlan10")?.vlanRawDevice).toBe("vmbr0");
    // layout のブリッジのキーも、ブリッジの表記にそろえる
    expect([...topology.layout.keys()]).toEqual(["pve1:vmbr0"]);
  });

  it("不正な値はエラーにして値を残す", () => {
    const { topology, issues } = parseOk(`constella: 1
devices:
  r1:
    interfaces:
      x: { type: switch, members: eno1, bond-mode: lacp, vlan-aware: yes, vlan-raw-device: "" }
`);
    expect(codes(issues)).toEqual(Array(5).fill("invalid-value"));
    expect(topology.devices.get("r1")?.interfaces.get("x")?.extra).toEqual({
      type: "switch",
      members: "eno1",
      "bond-mode": "lacp",
      "vlan-aware": "yes",
      "vlan-raw-device": "",
    });
  });
});

describe("parseTopology: 曲げた線の点(layout._bends。SPEC 4.3)", () => {
  it("キーと点が読めなければエラーにして、その線は曲げない", () => {
    const { topology, issues } = parseOk(`constella: 1
layout:
  _bends:
    r1: [ { x: 0, y: 0 } ]
    r1 r2: []
    r1 r3: [ { x: 0 } ]
    r1 r4: { x: 0, y: 0 }
    r1 r5: [ { x: 1, y: 2 } ]
`);
    expect(codes(issues)).toEqual(Array(4).fill("invalid-value"));
    expect(issues[0].message).toContain("空白でつないで");
    expect([...topology.bends.keys()]).toEqual(["r1 r5"]);
  });
});

describe("parseTopology: 線の形(layout._routing。SPEC 4.3)", () => {
  it("orthogonal なら直角の線。書かなければまっすぐ", () => {
    expect(parseOk("constella: 1\nlayout:\n  _routing: orthogonal\n").topology.routing).toBe(
      "orthogonal",
    );
    expect(parseOk("constella: 1\n").topology.routing).toBe("straight");
  });

  it("読めない値はエラーにして、まっすぐの線にする", () => {
    const { topology, issues } = parseOk("constella: 1\nlayout:\n  _routing: curved\n");
    expect(codes(issues)).toEqual(["invalid-value"]);
    expect(issues[0].message).toContain("straight / orthogonal");
    expect(topology.routing).toBe("straight");
    expect(topology.layout.size).toBe(0);
  });
});

describe("parseTopology: トランシーバ(SPEC 4.3・5.4)", () => {
  it("書いたとおりの名前で読む(一覧に無い名前も)", () => {
    const { topology, issues } = parseOk(`constella: 1
devices:
  sw1:
    model: generic-l2switch-24
    interfaces:
      TenGigabitEthernet0/25: { transceiver: 10gbase-sr }
      Te0/26: { description: spare, transceiver: SFP-10G-LR }
`);
    expect(issues).toEqual([]);
    const ifs = topology.devices.get("sw1")?.interfaces;
    expect(ifs?.get("Te0/25")).toEqual({ transceiver: "10gbase-sr", extra: {} });
    expect(ifs?.get("Te0/26")?.transceiver).toBe("SFP-10G-LR");
  });

  it("文字列でなければエラーにして値を残す", () => {
    const { topology, issues } = parseOk(`constella: 1
devices:
  sw1:
    interfaces:
      a: { transceiver: 10 }
      b: { transceiver: "" }
`);
    expect(codes(issues)).toEqual(["invalid-value", "invalid-value"]);
    expect(issues[0].message).toContain("トランシーバの名前");
    expect(topology.devices.get("sw1")?.interfaces.get("a")?.extra).toEqual({ transceiver: 10 });
  });
});

describe("parseTopology: 論理的な IF の名前(SPEC 4.4)", () => {
  it("type を書いた IF の名前は書いたとおりに保ち、リンクと members もその表記にそろえる", () => {
    const { topology } = parseOk(`constella: 1
devices:
  pve1:
    interfaces:
      vlan10: { type: vlan, vlan-raw-device: vmbr0 }
      vmbr1: { type: bridge, members: [ Vlan10 ] }
      Vlan20: { description: Cisco の SVI と同じ書き方 }
links:
  - { a: pve1:VLAN10, b: sw:e0 }
`);
    const pve1 = topology.devices.get("pve1");
    expect([...(pve1?.interfaces.keys() ?? [])]).toEqual(["vlan10", "vmbr1", "Vl20"]);
    expect(pve1?.interfaces.get("vmbr1")?.members).toEqual(["vlan10"]);
    expect(topology.links[0].a).toEqual({ device: "pve1", iface: "vlan10" });
  });
});

describe("parseTopology: SDN(SPEC 4.6)", () => {
  it("ゾーンと VNet を、書いた順に読む", () => {
    const { topology, issues } = parseOk(`constella: 1
sdn:
  zones:
    qz: { type: qinq, bridge: vmbr0, tag: 100, nodes: [ pve1, pve2 ] }
    lan: { type: vlan, bridge: vmbr0 }
  vnets:
    vnet30: { zone: lan, tag: 30, subnets: [ 10.30.0.0/24 ] }
    vxnet: { zone: vx, tag: 16777215 }
`);
    expect(issues).toEqual([]);
    expect([...topology.sdn.zones]).toEqual([
      ["qz", { type: "qinq", bridge: "vmbr0", tag: 100, nodes: ["pve1", "pve2"], extra: {} }],
      ["lan", { type: "vlan", bridge: "vmbr0", extra: {} }],
    ]);
    expect([...topology.sdn.vnets]).toEqual([
      ["vnet30", { zone: "lan", tag: 30, subnets: ["10.30.0.0/24"], extra: {} }],
      ["vxnet", { zone: "vx", tag: 16777215, extra: {} }],
    ]);
  });

  it("空の sdn と、sdn が無いときは、ゾーンも VNet も無い", () => {
    for (const text of ["constella: 1\nsdn:\n", "constella: 1\n"]) {
      const { topology, issues } = parseOk(text);
      expect(issues).toEqual([]);
      expect([topology.sdn.zones.size, topology.sdn.vnets.size]).toEqual([0, 0]);
    }
  });

  it("不正な値はエラーにして値を残す。type・zone が無ければエラー(値が無ければ ID を指す)", () => {
    const text = `constella: 1
sdn:
  zones:
    a: { type: vlanx, tag: 5000, nodes: pve1 }
    b:
  vnets:
    v1: { zone: a, tag: 0, subnets: 10.0.0.0/24 }
    v2: { tag: 16777216 }
`;
    const { topology, issues } = parseOk(text);
    expect(codes(issues)).toEqual([
      "invalid-value",
      "invalid-value",
      "invalid-value",
      "missing-field",
      "invalid-value",
      "invalid-value",
      "invalid-value",
      "missing-field",
    ]);
    expect(issues[0].message).toBe(
      "sdn.zones.a.type の値が不正です(simple / vlan / qinq / vxlan / evpn)",
    );
    expect(issues[0].target).toEqual({ kind: "sdn", section: "zones", id: "a" });
    expect(topology.sdn.zones.get("a")?.extra).toEqual({ type: "vlanx", tag: 5000, nodes: "pve1" });
    // type を不正な値で書いたときは、type が無いエラーを重ねない。値の無いゾーンは ID を指す
    expect(issues[3].message).toBe("ゾーン「b」に type がありません");
    const r = issues[3].range;
    expect(r && text.slice(r.start, r.end)).toBe("b");
    expect(topology.sdn.vnets.get("v1")).toEqual({
      zone: "a",
      extra: { tag: 0, subnets: "10.0.0.0/24" },
    });
    expect(issues[7].message).toBe("VNet「v2」に zone がありません");
  });

  it("未知のキーは警告にする", () => {
    const { issues } = parseOk(`constella: 1
sdn:
  controllers: {}
  zones:
    a: { type: evpn, controller: c1 }
  vnets:
    v1: { zone: a, tag: 1, alias: x }
`);
    expect(codes(issues)).toEqual(["unknown-key", "unknown-key", "unknown-key"]);
    expect(issues[0].message).toContain("使えるキー: zones, vnets");
    expect(issues[1].message).toContain("使えるキー: type, bridge, tag, nodes");
    expect(issues[2].message).toContain("使えるキー: zone, tag, subnets");
  });
});
