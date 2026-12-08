// キー割り当て(SPEC 6.1)の操作。設定画面の一覧(名前とまとまり)と、キーを押したときに呼ぶ処理。
// 既定のキーとキーの書き方は core/keys.ts。⌘・⌃ を使うキーのうち、メニューにある操作のキーは、
// アプリ版ではメニューが受ける(shortcuts.ts の useShortcuts は、それ以外のキーを受ける)。

import { useMemo } from "react";
import { editCommands, exportCommands, fileCommands, gitDiffCommands } from "../commands";
import { DEFAULT_KEYS, formatKey, type KeyBindings, type KeyCommandId, keyBindings } from "../core";
import { settingsStore, topologyStore, uiStore, useSettings, VIEW_LAYERS } from "../store";
import { keyPlace } from "./editKeys";
import { openModelManager } from "./ModelManager/managerStore";
import { openSettings } from "./Settings/settingsOpen";
import { toggledView } from "./viewMenu";
import { searchInYaml } from "./YamlEditor/yamlSearch";

/** macOS か(⌘ を使う。ほかは Ctrl) */
export const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform);

export type KeyGroup = "file" | "edit" | "view" | "tools" | "app";

export const KEY_GROUPS: { group: KeyGroup; label: string }[] = [
  { group: "file", label: "ファイル" },
  { group: "edit", label: "編集" },
  { group: "view", label: "表示" },
  { group: "tools", label: "ツール" },
  { group: "app", label: "アプリ" },
];

export interface KeyCommand {
  label: string;
  group: KeyGroup;
  /** メニューにある操作か(⌘・⌃ を使うキーは、メニューに付ける) */
  menu: boolean;
  /** 操作する。target はキーを押した場所(メニューから選んだときは、フォーカスのある所) */
  run(target: Element | null): void;
}

/**
 * ⌘G(グループにする)・⇧⌘G(グループを解除)。SPEC 7.5。
 * YAML エディタでは、キーが既定の ⌘G・⇧⌘G の間は今までどおり「次を検索」「前を検索」にする。
 * 入力欄と確認ダイアログの間は何もしない
 */
export function runGroupShortcut(ungroup: boolean, target: Element | null): void {
  const place = keyPlace(target);
  const id = ungroup ? "ungroup" : "group";
  if (place === "yaml" && currentBindings()[id] === DEFAULT_KEYS[id]) {
    searchInYaml(target, ungroup ? "previous" : "next");
    return;
  }
  if (place === "input" || document.querySelector("[aria-modal]")) return;
  if (ungroup) editCommands.ungroup();
  else editCommands.group();
}

const toggle = (option: Parameters<typeof toggledView>[1]) => () => {
  const { view, setView } = uiStore.getState();
  // 長い名前は、IF 名を出している間だけ切り替えられる(ツールバー・メニューと同じ)
  if (option === "longIfNames" && !view.showIfLabels) return;
  setView(toggledView(view, option));
};

const layer = (index: number) => () => uiStore.getState().setLayer(VIEW_LAYERS[index]);

