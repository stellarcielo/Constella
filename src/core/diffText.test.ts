import { describe, expect, it } from "vitest";
import { OTHER_SECTIONS } from "./diff";
import { OTHER_SECTION_LABELS, otherChangesMessage, otherSectionNames } from "./diffText";

describe("差分の文言(SPEC 7.8)", () => {
  it("機器・リンクのほかの節に、すべて名前がある", () => {
    for (const section of OTHER_SECTIONS) expect(OTHER_SECTION_LABELS[section]).not.toBe("");
  });

  it("節の名前は OTHER_SECTIONS の順に「・」でつなぎ、知らせは SPEC 7.8 の文にする", () => {
    expect(otherSectionNames(["layout", "groups"])).toBe("グループ・位置");
    expect(otherChangesMessage(["layout"])).toBe("機器・リンクのほかにも変更があります(位置)");
    expect(otherChangesMessage(["groups", "layout"])).toBe(
      "機器・リンクのほかにも変更があります(グループ・位置)",
    );
  });
});
