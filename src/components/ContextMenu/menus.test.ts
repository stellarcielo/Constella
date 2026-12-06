import { describe, expect, it } from "vitest";
import { bundleLinks, parseTopology } from "../../core";
import { testCatalog } from "../../core/testFixtures";
import type { Topology } from "../../core";
import {
  contextMenuItems,
  isSeparator,
  type MenuEntry,
  selectedBendKeys,
  selectedJumpKeys,
  selectedLabelKeys,
} from "./menus";

const text = `constella: 1
devices:
  pve1:
    model: generic-hypervisor-4
    interfaces:
      vmbr0: { type: bridge }
  vm1: { model: generic-vm, host: pve1 }
  rt1: { model: generic-router-4 }
links:
  - { a: rt1:Gi0/0, b: pve1:eno1 }
  - { a: vm1:net0, b: pve1:vmbr0 }
layout:
  _bends:
    pve1 rt1: [ { x: 10, y: 10 } ]
  _labels:
    rt1:Gi0/0: { along: 30, side: 0 }
`;

function load(yaml = text): Topology {
  const result = parseTopology(yaml, { catalog: testCatalog });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.topology;
}

/** 項目の action と、使えるか(区切りは "-") */
function summary(entries: MenuEntry[]): string[] {
  return entries.map((e) => (isSeparator(e) ? "-" : `${e.action}${e.enabled ? "" : "(off)"}`));
}

const linkIds = (t: Topology) => t.links.map((l) => l.id);

describe("contextMenuItems", () => {
  it("機器: 1 台なら接続を始められる。複数なら接続はできない", () => {
    const t = load();
    expect(
      summary(contextMenuItems({ kind: "nodes" }, t, { devices: ["rt1"], links: [] })),
    ).toEqual(["connect", "-", "copy", "cut", "-", "group", "-", "delete"]);
    const both = contextMenuItems({ kind: "nodes" }, t, { devices: ["rt1", "vm1"], links: [] });
    expect(summary(both)[0]).toBe("connect(off)");
  });

  it("ブリッジの箱だけなら、削除だけ", () => {
    const t = load();
    const entries = contextMenuItems({ kind: "nodes" }, t, { devices: ["pve1:vmbr0"], links: [] });
    expect(summary(entries)).toEqual(["delete"]);
  });

  it("線: 曲げた点・動かしたラベルが無ければ、戻す項目は薄くする", () => {
    const t = load();
    const [l1, l2] = linkIds(t);
    expect(summary(contextMenuItems({ kind: "links" }, t, { devices: [], links: [l1] }))).toEqual([
      "bundle(off)",
      "unbundle(off)",
      "-",
      "jump",
      "unjump(off)",
      "-",
      "straighten",
      "resetLabels",
      "-",
      "delete",
    ]);
    expect(summary(contextMenuItems({ kind: "links" }, t, { devices: [], links: [l2] }))).toEqual([
      "bundle(off)",
      "unbundle(off)",
      "-",
      "jump",
      "unjump(off)",
      "-",
      "straighten(off)",
      "resetLabels(off)",
      "-",
      "delete",
    ]);
  });

  it("線: 飛び先表示にしている線は線でつなげ、していない線は飛び先表示にできる(SPEC 7.3)", () => {
    const t = load();
    const [l1, l2] = linkIds(t);
    const key = selectedJumpKeys(t, [l1], true);
    expect(key).toHaveLength(1);
    t.jumps.set(key[0], {});
    const items = (links: string[]) =>
      summary(contextMenuItems({ kind: "links" }, t, { devices: [], links })).slice(3, 5);
    expect(items([l1])).toEqual(["jump(off)", "unjump"]);
    expect(items([l1, l2])).toEqual(["jump", "unjump"]);
    expect(selectedJumpKeys(t, [l1, l2], false)).toEqual(key);
  });

  it("線: 同じ 2 台の間の線を 2 本以上選べば束ねられ、束ねた線は束ねるのをやめられる", () => {
    const t = load(`constella: 1
devices:
  sw1: { model: generic-l2switch-24 }
  sw2: { model: generic-l2switch-24 }
links:
  - { a: sw1:Gi0/1, b: sw2:Gi0/1 }
  - { a: sw1:Gi0/2, b: sw2:Gi0/2 }
`);
    const selection = { devices: [], links: linkIds(t) };
    const items = () => summary(contextMenuItems({ kind: "links" }, t, selection)).slice(0, 2);
    expect(items()).toEqual(["bundle", "unbundle(off)"]);
    bundleLinks(t, selection.links, testCatalog);
    expect(items()).toEqual(["bundle(off)", "unbundle"]);
  });

  it("線: 直角の線の図では「直角の線に戻す」", () => {
    const t = load();
    const [l1] = linkIds(t);
    const label = (entries: MenuEntry[]) =>
      entries.find((e) => !isSeparator(e) && e.action === "straighten");
    const straight = contextMenuItems({ kind: "links" }, t, { devices: [], links: [l1] });
    expect(label(straight)).toMatchObject({ label: "まっすぐに戻す" });
    t.routing = "orthogonal";
    const orthogonal = contextMenuItems({ kind: "links" }, t, { devices: [], links: [l1] });
    expect(label(orthogonal)).toMatchObject({ label: "直角の線に戻す" });
  });

  it("グループ: 図にあるメンバーがいなければ、コピーは薄くする", () => {
    const t = load();
    const group = { kind: "group", uid: "g" } as const;
    expect(
      summary(contextMenuItems(group, t, { devices: ["rt1"], links: [], group: "g" })),
    ).toEqual(["copy", "ungroup"]);
    expect(summary(contextMenuItems(group, t, { devices: [], links: [], group: "g" }))).toEqual([
      "copy(off)",
      "ungroup",
    ]);
  });

  it("何も無い所: 動かしたラベルが無ければ、すべて戻すは薄くする", () => {
    const pane = { kind: "pane", at: { x: 0, y: 0 }, point: { x: 0, y: 0 } } as const;
    const none = { devices: [], links: [] };
    expect(summary(contextMenuItems(pane, load(), none))).toEqual([
      "paste",
      "addNote",
      "selectAll",
      "-",
      "autoArrange",
      "resetAllLabels",
    ]);
    const empty = load("constella: 1\n");
    expect(summary(contextMenuItems(pane, empty, none)).slice(4)).toEqual([
      "autoArrange(off)",
      "resetAllLabels(off)",
    ]);
  });

  it("テキスト(SPEC 7.7)だけなら、コピー・カット・削除。機器と一緒なら、機器のメニュー", () => {
    const t = load();
    const notes = { devices: [], links: [], notes: ["n1"] };
    expect(summary(contextMenuItems({ kind: "nodes" }, t, notes))).toEqual([
      "copy",
      "cut",
      "-",
      "delete",
    ]);
    const both = { devices: ["rt1"], links: [], notes: ["n1"] };
    expect(summary(contextMenuItems({ kind: "nodes" }, t, both))[0]).toBe("connect");
  });
});

describe("selectedBendKeys・selectedLabelKeys", () => {
  it("選んでいる線の、曲げた点のキーと、動かしたラベルのキー(ブリッジの端は除く)", () => {
    const t = load();
    const [l1, l2] = linkIds(t);
    expect(selectedBendKeys(t, [l1, l2])).toEqual(["pve1 rt1"]);
    expect(selectedLabelKeys(t, [l1, l2])).toEqual(["rt1:Gi0/0"]);
    expect(selectedBendKeys(t, [])).toEqual([]);
  });
});
