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

  it("線の色は media ごとに読み、読めない色・知らない media は捨てる。変えた media だけを書く", () => {
    const { settings } = parseSettings(
      JSON.stringify({
        linkColors: { dac: "#336699", fiber: "purple", copper: "chartreuse", laser: "red" },
      }),
    );
    expect(settings.linkColors).toEqual({ fiber: "purple", dac: "#336699" });
    expect(JSON.parse(serializeSettings(settings))).toEqual({
      version: 1,
      toolbar: { hidden: [] },
      linkColors: { fiber: "purple", dac: "#336699" },
    });
    // 何も変えていなければ、linkColors は書かない
    expect(JSON.parse(serializeSettings(DEFAULT_SETTINGS))).toEqual({
      version: 1,
      toolbar: { hidden: [] },
    });
  });

  it("キーは操作ごとに読み、読めないキー・割り当てられないキー・知らない操作は捨てる。変えた操作だけを書く", () => {
    const { settings } = parseSettings(
      JSON.stringify({
        keys: {
          exportPdf: "Shift+Mod+p",
          newFile: null,
          save: "Mod+C",
          open: "Cmd+O",
          launch: "Mod+L",
        },
      }),
    );
    expect(settings.keys).toEqual({ newFile: null, exportPdf: "Mod+Shift+P" });
    expect(JSON.parse(serializeSettings(settings))).toEqual({
      version: 1,
      toolbar: { hidden: [] },
      keys: { newFile: null, exportPdf: "Mod+Shift+P" },
    });
  });
});
