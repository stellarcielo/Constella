// 図に置くテキスト(SPEC 4.3 の notes・7.7)。説明の文字を、好きな位置(左上)に置く。
// テキストは配列で持ち、GUI では内部の識別子(uid)で指す(書き出しは、何番目のマップかで対応させる)。

import { createUid } from "./topology";
import type { Note, NoteSize, Position, Topology } from "./types";

/** テキストの字の大きさ(px。Canvas.css の .note-node と合わせる) */
export const NOTE_FONT_SIZES: Record<NoteSize, number> = { small: 11, medium: 14, large: 20 };
/** 1 行の高さ(字の大きさに対して) */
export const NOTE_LINE_HEIGHT = 1.35;
/** 文字のまわりの余白(うすい背景の分。左右・上下) */
export const NOTE_PADDING = { x: 6, y: 3 };

/** 字の大きさ(省けば medium) */
export function noteFontSize(note: Pick<Note, "size">): number {
  return NOTE_FONT_SIZES[note.size ?? "medium"];
}

/** テキストの行(末尾の改行は 1 行として数えない) */
export function noteLines(text: string): string[] {
  const lines = text.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** テキストの大きさの見積もり(背景の余白を含む。全角は字の大きさ、半角はその 0.6 倍) */
export function noteBoxSize(note: Pick<Note, "text" | "size">): { width: number; height: number } {
  const size = noteFontSize(note);
  const lines = noteLines(note.text);
  const width = Math.max(
    0,
    ...lines.map((line) => {
      let w = 0;
      for (const ch of line) w += (ch.codePointAt(0) ?? 0) >= 0x2e80 ? size : size * 0.6;
      return w;
    }),
  );
  return {
    width: width + 2 * NOTE_PADDING.x,
    height: lines.length * size * NOTE_LINE_HEIGHT + 2 * NOTE_PADDING.y,
  };
}

export function findNote(t: Topology, uid: string): Note | undefined {
  return t.notes.find((n) => n.uid === uid);
}

/** テキストを足す(位置は整数に丸める)。足したテキストの uid を返す */
export function addNote(t: Topology, at: Position, text: string, size?: NoteSize): string {
  const uid = createUid();
  const note: Note = { uid, text, x: Math.round(at.x), y: Math.round(at.y), extra: {} };
  if (size !== undefined) note.size = size;
  t.notes.push(note);
  return uid;
}

/** 文字と大きさを変える(size に undefined を渡すと既定の大きさに戻す) */
export function updateNote(
  t: Topology,
  uid: string,
  patch: { text?: string; size?: NoteSize | undefined },
): void {
  const note = findNote(t, uid);
  if (!note) return;
  if (patch.text !== undefined) note.text = patch.text;
  if ("size" in patch) {
    if (patch.size === undefined || patch.size === "medium") delete note.size;
    else note.size = patch.size;
  }
}

export function removeNotes(t: Topology, uids: Iterable<string>): void {
  const removed = new Set(uids);
  if (removed.size === 0) return;
  t.notes = t.notes.filter((n) => !removed.has(n.uid));
}

/** テキストを動かす(左上の位置。整数に丸める) */
export function moveNotes(t: Topology, positions: Iterable<[string, Position]>): void {
  for (const [uid, at] of positions) {
    const note = findNote(t, uid);
    if (!note) continue;
    note.x = Math.round(at.x);
    note.y = Math.round(at.y);
  }
}
