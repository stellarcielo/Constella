// 設定の線の色(SPEC 6.1)を、キャンバスの CSS の変数(--media-*。App.css)に入れる。
// 決まった色はテーマに合わせた変数(--link-*)を使い、#rrggbb はそのまま。変えていない media は App.css の色のまま。

import { useEffect } from "react";
import { isLinkColor, isLinkColorName, MEDIA, type MediaColors } from "../core";
import { settingsStore } from "../store";

/** media ごとの CSS の変数の名前と値(変えていない media は null = html の style から外す) */
export function mediaColorVars(colors: MediaColors): [string, string | null][] {
  return MEDIA.map((media) => {
    const color = colors[media];
    const value =
      color === undefined || !isLinkColor(color)
        ? null
        : isLinkColorName(color)
          ? `var(--link-${color})`
          : color;
    return [`--media-${media}`, value];
  });
}

/** 設定の線の色を、変わるたびに html の style に入れる(App で 1 回だけ使う) */
export function useMediaColorVars(): void {
  useEffect(() => {
    const root = document.documentElement;
    const apply = (colors: MediaColors) => {
      for (const [name, value] of mediaColorVars(colors)) {
        if (value === null) root.style.removeProperty(name);
        else root.style.setProperty(name, value);
      }
    };
    apply(settingsStore.getState().settings.linkColors);
    return settingsStore.subscribe((state, prev) => {
      if (state.settings.linkColors !== prev.settings.linkColors) apply(state.settings.linkColors);
    });
  }, []);
}
