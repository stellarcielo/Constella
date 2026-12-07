import { describe, expect, it } from "vitest";
import {
  appKeyCommand,
  commandForKey,
  DEFAULT_KEYS,
  formatKey,
  isCommandKey,
  isReservedKey,
  keyBindings,
  keyFromStroke,
  menuAccelerator,
  parseKey,
} from "./keys";

const stroke = (
  code: string,
  mods: Partial<Record<"meta" | "ctrl" | "alt" | "shift", boolean>> = {},
) => ({
  code,
  metaKey: mods.meta ?? false,
  ctrlKey: mods.ctrl ?? false,
  altKey: mods.alt ?? false,
  shiftKey: mods.shift ?? false,
});

describe("キー割り当て(SPEC 6.1)", () => {
  it("押したキーを物理的な位置で読む(macOS は ⌘ を Mod に)", () => {
    expect(keyFromStroke(stroke("KeyE", { meta: true, shift: true }), true)).toBe("Mod+Shift+E");
    expect(keyFromStroke(stroke("KeyE", { meta: true, alt: true }), true)).toBe("Mod+Alt+E");
    expect(keyFromStroke(stroke("Comma", { meta: true }), true)).toBe("Mod+,");
    expect(keyFromStroke(stroke("Digit1", { meta: true, ctrl: true }), true)).toBe("Mod+Ctrl+1");
    expect(keyFromStroke(stroke("KeyC"), true)).toBe("C");
    expect(keyFromStroke(stroke("F5", { shift: true }), true)).toBe("Shift+F5");
    expect(keyFromStroke(stroke("Escape"), true)).toBe("Escape");
    // 修飾キーだけ・使えないキー
    expect(keyFromStroke(stroke("ShiftLeft", { shift: true }), true)).toBeUndefined();
    expect(keyFromStroke(stroke("Numpad1"), true)).toBeUndefined();
    // macOS 以外は Ctrl を Mod にし、⊞ は使わない
    expect(keyFromStroke(stroke("KeyS", { ctrl: true }), false)).toBe("Mod+S");
    expect(keyFromStroke(stroke("KeyS", { meta: true }), false)).toBeUndefined();
  });

  it("書いたキーを読み、修飾キーの並びをそろえる。読めないキーは undefined", () => {
    expect(parseKey("Shift+Mod+p")).toBe("Mod+Shift+P");
    expect(parseKey("Alt+Ctrl+Mod+F12")).toBe("Mod+Ctrl+Alt+F12");
    expect(parseKey("Mod+,")).toBe("Mod+,");
    expect(parseKey("C")).toBe("C");
    expect(parseKey("Mod+Mod+S")).toBeUndefined();
    expect(parseKey("Cmd+S")).toBeUndefined();
    expect(parseKey("Mod+F13")).toBeUndefined();
    expect(parseKey("")).toBeUndefined();
  });

  it("割り当てられないキーと、メニューに付けるキー", () => {
    for (const key of [
      "Mod+Z",
      "Mod+Shift+Z",
      "Mod+C",
      "Mod+Q",
      "Mod+F",
      "Escape",
      "Mod+Enter",
      "Shift+Tab",
    ]) {
      expect(isReservedKey(key), key).toBe(true);
    }
    expect(isReservedKey("Mod+Shift+F")).toBe(false);
    expect(isReservedKey("C")).toBe(false);
    expect(isCommandKey("Mod+S")).toBe(true);
    expect(isCommandKey("Ctrl+K")).toBe(true);
    expect(isCommandKey("Shift+C")).toBe(false);
    expect(isCommandKey("Alt+C")).toBe(false);
    expect(menuAccelerator("Mod+Shift+E")).toBe("CmdOrCtrl+Shift+E");
    expect(menuAccelerator("Mod+Ctrl+Alt+,")).toBe("CmdOrCtrl+Ctrl+Alt+,");
    expect(menuAccelerator("C")).toBeUndefined();
  });

  it("画面に出すキー(macOS は ⌃⌥⇧⌘ の順)", () => {
    expect(formatKey("Mod+Shift+E", true)).toBe("⇧⌘E");
    expect(formatKey("Mod+Ctrl+Alt+Shift+1", true)).toBe("⌃⌥⇧⌘1");
    expect(formatKey("Mod+,", true)).toBe("⌘,");
    expect(formatKey("C", true)).toBe("C");
    expect(formatKey("Mod+Shift+E", false)).toBe("Ctrl+Shift+E");
  });

  it("既定のキーに設定で変えたキーを重ね、キーから操作を探す", () => {
    const bindings = keyBindings({ exportPdf: "Mod+P", newFile: null });
    expect(bindings.exportPdf).toBe("Mod+P");
    expect(bindings.newFile).toBeNull();
    expect(bindings.save).toBe("Mod+S");
    expect(commandForKey(bindings, "Mod+P")).toBe("exportPdf");
    expect(commandForKey(bindings, "Mod+N")).toBeUndefined();
    // 既定のキーは、書き方どおり(読み直しても同じ)で、割り当てられるキー
    for (const key of Object.values(DEFAULT_KEYS)) {
      if (key === null) continue;
      expect(parseKey(key)).toBe(key);
      expect(isReservedKey(key)).toBe(false);
    }
  });

  it("アプリ側で受けるキー: アプリ版ではメニューにある操作の ⌘ のキーはメニューに任せ、⌘ なしのキーは入力中に受けない", () => {
    const bindings = keyBindings({ autoArrange: "Mod+K" });
    const base = {
      inMenu: (id: string) => id !== "autoArrange" && id !== "connectMode",
      nativeMenu: true,
      typing: false,
      modal: false,
    };
    // メニューにある ⌘S はメニューが受ける。ブラウザ版はアプリ側で受ける
    expect(appKeyCommand(bindings, "Mod+S", base)).toBeUndefined();
    expect(appKeyCommand(bindings, "Mod+S", { ...base, nativeMenu: false })).toBe("save");
    // メニューに無い操作の ⌘K は、入力中もアプリ側で受ける
    expect(appKeyCommand(bindings, "Mod+K", { ...base, typing: true })).toBe("autoArrange");
    // ⌘ なしの C は、入力中とダイアログの間は受けない
    expect(appKeyCommand(bindings, "C", base)).toBe("connectMode");
    expect(appKeyCommand(bindings, "C", { ...base, typing: true })).toBeUndefined();
    expect(appKeyCommand(bindings, "C", { ...base, modal: true })).toBeUndefined();
    expect(appKeyCommand(bindings, "Mod+J", base)).toBeUndefined();
  });
});
