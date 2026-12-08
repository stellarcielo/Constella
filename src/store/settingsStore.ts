// アプリの設定(SPEC 6.1)。起動時に settings.json を読み、変えたらすぐ書く。
// 読めなかったファイルは既定の設定で動き、設定を変えるまで書き換えない。

import { createStore } from "zustand/vanilla";
import {
  type AppSettings,
  DEFAULT_KEYS,
  DEFAULT_SETTINGS,
  KEY_COMMAND_IDS,
  type KeyCommandId,
  type KeyOverrides,
  keyBindings,
  MEDIA,
  type Media,
  type MediaColors,
  parseSettings,
  serializeSettings,
  type Theme,
  TOOLBAR_ITEMS,
  type ToolbarItem,
} from "../core";

/** 設定のファイルの読み書き(platform の readSettings・writeSettings) */
export interface SettingsIo {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

export interface SettingsState {
  settings: AppSettings;
  /** ファイルを読めなかった(既定の設定で動いている)。設定を変えて書き直すと false に戻る */
  broken: boolean;
  /** 書けなかったときのメッセージ(設定画面に出す) */
  writeError: string | undefined;
  reload(): Promise<void>;
  /** 画面の色(外観)を変える。system で既定(システムに合わせる)に戻す */
  setTheme(theme: Theme): void;
  /** ツールバーの項目を出す・隠す */
  setToolbarItemHidden(item: ToolbarItem, hidden: boolean): void;
  /** ツールバーの項目をすべて出す(既定に戻す) */
  resetToolbar(): void;
  /** media の線の既定の色を変える(undefined は既定の色に戻す) */
  setLinkColor(media: Media, color: string | undefined): void;
  /** 線の色をすべて既定に戻す */
  resetLinkColors(): void;
  /**
   * 操作にキーを割り当てる(null はキーなし)。ほかの操作に同じキーがあれば、そちらはキーなしにする
   * (付け替え)。ファイルには、既定と違う操作だけを書く
   */
  assignKey(id: KeyCommandId, key: string | null): void;
  /** キーをすべて既定に戻す */
  resetKeys(): void;
}

export function createSettingsStore(io: SettingsIo) {
  // 読み込みの前に設定を変えたら、読み込んだ中身で上書きしない
  let edited = false;
  // 書き込みは 1 回ずつ順に行う(続けて変えても、古い中身が後に書かれないように)。
  // 書く番が来たときに、いちばん新しい中身だけを書く(色を動かしている間などに、何度も書かないように)
  let writing: Promise<void> = Promise.resolve();
  let pending: string | undefined;

  return createStore<SettingsState>()((set, get) => {
    const writePending = async () => {
      const text = pending;
      pending = undefined;
      if (text === undefined) return;
      try {
        await io.write(text);
        set({ writeError: undefined });
      } catch (e) {
        console.error("設定を保存できませんでした", e);
        set({ writeError: `設定を保存できませんでした: ${String(e)}` });
      }
    };

    const update = (change: (settings: AppSettings) => AppSettings) => {
      edited = true;
      const settings = change(get().settings);
      set({ settings, broken: false });
      pending = serializeSettings(settings);
      writing = writing.then(writePending);
    };

    return {
      settings: DEFAULT_SETTINGS,
      broken: false,
      writeError: undefined,

      async reload() {
        try {
          const text = await io.read();
          if (edited) return;
          const { settings, ok } = parseSettings(text);
          set({ settings, broken: !ok });
        } catch (e) {
          console.error("設定を読み込めませんでした", e);
          if (!edited) set({ settings: DEFAULT_SETTINGS, broken: true });
        }
      },

      setTheme(theme) {
        if (get().settings.theme === theme) return;
        update((settings) => ({ ...settings, theme }));
      },

      setToolbarItemHidden(item, hidden) {
        // ファイルに書く並びは、ツールバーの順にそろえる
        update((settings) => ({
          ...settings,
          toolbar: {
            hidden: TOOLBAR_ITEMS.filter((i) =>
              i === item ? hidden : settings.toolbar.hidden.includes(i),
            ),
          },
        }));
      },

      resetToolbar() {
        update((settings) => ({ ...settings, toolbar: { hidden: [] } }));
      },

      setLinkColor(media, color) {
        update((settings) => {
          const linkColors: MediaColors = {};
          for (const m of MEDIA) {
            const value = m === media ? color : settings.linkColors[m];
            if (value !== undefined) linkColors[m] = value;
          }
          return { ...settings, linkColors };
        });
      },

      resetLinkColors() {
        update((settings) => ({ ...settings, linkColors: {} }));
      },

      assignKey(id, key) {
        update((settings) => {
          const wanted = keyBindings(settings.keys);
          if (key !== null) {
            for (const other of KEY_COMMAND_IDS) if (wanted[other] === key) wanted[other] = null;
          }
          wanted[id] = key;
          const keys: KeyOverrides = {};
          for (const c of KEY_COMMAND_IDS) if (wanted[c] !== DEFAULT_KEYS[c]) keys[c] = wanted[c];
          return { ...settings, keys };
        });
      },

      resetKeys() {
        update((settings) => ({ ...settings, keys: {} }));
      },
    };
  });
}
