// 差分の文言のうち、画面と CLI で共通に使うもの(Git の差分表示。SPEC 7.8)。

import { OTHER_SECTIONS, type OtherSection } from "./diff";

/** 機器・リンクのほかに、変わったかどうかだけを調べる節の名前 */
export const OTHER_SECTION_LABELS = {
  groups: "グループ",
  sdn: "SDN",
  notes: "テキスト",
  meta: "meta",
  layout: "位置",
  extra: "そのほかの項目",
} as const satisfies Record<OtherSection, string>;

/** 節の名前を、OTHER_SECTIONS の順に「・」でつなぐ */
export function otherSectionNames(sections: readonly OtherSection[]): string {
  return OTHER_SECTIONS.filter((s) => sections.includes(s))
    .map((s) => OTHER_SECTION_LABELS[s])
    .join("・");
}

/** 機器・リンクのほかに変わった節があることの知らせ(SPEC 7.8 の文) */
export function otherChangesMessage(sections: readonly OtherSection[]): string {
  return `機器・リンクのほかにも変更があります(${otherSectionNames(sections)})`;
}
