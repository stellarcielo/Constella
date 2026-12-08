// 外観(SPEC 6.1 の設定画面)。設定とシステムの外観から画面の色を決め、html の data-theme に入れる
// (App.css のダークの色は :root[data-theme="dark"])。ウインドウの枠の色も合わせる。
// 起動した直後の色は index.html が決める(設定を読むまでは、前に選んだ外観を THEME_HINT_KEY から使う)。

import { useEffect } from "react";
import { resolveTheme, type Theme } from "../core";
import { platform } from "../platform";
import { settingsStore } from "../store";

/** 前に選んだ外観を覚えておく所(ブラウザの保存領域。index.html と同じ名前) */
export const THEME_HINT_KEY = "constella.theme";

const SYSTEM_DARK = "(prefers-color-scheme: dark)";

/** 設定の外観を、変わるたびに画面とウインドウの枠に入れる(App で 1 回だけ使う) */
export function useTheme(): void {
  useEffect(() => {
    const root = document.documentElement;
    const media = typeof window.matchMedia === "function" ? window.matchMedia(SYSTEM_DARK) : null;
    const paint = () => {
      const { theme } = settingsStore.getState().settings;
      root.dataset.theme = resolveTheme(theme, media?.matches ?? false);
    };
    const apply = (theme: Theme) => {
      paint();
      try {
        window.localStorage.setItem(THEME_HINT_KEY, theme);
      } catch {
        // 覚えられなくても、起動した直後の色が一瞬ちがうだけ
      }
      void platform.setWindowTheme(theme).catch(() => undefined);
    };
    apply(settingsStore.getState().settings.theme);
    // システムに合わせている間は、システムの外観の切り替えを追う
    media?.addEventListener("change", paint);
    const off = settingsStore.subscribe((state, prev) => {
      if (state.settings.theme !== prev.settings.theme) apply(state.settings.theme);
    });
    return () => {
      media?.removeEventListener("change", paint);
      off();
    };
  }, []);
}
