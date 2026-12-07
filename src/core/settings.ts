// アプリの設定(SPEC 6.1 の設定画面)。図の YAML とは別に、アプリのデータ用フォルダの settings.json に書く
// (画面に頼らない形にして、CLI からも読めるようにする)。
// 読めない項目(次の版で足す設定など)は、書き出すときもそのまま残す。読めない値は既定値にする。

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

export interface AppSettings {
  toolbar: {
    /** ツールバーに出さない項目(書くのは隠した項目だけ。増えた項目は、最初は出す) */
    hidden: ToolbarItem[];
  };
  /** 読めない(知らない)項目。書き出すときもそのまま残す */
  extra: Record<string, unknown>;
}

export const DEFAULT_SETTINGS: AppSettings = { toolbar: { hidden: [] }, extra: {} };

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
  const { toolbar } = data;
  const extra = Object.fromEntries(
    Object.entries(data).filter(([key]) => key !== "version" && key !== "toolbar"),
  );
  const hidden = isObject(toolbar) && Array.isArray(toolbar.hidden) ? toolbar.hidden : [];
  return {
    settings: {
      toolbar: { hidden: TOOLBAR_ITEMS.filter((item) => hidden.includes(item)) },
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
    toolbar: { hidden: settings.toolbar.hidden },
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}