export const KEY_COMMANDS: Record<KeyCommandId, KeyCommand> = {
  newFile: { label: "新規", group: "file", menu: true, run: () => void fileCommands.newFile() },
  open: { label: "開く…", group: "file", menu: true, run: () => void fileCommands.open() },
  importProxmox: {
    label: "Proxmox VE から取り込む…",
    group: "file",
    menu: true,
    run: () => void fileCommands.importProxmox(),
  },
  openModelManager: { label: "モデルの管理…", group: "file", menu: true, run: openModelManager },
  save: { label: "保存", group: "file", menu: true, run: () => void fileCommands.save() },
  saveAs: {
    label: "別名で保存…",
    group: "file",
    menu: true,
    run: () => void fileCommands.saveAs(),
  },
  exportSvg: {
    label: "SVG として書き出す…",
    group: "file",
    menu: true,
    run: () => void exportCommands.exportImage("svg"),
  },
  exportPng: {
    label: "PNG として書き出す…",
    group: "file",
    menu: true,
    run: () => void exportCommands.exportImage("png"),
  },
  exportPdf: {
    label: "PDF として書き出す…",
    group: "file",
    menu: true,
    run: () => void exportCommands.exportImage("pdf"),
  },
  group: {
    label: "グループにする",
    group: "edit",
    menu: true,
    run: (target) => runGroupShortcut(false, target),
  },
  ungroup: {
    label: "グループを解除",
    group: "edit",
    menu: true,
    run: (target) => runGroupShortcut(true, target),
  },
  layerAll: { label: "すべてのレイヤー", group: "view", menu: true, run: layer(0) },
  layerL1: { label: "L1(物理)", group: "view", menu: true, run: layer(1) },
  layerL2: { label: "L2(データリンク)", group: "view", menu: true, run: layer(2) },
  layerL3: { label: "L3(ネットワーク)", group: "view", menu: true, run: layer(3) },
  showYaml: { label: "YAML エディタ", group: "view", menu: true, run: toggle("showYaml") },
  showGroups: { label: "グループの枠", group: "view", menu: true, run: toggle("showGroups") },
  showGuests: {
    label: "ゲスト(VM・コンテナ)",
    group: "view",
    menu: true,
    run: toggle("showGuests"),
  },
  mergeLinks: { label: "線をまとめる", group: "view", menu: true, run: toggle("mergeLinks") },
  showLinkIds: { label: "リンクID", group: "view", menu: true, run: toggle("showLinkIds") },
  showIfLabels: { label: "IF 名", group: "view", menu: true, run: toggle("showIfLabels") },
  longIfNames: { label: "長い名前", group: "view", menu: true, run: toggle("longIfNames") },
  showTransceiver: {
    label: "トランシーバ",
    group: "view",
    menu: true,
    run: toggle("showTransceiver"),
  },
  showIp: { label: "IP", group: "view", menu: true, run: toggle("showIp") },
  showVlan: { label: "VLAN", group: "view", menu: true, run: toggle("showVlan") },
  toggleDiff: {
    label: "前のコミットとの差分",
    group: "view",
    menu: true,
    run: () => void gitDiffCommands.toggle(),
  },
  selectMode: {
    label: "選択モード",
    group: "tools",
    menu: false,
    run: () => uiStore.getState().setMode("select"),
  },
  connectMode: {
    label: "接続モード(入る・出る)",
    group: "tools",
    menu: false,
    run: () => uiStore.getState().toggleConnectMode(),
  },
  autoArrange: {
    label: "自動整列",
    group: "tools",
    menu: false,
    run: () =>
      void topologyStore
        .getState()
        .autoArrange()
        .then(() => uiStore.getState().requestView({})),
  },
  resetLabels: {
    label: "ラベルを戻す(すべて)",
    group: "tools",
    menu: false,
    run: () => topologyStore.getState().resetLabels(),
  },
  snapToGrid: {
    label: "グリッド",
    group: "tools",
    menu: false,
    run: () => {
      const { view, setView } = uiStore.getState();
      setView({ snapToGrid: !view.snapToGrid });
    },
  },
  orthogonal: {
    label: "直角の線",
    group: "tools",
    menu: false,
    run: () => {
      const { topology, setRouting } = topologyStore.getState();
      setRouting(topology.routing === "orthogonal" ? "straight" : "orthogonal");
    },
  },
  openSettings: { label: "設定…", group: "app", menu: true, run: openSettings },
};

/** 今のキー(既定のキーに、設定で変えたキーを重ねたもの) */
export function currentBindings(): KeyBindings {
  return keyBindings(settingsStore.getState().settings.keys);
}

/** 今のキー(設定が変わると描き直す) */
export function useKeyBindings(): KeyBindings {
  const overrides = useSettings((s) => s.settings.keys);
  return useMemo(() => keyBindings(overrides), [overrides]);
}

/** 画面に出すキー(キーなしは undefined) */
export function keyLabel(key: string | null): string | undefined {
  return key === null ? undefined : formatKey(key, IS_MAC);
}

/** ボタンの説明にキーを添える(「保存(⌘S)」。キーなしなら説明だけ) */
export function withKey(title: string, key: string | null): string {
  const label = keyLabel(key);
  return label === undefined ? title : `${title}(${label})`;
}
