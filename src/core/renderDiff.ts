// 書き出し(render.ts)に描く、Git の差分の印・ゴースト・凡例(SPEC 7.8)。キャンバスの印と同じ見た目にする
// (色はライトのテーマ。App.css の --diff-* と合わせる)。差分を出しているときの書き出しだけで使う。

import type { DiffCounts } from "./diff";
import type { Scene } from "./diffGhostScene";
import { GHOST_ICON_BOX, GHOST_NODE_WIDTH } from "./diffGhostScene";
import type { DiffMarkKind, DiffMarks } from "./diffMarks";
import { DIFF_SYMBOLS, MOVED_SYMBOL } from "./diffText";
import { estimateNameWidth } from "./linkGeometry";
import { BRIDGE_BOX } from "./bridges";
import { NOTE_LINE_HEIGHT, NOTE_PADDING } from "./notes";

/** 差分の色(App.css のライトテーマの --diff-* と合わせる) */
export const DIFF_COLORS = {
  added: "#009e73",
  changed: "#b95ba4",
  removed: "#7d8590",
  moved: "#1a8fb8",
} as const;

/** 書き出しに描く差分 */
export interface RenderDiff {
  marks: DiffMarks;
  /** 消えたもの(前の版の位置。隠しているものは hidden) */
  ghosts: Scene;
  legend: DiffLegend;
}

/** 図の下に付ける凡例 */
export interface DiffLegend {
  /** 比べた相手(「最後のコミット a1b2c3d 2026-12-05 14:03 件名」、CLI でファイルどうしならファイル名) */
  base: string;
  counts: DiffCounts;
  /** 位置の変更の数(件数には入れない) */
  positions: number;
}

/** 図の範囲を広げる */
export interface BoundsLike {
  add(x0: number, y0: number, x1: number, y1: number): void;
}

const FONT = '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Segoe UI", sans-serif';
const n = (v: number) => String(Math.round(v * 10) / 10);
const xml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 半透明の太い線を、線の下に敷く(増えたは実線、変わったは長めの破線) */
export function linkHalo(path: string, kind: DiffMarkKind, width: number): string {
  const dash = kind === "changed" ? ' stroke-dasharray="12 6"' : "";
  const opacity = kind === "changed" ? 0.4 : 0.3;
  return (
    `<path d="${path}" fill="none" stroke="${DIFF_COLORS[kind]}" stroke-opacity="${opacity}" ` +
    `stroke-width="${width}" stroke-linejoin="round"${dash}/>`
  );
}

/** 箱の外側の枠(増えたは実線、変わったは破線)。offset だけ外に描く */
export function boxOutline(
  box: { x: number; y: number; width: number; height: number; rx: number },
  kind: DiffMarkKind,
  offset: number,
  bounds: BoundsLike,
): string {
  const x = box.x - offset;
  const y = box.y - offset;
  const width = box.width + offset * 2;
  const height = box.height + offset * 2;
  bounds.add(x - 1, y - 1, x + width + 1, y + height + 1);
  const dash = kind === "changed" ? ' stroke-dasharray="5 3"' : "";
  return (
    `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" ` +
    `rx="${n(box.rx + offset)}" fill="none" stroke="${DIFF_COLORS[kind]}" stroke-width="2"${dash}/>`
  );
}

/** 小さな記号の印(左上の角を (x, y) に)。filled は色で塗り、そうでなければ枠だけ */
export function diffBadge(
  x: number,
  y: number,
  symbol: string,
  color: string,
  bounds: BoundsLike,
  filled = true,
): string {
  const size = 14;
  bounds.add(x, y, x + size, y + size);
  return (
    `<rect x="${n(x)}" y="${n(y)}" width="${size}" height="${size}" rx="4" ` +
    (filled ? `fill="${color}" stroke="#ffffff"/>` : `fill="#ffffff" stroke="${color}"/>`) +
    `<text x="${n(x + size / 2)}" y="${n(y + size / 2 + 3.5)}" text-anchor="middle" ` +
    `font-family="${xml(FONT)}" font-size="10" font-weight="700" fill="${filled ? "#ffffff" : color}">` +
    `${symbol}</text>`
  );
}

