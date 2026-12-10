// Tauri(デスクトップアプリ)版。ファイルは公式プラグイン dialog / fs で扱う。
// ファイル選択画面で選んだパスは、その場で fs の読み書きの許可範囲に加わる(再起動すると消える)。

import { invoke } from "@tauri-apps/api/core";
import { TauriEvent } from "@tauri-apps/api/event";
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Command } from "@tauri-apps/plugin-shell";
import { dataDir, join } from "@tauri-apps/api/path";
import {
  exists,
  mkdir,
  readDir,
  readFile,
  readTextFile,
  remove,
  writeFile,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { isIconImageName, type KeyBindings, type KeyCommandId, menuAccelerator } from "../core";
import { createGitAccess, GIT_ENV } from "./git";
import {
  basename,
  type ImageFormat,
  type MenuCommands,
  type MenuLayer,
  type MenuViewOption,
  type OpenFileKind,
  type Platform,
  type RecentFileItem,
  type ViewMenuState,
} from "./types";

const FILTERS = [{ name: "Constella トポロジ(YAML)", extensions: ["yaml", "yml"] }];
const OPEN_FILTERS: Record<OpenFileKind, { name: string; extensions: string[] }[]> = {
  topology: FILTERS,
  proxmox: [{ name: "Proxmox VE の書き出し(JSON)", extensions: ["json"] }],
  models: [{ name: "Constella のモデルとアイコン(YAML)", extensions: ["yaml", "yml"] }],
};
const IMAGE_FILTERS: Record<ImageFormat, { name: string; extensions: string[] }[]> = {
  svg: [{ name: "SVG 画像", extensions: ["svg"] }],
  png: [{ name: "PNG 画像", extensions: ["png"] }],
  pdf: [{ name: "PDF", extensions: ["pdf"] }],
};

/**
 * ユーザーモデルのフォルダ(SPEC 5.2)。データ用フォルダの下の Constella/models
 * (macOS では ~/Library/Application Support/Constella/models)。
 * 読み書きの許可は、このフォルダの中だけ(capabilities/default.json の fs:scope)
 */
async function userModelsDir(): Promise<string> {
  return join(await dataDir(), "Constella", "models");
}

const isModelFile = (name: string) => /\.ya?ml$/i.test(name);

/** アプリの設定のファイル(SPEC 6.1)。ユーザーモデルのフォルダと並ぶ Constella/settings.json */
async function settingsPath(): Promise<string> {
  return join(await dataDir(), "Constella", "settings.json");
}

/** アイコンの画像のフォルダ(SPEC 5.2)。ユーザーモデルのフォルダと並ぶ Constella/icons */
async function iconsDir(): Promise<string> {
  return join(await dataDir(), "Constella", "icons");
}

// 「表示」メニューのチェックの付く項目(setupMenu で作り、setViewMenu でチェックを合わせる)。
// メニューを作り終える前に届いたチェックは覚えておき、作り終えたら合わせる
const VIEW_OPTION_LABELS: Record<MenuViewOption, string> = {
  showYaml: "YAML エディタ",
  showGroups: "グループの枠",
  showGuests: "ゲスト(VM・コンテナ)",
  mergeLinks: "線をまとめる",
  showLinkIds: "リンクID",
  showIfLabels: "IF 名",
  longIfNames: "長い名前",
  showTransceiver: "トランシーバ",
  showIp: "IP",
  showVlan: "VLAN",
};
/** 「表示」メニューで、区切りの線で分ける表示オプションのまとまり */
const VIEW_OPTION_GROUPS: MenuViewOption[][] = [
  ["showYaml"],
  ["showGroups", "showGuests"],
  ["mergeLinks", "showLinkIds"],
  ["showIfLabels", "longIfNames", "showTransceiver", "showIp", "showVlan"],
];
let viewItems:
  | {
      layers: Map<MenuLayer, CheckMenuItem>;
      options: Map<MenuViewOption, CheckMenuItem>;
      /** 前のコミットとの差分(SPEC 7.8) */
      diff: CheckMenuItem;
    }
  | undefined;
let viewState: ViewMenuState | undefined;

async function applyViewMenu(): Promise<void> {
  const items = viewItems;
  const state = viewState;
  if (!items || !state) return;
  for (const [layer, item] of items.layers) await item.setChecked(state.layer === layer);
  for (const [option, item] of items.options) await item.setChecked(state.options[option]);
  await items.diff.setChecked(state.diff);
  // 長い名前は、IF 名を出している間だけ選べる(ツールバーと同じ)
  await items.options.get("longIfNames")?.setEnabled(state.options.showIfLabels);
}

// Git の差分表示(SPEC 7.8)。公式 shell プラグインで、capabilities/git.json に書いた決まった形の
// コマンドだけを動かす(組み立てと判定は git.ts)
const gitAccess = createGitAccess(async (shape, args) => {
  const output = await Command.create(shape, args, {
    env: { ...GIT_ENV },
    encoding: "raw",
  }).execute();
  // 型は Uint8Array だが、Rust から JSON の数の配列で届くので、Uint8Array に直す
  return {
    code: output.code,
    stdout: new Uint8Array(output.stdout),
    stderr: new Uint8Array(output.stderr),
  };
});

// キー割り当て(SPEC 6.1)を付けるメニューの項目(setupMenu で作り、setMenuKeys でショートカットを付け替える)。
// メニューを作り終える前に届いたキーは覚えておき、作り終えたら付ける
const keyItems = new Map<KeyCommandId, MenuItem | CheckMenuItem>();
let menuKeys: KeyBindings | undefined;
let menuKeysSuspended = false;
/** 付け替えは 1 回ずつ順に行う */
let menuKeysUpdate: Promise<void> = Promise.resolve();

function refreshMenuKeys(): Promise<void> {
  menuKeysUpdate = menuKeysUpdate
    .then(async () => {
      const keys = menuKeys;
      if (!keys) return;
      for (const [id, item] of keyItems) {
        const key = keys[id];
        const accelerator = menuKeysSuspended || key === null ? undefined : menuAccelerator(key);
        await item.setAccelerator(accelerator ?? null);
      }
    })
    .catch((e: unknown) => console.error("メニューのショートカットを付けられませんでした", e));
  return menuKeysUpdate;
}

// メニューの「最近使った項目を開く」(setupMenu で作り、setRecentFiles で中身を入れ替える)
let recentMenu: Submenu | undefined;
let recentCommands: Pick<MenuCommands, "openRecent" | "clearRecent"> | undefined;
let recentFiles: RecentFileItem[] = [];
/** 入れ替えは 1 回ずつ順に行う(続けて呼ばれても、新旧の項目が混ざらないように) */
let recentUpdate: Promise<void> = Promise.resolve();

function refreshRecentMenu(): Promise<void> {
  recentUpdate = recentUpdate
    .then(fillRecentMenu)
    .catch((e: unknown) => console.error("「最近使った項目を開く」を更新できませんでした", e));
  return recentUpdate;
}

async function fillRecentMenu(): Promise<void> {
  const menu = recentMenu;
  const commands = recentCommands;
  if (!menu || !commands) return;
  const files = recentFiles;
  const items = [];
  for (const file of files) {
    items.push(
      await MenuItem.new({ text: file.label, action: () => commands.openRecent(file.path) }),
    );
  }
  if (files.length > 0) items.push(await PredefinedMenuItem.new({ item: "Separator" }));
  // 一覧が空なら押せない(macOS の標準のアプリと同じ)
  items.push(
    await MenuItem.new({
      text: "メニューを消去",
      enabled: files.length > 0,
      action: commands.clearRecent,
    }),
  );
  for (const item of await menu.items()) await menu.remove(item);
  await menu.append(items);
}

export const tauriPlatform: Platform = {
  hasNativeMenu: true,

  async openTextFile(kind = "topology") {
    const path = await open({ multiple: false, directory: false, filters: OPEN_FILTERS[kind] });
    if (typeof path !== "string") return null;
    return { path, text: await readTextFile(path) };
  },

  readTextFile(path) {
    // 以前に選んだファイルの許可は、persisted-scope プラグインが再起動後も保っている
    return readTextFile(path);
  },

  async chooseSavePath(defaultName, kind = "topology") {
    return save({ defaultPath: defaultName, filters: OPEN_FILTERS[kind] });
  },

  async writeTextFile(path, text) {
    await writeTextFile(path, text);
  },

  async chooseExportPath(defaultName, format) {
    return save({ defaultPath: defaultName, filters: IMAGE_FILTERS[format] });
  },

  async writeBinaryFile(path, data) {
    await writeFile(path, data);
  },

  async svgToPdf(svg) {
    // Rust 側(src-tauri/src/pdf.rs)で、OS の字を埋め込んだ PDF にする
    return new Uint8Array(await invoke<ArrayBuffer>("svg_to_pdf", { svg }));
  },

  async listUserModels() {
    const dir = await userModelsDir();
    if (!(await exists(dir))) return [];
    const entries = await readDir(dir);
    const files = entries.filter((e) => e.isFile && isModelFile(e.name)).map((e) => e.name);
    return Promise.all(
      files.map(async (file) => ({ file, text: await readTextFile(await join(dir, file)) })),
    );
  },

  async writeUserModel(file, text) {
    const dir = await userModelsDir();
    await mkdir(dir, { recursive: true });
    await writeTextFile(await join(dir, file), text);
  },

  async removeUserModel(file) {
    await remove(await join(await userModelsDir(), file));
  },

  readGitBaseline(filePath, knownSha, commit) {
    return gitAccess.readBaseline(filePath, knownSha, commit);
  },

  readGitHistory(filePath) {
    return gitAccess.readHistory(filePath);
  },

  async readSettings() {
    const path = await settingsPath();
    return (await exists(path)) ? readTextFile(path) : null;
  },

  async writeSettings(text) {
    await mkdir(await join(await dataDir(), "Constella"), { recursive: true });
    await writeTextFile(await settingsPath(), text);
  },

  async listIcons() {
    const dir = await iconsDir();
    if (!(await exists(dir))) return [];
    const entries = await readDir(dir);
    const files = entries.filter((e) => e.isFile && isIconImageName(e.name)).map((e) => e.name);
    return Promise.all(
      files.map(async (file) => ({ file, data: await readFile(await join(dir, file)) })),
    );
  },

  async chooseIconFile() {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "アイコンの画像(SVG・PNG)", extensions: ["svg", "png"] }],
    });
    if (typeof path !== "string") return null;
    return { name: basename(path), data: await readFile(path) };
  },

  async writeIcon(file, data) {
    const dir = await iconsDir();
    await mkdir(dir, { recursive: true });
    await writeFile(await join(dir, file), data);
  },

  async removeIcon(file) {
    await remove(await join(await iconsDir(), file));
  },

  setTitle(title) {
    void getCurrentWindow().setTitle(title);
  },

  async setWindowTheme(theme) {
    // null はシステムの外観に合わせる
    await getCurrentWindow().setTheme(theme === "system" ? null : theme);
  },

  readClipboardText() {
    return readText();
  },

  async writeClipboardText(text) {
    await writeText(text);
  },

  guardClose({ isDirty, confirm }) {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        // 確認でキャンセルされたら閉じない(それ以外は閉じる)
        if (isDirty() && !(await confirm())) event.preventDefault();
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  },

  onWindowFocus(handler) {
    // focus だけを受ける(onFocusChanged は blur も受けて捨てることになる)
    let unlisten: (() => void) | undefined;
    let disposed = false;
    getCurrentWindow()
      .listen(TauriEvent.WINDOW_FOCUS, () => handler())
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch((e: unknown) => {
        // 登録できなかったら、黙って読み直さなくなるのを避けるため、コンソールに出す
        console.warn("ウィンドウのフォーカスを受けられません", e);
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  },

  async closeWindow() {
    await getCurrentWindow().destroy();
  },

  async setupMenu(commands: MenuCommands) {
    const separator = () => PredefinedMenuItem.new({ item: "Separator" });
    const command = (text: string, accelerator: string, action: () => void) =>
      MenuItem.new({ text, accelerator, action });
    // キー割り当てのある項目(ショートカットは、作り終えてから refreshMenuKeys で付ける)
    keyItems.clear();
    const keyed = async (id: KeyCommandId, text: string, action: () => void) => {
      const item = await MenuItem.new({ text, action });
      keyItems.set(id, item);
      return item;
    };

    const app = await Submenu.new({
      text: "Constella",
      items: [
        await PredefinedMenuItem.new({ item: { About: null }, text: "Constella について" }),
        await separator(),
        await keyed("openSettings", "設定…", commands.openSettings),
        await separator(),
        await PredefinedMenuItem.new({ item: "Services", text: "サービス" }),
        await separator(),
        await PredefinedMenuItem.new({ item: "Hide", text: "Constella を隠す" }),
        await PredefinedMenuItem.new({ item: "HideOthers", text: "ほかを隠す" }),
        await PredefinedMenuItem.new({ item: "ShowAll", text: "すべてを表示" }),
        await separator(),
        // 標準の「終了」では未保存の確認ができないので、アプリ側で受ける
        await command("Constella を終了", "CmdOrCtrl+Q", commands.quit),
      ],
    });
    recentMenu = await Submenu.new({ text: "最近使った項目を開く", items: [] });
    recentCommands = commands;
    const file = await Submenu.new({
      text: "ファイル",
      items: [
        await keyed("newFile", "新規", commands.newFile),
        await keyed("open", "開く…", commands.open),
        recentMenu,
        await keyed("importProxmox", "Proxmox VE から取り込む…", commands.importProxmox),
        await keyed("openModelManager", "モデルの管理…", commands.openModelManager),
        await separator(),
        await keyed("save", "保存", commands.save),
        await keyed("saveAs", "別名で保存…", commands.saveAs),
        await separator(),
        await keyed("exportSvg", "SVG として書き出す…", commands.exportSvg),
        await keyed("exportPng", "PNG として書き出す…", commands.exportPng),
        await keyed("exportPdf", "PDF として書き出す…", commands.exportPdf),
        await separator(),
        // ウィンドウを閉じる要求になるので、guardClose の確認が働く
        await PredefinedMenuItem.new({ item: "CloseWindow", text: "閉じる" }),
      ],
    });
    // 取り消す・やり直すはアプリ全体の操作につなぐ。カット・コピー・ペーストは入力欄で使う標準のもの
    // (図のコピー・ペーストはショートカットで扱う。フェーズ2-2 Q4)
    const edit = await Submenu.new({
      text: "編集",
      items: [
        await command("取り消す", "CmdOrCtrl+Z", commands.undo),
        await command("やり直す", "CmdOrCtrl+Shift+Z", commands.redo),
        await separator(),
        await PredefinedMenuItem.new({ item: "Cut", text: "カット" }),
        await PredefinedMenuItem.new({ item: "Copy", text: "コピー" }),
        await PredefinedMenuItem.new({ item: "Paste", text: "ペースト" }),
        await PredefinedMenuItem.new({ item: "SelectAll", text: "すべてを選択" }),
        await separator(),
        await keyed("group", "グループにする", commands.group),
        await keyed("ungroup", "グループを解除", commands.ungroup),
      ],
    });
    // 表示レイヤー(フェーズ3-3)。ラベルの行とグループの枠をまとめて切り替える。今のレイヤーにチェックを付ける
    const layers = new Map<MenuLayer, CheckMenuItem>();
    const layer = async (value: MenuLayer, id: KeyCommandId, text: string) => {
      const item = await CheckMenuItem.new({
        text,
        checked: false,
        action: () => commands.showLayer(value),
      });
      layers.set(value, item);
      keyItems.set(id, item);
      return item;
    };
    // ツールバーの YAML と表示の項目(SPEC 6 章)。入っているものにチェックを付ける
    const options = new Map<MenuViewOption, CheckMenuItem>();
    const optionGroups = [];
    for (const group of VIEW_OPTION_GROUPS) {
      optionGroups.push(await separator());
      for (const option of group) {
        const item = await CheckMenuItem.new({
          text: VIEW_OPTION_LABELS[option],
          checked: false,
          action: () => commands.toggleView(option),
        });
        options.set(option, item);
        keyItems.set(option, item);
        optionGroups.push(item);
      }
    }
    // 前のコミットとの差分(SPEC 7.8)。ステータスバーの「差分」とチェックを合わせる
    const diffItem = await CheckMenuItem.new({
      text: "前のコミットとの差分",
      checked: false,
      action: commands.toggleDiff,
    });
    keyItems.set("toggleDiff", diffItem);
    const view = await Submenu.new({
      text: "表示",
      items: [
        await layer("all", "layerAll", "すべてのレイヤー"),
        await layer("l1", "layerL1", "L1(物理)"),
        await layer("l2", "layerL2", "L2(データリンク)"),
        await layer("l3", "layerL3", "L3(ネットワーク)"),
        ...optionGroups,
        await separator(),
        diffItem,
        await separator(),
        await PredefinedMenuItem.new({ item: "Fullscreen", text: "フルスクリーンにする" }),
      ],
    });
    viewItems = { layers, options, diff: diffItem };
    const windowMenu = await Submenu.new({
      text: "ウインドウ",
      items: [
        await PredefinedMenuItem.new({ item: "Minimize", text: "しまう" }),
        await PredefinedMenuItem.new({ item: "Maximize", text: "拡大/縮小" }),
        await separator(),
        await PredefinedMenuItem.new({ item: "BringAllToFront", text: "すべてを手前に移動" }),
      ],
    });
    const help = await Submenu.new({
      text: "ヘルプ",
      items: [await MenuItem.new({ text: "Constella ヘルプ(準備中)", enabled: false })],
    });

    const menu = await Menu.new({ items: [app, file, edit, view, windowMenu, help] });
    await menu.setAsAppMenu();
    await windowMenu.setAsWindowsMenuForNSApp();
    await help.setAsHelpMenuForNSApp();
    await refreshRecentMenu();
    await applyViewMenu();
    await refreshMenuKeys();
  },

  setRecentFiles(files) {
    recentFiles = files;
    return refreshRecentMenu();
  },

  setMenuKeys(bindings) {
    menuKeys = bindings;
    return refreshMenuKeys();
  },

  suspendMenuKeys(suspended) {
    menuKeysSuspended = suspended;
    return refreshMenuKeys();
  },

  setViewMenu(state) {
    viewState = state;
    return applyViewMenu();
  },
};
