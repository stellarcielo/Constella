// 文書まわりのアプリ全体の処理: ウィンドウタイトル、メニューバー(最近使った項目と、「表示」メニューのチェックと、
// キー割り当てを含む)、閉じる前の確認。メニューバーが無い環境(ブラウザ)のショートカットは shortcuts.ts が受ける。

import { useEffect } from "react";
import {
  documentName,
  editCommands,
  exportCommands,
  fileCommands,
  gitDiffCommands,
} from "../commands";
import { platform } from "../platform";
import { openModelManager } from "./ModelManager/managerStore";
import { openSettings } from "./Settings/settingsOpen";
import {
  diffStore,
  recentFilesStore,
  settingsStore,
  topologyStore,
  uiStore,
  useTopology,
} from "../store";
import { recentLabels } from "../store/recentFiles";
import { keyBindings } from "../core";
import { runGroupShortcut } from "./keyCommands";
import { toggledView, viewMenuState } from "./viewMenu";

export function useDocumentShell(): void {
  const filePath = useTopology((s) => s.filePath);
  const dirty = useTopology((s) => s.dirty);

  // タイトルにファイル名と未保存かどうかを出す(SPEC 10章)
  useEffect(() => {
    platform.setTitle(`${documentName(filePath)}${dirty ? "(未保存)" : ""} — Constella`);
  }, [filePath, dirty]);

  // メニューのショートカットを、キー割り当て(SPEC 6.1)に合わせる。メニューを作る前に渡しておき、
  // 設定が変わるたびに付け替える
  useEffect(() => {
    const update = (keys: Parameters<typeof keyBindings>[0]) =>
      void platform.setMenuKeys(keyBindings(keys));
    update(settingsStore.getState().settings.keys);
    return settingsStore.subscribe((state, prev) => {
      if (state.settings.keys !== prev.settings.keys) update(state.settings.keys);
    });
  }, []);

  useEffect(() => {
    void platform.setupMenu({
      newFile: () => void fileCommands.newFile(),
      open: () => void fileCommands.open(),
      importProxmox: () => void fileCommands.importProxmox(),
      save: () => void fileCommands.save(),
      saveAs: () => void fileCommands.saveAs(),
      quit: () => void fileCommands.quit(),
      undo: () => editCommands.undo(),
      redo: () => editCommands.redo(),
      exportSvg: () => void exportCommands.exportImage("svg"),
      exportPng: () => void exportCommands.exportImage("png"),
      exportPdf: () => void exportCommands.exportImage("pdf"),
      openRecent: (path) => void fileCommands.openRecent(path),
      clearRecent: () => recentFilesStore.getState().clear(),
      showLayer: (layer) => uiStore.getState().setLayer(layer),
      toggleView: (option) => {
        const { view, setView } = uiStore.getState();
        setView(toggledView(view, option));
      },
      openModelManager,
      openSettings,
      toggleDiff: () => void gitDiffCommands.toggle(),
      group: () => runGroupShortcut(false, document.activeElement),
      ungroup: () => runGroupShortcut(true, document.activeElement),
    });
    return platform.guardClose({
      isDirty: () => topologyStore.getState().dirty,
      confirm: fileCommands.confirmClose,
    });
  }, []);

  // 「表示」メニューのチェックを、表示が変わるたびに合わせる(ツールバー・ステータスバーで切り替えたときも)
  useEffect(() => {
    const update = () =>
      void platform.setViewMenu(
        viewMenuState(uiStore.getState().view, diffStore.getState().enabled),
      );
    update();
    const offView = uiStore.subscribe((state, prev) => {
      if (state.view !== prev.view) update();
    });
    const offDiff = diffStore.subscribe((state, prev) => {
      if (state.enabled !== prev.enabled) update();
    });
    return () => {
      offView();
      offDiff();
    };
  }, []);

  // ウィンドウに戻ったら、Git の差分の前の版を読み直す(ターミナルでコミットしたとき。SPEC 7.8)
  useEffect(() => platform.onWindowFocus(() => void gitDiffCommands.refresh()), []);

  // メニューの「最近使った項目を開く」を、一覧が変わるたびに作り直す
  useEffect(() => {
    const update = (paths: string[]) => {
      const labels = recentLabels(paths);
      void platform.setRecentFiles(paths.map((path, i) => ({ path, label: labels[i] })));
    };
    update(recentFilesStore.getState().paths);
    return recentFilesStore.subscribe((state, prev) => {
      if (state.paths !== prev.paths) update(state.paths);
    });
  }, []);
}