/** 増えた・変わったの印(左上の角に) */
export function kindBadge(x: number, y: number, kind: DiffMarkKind, bounds: BoundsLike): string {
  return diffBadge(x, y, DIFF_SYMBOLS[kind], DIFF_COLORS[kind], bounds);
}

/** 動かしたの印(左下の角に) */
export function movedBadge(x: number, y: number, bounds: BoundsLike): string {
  return diffBadge(x, y, MOVED_SYMBOL, DIFF_COLORS.moved, bounds, false);
}

const removed = DIFF_COLORS.removed;
const ghostText = (x: number, y: number, text: string, size: number, anchor = "middle") =>
  `<text x="${n(x)}" y="${n(y)}" text-anchor="${anchor}" font-family="${xml(FONT)}" ` +
  `font-size="${size}" fill="${removed}" text-decoration="line-through" xml:space="preserve">` +
  `${xml(text)}</text>`;
const dashedRect = (x: number, y: number, width: number, height: number, rx: number) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" rx="${rx}" ` +
  `fill="none" stroke="${removed}" stroke-width="1.5" stroke-dasharray="5 4" stroke-opacity="0.85"/>`;

/**
 * 消えたもの(前の版の位置に、薄い破線)。グループの枠・線・テキスト・機器と箱の順に重ねる。
 * 隠しているもの・飛び先表示の 2 台の間の線(キャンバスでは選んだときだけ描く)は描かない
 */
export function ghostsSvg(scene: Scene, bounds: BoundsLike): string {
  const parts: string[] = [];
  for (const group of scene.groups) {
    const { x, y, width, height } = group;
    bounds.add(x - 7, y - 7, x + width, y + height);
    parts.push(
      dashedRect(x, y, width, height, 10) +
        ghostText(x + 14, y + 16, group.title, 11, "start") +
        diffBadge(x - 7, y - 7, DIFF_SYMBOLS.removed, removed, bounds),
    );
  }
  for (const link of scene.links) {
    if (link.hidden || link.jump) continue;
    bounds.add(
      Math.min(link.from.x, link.to.x),
      Math.min(link.from.y, link.to.y),
      Math.max(link.from.x, link.to.x),
      Math.max(link.from.y, link.to.y),
    );
    parts.push(
      `<line x1="${n(link.from.x)}" y1="${n(link.from.y)}" x2="${n(link.to.x)}" y2="${n(link.to.y)}" ` +
        `stroke="${removed}" stroke-width="2" stroke-dasharray="6 5" stroke-opacity="0.75"/>`,
    );
  }
  for (const note of scene.notes) {
    const { x, y, width, height, fontSize } = note;
    bounds.add(x - 9, y - 7, x + width, y + height);
    const lineHeight = fontSize * NOTE_LINE_HEIGHT;
    parts.push(
      dashedRect(x, y, width, height, 3) +
        note.lines
          .map((line, i) =>
            ghostText(
              x + NOTE_PADDING.x,
              y + NOTE_PADDING.y + lineHeight * (i + 0.5) + fontSize * 0.35,
              line,
              fontSize,
              "start",
            ),
          )
          .join("") +
        diffBadge(x - 9, y - 7, DIFF_SYMBOLS.removed, removed, bounds),
    );
  }
  for (const node of scene.nodes) {
    if (node.hidden) continue;
    const { x, y } = node.position;
    const device = node.kind === "device";
    const box = device
      ? {
          x: x + (GHOST_NODE_WIDTH - GHOST_ICON_BOX) / 2,
          y,
          width: GHOST_ICON_BOX,
          height: GHOST_ICON_BOX,
          rx: 12,
        }
      : { x: x + (GHOST_NODE_WIDTH - BRIDGE_BOX.width) / 2, y, ...BRIDGE_BOX, rx: 6 };
    const labelY = device ? y + GHOST_ICON_BOX + 16 : y + BRIDGE_BOX.height / 2 + 4;
    const half = estimateNameWidth(node.label) / 2;
    bounds.add(box.x - 9, box.y - 6, box.x + box.width, box.y + box.height);
    bounds.add(
      x + GHOST_NODE_WIDTH / 2 - half,
      labelY - 12,
      x + GHOST_NODE_WIDTH / 2 + half,
      labelY + 4,
    );
    parts.push(
      dashedRect(box.x, box.y, box.width, box.height, box.rx) +
        ghostText(x + GHOST_NODE_WIDTH / 2, labelY, node.label, 12) +
        diffBadge(box.x - 9, box.y - 6, DIFF_SYMBOLS.removed, removed, bounds),
    );
  }
  return parts.join("");
}

