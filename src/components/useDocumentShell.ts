// 文書まわりのアプリ全体の処理: ウィンドウタイトル、メニューバー(最近使った項目と、「表示」メニューのチェックを含む)、
// 閉じる前の確認、メニューバーが無い環境(ブラウザ)での保存などのショートカット。

import { useEffect } from "react";
import { documentName, editCommands, exportCommands, fileCommands } from "../commands";
import { platform } from "../platform";
import { openModelManager } from "./ModelManager/managerStore";
import { openSettings } from "./Settings/settingsOpen";
import {
  recentFilesStore,
  topologyStore,
  uiStore,
  useTopology,
  VIEW_LAYERS,
  type ViewOptions,
} from "../store";
import { recentLabels } from "../store/recentFiles";
import { keyPlace } from "./editKeys";
import { runGroupShortcut } from "./shortcuts";
import { toggledView, viewMenuState } from "./viewMenu";

export function useDocumentShell(): void {
  const filePath = useTopology((s) => s.filePath);
  const dirty = useTopology((s) => s.dirty);

  // タイトルにファイル名と未保存かどうかを出す(SPEC 10章)
  useEffect(() => {
    platform.setTitle(`${documentName(filePath)}${dirty ? "(未保存)" : ""} — Constella`);
  }, [filePath, dirty]);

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
      group: () => runGroupShortcut(false, document.activeElement),
      ungroup: () => runGroupShortcut(true, document.activeElement),
    });
    return platform.guardClose({
      isDirty: () => topologyStore.getState().dirty,
      confirm: fileCommands.confirmClose,
    });
  }, []);

  // 「表示」メニューのチェックを、表示が変わるたびに合わせる(ツールバーで切り替えたときも)
  useEffect(() => {
    const update = (view: ViewOptions) => void platform.setViewMenu(viewMenuState(view));
    update(uiStore.getState().view);
    return uiStore.subscribe((state, prev) => {
      if (state.view !== prev.view) update(state.view);
    });
  }, []);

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

  useEffect(() => {
    if (platform.hasNativeMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "," && !e.shiftKey) {
        // 設定画面(SPEC 6.1)
        e.preventDefault();
        openSettings();
      } else if (key === "s") {
        e.preventDefault();
        void (e.shiftKey ? fileCommands.saveAs() : fileCommands.save());
      } else if (key === "o" && !e.shiftKey) {
        e.preventDefault();
        void fileCommands.open();
      } else if (key === "e") {
        e.preventDefault();
        void exportCommands.exportImage(e.shiftKey ? "png" : "svg");
      } else if (key === "g" && keyPlace(e.target) === "other") {
        // ⌘G・⇧⌘G(SPEC 7.5)。YAML エディタと入力欄では、エディタ・ブラウザの動作に任せる
        e.preventDefault();
        runGroupShortcut(e.shiftKey, e.target instanceof Element ? e.target : null);
      } else if (/^[0-3]$/.test(key) && !e.shiftKey) {
        // 表示レイヤー: ⌘0 = すべて、⌘1〜⌘3 = L1〜L3
        e.preventDefault();
        uiStore.getState().setLayer(VIEW_LAYERS[Number(key)]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
