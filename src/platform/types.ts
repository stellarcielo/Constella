// OS(実行環境)に関わる処理の窓口。Tauri 版とブラウザ版を差し替えられるようにする。

import type { KeyBindings, Theme } from "../core";
import type { GitBaselineResult, GitHistoryResult } from "./git";

/** メニューバーから呼ぶ操作 */
export interface MenuCommands {
  newFile(): void;
  open(): void;
  /** Proxmox VE から取り込む(SPEC 4.7) */
  importProxmox(): void;
  save(): void;
  saveAs(): void;
  /** アプリの終了(未保存なら確認する) */
  quit(): void;
  /** 取り消す・やり直す(入力欄にフォーカスがあれば、その入力欄の取り消し) */
  undo(): void;
  redo(): void;
  /** 図を画像として書き出す */
  exportSvg(): void;
  exportPng(): void;
  exportPdf(): void;
  /** 「最近使った項目を開く」で選んだファイルを開く */
  openRecent(path: string): void;
  /** 「最近使った項目を開く」の「メニューを消去」 */
  clearRecent(): void;
  /** 表示レイヤーを選ぶ(「表示」メニュー。フェーズ3-3) */
  showLayer(layer: MenuLayer): void;
  /** 表示オプションを切り替える(「表示」メニュー。ツールバーの表示の項目と同じ) */
  toggleView(option: MenuViewOption): void;
  /** モデルの管理画面を開く(SPEC 5.5) */
  openModelManager(): void;
  /** 設定画面を開く(SPEC 6.1) */
  openSettings(): void;
  /** 前のコミットとの差分を出す・消す(「表示」メニュー。SPEC 7.8) */
  toggleDiff(): void;
  /** 選んでいる機器でグループを作る・選んでいるグループを解除する(「編集」メニュー。SPEC 7.5) */
  group(): void;
  ungroup(): void;
}

/** 「表示」メニューで選べる表示レイヤー */
export type MenuLayer = "all" | "l1" | "l2" | "l3";

/** 「表示」メニューで切り替える表示オプション(ツールバーの YAML と、表示の項目) */
export const MENU_VIEW_OPTIONS = [
  "showYaml",
  "showGroups",
  "showGuests",
  "mergeLinks",
  "showLinkIds",
  "showIfLabels",
  "longIfNames",
  "showTransceiver",
  "showIp",
  "showVlan",
] as const;
export type MenuViewOption = (typeof MENU_VIEW_OPTIONS)[number];

/** 「表示」メニューのチェック。layer は今の表示レイヤー(どれにも当たらなければ undefined) */
export interface ViewMenuState {
  layer: MenuLayer | undefined;
  options: Record<MenuViewOption, boolean>;
  /** 前のコミットとの差分を出しているか(SPEC 7.8) */
  diff: boolean;
}

/** メニューの「最近使った項目を開く」に出すファイル */
export interface RecentFileItem {
  path: string;
  /** メニューに出す名前 */
  label: string;
}

/** 書き出す形式(SVG・PNG の画像と、PDF。SPEC 10 章) */
export type ImageFormat = "svg" | "png" | "pdf";

/**
 * 選んで読み込む・保存するファイルの種類。トポロジの YAML、Proxmox VE の書き出し(JSON。SPEC 4.7)、
 * モデルとアイコンをまとめたファイル(YAML。SPEC 5.5)
 */
export type OpenFileKind = "topology" | "proxmox" | "models";