/** 凡例の行の高さと余白 */
const LEGEND = { line: 18, padding: 10, gap: 16 };

/**
 * 図の下の凡例(比べた相手・件数・記号の意味)。left, top は凡例の左上
 */
export function legendSvg(
  legend: DiffLegend,
  left: number,
  top: number,
  bounds: BoundsLike,
): string {
  const { counts } = legend;
  const countText =
    `増えた ${counts.added}・消えた ${counts.removed}・変わった ${counts.changed}` +
    (legend.positions > 0 ? `・位置 ${legend.positions}` : "");
  const lines = [`${legend.base} と比べた差分`, countText];
  const keys: { symbol: string; color: string; text: string; filled: boolean }[] = [
    { symbol: DIFF_SYMBOLS.added, color: DIFF_COLORS.added, text: "増えた", filled: true },
    { symbol: DIFF_SYMBOLS.changed, color: DIFF_COLORS.changed, text: "変わった", filled: true },
    {
      symbol: DIFF_SYMBOLS.removed,
      color: DIFF_COLORS.removed,
      text: "消えた(前の位置に破線)",
      filled: true,
    },
    { symbol: MOVED_SYMBOL, color: DIFF_COLORS.moved, text: "動かした", filled: false },
  ];
  const keyWidths = keys.map((k) => 20 + estimateNameWidth(k.text) + LEGEND.gap);
  const width =
    Math.max(
      ...lines.map((line) => estimateNameWidth(line)),
      keyWidths.reduce((a, b) => a + b, 0),
    ) +
    LEGEND.padding * 2;
  const height = LEGEND.line * 3 + LEGEND.padding * 2;
  bounds.add(left, top, left + width, top + height);
  const text = (x: number, y: number, value: string, color: string, bold = false) =>
    `<text x="${n(x)}" y="${n(y)}" font-family="${xml(FONT)}" font-size="12"${bold ? ' font-weight="600"' : ""} ` +
    `fill="${color}">${xml(value)}</text>`;
  const row = (i: number) => top + LEGEND.padding + LEGEND.line * i + 13;
  let x = left + LEGEND.padding;
  const keySvg = keys
    .map((k, i) => {
      const at = x;
      x += keyWidths[i] ?? 0;
      return (
        diffBadge(at, row(2) - 11, k.symbol, k.color, bounds, k.filled) +
        text(at + 20, row(2), k.text, "#646b75")
      );
    })
    .join("");
  return (
    `<g>` +
    `<rect x="${n(left)}" y="${n(top)}" width="${n(width)}" height="${n(height)}" rx="6" ` +
    `fill="#f6f7f9" stroke="#d9dce1"/>` +
    text(left + LEGEND.padding, row(0), lines[0] ?? "", "#1f2328", true) +
    text(left + LEGEND.padding, row(1), lines[1] ?? "", "#646b75") +
    keySvg +
    `</g>`
  );
}
