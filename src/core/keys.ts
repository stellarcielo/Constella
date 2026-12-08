// キー割り当て(SPEC 6.1)。操作ごとの既定のキーと、キーの書き方・表示・判定。
//
// キーは "Mod+Shift+E" のように書く。修飾キーは Mod(macOS は ⌘、ほかは Ctrl)・Ctrl・Alt・Shift の順で、
// 最後に押すキー(A〜Z・0〜9・F1〜F12・記号)を 1 つ。押したキーは物理的な位置(KeyboardEvent.code)で読む
// (⌥ を押しても、JIS キーボードでも同じキーにするため)。

/** 操作ごとの既定のキー(null はキーなし)。並びは設定画面の並び */
export const DEFAULT_KEYS = {
  newFile: "Mod+N",
  open: "Mod+O",
  importProxmox: null,
  openModelManager: null,
  save: "Mod+S",
  saveAs: "Mod+Shift+S",
  exportSvg: "Mod+E",
  exportPng: "Mod+Shift+E",
  exportPdf: null,
  group: "Mod+G",
  ungroup: "Mod+Shift+G",
  layerAll: "Mod+0",
  layerL1: "Mod+1",
  layerL2: "Mod+2",
  layerL3: "Mod+3",
  showYaml: null,
  showGroups: null,
  showGuests: null,
  mergeLinks: null,
  showLinkIds: null,
  showIfLabels: null,
  longIfNames: null,
  showTransceiver: null,
  showIp: null,
  showVlan: null,
  toggleDiff: null,
  selectMode: null,
  connectMode: "C",
  autoArrange: null,
  resetLabels: null,
  snapToGrid: null,
  orthogonal: null,
  openSettings: "Mod+,",
} as const satisfies Record<string, string | null>;

export type KeyCommandId = keyof typeof DEFAULT_KEYS;
export const KEY_COMMAND_IDS = Object.keys(DEFAULT_KEYS) as KeyCommandId[];

export function isKeyCommandId(value: string): value is KeyCommandId {
  return (KEY_COMMAND_IDS as readonly string[]).includes(value);
}

/** 設定で変えたキー(書いた操作だけ。null はキーなし) */
export type KeyOverrides = Partial<Record<KeyCommandId, string | null>>;
/** 操作ごとの今のキー */
export type KeyBindings = Record<KeyCommandId, string | null>;

/** 既定のキーに、設定で変えたキーを重ねる */
export function keyBindings(overrides: KeyOverrides): KeyBindings {
  const bindings = { ...DEFAULT_KEYS } as KeyBindings;
  for (const id of KEY_COMMAND_IDS) {
    const key = overrides[id];
    if (key !== undefined) bindings[id] = key;
  }
  return bindings;
}

/** そのキーを割り当てた操作(無ければ undefined。ぶつかっていれば先の操作) */
export function commandForKey(bindings: KeyBindings, key: string): KeyCommandId | undefined {
  return KEY_COMMAND_IDS.find((id) => bindings[id] === key);
}

/** 修飾キー(書く順) */
const MODIFIERS = ["Mod", "Ctrl", "Alt", "Shift"] as const;
type Modifier = (typeof MODIFIERS)[number];
/** macOS で出す順(⌃⌥⇧⌘) */
const MAC_ORDER: readonly Modifier[] = ["Ctrl", "Alt", "Shift", "Mod"];

/** KeyboardEvent.code の記号のキー → 書き方 */
const SYMBOL_CODES: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Backslash: "\\",
};

