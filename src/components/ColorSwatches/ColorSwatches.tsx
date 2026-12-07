// 線の色を選ぶ部品(SPEC 4.3・6.1)。自動(既定の色)・決まった 8 色・ほかの色(#rrggbb)から選ぶ。
// リンクのインスペクタ(リンクの color)と、設定画面の「線の色」(media ごとの既定の色)で使う。
// 決まった色の見本は、テーマに合わせた色(App.css の --link-*)で出す。

import { isLinkColorName, LINK_COLORS, type LinkColorName, linkColorValue } from "../../core";
import "./ColorSwatches.css";

const COLOR_LABELS: Record<LinkColorName, string> = {
  red: "赤",
  orange: "橙",
  yellow: "黄",
  green: "緑",
  blue: "青",
  purple: "紫",
  pink: "桃",
  gray: "灰",
};

export function ColorSwatches({
  label,
  value,
  mixed = false,
  autoLabel,
  autoTitle,
  onChange,
}: {
  /** まとまりの名前(読み上げ用) */
  label: string;
  /** 今の色(決まった色の名前か #rrggbb)。undefined は自動 */
  value: string | undefined;
  /** 選んだものの間で色が違う(どれも選んでいない状態で出し、「いろいろ」と添える) */
  mixed?: boolean;
  autoLabel: string;
  autoTitle: string;
  /** 色を選んだ(undefined は自動)。picking は「ほかの色」を動かしている間の変更 */
  onChange(color: string | undefined, picking: boolean): void;
}) {
  const current = mixed ? undefined : value;
  const custom = current !== undefined && !isLinkColorName(current);
  return (
    <div className="link-color-swatches" role="group" aria-label={label}>
      <button
        type="button"
        className={`link-color-auto${!mixed && current === undefined ? " selected" : ""}`}
        title={autoTitle}
        aria-pressed={!mixed && current === undefined}
        onClick={() => onChange(undefined, false)}
      >
        {autoLabel}
      </button>
      {LINK_COLORS.map((name) => (
        <button
          key={name}
          type="button"
          className={`link-color-swatch${current === name ? " selected" : ""}`}
          style={{ background: `var(--link-${name})` }}
          title={COLOR_LABELS[name]}
          aria-label={COLOR_LABELS[name]}
          aria-pressed={current === name}
          onClick={() => onChange(name, false)}
        />
      ))}
      <input
        type="color"
        className={`link-color-custom${custom ? " selected" : ""}`}
        title="ほかの色…"
        aria-label="ほかの色"
        value={current === undefined ? "#888888" : linkColorValue(current)}
        onChange={(e) => onChange(e.target.value, true)}
      />
      {mixed && <span className="link-look-mixed">いろいろ</span>}
    </div>
  );
}
