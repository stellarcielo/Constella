// アプリの設定(SPEC 6.1 の設定画面)。図の YAML とは別に、アプリのデータ用フォルダの settings.json に書く
// (画面に頼らない形にして、CLI からも読めるようにする)。
// 読めない項目(次の版で足す設定など)は、書き出すときもそのまま残す。読めない値は既定値にする。

import { isReservedKey, KEY_COMMAND_IDS, type KeyOverrides, parseKey } from "./keys";
import { isLinkColor } from "./linkStyle";
import { MEDIA, type Media } from "./types";

/** 設定のファイルの形の版 */
export const SETTINGS_VERSION = 1;

/**
 * ツールバーで出し入れできる項目(表示の切り替え)。layers は表示レイヤー(すべて・L1〜L3)をまとめたもの。
 * ほかは表示オプションの名前と同じ
 */
export const TOOLBAR_ITEMS = [
  "showYaml",
  "layers",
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
export type ToolbarItem = (typeof TOOLBAR_ITEMS)[number];

/**
 * media ごとの線の既定の色。書き方はリンクの color と同じ(決まった色の名前か #rrggbb。SPEC 4.3)。
 * 書いていない media は、今までの色(テーマに合わせた色)
 */
export type MediaColors = Partial<Record<Media, string>>;

/** 画面の色(外観)。system はシステムの外観(ライト・ダーク)に合わせる */
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export function isTheme(value: unknown): value is Theme {
  return (THEMES as readonly unknown[]).includes(value);
}

/** 今の画面の色(system なら、システムがダークか systemDark で決める) */
export function resolveTheme(theme: Theme, systemDark: boolean): "light" | "dark" {
  if (theme === "system") return systemDark ? "dark" : "light";
  return theme;
}

export interface AppSettings {
  /** 画面の色(外観。書き出しはいつもライトの色) */
  theme: Theme;
  toolbar: {
    /** ツールバーに出さない項目(書くのは隠した項目だけ。増えた項目は、最初は出す) */
    hidden: ToolbarItem[];
  };
  linkColors: MediaColors;
  /** 既定から変えたキー(キー割り当て。null はキーなし) */
  keys: KeyOverrides;
  /** 読めない(知らない)項目。書き出すときもそのまま残す */
  extra: Record<string, unknown>;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  toolbar: { hidden: [] },
  linkColors: {},
  keys: {},
  extra: {},
};

/** このアプリが読む項目(ほかは extra に残す) */
const KNOWN_KEYS = new Set(["version", "theme", "toolbar", "linkColors", "keys"]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 設定のファイルの中身を読む。ファイルが無い(null)・JSON として読めないときは既定値。
 * ok は、ファイルを読めたか(読めなかったファイルは、設定を変えるまで書き換えないため)
 */
export function parseSettings(text: string | null): { settings: AppSettings; ok: boolean } {
  if (text === null) return { settings: DEFAULT_SETTINGS, ok: true };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { settings: DEFAULT_SETTINGS, ok: false };
  }
  if (!isObject(data)) return { settings: DEFAULT_SETTINGS, ok: false };
  const { theme, toolbar, linkColors, keys } = data;
  const extra = Object.fromEntries(Object.entries(data).filter(([key]) => !KNOWN_KEYS.has(key)));
  const hidden = isObject(toolbar) && Array.isArray(toolbar.hidden) ? toolbar.hidden : [];
  // 線の色は、media ごとに読む(読めない色は書いていないのと同じ)
  const colors: MediaColors = {};
  if (isObject(linkColors)) {
    for (const media of MEDIA) {
      const color = linkColors[media];
      if (typeof color === "string" && isLinkColor(color)) colors[media] = color;
    }
  }
  // キーは、操作ごとに読む(読めないキー・割り当てられないキーは、書いていないのと同じ)
  const overrides: KeyOverrides = {};
  if (isObject(keys)) {
    for (const id of KEY_COMMAND_IDS) {
      const value = keys[id];
      if (value === null) overrides[id] = null;
      else if (typeof value === "string") {
        const key = parseKey(value);
        if (key !== undefined && !isReservedKey(key)) overrides[id] = key;
      }
    }
  }
  return {
    settings: {
      // 読めない外観は、システムに合わせる
      theme: isTheme(theme) ? theme : "system",
      toolbar: { hidden: TOOLBAR_ITEMS.filter((item) => hidden.includes(item)) },
      linkColors: colors,
      keys: overrides,
      extra,
    },
    ok: true,
  };
}

/** 設定をファイルの中身にする(JSON。読めない項目もそのまま書く) */
export function serializeSettings(settings: AppSettings): string {
  const data = {
    ...settings.extra,
    version: SETTINGS_VERSION,
    // 外観は、システムに合わせない(変えた)ときだけ書く
    ...(settings.theme !== "system" && { theme: settings.theme }),
    toolbar: { hidden: settings.toolbar.hidden },
    // 色を変えた media だけを書く(並びは media の順)
    ...(Object.keys(settings.linkColors).length > 0 && {
      linkColors: Object.fromEntries(
        MEDIA.flatMap((media) => {
          const color = settings.linkColors[media];
          return color === undefined ? [] : [[media, color]];
        }),
      ),
    }),
    // 変えたキーだけを書く(並びは設定画面の順)
    ...(Object.keys(settings.keys).length > 0 && {
      keys: Object.fromEntries(
        KEY_COMMAND_IDS.flatMap((id) => {
          const key = settings.keys[id];
          return key === undefined ? [] : [[id, key]];
        }),
      ),
    }),
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}
