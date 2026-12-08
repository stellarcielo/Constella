import { describe, expect, it } from "vitest";
import { expandIfName } from "../../core";
import { edgeDiff, edgeDiffMembers } from "./diffEdge";

const added = { kind: "added" as const, fields: [] };
const changed = {
  kind: "changed" as const,
  fields: [{ field: "label", aspect: "annotation" as const, after: "x" }],
};

describe("線の差分の印(SPEC 7.8)", () => {
  it("メンバーの線の印を合わせる。どれにも印が無ければ undefined", () => {
    expect(edgeDiff([])).toBeUndefined();
    expect(edgeDiff([undefined])).toBeUndefined();
    expect(edgeDiff([added])?.kind).toBe("added");
    expect(edgeDiff([added, added])?.kind).toBe("added");
    expect(edgeDiff([undefined, added])).toEqual({ kind: "changed", members: [undefined, added] });
    expect(edgeDiff([changed])?.kind).toBe("changed");
  });

  it("ツールチップの線の名前は、まとめた線なら線ごと。IF 名は「長い名前」の設定に合わせる", () => {
    const single = { diff: edgeDiff([changed]), aName: "Gi0/1", bName: "Gi0/5" };
    expect(edgeDiffMembers(single, (n) => n)).toEqual([{ mark: changed, name: "Gi0/1 ↔ Gi0/5" }]);
    const merged = {
      diff: edgeDiff([undefined, added]),
      aName: "Gi0/1",
      bName: "Gi0/5",
      merge: {
        links: ["l1", "l2"],
        aNames: ["Gi0/1", "Gi0/2"],
        bNames: ["Gi0/5", "Gi0/6"],
        bundles: [],
      },
    };
    expect(edgeDiffMembers(merged, expandIfName)).toEqual([
      { mark: undefined, name: "GigabitEthernet0/1 ↔ GigabitEthernet0/5" },
      { mark: added, name: "GigabitEthernet0/2 ↔ GigabitEthernet0/6" },
    ]);
    expect(edgeDiffMembers({ aName: "a", bName: "b" }, (n) => n)).toEqual([]);
  });
});
