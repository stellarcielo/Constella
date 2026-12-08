import { describe, expect, it, vi } from "vitest";
import { createSettingsStore, type SettingsIo } from "./settingsStore";

function setup(file: string | null | Error) {
  const writes: string[] = [];
  const io: SettingsIo = {
    read: vi.fn(async () => {
      if (file instanceof Error) throw file;
      return file;
    }),
    write: vi.fn(async (text: string) => {
      writes.push(text);
    }),
  };
  return { store: createSettingsStore(io), io, writes };
}

/** 書き込みの待ち行列が進むのを待つ */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("設定のストア(SPEC 6.1)", () => {
  it("起動時に読み、ツールバーの項目を隠すとすぐ書く(並びはツールバーの順)", async () => {
    const { store, writes } = setup(
      JSON.stringify({ version: 1, toolbar: { hidden: ["showIp"] } }),
    );
    await store.getState().reload();
    expect(store.getState().settings.toolbar.hidden).toEqual(["showIp"]);
    expect(writes).toEqual([]);

    store.getState().setToolbarItemHidden("showYaml", true);
    expect(store.getState().settings.toolbar.hidden).toEqual(["showYaml", "showIp"]);
    await flush();
    store.getState().setToolbarItemHidden("showIp", false);
    expect(store.getState().settings.toolbar.hidden).toEqual(["showYaml"]);
    await flush();
    expect(writes.map((w) => JSON.parse(w))).toEqual([
      { version: 1, toolbar: { hidden: ["showYaml", "showIp"] } },
      { version: 1, toolbar: { hidden: ["showYaml"] } },
    ]);
  });

  it("続けて変えたときは、書く番が来たときのいちばん新しい中身だけを書く", async () => {
    const { store, writes } = setup(null);
    for (const color of ["#000001", "#000002", "#000003"])
      store.getState().setLinkColor("dac", color);
    await flush();
    expect(writes.map((w) => JSON.parse(w))).toEqual([
      { version: 1, toolbar: { hidden: [] }, linkColors: { dac: "#000003" } },
    ]);
  });

  it("既定に戻すと、すべて出す", async () => {
    const { store, writes } = setup(
      JSON.stringify({ toolbar: { hidden: ["layers", "showVlan"] } }),
    );
    await store.getState().reload();
    store.getState().resetToolbar();
    expect(store.getState().settings.toolbar.hidden).toEqual([]);
    await flush();
    expect(JSON.parse(writes[0])).toEqual({ version: 1, toolbar: { hidden: [] } });
  });

  it("線の色を変える・既定に戻す。ほかの設定はそのまま残す", async () => {
    const { store, writes } = setup(JSON.stringify({ toolbar: { hidden: ["showIp"] } }));
    await store.getState().reload();
    store.getState().setLinkColor("fiber", "purple");
    store.getState().setLinkColor("dac", "#336699");
    expect(store.getState().settings.linkColors).toEqual({ fiber: "purple", dac: "#336699" });
    await flush();
    store.getState().setLinkColor("fiber", undefined);
    expect(store.getState().settings.linkColors).toEqual({ dac: "#336699" });
    await flush();
    store.getState().resetLinkColors();
    expect(store.getState().settings.linkColors).toEqual({});
    await flush();
    expect(writes.map((w) => JSON.parse(w))).toEqual([
      {
        version: 1,
        toolbar: { hidden: ["showIp"] },
        linkColors: { fiber: "purple", dac: "#336699" },
      },
      { version: 1, toolbar: { hidden: ["showIp"] }, linkColors: { dac: "#336699" } },
      { version: 1, toolbar: { hidden: ["showIp"] } },
    ]);
  });

  it("キーを割り当てる。ほかの操作の同じキーは外し、既定と同じになった操作は書かない", async () => {
    const { store, writes } = setup(null);
    store.getState().assignKey("exportPdf", "Mod+P");
    expect(store.getState().settings.keys).toEqual({ exportPdf: "Mod+P" });
    // PNG の ⇧⌘E を PDF に付け替える
    store.getState().assignKey("exportPdf", "Mod+Shift+E");
    expect(store.getState().settings.keys).toEqual({ exportPng: null, exportPdf: "Mod+Shift+E" });
    // PNG を既定のキーに戻すと、PDF はキーなし(既定と同じなので書かない)
    store.getState().assignKey("exportPng", "Mod+Shift+E");
    expect(store.getState().settings.keys).toEqual({});
    store.getState().assignKey("newFile", null);
    expect(store.getState().settings.keys).toEqual({ newFile: null });
    store.getState().resetKeys();
    expect(store.getState().settings.keys).toEqual({});
    await flush();
    expect(JSON.parse(writes[writes.length - 1] ?? "")).toEqual({
      version: 1,
      toolbar: { hidden: [] },
    });
  });

  it("読めないファイルは既定の設定で動き、変えるまで書き換えない", async () => {
    const { store, writes } = setup("{ broken");
    await store.getState().reload();
    expect(store.getState().broken).toBe(true);
    expect(store.getState().settings.toolbar.hidden).toEqual([]);
    await flush();
    expect(writes).toEqual([]);
    store.getState().setToolbarItemHidden("showGuests", true);
    expect(store.getState().broken).toBe(false);
    await flush();
    expect(writes).toHaveLength(1);
  });

  it("読み込みに失敗しても既定の設定で動く。読み込みの前に変えた設定は上書きしない", async () => {
    const failed = setup(new Error("denied"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await failed.store.getState().reload();
    expect(failed.store.getState().broken).toBe(true);

    const early = setup(JSON.stringify({ toolbar: { hidden: ["showIp"] } }));
    early.store.getState().setToolbarItemHidden("showVlan", true);
    await early.store.getState().reload();
    expect(early.store.getState().settings.toolbar.hidden).toEqual(["showVlan"]);
  });

  it("書けなかったときは、メッセージを残す", async () => {
    const { store, io } = setup(null);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(io.write).mockRejectedValueOnce(new Error("disk full"));
    store.getState().setToolbarItemHidden("showIp", true);
    await flush();
    expect(store.getState().writeError).toContain("disk full");
    store.getState().setToolbarItemHidden("showIp", false);
    await flush();
    expect(store.getState().writeError).toBeUndefined();
  });

  it("外観を変えるとすぐ書く。同じ外観なら書かない。システムに合わせるに戻すと、書かない形に戻る", async () => {
    const { store, writes } = setup(null);
    await store.getState().reload();
    store.getState().setTheme("dark");
    expect(store.getState().settings.theme).toBe("dark");
    await flush();
    store.getState().setTheme("dark");
    await flush();
    store.getState().setTheme("system");
    await flush();
    expect(writes.map((w) => JSON.parse(w))).toEqual([
      { version: 1, theme: "dark", toolbar: { hidden: [] } },
      { version: 1, toolbar: { hidden: [] } },
    ]);
  });
});
