import { describe, expect, it } from "vitest";
import { mediaColorVars } from "./mediaColorVars";

describe("線の色の CSS の変数(SPEC 6.1)", () => {
  it("決まった色はテーマに合わせた変数、#rrggbb はそのまま。変えていない media と読めない色は外す", () => {
    expect(mediaColorVars({ fiber: "purple", dac: "#336699", copper: "bogus" })).toEqual([
      ["--media-copper", null],
      ["--media-fiber", "var(--link-purple)"],
      ["--media-dac", "#336699"],
      ["--media-wireless", null],
      ["--media-virtual", null],
    ]);
  });
});