/** 割り当てられないキー(修飾キーの有無にかかわらず。入力・フォーカスの移動・図の操作に使うため) */
const RESERVED_BASES = new Set([
  "Escape",
  "Enter",
  "Tab",
  "Space",
  "Backspace",
  "Delete",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

/** 割り当てられないキー(標準の編集・アプリとウィンドウの操作・YAML エディタの検索) */
export const RESERVED_KEYS = [
  "Mod+Z",
  "Mod+Shift+Z",
  "Mod+X",
  "Mod+C",
  "Mod+V",
  "Mod+A",
  "Mod+Q",
  "Mod+W",
  "Mod+H",
  "Mod+Alt+H",
  "Mod+M",
  "Mod+Ctrl+F",
  "Mod+F",
] as const;

/** 押したキーの部分の書き方。割り当てに使えないキー(修飾キーだけなど)は undefined */
function baseFromCode(code: string): string | undefined {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return digit[1];
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  if (code in SYMBOL_CODES) return SYMBOL_CODES[code];
  if (RESERVED_BASES.has(code)) return code;
  return undefined;
}

const BASES = new Set([
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  ...Object.values(SYMBOL_CODES),
  ...RESERVED_BASES,
]);

function compose(modifiers: ReadonlySet<Modifier>, base: string): string {
  return [...MODIFIERS.filter((m) => modifiers.has(m)), base].join("+");
}

/** キー操作(KeyboardEvent の一部)。mac は macOS か(⌘ を Mod にする。ほかは Ctrl を Mod にする) */
export interface KeyStroke {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** 押したキーの書き方。修飾キーだけ・使えないキーなら undefined */
export function keyFromStroke(e: KeyStroke, mac: boolean): string | undefined {
  const base = baseFromCode(e.code);
  if (base === undefined) return undefined;
  // macOS 以外では ⊞(Meta)を使わない
  if (!mac && e.metaKey) return undefined;
  const modifiers = new Set<Modifier>();
  if (mac ? e.metaKey : e.ctrlKey) modifiers.add("Mod");
  if (mac && e.ctrlKey) modifiers.add("Ctrl");
  if (e.altKey) modifiers.add("Alt");
  if (e.shiftKey) modifiers.add("Shift");
  return compose(modifiers, base);
}

/**
 * 書いたキーを読む(設定のファイル)。修飾キーの並びはそろえる。読めないキーは undefined。
 * 割り当てられないキー(isReservedKey)も読む(判定は呼ぶ側で)
 */
export function parseKey(text: string): string | undefined {
  // 最後の「+」の後ろが押すキー(記号の「+」は使わない)
  const parts = text.split("+");
  const base = parts.pop();
  if (base === undefined || !BASES.has(base.length === 1 ? base.toUpperCase() : base)) {
    return undefined;
  }
  const modifiers = new Set<Modifier>();
  for (const part of parts) {
    const modifier = MODIFIERS.find((m) => m === part);
    if (!modifier || modifiers.has(modifier)) return undefined;
    modifiers.add(modifier);
  }
  return compose(modifiers, base.length === 1 ? base.toUpperCase() : base);
}

function split(key: string): { modifiers: Set<string>; base: string } {
  const parts = key.split("+");
  const base = parts.pop() ?? "";
  return { modifiers: new Set(parts), base };
}

/** 割り当てられないキーか */
export function isReservedKey(key: string): boolean {
  return RESERVED_BASES.has(split(key).base) || (RESERVED_KEYS as readonly string[]).includes(key);
}

/** キーを押した場面(appKeyCommand) */
export interface KeyContext {
  /** その操作がメニューにあるか */
  inMenu(id: KeyCommandId): boolean;
  /** メニューバー(OS のもの)がショートカットを受けるか(アプリ版) */
  nativeMenu: boolean;
  /** 文字を入力している最中か */
  typing: boolean;
  /** 確認ダイアログなどが出ているか */
  modal: boolean;
}

/**
 * 押したキーで、アプリ側が呼ぶ操作。アプリ版では、メニューにある操作の ⌘・⌃ のキーはメニューが受けるので
 * 呼ばない。⌘・⌃ を使わないキー(C など)は、文字を入力している間とダイアログの間は呼ばない
 */
export function appKeyCommand(
  bindings: KeyBindings,
  key: string,
  context: KeyContext,
): KeyCommandId | undefined {
  const id = commandForKey(bindings, key);
  if (id === undefined) return undefined;
  if (isCommandKey(key)) return context.nativeMenu && context.inMenu(id) ? undefined : id;
  return context.typing || context.modal ? undefined : id;
}

/** ⌘ か ⌃ を使うキーか(メニューに付けるキー。ほかのキーは、文字を入力している間は効かない) */
export function isCommandKey(key: string): boolean {
  const { modifiers } = split(key);
  return modifiers.has("Mod") || modifiers.has("Ctrl");
}

/** メニューのショートカットの書き方(Tauri の accelerator)。⌘・⌃ を使わないキーは undefined */
export function menuAccelerator(key: string): string | undefined {
  if (!isCommandKey(key)) return undefined;
  const { modifiers, base } = split(key);
  const names: Record<string, string> = {
    Ctrl: "Ctrl",
    Alt: "Alt",
    Shift: "Shift",
    Mod: "CmdOrCtrl",
  };
  return [...MODIFIERS.filter((m) => modifiers.has(m)).map((m) => names[m]), base].join("+");
}

const BASE_LABELS: Record<string, string> = {
  Escape: "Esc",
  Enter: "↩",
  Tab: "⇥",
  Space: "Space",
  Backspace: "⌫",
  Delete: "⌦",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

/** 画面に出すキー(macOS は ⌃⌥⇧⌘E、ほかは Ctrl+Alt+Shift+E) */
export function formatKey(key: string, mac: boolean): string {
  const { modifiers, base } = split(key);
  const label = BASE_LABELS[base] ?? base;
  if (mac) {
    const symbols: Record<string, string> = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Mod: "⌘" };
    return MAC_ORDER.filter((m) => modifiers.has(m))
      .map((m) => symbols[m])
      .join("")
      .concat(label);
  }
  const names: Record<string, string> = { Ctrl: "Ctrl", Alt: "Alt", Shift: "Shift", Mod: "Ctrl" };
  return [...MODIFIERS.filter((m) => modifiers.has(m)).map((m) => names[m]), label].join("+");
}
