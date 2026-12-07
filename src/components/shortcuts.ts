// アプリ全体のキーボードショートカット。Esc と編集のキー(editKeys.ts)と、キー割り当て(SPEC 6.1)の操作。

import { useEffect } from "react";
import { editCommands } from "../commands";
import { appKeyCommand, keyFromStroke } from "../core";
import { platform } from "../platform";
import { topologyStore, uiStore } from "../store";
import { type EditAction, editActionFor, keyPlace } from "./editKeys";
import { currentBindings, IS_MAC, KEY_COMMANDS } from "./keyCommands";

/** 文字を入力している最中か(入力欄で C を打っても接続モードにしないため) */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * 入力欄や選択欄からフォーカスを外す(inside の中の入力欄はそのまま)。
 * フォーカスが入力欄に残っていると、delete キーや C などのキー操作がキャンバスに効かないため。
 */
export function releaseInputFocus(inside?: Element | null): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && isTyping(active) && !inside?.contains(active)) {
    active.blur();
  }
}

/** ⌘Z・⌘C などの編集キー(振り分けは editKeys.ts) */
function runEditKey(e: KeyboardEvent, action: EditAction): void {
  // 確認ダイアログが出ている間は図を変えない(メニューの「取り消す」にも回さない)
  if (document.querySelector("[aria-modal]")) {
    if (action !== "copy") e.preventDefault();
    return;
  }
  // 機器もテキストも選んでいなければ、ページの文字のコピーなど標準の動作に任せる
  const { selection } = topologyStore.getState();
  const nothing = selection.devices.length === 0 && (selection.notes ?? []).length === 0;
  if ((action === "copy" || action === "cut") && nothing) return;
  e.preventDefault();
  void editCommands[action]();
}

/**
 * 押したキーに割り当てた操作を呼ぶ。アプリ版では、メニューにある操作の ⌘・⌃ のキーはメニューが受けるので、
 * ここでは受けない。⌘・⌃ を使わないキー(C など)は、文字を入力している間と確認ダイアログの間は効かない
 */
function runKeyCommand(e: KeyboardEvent): void {
  const key = keyFromStroke(e, IS_MAC);
  if (key === undefined) return;
  const id = appKeyCommand(currentBindings(), key, {
    inMenu: (command) => KEY_COMMANDS[command].menu,
    nativeMenu: platform.hasNativeMenu,
    typing: isTyping(e.target),
    modal: document.querySelector("[aria-modal]") !== null,
  });
  if (id === undefined) return;
  e.preventDefault();
  KEY_COMMANDS[id].run(e.target instanceof Element ? e.target : null);
}

export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        uiStore.getState().escape();
        return;
      }
      const action = editActionFor(e, keyPlace(e.target));
      if (action) {
        runEditKey(e, action);
        return;
      }
      runKeyCommand(e);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
