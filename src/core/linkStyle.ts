// リンクの線の見た目(SPEC 4.3 の links の color・width・line と 7.3)。書いた項目だけを、media から決まる
// 見た目(銅線は灰色の実線、無線は破線など)の代わりに使う。まとめた線・幹は、すべての線で同じ項目だけを使う。

import {
  type LineStyle,
  LINK_COLORS,
  type LinkColorName,
  type LinkWidth,
  type Media,
} from "./types";

/** 決まった色の値(ライトテーマと SVG の書き出し。キャンバスの色は App.css の --link-* と合わせる) */
export const LINK_COLOR_VALUES: Record<LinkColorName, string> = {
  red: "#d1242f",
  orange: "#e16f24",
  yellow: "#bf8700",
  green: "#1a7f37",
  blue: "#0969da",
  purple: "#8250df",
  pink: "#bf3989",
  gray: "#6e7781",
};

export function isLinkColorName(value: string): value is LinkColorName {
  return (LINK_COLORS as readonly string[]).includes(value);
}

/** 線の色として書けるか(決まった色の名前か #rrggbb) */
export function isLinkColor(value: string): boolean {
  return isLinkColorName(value) || /^#[0-9a-fA-F]{6}$/.test(value);
}

/** 線の色の値(決まった色はライトテーマの値、#rrggbb はそのまま) */
export function linkColorValue(color: string): string {
  return isLinkColorName(color) ? LINK_COLOR_VALUES[color] : color;
}

/** 線の太さ(px) */
export const LINK_WIDTH_PX: Record<LinkWidth, number> = { thin: 1.25, normal: 2, thick: 3.5 };
/** まとめた線(まとめ表示)は、この分だけ太くする */
export const MERGED_EXTRA_WIDTH = 2;

/** 線の太さ(px)。まとめた線は太くする */
export function linkWidthPx(width: LinkWidth | undefined, merged = false): number {
  return LINK_WIDTH_PX[width ?? "normal"] + (merged ? MERGED_EXTRA_WIDTH : 0);
}

/** 線の種類ごとの点線の間隔(実線は無し)。点線は端を丸める */
export const LINE_DASHES: Record<LineStyle, string | undefined> = {
  solid: undefined,
  dashed: "8 5",
  dotted: "2 4",
};

/** media から決まる線の種類(無線は破線、仮想は点線) */
export function mediaLine(media: Media): LineStyle {
  return media === "wireless" ? "dashed" : media === "virtual" ? "dotted" : "solid";
}

/** 線の見た目(書いた項目だけ) */
export interface LinkLook {
  color?: string;
  width?: LinkWidth;
  line?: LineStyle;
}

export function lookOf(link: LinkLook): LinkLook {
  const look: LinkLook = {};
  if (link.color !== undefined) look.color = link.color;
  if (link.width !== undefined) look.width = link.width;
  if (link.line !== undefined) look.line = link.line;
  return look;
}

/** 見た目の項目を 1 つでも書いているか */
export function hasLook(look: LinkLook): boolean {
  return look.color !== undefined || look.width !== undefined || look.line !== undefined;
}

/**
 * まとめた線・幹の見た目。すべての線で同じ項目だけを使う(どれかが違う・書いていない項目は、
 * media から決まる見た目にする)
 */
export function commonLook(looks: readonly LinkLook[]): LinkLook {
  const look: LinkLook = {};
  if (looks.length === 0) return look;
  const same = <K extends keyof LinkLook>(key: K): LinkLook[K] => {
    const first = looks[0][key];
    return looks.every((l) => l[key] === first) ? first : undefined;
  };
  const color = same("color");
  const width = same("width");
  const line = same("line");
  if (color !== undefined) look.color = color;
  if (width !== undefined) look.width = width;
  if (line !== undefined) look.line = line;
  return look;
}
