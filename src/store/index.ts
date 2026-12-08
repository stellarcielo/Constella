// アプリ全体で使うストアのインスタンスと React 用のフック。

import { useStore } from "zustand";
import { askDialog } from "../components/Dialog/dialogs";
import { buildCatalog } from "../core";
import { loadBuiltinModels } from "../library";
import { platform } from "../platform";
import { createIconsStore, type IconsState } from "./icons";
import { createDiffStore, type DiffState } from "./diffStore";
export { marksFor } from "./diffStore";
import { createRecentFilesStore } from "./recentFiles";
import { createSettingsStore, type SettingsState } from "./settingsStore";
import { createTopologyStore, type TopologyState } from "./topologyStore";
import { createUiStore, type UiState } from "./uiStore";
import { createUserModelsStore, type UserModelsState, userModelCatalog } from "./userModels";

const builtinModels = loadBuiltinModels().models;

export const topologyStore = createTopologyStore(buildCatalog(builtinModels), {
  // YAML に構文エラーがある間に GUI で編集しようとしたとき(SPEC 8.3)
  async confirmOverwrite() {
    const choice = await askDialog({
      title: "YAML にエラーがあります",
      message:
        "GUI の内容で上書きしますか? エディタの内容は、最後に正しく読み込めた状態に戻ってから、この操作が反映されます。",
      actions: [{ value: "overwrite", label: "上書きする", primary: true, danger: true }],
    });
    return choice === "overwrite";
  },
});
export const uiStore = createUiStore(localStorageIfAvailable());

/** ユーザーモデル(SPEC 5.2)。起動時に読み込み、変わったらカタログを作り直す(フェーズ3-4) */
export const userModelsStore = createUserModelsStore({
  list: () => platform.listUserModels(),
  write: (file, text) => platform.writeUserModel(file, text),
  remove: (file) => platform.removeUserModel(file),
});
userModelsStore.subscribe((state, prev) => {
  if (state.files !== prev.files) {
    topologyStore.getState().setCatalog(userModelCatalog(builtinModels, state.files));
  }
});
void userModelsStore.getState().reload();
/** アイコンの画像(SPEC 5.1・5.2)。起動時に読み込む */
export const iconsStore = createIconsStore({
  list: () => platform.listIcons(),
  choose: () => platform.chooseIconFile(),
  write: (file, data) => platform.writeIcon(file, data),
  remove: (file) => platform.removeIcon(file),
});
void iconsStore.getState().reload();
export const recentFilesStore = createRecentFilesStore(localStorageIfAvailable());
/** アプリの設定(SPEC 6.1)。起動時に読み込む */
export const settingsStore = createSettingsStore({
  read: () => platform.readSettings(),
  write: (text) => platform.writeSettings(text),
});
void settingsStore.getState().reload();
/** Git の差分表示(SPEC 7.8)。アプリには覚えない */
export const diffStore = createDiffStore();
// 差分を切ったら、変更の一覧も閉じる
diffStore.subscribe((state, prev) => {
  if (!state.enabled && prev.enabled) uiStore.getState().setChangesOpen(false);
});

// 接続モードに入ったら選択を外す(接続モードでは選択できないため)
uiStore.subscribe((state, prev) => {
  if (state.mode === "connect" && prev.mode !== "connect") {
    topologyStore.getState().setSelection({ devices: [], links: [] });
  }
});

export function useTopology<T>(selector: (state: TopologyState) => T): T {
  return useStore(topologyStore, selector);
}

export function useUi<T>(selector: (state: UiState) => T): T {
  return useStore(uiStore, selector);
}

export function useUserModels<T>(selector: (state: UserModelsState) => T): T {
  return useStore(userModelsStore, selector);
}

export function useIcons<T>(selector: (state: IconsState) => T): T {
  return useStore(iconsStore, selector);
}

export function useSettings<T>(selector: (state: SettingsState) => T): T {
  return useStore(settingsStore, selector);
}

export function useDiff<T>(selector: (state: DiffState) => T): T {
  return useStore(diffStore, selector);
}

export type { Selection, TopologyState, YamlOrigin } from "./topologyStore";
export type { DiffBaseline, DiffState, DiffUnavailableReason } from "./diffStore";
export { autoPositionKey, keepGroupSelection, nodePosition } from "./topologyStore";
export type {
  BendDrag,
  ChosenPort,
  ConnectState,
  ContextMenuState,
  MenuTarget,
  Mode,
  UiState,
  ViewOptions,
} from "./uiStore";
export { currentLayer, LAYER_LABELS, VIEW_LAYERS, type ViewLayer } from "./viewLayers";

/** 表示オプションと最近使ったファイルの保存先。使えない環境では覚えておかない */
function localStorageIfAvailable(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
