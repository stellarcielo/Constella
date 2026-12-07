// ツールバーの表示の切り替え(YAML・表示レイヤー・表示の項目)。ツールバーと、設定画面(SPEC 6.1)の
// 出す・隠すの一覧で使う。

import type { ToolbarItem } from "../../core";
import type { MenuViewOption } from "../../platform/types";

/** 表示の枠の切り替えボタン(表示オプションを 1 つ切り替える) */
export type ViewToggleItem = Exclude<ToolbarItem, "showYaml" | "layers"> & MenuViewOption;

export const VIEW_TOGGLES: { option: ViewToggleItem; label: string; title: string }[] = [
  {
    option: "showGroups",
    label: "グループ",
    title: "グループ(拠点・ラック・VLAN など)の枠を表示する",
  },
  { option: "showGuests", label: "ゲスト", title: "ゲスト(VM・コンテナ)と、ホストの枠を表示する" },
  {
    option: "mergeLinks",
    label: "線をまとめる",
    title:
      "線をまとめて表示する(YAML は変えません)。同じ 2 台の間の 2 本以上の線は太い 1 本に、1 台の同じ辺から 3 台以上へ出る線は 1 本の幹から枝分かれさせる。クリックでまとめた線をすべて選ぶ",
  },
  {
    option: "showLinkIds",
    label: "リンクID",
    title: "リンクID(YAML のリンクの id)を、線の真ん中に表示する(リンクのラベルがあれば、その上)",
  },
  { option: "showIfLabels", label: "IF 名", title: "リンク両端の IF 名を表示する" },
  {
    option: "longIfNames",
    label: "長い名前",
    title: "IF 名を長い形(GigabitEthernet0/1)で表示する",
  },
  {
    option: "showTransceiver",
    label: "トランシーバ",
    title: "IF 名ラベルの下に、挿しているトランシーバ(光モジュール)を表示する",
  },
  { option: "showIp", label: "IP", title: "IF 名ラベルの下に IP アドレスを表示する" },
  {
    option: "showVlan",
    label: "VLAN",
    title: "IF 名ラベルの下に VLAN(access は VLAN 番号、trunk は通す VLAN)を表示する",
  },
];

/** 設定画面で並べる、ツールバーの項目のまとまり(ツールバーの枠の順) */
export const TOOLBAR_ITEM_GROUPS: {
  label: string;
  items: { item: ToolbarItem; label: string }[];
}[] = [
  { label: "YAML", items: [{ item: "showYaml", label: "YAML(YAML エディタ)" }] },
  { label: "表示レイヤー", items: [{ item: "layers", label: "すべて・L1・L2・L3" }] },
  {
    label: "表示",
    items: VIEW_TOGGLES.map(({ option, label }) => ({ item: option, label })),
  },
];
