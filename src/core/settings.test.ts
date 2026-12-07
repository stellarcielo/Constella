import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings, serializeSettings } from "./settings";

describe("アプリの設定(SPEC 6.1 の設定画面)", () => {
  it("ファイルが無いときは既定値(すべて出す)", () => {
    expect(parseSettings(null)).toEqual({ settings: DEFAULT_SETTINGS, ok: true });
  });

  it("隠した項目を読む。知らない項目名は捨て、並びはツールバーの順にする", () => {
    const { settings, ok } = parseSettings(
      JSON.stringify({ version: 1, toolbar: { hidden: ["showVlan", "nope", "showYaml", 3] } }),
    );
    expect(ok).toBe(true);
    expect(settings.toolbar.hidden).toEqual(["showYaml", "showVlan"]);
  });

  it("JSON として読めない・オブジェクトでないときは既定値で、ok は false", () => {
    expect(parseSettings("{")).toEqual({ settings: DEFAULT_SETTINGS, ok: false });
    expect(parseSettings("[]")).toEqual({ settings: DEFAULT_SETTINGS, ok: false });
    // 項目の形がおかしいだけなら、その項目を既定値にして読む
    expect(parseSettings(JSON.stringify({ toolbar: "x" }))).toEqual({
      settings: DEFAULT_SETTINGS,
      ok: true,
    });
  });

  it("知らない項目(次の版の設定など)は、書き出すときもそのまま残す", () => {
    const { settings } = parseSettings(
      JSON.stringify({ version: 2, keys: { save: "Mod+S" }, toolbar: { hidden: ["layers"] } }),
    );
    const text = serializeSettings({
      ...settings,
      toolbar: { hidden: [...settings.toolbar.hidden, "showIp"] },
    });
    expect(JSON.parse(text)).toEqual({
      keys: { save: "Mod+S" },
      version: 1,
      toolbar: { hidden: ["layers", "showIp"] },
    });
    expect(text.endsWith("}\n")).toBe(true);
  });
});
