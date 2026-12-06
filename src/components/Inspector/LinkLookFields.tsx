// リンクの線の見た目の欄(SPEC 4.3 の color・width・line、7.3)。1 本のリンクのインスペクタと、複数選択の
// インスペクタ(選んだリンクすべてに付ける)で使う。「自動」は、その項目を YAML から消す(media から決める)。
// 選んだリンクで値が違う項目は、どれも選んでいない状態で出す。

import {
  isLinkColorName,
  LINE_STYLES,
  type LineStyle,
  LINK_COLORS,
  type LinkColorName,
  type Link,
  type LinkChanges,
  linkColorValue,
  LINK_WIDTHS,
  type LinkWidth,
  updateLinks,
} from "../../core";
import { topologyStore } from "../../store";
import { Field } from "./fields";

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

const LINE_LABELS: Record<LineStyle, string> = { solid: "実線", dashed: "破線", dotted: "点線" };

/** 太さの欄で選べるもの(ふつうは書かない) */
const WIDTH_CHOICES: { value: LinkWidth | ""; label: string }[] = [
  { value: "thin", label: "細い" },
  { value: "", label: "ふつう" },
  { value: "thick", label: "太い" },
];

/** 「値がいろいろ」を表す */
const MIXED = "mixed";

/** すべてのリンクで同じ値なら、その値。違えば MIXED */
function shared<T>(values: readonly T[]): T | typeof MIXED {
  return values.every((v) => v === values[0]) ? values[0] : MIXED;
}

export function LinkLookFields({ links }: { links: readonly Link[] }) {
  if (links.length === 0) return null;
  const ids = links.map((l) => l.id);
  const apply = (changes: LinkChanges, coalesce?: string) =>
    topologyStore
      .getState()
      .edit((t) => updateLinks(t, ids, changes), coalesce ? { coalesce } : undefined);
  const color = shared(links.map((l) => l.color));
  // width: normal は書かないのと同じ
  const width = shared(links.map((l) => (l.width === "normal" ? undefined : l.width)));
  const line = shared(links.map((l) => l.line));
  const custom = color !== MIXED && color !== undefined && !isLinkColorName(color);

  return (
    <>
      <Field label="線の色">
        <div className="link-color-swatches" role="group" aria-label="線の色">
          <button
            type="button"
            className={`link-color-auto${color === undefined ? " selected" : ""}`}
            title="media(線の種類)に合わせる"
            aria-pressed={color === undefined}
            onClick={() => apply({ color: undefined })}
          >
            自動
          </button>
          {LINK_COLORS.map((name) => (
            <button
              key={name}
              type="button"
              className={`link-color-swatch${color === name ? " selected" : ""}`}
              style={{ background: `var(--link-${name})` }}
              title={COLOR_LABELS[name]}
              aria-label={COLOR_LABELS[name]}
              aria-pressed={color === name}
              onClick={() => apply({ color: name })}
            />
          ))}
          {/* ほかの色(#rrggbb)。動かしている間の変更は、取り消しの 1 回にまとめる */}
          <input
            type="color"
            className={`link-color-custom${custom ? " selected" : ""}`}
            title="ほかの色…"
            aria-label="ほかの色"
            value={
              custom
                ? color
                : color !== MIXED && color !== undefined
                  ? linkColorValue(color)
                  : "#888888"
            }
            onChange={(e) => apply({ color: e.target.value }, `link-color:${ids.join(",")}`)}
          />
          {color === MIXED && <span className="link-look-mixed">いろいろ</span>}
        </div>
      </Field>
      <Field label="線の太さ">
        <select
          className="field-input"
          aria-label="線の太さ"
          value={width === MIXED ? MIXED : (width ?? "")}
          onChange={(e) => {
            const value = e.target.value;
            e.currentTarget.blur();
            if (value === MIXED) return;
            apply({ width: LINK_WIDTHS.find((w) => w === value) });
          }}
        >
          {width === MIXED && <option value={MIXED}>いろいろ</option>}
          {WIDTH_CHOICES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="線の種類">
        <select
          className="field-input"
          aria-label="線の種類"
          value={line === MIXED ? MIXED : (line ?? "")}
          onChange={(e) => {
            const value = e.target.value;
            e.currentTarget.blur();
            if (value === MIXED) return;
            apply({ line: LINE_STYLES.find((s) => s === value) });
          }}
        >
          {line === MIXED && <option value={MIXED}>いろいろ</option>}
          <option value="">自動(media に合わせる)</option>
          {LINE_STYLES.map((style) => (
            <option key={style} value={style}>
              {LINE_LABELS[style]}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}