export interface Platform {
  /** メニューバー(OS のもの)でショートカットを扱うか。扱わないならアプリ側のキー操作で受ける */
  readonly hasNativeMenu: boolean;
  /** ファイルを選んで読み込む(省略時はトポロジの YAML)。キャンセルなら null */
  openTextFile(kind?: OpenFileKind): Promise<{ path: string; text: string } | null>;
  /** パスを指定して読み込む(最近使った項目を開くとき) */
  readTextFile(path: string): Promise<string>;
  /** 保存先を選ぶ(省略時はトポロジの YAML)。キャンセルなら null */
  chooseSavePath(defaultName: string, kind?: OpenFileKind): Promise<string | null>;
  writeTextFile(path: string, text: string): Promise<void>;
  /** 画像の書き出し先を選ぶ。キャンセルなら null */
  chooseExportPath(defaultName: string, format: ImageFormat): Promise<string | null>;
  writeBinaryFile(path: string, data: Uint8Array<ArrayBuffer>): Promise<void>;
  /** SVG の文字列を PDF にする(1 ページ。1px を 1pt とする。SPEC 10 章)。できない環境ではエラー */
  svgToPdf(svg: string): Promise<Uint8Array<ArrayBuffer>>;
  /**
   * ユーザーモデル(SPEC 5.2)のフォルダの YAML ファイルを読む。フォルダが無ければ空。
   * file はフォルダの中のファイル名(`<id>.yaml`)
   */
  listUserModels(): Promise<{ file: string; text: string }[]>;
  writeUserModel(file: string, text: string): Promise<void>;
  removeUserModel(file: string): Promise<void>;
  /**
   * アイコンの画像(SPEC 5.2)のフォルダの .svg・.png を読む。フォルダが無ければ空。
   * file はフォルダの中のファイル名
   */
  listIcons(): Promise<{ file: string; data: Uint8Array<ArrayBuffer> }[]>;
  /** 取り込む画像(SVG・PNG)を選んで読む。name は元のファイル名。キャンセルなら null */
  chooseIconFile(): Promise<{ name: string; data: Uint8Array<ArrayBuffer> } | null>;
  writeIcon(file: string, data: Uint8Array<ArrayBuffer>): Promise<void>;
  removeIcon(file: string): Promise<void>;
  /**
   * Git の差分表示(SPEC 7.8)で比べる相手。filePath のファイルの、前のコミット(HEAD。commit を渡せば、
   * そのコミット)のときの中身を読む。読むコミットが knownSha と同じなら unchanged を返す。
   * ブラウザ版は、そのファイルを開いたときの中身を返す
   */
  readGitBaseline(filePath: string, knownSha?: string, commit?: string): Promise<GitBaselineResult>;
  /** そのファイルを変えたコミットの一覧(新しい順。Git の差分表示で比べる相手を選ぶ) */
  readGitHistory(filePath: string): Promise<GitHistoryResult>;
  /** アプリの設定のファイル(settings.json。SPEC 6.1)の中身。ファイルが無ければ null */
  readSettings(): Promise<string | null>;
  writeSettings(text: string): Promise<void>;
  setTitle(title: string): void;
  /** ウインドウの枠(タイトルバー)と右クリックのメニューの色を、外観(SPEC 6.1)に合わせる */
  setWindowTheme(theme: Theme): Promise<void>;
  /** システムのクリップボードの文字列 */
  readClipboardText(): Promise<string>;
  writeClipboardText(text: string): Promise<void>;
  /**
   * ウィンドウを閉じる(アプリを終了する)前に確認する。
   * isDirty が true のとき confirm を呼び、false が返ったら閉じない。登録を解除する関数を返す
   */
  guardClose(options: { isDirty(): boolean; confirm(): Promise<boolean> }): () => void;
  /**
   * ウィンドウが手前に来た(フォーカスを得た)ときに呼ぶ(Git の差分の読み直し。SPEC 7.8)。
   * 登録を解除する関数を返す
   */
  onWindowFocus(handler: () => void): () => void;
  /** 確認なしでウィンドウを閉じる */
  closeWindow(): Promise<void>;
  setupMenu(commands: MenuCommands): Promise<void>;
  /** メニューの「最近使った項目を開く」の中身を入れ替える(新しく使った順) */
  setRecentFiles(files: RecentFileItem[]): Promise<void>;
  /**
   * メニューのショートカットを、キー割り当て(SPEC 6.1)に合わせる。⌘・⌃ を使うキーだけをメニューに付ける。
   * メニューを作る前に呼んでもよい(作り終えたら合わせる)
   */
  setMenuKeys(bindings: KeyBindings): Promise<void>;
  /** キーを割り当てている間(設定画面)、メニューのショートカットを止める(押したキーをメニューに取られないように) */
  suspendMenuKeys(suspended: boolean): Promise<void>;
  /** 「表示」メニューのチェックを、今の表示に合わせる */
  setViewMenu(state: ViewMenuState): Promise<void>;
}

/** パスの最後の部分(ファイル名) */
export function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}
