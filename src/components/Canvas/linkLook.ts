// キャンバスの線の見た目(SPEC 4.3 の links の color・width・line)。色・種類は CSS のクラスで、
// 色の値と太さは CSS の変数(--link-color・--link-width)で渡す(選んだ印と問題の色は CSS が上書きする)。

import type { CSSProperties } from "react";
import { isLinkColorName, type LinkLook, linkWidthPx } from "../../core";

/** 線(と、飛び先表示の札・幹)に付けるクラス */
export function lookClasses(look: LinkLook | undefined): string[] {
  if (!look) return [];
  return [
    ...(look.color !== undefined ? ["look-color"] : []),
    ...(look.line !== undefined ? [`line-${look.line}`] : []),
  ];
}

/** 線の色(決まった色はテーマに合わせた変数)と太さの CSS の変数。まとめた線は太くする */
export function lookVars(look: LinkLook | undefined, merged = false): CSSProperties {
  const vars: Record<string, string> = { "--link-width": `${linkWidthPx(look?.width, merged)}px` };
  const color = look?.color;
  if (color !== undefined) {
    vars["--link-color"] = isLinkColorName(color) ? `var(--link-${color})` : color;
  }
  return vars as CSSProperties;
}
