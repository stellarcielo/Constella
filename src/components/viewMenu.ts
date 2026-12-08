// 「表示」メニュー(OS のメニューバー。SPEC 6 章)のチェックと、表示オプションの対応。
// 項目はツールバーの YAML と表示の項目と同じで、ツールバーで切り替えたときもチェックを合わせる。

import { MENU_VIEW_OPTIONS, type MenuViewOption, type ViewMenuState } from "../platform/types";
import { currentLayer, type ViewOptions } from "../store";

/** 今の表示に合わせた「表示」メニューのチェック(表示レイヤーと、表示オプションと、前のコミットとの差分) */
export function viewMenuState(view: ViewOptions, diff = false): ViewMenuState {
  const options = {} as Record<MenuViewOption, boolean>;
  for (const option of MENU_VIEW_OPTIONS) options[option] = view[option];
  return { layer: currentLayer(view), options, diff };
}

/** メニューで選んだ表示オプションを切り替える変更 */
export function toggledView(view: ViewOptions, option: MenuViewOption): Partial<ViewOptions> {
  const patch: Partial<ViewOptions> = {};
  patch[option] = !view[option];
  return patch;
}
