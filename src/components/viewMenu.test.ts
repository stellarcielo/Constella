import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW } from "../store/uiStore";
import { LAYER_PRESETS } from "../store/viewLayers";
import { toggledView, viewMenuState } from "./viewMenu";

describe("「表示」メニューのチェック(SPEC 6 章)", () => {
  it("ツールバーの YAML と表示の項目を、今の表示に合わせる。今の表示レイヤーにもチェックを付ける", () => {
    expect(viewMenuState(DEFAULT_VIEW)).toEqual({
      layer: "all",
      options: {
        showYaml: true,
        showGroups: true,
        showGuests: true,
        mergeLinks: false,
        showLinkIds: false,
        showIfLabels: true,
        longIfNames: false,
        showTransceiver: true,
        showIp: true,
        showVlan: true,
      },
      diff: false,
    });
    // 前のコミットとの差分(SPEC 7.8)のチェック
    expect(viewMenuState(DEFAULT_VIEW, true).diff).toBe(true);
    const l2 = { ...DEFAULT_VIEW, ...LAYER_PRESETS.l2, showLinkIds: true };
    expect(viewMenuState(l2)).toMatchObject({
      layer: "l2",
      options: { showIp: false, showTransceiver: false, showLinkIds: true },
    });
  });

  it("どのレイヤーにも当たらない表示なら、レイヤーにはチェックを付けない", () => {
    expect(viewMenuState({ ...DEFAULT_VIEW, showIp: false }).layer).toBeUndefined();
  });

  it("メニューで選んだ項目を切り替える", () => {
    expect(toggledView(DEFAULT_VIEW, "mergeLinks")).toEqual({ mergeLinks: true });
    expect(toggledView(DEFAULT_VIEW, "showYaml")).toEqual({ showYaml: false });
  });
});
