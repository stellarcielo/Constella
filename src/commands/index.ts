// アプリ全体で使うファイル操作・編集操作・書き出し。platform・ストア・ダイアログをつなぐ。

import { askDialog } from "../components/Dialog/dialogs";
import { choosePdfPage } from "../components/Dialog/pdfPageDialogs";
import { keyPlace } from "../components/editKeys";
import { requestGroupLabelFocus } from "../components/Inspector/groupFocus";
import { platform } from "../platform";
import {
  diffStore,
  iconsStore,
  recentFilesStore,
  settingsStore,
  topologyStore,
  uiStore,
} from "../store";
import { createEditCommands } from "./edit";
import { createExportCommands } from "./export";
import { diffForExport } from "./exportDiff";
import { createFileCommands } from "./files";
import { createGhostPlacement } from "./ghostPlacement";
import { createGitDiffCommands } from "./gitDiff";
import { rasterizeSvg } from "./rasterize";

export const fileCommands = createFileCommands({
  platform,
  store: topologyStore,
  recent: {
    add: (path) => recentFilesStore.getState().add(path),
    remove: (path) => recentFilesStore.getState().remove(path),
  },
  resetView(viewport) {
    const ui = uiStore.getState();
    const { issues, yamlErrors } = topologyStore.getState();
    ui.setMode("select");
    ui.requestView({ viewport });
    // 開いたファイルにエラーがあれば、問題パネルを開く(1-9 Q3)
    if (issues.some((i) => i.severity === "error")) ui.setProblemsOpen(true);
    // 構文エラーはエディタでしか直せないので、エディタを表示する
    if (yamlErrors.length > 0) ui.setView({ showYaml: true });
  },
  async askUnsaved(fileName) {
    const choice = await askDialog({
      title: `「${fileName}」への変更を保存しますか?`,
      message: "保存しないと、変更は失われます。",
      actions: [
        { value: "discard", label: "保存しない" },
        { value: "save", label: "保存", primary: true },
      ],
    });
    return choice ?? "cancel";
  },
  async confirmSaveWithErrors() {
    const choice = await askDialog({
      title: "YAML にエラーがあります",
      message:
        "このまま保存しますか? 書いたとおりの内容で保存します。次に開いたとき、エディタで直せます。",
      actions: [{ value: "save", label: "このまま保存", primary: true }],
    });
    return choice === "save";
  },
  showError,
});

async function showError(title: string, message: string, details?: string[]): Promise<void> {
  await askDialog({
    title,
    message,
    details,
    actions: [{ value: "ok", label: "OK", primary: true }],
    cancelLabel: null,
  });
}

export const editCommands = createEditCommands({
  store: topologyStore,
  clipboard: platform,
  isTextInputFocused: () => keyPlace(document.activeElement) === "input",
  textCommand(command) {
    // メニューの「取り消す」をアプリの操作に置き換えたので、入力欄の取り消しはここから行う
    document.execCommand(command);
  },
  onGroupCreated(uid) {
    // 作った枠が見えるように「グループ」の表示を入れ、ラベルをすぐ打てるようにする(SPEC 7.5)
    uiStore.getState().setView({ showGroups: true });
    requestGroupLabelFocus(uid);
  },
});

export const exportCommands = createExportCommands({
  platform,
  store: topologyStore,
  view: () => uiStore.getState().view,
  iconImages: () => iconsStore.getState().images,
  mediaColors: () => settingsStore.getState().settings.linkColors,
  rasterize: rasterizeSvg,
  showError,
  choosePdfPage,
  diff: () =>
    diffForExport(diffStore.getState(), topologyStore.getState(), uiStore.getState().view),
});

/** Git の差分表示(SPEC 7.8)の切り替えと読み直し */
export const gitDiffCommands = createGitDiffCommands({
  platform,
  store: topologyStore,
  diff: diffStore,
});

// 座標の無いゴースト(消えたもの)の位置を、差分の状態を見て並べる(SPEC 7.8)
createGhostPlacement({ store: topologyStore, diff: diffStore });

export { documentName } from "./files";
