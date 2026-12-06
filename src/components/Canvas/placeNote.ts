// テキストを置く(SPEC 7.7)。パレットからのドロップと、何も無い所の右クリックのメニューから使う。

import { NOTE_FONT_SIZES, NOTE_PADDING, type Position } from "../../core";
import { topologyStore, uiStore } from "../../store";

/** 背景の点の間隔。グリッドを使うときは、アイコンの中心(テキストは左上)をこの方眼に合わせる(SPEC 7.4) */
export const GRID = 20;

/** 置いたばかりのテキストの文字(すべて選んだ状態で書き換えを始めるので、打てば置き換わる) */
const PLACEHOLDER = "テキスト";

/**
 * point(フロー座標)にテキストを置いて選び、すぐ書き換えを始める。書き始めの文字がその辺りに来るよう、
 * 左上を余白と字の高さの半分だけずらす。グリッドを使うときは、左上を方眼に合わせる
 */
export function placeNote(point: Position): void {
  const half = NOTE_FONT_SIZES.medium / 2;
  let at = { x: point.x - NOTE_PADDING.x, y: point.y - NOTE_PADDING.y - half };
  if (uiStore.getState().view.snapToGrid) {
    at = { x: Math.round(at.x / GRID) * GRID, y: Math.round(at.y / GRID) * GRID };
  }
  const store = topologyStore.getState();
  const uid = store.addNote(at, PLACEHOLDER);
  // 書き換えは選択モードで行う
  uiStore.getState().setMode("select");
  store.setSelection({ devices: [], links: [], notes: [uid] });
  uiStore.getState().setEditingNote({ uid, fresh: true });
}
