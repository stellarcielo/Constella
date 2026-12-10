import { describe, expect, it } from "vitest";
import { parseTopology } from "./parse";
import { diffTopologies } from "./diff";
import { ghostCenter, ghostScene } from "./diffGhostScene";
import { diffGhosts } from "./diffGhosts";
import { diffMarks } from "./diffMarks";
import { escapeXml, renderSvg } from "./render";
import { DIFF_COLORS, type RenderDiff } from "./renderDiff";
import { specExample, testCatalog } from "./testFixtures";
import type { Topology } from "./types";

function load(text: string): Topology {
  const result = parseTopology(text, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.topology;
}

const twoRouters = `constella: 1
meta: { title: "A & B <lab>" }
devices:
  r1: { model: generic-router-4, label: "Edge <1>" }
  r2: { model: generic-router-4 }
links:
  - { a: r1:Gi0/0, b: r2:Gi0/0, media: fiber, label: uplink }
  - { a: r1:Gi0/1, b: r2:Gi0/1, media: wireless }
  - { a: r1:Gi0/2, b: r1:Gi0/3 }
layout:
  r1: { x: 0, y: 0 }
  r2: { x: 300, y: 0 }
`;

describe("renderSvg", () => {
  it("デバイス・リンク・ラベルを描き、文字はエスケープする", () => {
    const { svg } = renderSvg(load(twoRouters), testCatalog);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain("<title>A &amp; B &lt;lab&gt;</title>");
    expect(svg).toContain(">Edge &lt;1&gt;</text>");
    expect(svg).toContain(">r2</text>");
    expect(svg).toContain(">uplink</text>");
    expect(svg).toContain(">Gi0/0</text>");
    // 線 3 本(並列 2 本 + 自分自身への輪)
    expect(svg.match(/<path d="M [^"]*" fill="none" stroke-width="2"/g)).toHaveLength(3);
    expect(svg).toContain('stroke="#e8822a"');
    expect(svg).toContain('stroke-dasharray="8 5"');
    expect(svg).toMatch(/<path d="M [^"]* C [^"]*"/);
  });

  it("線の既定の色(設定。SPEC 6.1)を変えた media は、その色で描く。決まった色はライトテーマの値", () => {
    const { svg } = renderSvg(load(twoRouters), testCatalog, {
      mediaColors: { fiber: "purple", wireless: "#336699", copper: "bogus" },
    });
    expect(svg).toContain('stroke-width="2" stroke="#8250df"/>');
    expect(svg).not.toContain('stroke="#e8822a"');
    // 線の種類は media のまま(無線は破線)。読めない色は既定の色
    expect(svg).toContain('stroke-width="2" stroke="#336699" stroke-dasharray="8 5"/>');
    expect(svg).toContain('stroke-width="2" stroke="#8c959f"/>');
  });

  it("並列リンクは平行にずらす", () => {
    const { svg } = renderSvg(load(twoRouters), testCatalog);
    const ys = [...svg.matchAll(/<path d="M ([\d.-]+),([\d.-]+) L/g)].map((m) => Number(m[2]));
    expect(ys).toHaveLength(2);
    expect(ys[0]).not.toBe(ys[1]);
  });

  it("図全体が収まる大きさに余白を付ける", () => {
    const { svg, width, height } = renderSvg(load(twoRouters), testCatalog, { padding: 10 });
    const [x, y, w, h] = (svg.match(/viewBox="([^"]+)"/)?.[1] ?? "").split(" ").map(Number);
    expect([w, h]).toEqual([width, height]);
    // r1 のアイコンの箱(x: 22〜74、y: 0〜52)が入る
    expect(x).toBeLessThanOrEqual(22 - 10);
    expect(y).toBeLessThanOrEqual(-10);
    // r2 の右に描く自分自身への輪は無いが、r1 の輪(右へ 72px)と r2 の箱(右端 374)が入る
    expect(x + w).toBeGreaterThanOrEqual(374 + 10);
  });

  it("IF 名の表示設定に従う", () => {
    const t = load(twoRouters);
    expect(renderSvg(t, testCatalog, { showIfLabels: false }).svg).not.toContain(">Gi0/0</text>");
    expect(renderSvg(t, testCatalog, { longIfNames: true }).svg).toContain(
      ">GigabitEthernet0/0</text>",
    );
  });

  it("座標の無いデバイスは fallbackPositions の位置に描き、どちらも無ければ描かない", () => {
    const t = load(specExample);
    const without = renderSvg(t, testCatalog).svg;
    expect(without).not.toContain(">srv1</text>");
    const withFallback = renderSvg(t, testCatalog, {
      fallbackPositions: new Map([
        ["srv1", { x: 300, y: 400 }],
        ["isp", { x: 300, y: -80 }],
      ]),
    }).svg;
    expect(withFallback).toContain(">srv1</text>");
    expect(withFallback.match(/<path d="M [^"]*" fill="none"/g)).toHaveLength(3);
  });

  it("グループの枠を、種類ごとの見た目でいちばん下に描き、表示設定に従う", () => {
    const t = load(
      `${twoRouters}groups:\n  - { id: dc, kind: site, label: 本社 & DC, members: [ r1, r2 ] }\n  - { id: v10, kind: vlan, members: [ r1 ] }\n`,
    );
    const { svg } = renderSvg(t, testCatalog);
    expect(svg).toContain(">拠点: 本社 &amp; DC</text>");
    expect(svg).toContain(">VLAN: v10</text>");
    expect(svg).toContain('stroke-dasharray="8 5" fill="#8250df"');
    // 枠はリンクの線より下、枠のラベルは線より上・機器より下に描く
    const frameRect = svg.indexOf('stroke="#57606a" stroke-width="2.5"');
    const firstLine = svg.indexOf('fill="none" stroke-width="2"');
    expect(frameRect).toBeLessThan(firstLine);
    expect(firstLine).toBeLessThan(svg.indexOf("拠点: 本社"));
    expect(svg.indexOf("拠点: 本社")).toBeLessThan(svg.indexOf(">Edge &lt;1&gt;</text>"));
    // 外側の枠(拠点)が先
    expect(svg.indexOf("拠点: 本社")).toBeLessThan(svg.indexOf("VLAN: v10"));
    const hidden = renderSvg(t, testCatalog, { showGroups: false }).svg;
    expect(hidden).not.toContain("拠点: 本社");
    // 枠の分だけ図が大きくなる
    expect(renderSvg(t, testCatalog).height).toBeGreaterThan(
      renderSvg(t, testCatalog, { showGroups: false }).height,
    );
  });

  it("枠は、選んだ種類だけを描く(表示レイヤー。種類なし・custom はいつも描く)", () => {
    const t = load(
      `${twoRouters}groups:\n  - { id: dc, kind: site, members: [ r1, r2 ] }\n  - { id: v10, kind: vlan, members: [ r1 ] }\n  - { id: misc, kind: custom, label: その他, members: [ r2 ] }\n`,
    );
    const svg = renderSvg(t, testCatalog, { groupKinds: ["vlan"] }).svg;
    expect(svg).toContain(">VLAN: v10</text>");
    expect(svg).toContain(">その他</text>");
    expect(svg).not.toContain(">拠点: dc</text>");
    expect(renderSvg(t, testCatalog).svg).toContain(">拠点: dc</text>");
  });

  it("IF 名の下に IP・VLAN を描き、表示の切り替えに従う(フェーズ3-2)", () => {
    const t = load(`constella: 1
devices:
  r1:
    model: generic-router-4
    interfaces:
      Gi0/0: { ip: [ 192.0.2.1/30, 2001:db8::1/64 ], mode: routed }
  sw:
    role: l2switch
    interfaces:
      p1: { mode: access, vlan: 10 }
links:
  - { a: r1:Gi0/0, b: sw:p1 }
layout:
  r1: { x: 0, y: 0 }
  sw: { x: 0, y: 300 }
`);
    const { svg } = renderSvg(t, testCatalog);
    for (const text of ["Gi0/0", "192.0.2.1/30", "2001:db8::1/64", "p1", "VLAN 10"]) {
      expect(svg).toContain(`>${text}</text>`);
    }
    // IP・VLAN の行は IF 名より薄い色
    expect(svg).toContain('fill="#646b75">192.0.2.1/30</text>');
    expect(renderSvg(t, testCatalog, { showIp: false }).svg).not.toContain("192.0.2.1/30");
    expect(renderSvg(t, testCatalog, { showVlan: false }).svg).not.toContain("VLAN 10");
    const noNames = renderSvg(t, testCatalog, { showIfLabels: false }).svg;
    expect(noNames).not.toContain(">Gi0/0</text>");
    expect(noNames).toContain(">192.0.2.1/30</text>");
  });

  it("IF 名の下にトランシーバを描き、表示の切り替えに従う(SPEC 5.4)", () => {
    const t = load(`constella: 1
devices:
  sw1:
    model: generic-l2switch-24
    interfaces:
      Te0/25: { transceiver: 10GBASE-SR, ip: [ 192.0.2.1/30 ] }
  sw2: { model: generic-l2switch-24 }
links:
  - { a: sw1:Te0/25, b: sw2:Te0/25 }
layout:
  sw1: { x: 0, y: 0 }
  sw2: { x: 0, y: 300 }
`);
    const { svg } = renderSvg(t, testCatalog);
    // IP と同じ薄い色で、IP より上の行に描く
    expect(svg).toContain('fill="#646b75">10GBASE-SR</text>');
    expect(svg.indexOf(">10GBASE-SR</text>")).toBeLessThan(svg.indexOf(">192.0.2.1/30</text>"));
    expect(renderSvg(t, testCatalog, { showTransceiver: false }).svg).not.toContain("10GBASE-SR");
  });

  it("ゲストに VM / CT の印を付け、ホストの枠を描く。「ゲスト」を隠すと、どちらも描かない(フェーズ4-1)", () => {
    const t = load(`constella: 1
devices:
  sw1: { model: generic-l2switch-24 }
  pve1: { model: generic-hypervisor-4 }
  web01: { model: generic-vm, host: pve1 }
  db01: { model: generic-container, host: pve1 }
links:
  - { a: pve1:eno1, b: sw1:Gi0/1 }
  - { a: web01:net0, b: sw1:Gi0/2 }
layout:
  sw1: { x: 0, y: 0 }
  pve1: { x: 0, y: 200 }
  web01: { x: -100, y: 400 }
  db01: { x: 100, y: 400 }
`);
    const { svg } = renderSvg(t, testCatalog);
    expect(svg).toContain('font-weight="700" fill="#646b75">VM</text>');
    expect(svg).toContain('font-weight="700" fill="#646b75">CT</text>');
    expect(svg).toContain(">VM 1・CT 1</text>");
    expect(svg).toContain('stroke="#6b7f00" stroke-width="1.5" fill="#6b7f00"');
    expect(svg.match(/<path d="M [^"]*" fill="none" stroke-width="2"/g)).toHaveLength(2);
    // ホストの枠は「グループ」を隠しても描く
    expect(renderSvg(t, testCatalog, { showGroups: false }).svg).toContain(">VM 1・CT 1</text>");

    const hidden = renderSvg(t, testCatalog, { showGuests: false }).svg;
    expect(hidden).not.toContain(">web01</text>");
    expect(hidden).not.toContain(">VM 1・CT 1</text>");
    expect(hidden).toContain(">pve1</text>");
    // ゲストにつながるリンクも描かない
    expect(hidden.match(/<path d="M [^"]*" fill="none" stroke-width="2"/g)).toHaveLength(1);
  });

  it("ブリッジの箱とホストとの点線を描き、ブリッジ側の端には IF 名を出さない(フェーズ4-2)", () => {
    const t = load(`constella: 1
devices:
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge, members: [ eno1 ], vlan-aware: true, ip: [ 192.0.2.2/24 ] }
      vmbr1: { type: bridge }
  web01: { model: generic-vm, host: pve1 }
links:
  - { a: web01:net0, b: pve1:vmbr0 }
layout:
  pve1: { x: 0, y: 0 }
  pve1:vmbr0: { x: 0, y: 120 }
  pve1:vmbr1: { x: 200, y: 120 }
  web01: { x: 0, y: 240 }
`);
    const { svg } = renderSvg(t, testCatalog);
    expect(svg).toContain('font-size="11" fill="#1f2328">vmbr0</text>');
    expect(svg).toContain('font-size="11" fill="#1f2328">vmbr1</text>');
    expect(svg).toContain(">VLAN</text>");
    expect(svg).toContain(">192.0.2.2/24</text>");
    // 線は、ゲストとブリッジのリンク 1 本と、vmbr0 とホストの点線 1 本(members の無い vmbr1 は線なし)
    const lines = svg.match(/<path d="M [^"]*" fill="none" stroke-width="2"[^>]*>/g) ?? [];
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line.includes('stroke-dasharray="2 4"'))).toBe(true);
    // ゲスト側の IF 名は出し、ブリッジ側(vmbr0)は箱の名前だけ。ホスト側に members を出す
    expect(svg).toContain(">net0</text>");
    expect(svg).toContain(">eno1</text>");
    expect(svg.match(/>vmbr0<\/text>/g)).toHaveLength(1);
    // ゲストを隠すと、ブリッジも描かない
    const hidden = renderSvg(t, testCatalog, { showGuests: false }).svg;
    expect(hidden).not.toContain("vmbr0");
    expect(hidden).not.toContain(">eno1</text>");
  });

  it("bond と VLAN インターフェースをラベルに出す(フェーズ4-3 Q1・Q2)", () => {
    const t = load(`constella: 1
devices:
  sw1: { model: generic-l2switch-24 }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      bond0: { type: bond, members: [ eno1, eno2 ], bond-mode: 802.3ad }
      bond1: { type: bond, members: [ eno3 ], ip: [ 10.20.0.11/24 ] }
      vmbr0: { type: bridge, members: [ bond0 ] }
      vmbr0.10: { type: vlan, ip: [ 192.168.10.2/24 ] }
links:
  - { a: pve1:eno1, b: sw1:Gi0/1 }
layout:
  sw1: { x: 0, y: 0 }
  pve1: { x: 0, y: 200 }
  pve1:vmbr0: { x: 0, y: 340 }
`);
    const { svg } = renderSvg(t, testCatalog);
    // 物理的な線: IF 名の下に、束ねている bond
    expect(svg).toMatch(/>eno1<\/text>.*?>bond0<\/text>/);
    // ブリッジとホストの間の線: members の下に、bond の中身とモード
    expect(svg).toContain(">eno1 + eno2(802.3ad)</text>");
    // ブリッジの箱の下に VLAN インターフェースの IP、ホストの名前の下に bond の IP
    expect(svg).toContain(">vmbr0.10 192.168.10.2/24</text>");
    expect(svg).toContain(">bond1 10.20.0.11/24</text>");
    // IP を出さないときは、IP の行を出さない
    const noIp = renderSvg(t, testCatalog, { showIp: false }).svg;
    expect(noIp).not.toContain("10.20.0.11");
    expect(noIp).not.toContain("192.168.10.2");
  });

  it("ループバックの IP を、機器の名前の下に出す(SPEC 7.3)", () => {
    const t = load(`constella: 1
devices:
  rt1:
    model: generic-router-4
    interfaces:
      Loopback0: { ip: [ 10.255.0.1/32 ] }
      lo1: { ip: [ "2001:db8::1/128" ] }
links: []
layout:
  rt1: { x: 0, y: 0 }
`);
    const { svg } = renderSvg(t, testCatalog);
    expect(svg).toMatch(
      />rt1<\/text>.*>Lo0 10\.255\.0\.1\/32<\/text>.*>lo1 2001:db8::1\/128<\/text>/,
    );
    // IP を出さないとき(L1・L2)は出さない
    expect(renderSvg(t, testCatalog, { showIp: false }).svg).not.toContain("10.255.0.1");
  });

  it("クラスタの枠を描き、クラスタのホストの IP にネットワークの名前を添える(フェーズ4-5)", () => {
    const t = load(`constella: 1
devices:
  pve1:
    model: generic-hypervisor-4
    interfaces:
      eno3: { ip: [ 10.10.0.1/24 ] }
      bond1: { type: bond, members: [ eno4 ], ip: [ 10.20.0.1/24 ] }
      vmbr0: { type: bridge, members: [ eno1 ], ip: [ 10.30.0.1/24 ] }
  pve2:
    model: generic-hypervisor-4
    interfaces:
      eno3: { ip: [ 10.10.0.2/24 ] }
  vm1: { model: generic-vm, host: pve1, interfaces: { net0: { ip: [ 10.30.0.11/24 ] } } }
links:
  - { a: pve1:eno3, b: pve2:eno3 }
  - { a: vm1:net0, b: pve1:vmbr0 }
layout:
  pve1: { x: 0, y: 0 }
  pve2: { x: 300, y: 0 }
  pve1:vmbr0: { x: 0, y: 140 }
  vm1: { x: 0, y: 260 }
groups:
  - id: lab
    kind: cluster
    members: [ pve1, pve2 ]
    networks:
      corosync: 10.10.0.0/24
      ceph-public: 10.20.0.0/24
      ceph-cluster: 10.20.0.0/24
      migration: 10.30.0.0/24
`);
    // 表示レイヤーで選んだ種類に関係なく描く
    const { svg } = renderSvg(t, testCatalog, { groupKinds: [] });
    expect(svg).toContain(">クラスタ: lab</text>");
    expect(svg).toContain('stroke="#1b7c83" stroke-width="2"');
    // リンクの端・ホストの名前の下・ブリッジの箱の下
    expect(svg).toContain(">10.10.0.1/24 (corosync)</text>");
    expect(svg).toContain(">10.10.0.2/24 (corosync)</text>");
    expect(svg).toContain(">bond1 10.20.0.1/24 (ceph-public, ceph-cluster)</text>");
    expect(svg).toContain(">10.30.0.1/24 (migration)</text>");
    // ゲストの IP には添えない
    expect(svg).toContain(">10.30.0.11/24</text>");
  });

  it("VNet の箱に印と tag・subnets を描き、ゾーンのブリッジの箱やホストへ点線を引く(フェーズ4-6)", () => {
    const t = load(`constella: 1
devices:
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
  vm1: { model: generic-vm, host: pve1 }
links:
  - { a: vm1:net0, b: pve1:vnet30 }
  - { a: vm1:net1, b: pve1:vx1 }
layout:
  pve1: { x: 0, y: 0 }
  pve1:vmbr0: { x: -100, y: 120 }
  pve1:vnet30: { x: 0, y: 120 }
  pve1:vx1: { x: 100, y: 120 }
  vm1: { x: 0, y: 240 }
sdn:
  zones:
    lan: { type: vlan, bridge: vmbr0 }
    vx: { type: vxlan }
  vnets:
    vnet30: { zone: lan, tag: 30, subnets: [ 10.30.0.0/24 ] }
    vx1: { zone: vx, tag: 5000 }
`);
    const { svg } = renderSvg(t, testCatalog);
    expect(svg).toContain(">vnet30</text>");
    expect(svg.match(/>VNet<\/text>/g)).toHaveLength(2);
    expect(svg).toContain(">VLAN 30</text>");
    expect(svg).toContain(">10.30.0.0/24</text>");
    expect(svg).toContain(">VXLAN 5000</text>");
    // 点線は箱の中心から、vnet30 はゾーンのブリッジ(vmbr0)の箱へ、vx1 はホストのアイコンへ
    expect(svg).toContain('<path d="M 48,133 L -52,133"');
    expect(svg).toContain('<path d="M 148,133 L 48,26"');
    // tag は「VLAN」、subnets は「IP」の表示に従う
    const hidden = renderSvg(t, testCatalog, { showVlan: false, showIp: false }).svg;
    expect(hidden).not.toContain("VLAN 30");
    expect(hidden).not.toContain("10.30.0.0/24");
  });

  it("同じデバイスに付く、別々の線の IF 名ラベルを重ねない(SPEC 7.3)", () => {
    // r2 から、横の r1 へ IP 付きの線、左上の r3 へ近い角度の線
    const t = load(`constella: 1
devices:
  r1: { model: generic-router-4 }
  r2:
    model: generic-router-4
    interfaces:
      Gi0/2: { ip: [ 10.10.0.2/24 ] }
  r3: { model: generic-router-4 }
links:
  - { a: r2:Gi0/2, b: r1:Gi0/0 }
  - { a: r2:Gi0/3, b: r3:Gi0/0 }
layout:
  r1: { x: 0, y: 0 }
  r2: { x: 500, y: 0 }
  r3: { x: 0, y: -140 }
`);
    const { svg } = renderSvg(t, testCatalog);
    // IF 名ラベルの枠(枠線のある rect)と 1 行目の文字
    const boxes = new Map(
      [
        ...svg.matchAll(
          /<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)" rx="3" [^>]*stroke="[^"]*"\/><text [^>]*>([^<]*)<\/text>/g,
        ),
      ].map((m) => [m[5], m.slice(1, 5).map(Number)]),
    );
    const [x1, y1, w1, h1] = boxes.get("Gi0/2") ?? [];
    const [x2, y2, w2, h2] = boxes.get("Gi0/3") ?? [];
    const apart = x1 + w1 <= x2 || x2 + w2 <= x1 || y1 + h1 <= y2 || y2 + h2 <= y1;
    expect(apart).toBe(true);
  });

  it("手で動かした IF 名ラベルは、その位置に描く(SPEC 7.3)", () => {
    const t = load(`constella: 1
devices:
  r1: { model: generic-router-4 }
  r2: { model: generic-router-4 }
links:
  - { a: r1:Gi0/1, b: r2:Gi0/2 }
layout:
  r1: { x: 0, y: 0 }
  r2: { x: 300, y: 0 }
  _labels:
    r1:Gi0/1: { along: 100, side: 30 }
`);
    // r1 のアイコンの中心(48, 26)から右へ 100、下へ 30 が中心。ラベルの大きさは 39 × 15
    expect(renderSvg(t, testCatalog).svg).toContain(
      '<rect x="128.5" y="48.5" width="39" height="15" rx="3"',
    );
  });

  it("曲げた線は曲げる点を順に通る折れ線に描き、リンクのラベルは長さの真ん中に置く(SPEC 7.3)", () => {
    const t = load(`constella: 1
devices:
  r1: { model: generic-router-4 }
  r2: { model: generic-router-4 }
links:
  - { a: r2:Gi0/1, b: r1:Gi0/1, label: up }
layout:
  r1: { x: 0, y: 0 }
  r2: { x: 300, y: 0 }
  _bends:
    r1 r2: [ { x: 198, y: 226 } ]
`);
    const { svg, height } = renderSvg(t, testCatalog);
    // アイコンの中心は r1 が (48, 26)、r2 が (348, 26)。線は r2 → r1 の向きで書いても同じ点を通る
    expect(svg).toContain('<path d="M 348,26 L 198,226 L 48,26" fill="none"');
    // 折れ線の長さの真ん中は、曲げる点(ラベル「up」の大きさは 20.4 × 15)
    expect(svg).toContain('<rect x="187.8" y="218.5"');
    // 曲げる点も図の範囲に入れる
    expect(height).toBeGreaterThan(226);
  });

  it("同じ 2 台の間の線は同じ点を通り、平行にずらして描く(SPEC 7.3)", () => {
    const t = load(`constella: 1
devices:
  r1: { model: generic-router-4 }
  r2: { model: generic-router-4 }
links:
  - { a: r1:Gi0/1, b: r2:Gi0/1 }
  - { a: r1:Gi0/2, b: r2:Gi0/2 }
layout:
  r1: { x: 0, y: 0 }
  r2: { x: 300, y: 0 }
  _bends:
    r1 r2: [ { x: 198, y: 226 } ]
`);
    const corners = [
      ...renderSvg(t, testCatalog).svg.matchAll(
        /<path d="M [\d.-]+,[\d.-]+ L ([\d.-]+),([\d.-]+) L/g,
      ),
    ].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
    expect(corners).toHaveLength(2);
    // 曲げる点の上下に 9 ずつ(角では、ずらした区間が交わる点)
    expect(corners[0].x).toBeCloseTo(198, 0);
    expect(corners[1].x).toBeCloseTo(198, 0);
    expect(Math.abs(corners[0].y - 226)).toBeCloseTo(Math.abs(corners[1].y - 226), 0);
    expect(corners[0].y).not.toBe(corners[1].y);
  });

  it("直角の線: 曲げていない線は自動の道筋、曲げた線は端をアイコンからまっすぐ出す(SPEC 7.3)", () => {
    const t = load(`constella: 1
devices:
  r1: { model: generic-router-4 }
  r2: { model: generic-router-4 }
  r3: { model: generic-router-4 }
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge, members: [ eno1 ] }
links:
  - { a: r1:Gi0/0, b: r2:Gi0/0 }
  - { a: r1:Gi0/1, b: r3:Gi0/1 }
layout:
  _routing: orthogonal
  r1: { x: 0, y: 0 }
  r2: { x: 200, y: 200 }
  r3: { x: 400, y: 0 }
  pve1: { x: 1000, y: 0 }
  pve1:vmbr0: { x: 1100, y: 160 }
  _bends:
    r1 r3: [ { x: 60, y: -100 }, { x: 440, y: -100 } ]
`);
    const { svg } = renderSvg(t, testCatalog);
    // r1 の名前の下(76)から r2 のアイコンの上(196)までの真ん中で横に折れる
    expect(svg).toContain('<path d="M 48,26 L 48,136 L 248,136 L 248,226" fill="none"');
    // 曲げた線の端は、最初の点の真下(上)からまっすぐ出す
    expect(svg).toContain('<path d="M 60,26 L 60,-100 L 440,-100 L 440,26" fill="none"');
    // ブリッジとホストの間の点線も直角に引く(箱の中心 (1148, 173) からホストのアイコンの中心へ)。
    // ラベルはホストの側だけなので、横の線はホストの名前の下(76)から箱の上(156)までの、ホストから 2/3 の所
    expect(svg).toContain('<path d="M 1148,173 L 1148,129.3 L 1048,129.3 L 1048,26" fill="none"');
    // まっすぐの線の図では、今までどおり
    t.routing = "straight";
    expect(renderSvg(t, testCatalog).svg).toContain('<path d="M 48,26 L 248,226" fill="none"');
  });

  it("モデルのアイコン: 組み込みのほかのアイコンは role の色で描き、画像は埋め込む(SPEC 7.3)", () => {
    const catalog = new Map(testCatalog);
    const router = testCatalog.get("generic-router-4");
    if (!router) throw new Error("generic-router-4 がありません");
    catalog.set("fw-look", { ...router, id: "fw-look", icon: "firewall" });
    catalog.set("own", { ...router, id: "own", icon: "own.svg" });
    catalog.set("gone", { ...router, id: "gone", icon: "gone.png" });
    const result = parseTopology(
      `constella: 1
devices:
  a: { model: fw-look }
  b: { model: own }
  c: { model: gone }
layout:
  a: { x: 0, y: 0 }
  b: { x: 200, y: 0 }
  c: { x: 400, y: 0 }
`,
      { catalog },
    );
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const url = "data:image/svg+xml;base64,PHN2Zy8+";
    const { svg } = renderSvg(result.topology, catalog, {
      iconImages: new Map([["own.svg", url]]),
    });
    // a はファイアウォールの形を、ルーターの色で描く
    expect(svg).toContain('<path d="M6 19h36M6 29h36');
    // b は画像を埋め込む
    expect(svg).toContain(`<image href="${url}" x="231" y="9" width="34" height="34"`);
    // c は画像が無いので、ルーターのアイコン(円の中に矢印)
    expect(svg.match(/<circle cx="24" cy="24" r="17"\/>/g)).toHaveLength(1);
  });

  it("空の図でも正しい SVG になる", () => {
    const { svg, width } = renderSvg(load("constella: 1\n"), testCatalog);
    expect(width).toBe(48);
    expect(svg).toContain("</svg>");
  });
});

describe("escapeXml", () => {
  it("特別な意味のある文字を置き換える", () => {
    expect(escapeXml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });
});

describe("書き出しへの差分の印(SPEC 7.8)", () => {
  const before = `constella: 1
devices:
  rt1: { model: generic-router-4 }
  sw1: { model: generic-l2switch-24 }
  old1: { model: generic-server-2 }
links:
  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }
  - { a: sw1:Gi0/24, b: old1:eth0 }
groups:
  - { id: g1, kind: rack, members: [rt1] }
notes:
  - { text: memo, x: 0, y: -80 }
layout:
  rt1: { x: 0, y: 0 }
  sw1: { x: 0, y: 200 }
  old1: { x: 900, y: 600 }
`;
  const after = `constella: 1
devices:
  rt1: { model: generic-router-4, label: Edge }
  sw1: { model: generic-l2switch-24 }
  new1: { model: generic-server-2 }
links:
  - { a: rt1:Gi0/0, b: sw1:Gi0/1 }
  - { a: sw1:Gi0/2, b: new1:eth0 }
groups:
  - { id: g1, kind: rack, label: R, members: [rt1] }
notes:
  - { text: memo 2, x: 0, y: -80 }
layout:
  rt1: { x: 0, y: 0 }
  sw1: { x: 40, y: 200 }
  new1: { x: 200, y: 400 }
`;
  /** 差分と、その差分を計算した今の図(印は、その図の Link.id などで付く) */
  function renderDiff(): { diff: RenderDiff; topology: Topology } {
    const b = load(before);
    const a = load(after);
    const diff = diffTopologies(b, a, testCatalog);
    const marks = diffMarks(diff, b, a);
    const ghosts = ghostScene({
      ghosts: diffGhosts(diff, b, a, testCatalog),
      before: b,
      placed: new Map(),
      live: (id) => {
        const position = a.layout.get(id);
        return position && { position, center: ghostCenter("device", position), hidden: false };
      },
      added: [],
      showGuests: true,
    });
    return {
      topology: a,
      diff: {
        marks,
        ghosts,
        legend: {
          base: "最後のコミット a1b2c3d 2026-12-05 14:03 機器を足す",
          counts: { added: 2, removed: 2, changed: 3 },
          positions: 1,
        },
      },
    };
  }

  it("差分を渡さなければ、印も凡例も描かない(今までと同じ)", () => {
    const { svg } = renderSvg(load(after), testCatalog);
    for (const color of Object.values(DIFF_COLORS)) expect(svg).not.toContain(color);
    expect(svg).not.toContain("Git の差分");
  });

  it("増えた・変わった機器・線・グループ・テキストに印、消えたものは破線、動かした機器に「↗」、図の下に凡例", () => {
    const plain = renderSvg(load(after), testCatalog);
    const { diff, topology } = renderDiff();
    const { svg, width, height } = renderSvg(topology, testCatalog, { diff });
    // 増えた・変わったの枠と記号
    expect(svg).toContain(`stroke="${DIFF_COLORS.added}" stroke-width="2"`);
    expect(svg).toContain(
      `stroke="${DIFF_COLORS.changed}" stroke-width="2" stroke-dasharray="5 3"`,
    );
    expect(svg).toContain(">＋</text>");
    expect(svg).toContain(">～</text>");
    // 線の下に敷く太い線(増えた線)と、グループの枠の外側の線(変わった)
    expect(svg).toContain(`stroke="${DIFF_COLORS.added}" stroke-opacity="0.3" stroke-width="10"`);
    expect(svg).toContain(`stroke="${DIFF_COLORS.changed}" stroke-opacity="0.4" stroke-width="8"`);
    // 消えた機器(取り消し線の名前)と線(破線)
    expect(svg).toContain('text-decoration="line-through" xml:space="preserve">old1</text>');
    expect(svg).toContain(
      `stroke="${DIFF_COLORS.removed}" stroke-width="2" stroke-dasharray="6 5"`,
    );
    // 動かした機器
    expect(svg).toContain(">↗</text>");
    // 凡例
    expect(svg).toContain(
      "Git の差分: 最後のコミット a1b2c3d 2026-12-05 14:03 機器を足す と比べて",
    );
    expect(svg).toContain("増えた 2・消えた 2・変わった 3・位置 1");
    expect(svg).toContain("消えた(前の位置に破線)");
    // 消えた機器(遠くにあった)と凡例も入るように、図の範囲を広げる
    expect(width).toBeGreaterThan(plain.width + 600);
    expect(height).toBeGreaterThan(plain.height + 100);
  });
});
