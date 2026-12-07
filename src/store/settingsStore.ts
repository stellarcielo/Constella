// アプリの設定(SPEC 6.1)。起動時に settings.json を読み、変えたらすぐ書く。
// 読めなかったファイルは既定の設定で動き、設定を変えるまで書き換えない。

import { createStore } from "zustand/vanilla";
import {
  type AppSettings,
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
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
  /** ツールバーの項目を出す・隠す */
  setToolbarItemHidden(item: ToolbarItem, hidden: boolean): void;
  /** ツールバーの項目をすべて出す(既定に戻す) */
  resetToolbar(): void;
}

export function createSettingsStore(io: SettingsIo) {
  // 読み込みの前に設定を変えたら、読み込んだ中身で上書きしない
  let edited = false;
  // 書き込みは 1 回ずつ順に行う(続けて変えても、古い中身が後に書かれないように)
  let writing: Promise<void> = Promise.resolve();

  return createStore<SettingsState>()((set, get) => {
    const update = (change: (settings: AppSettings) => AppSettings) => {
      edited = true;
      const settings = change(get().settings);
      set({ settings, broken: false });
      const text = serializeSettings(settings);
      writing = writing
        .then(() => io.write(text))
        .then(
          () => set({ writeError: undefined }),
          (e: unknown) => {
            console.error("設定を保存できませんでした", e);
            set({ writeError: `設定を保存できませんでした: ${String(e)}` });
          },
        );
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
    };
  });
}
