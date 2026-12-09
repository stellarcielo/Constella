// キャンバスに置くテキスト(SPEC 7.7)。左上をノードの位置にして、うすい背景を付けて描く(改行・行頭の空白もそのまま)。
// 選択モードでダブルクリックすると、その場で書き換える(Enter で改行、⌘Enter か外のクリックで確定、Esc で取り消し)。
// 空にして確定すると、そのテキストを消す。置いたばかりのテキストは、文字をすべて選んだ状態で書き換えを始め、
// Esc で取り消すと消す。

import type { Node, NodeProps } from "@xyflow/react";
import { type KeyboardEvent, useLayoutEffect, useRef } from "react";
import {
  changeDetailLines,
  DIFF_SYMBOLS,
  DIFF_TOOLTIP_HEADER,
  type GroupDiffMark,
  NOTE_FONT_SIZES,
  type NoteSize,
} from "../../core";
import { topologyStore, uiStore, useUi } from "../../store";

export type NoteNodeData = {
  /** テキストの内部の識別子 */
  uid: string;
  text: string;
  size: NoteSize;
  /** Git の差分表示の印(SPEC 7.8) */
  diff?: GroupDiffMark;
};

export type NoteNodeType = Node<NoteNodeData, "note">;

/** 書き換える欄の、いちばん狭い幅(px) */
const EDITOR_MIN_WIDTH = 120;
/** 書き換える欄にフォーカスを入れるのを試す回数(フレームごと) */
const FOCUS_TRIES = 30;

export function NoteNode({ data, selected }: NodeProps<NoteNodeType>) {
  const editing = useUi((s) => (s.editingNote?.uid === data.uid ? s.editingNote : undefined));
  const selecting = useUi((s) => s.mode === "select");
  const fontSize = NOTE_FONT_SIZES[data.size];
  if (editing) {
    return <NoteEditor uid={data.uid} text={data.text} fresh={editing.fresh} fontSize={fontSize} />;
  }
  const classes = [
    "note-node",
    selected && "selected",
    data.text === "" && "empty",
    data.diff && `diff-${data.diff.kind}`,
  ];
  const title = [selecting ? "ダブルクリックで書き換え" : undefined, ...noteDiffLines(data.diff)]
    .filter((line): line is string => line !== undefined)
    .join("\n");
  return (
    <div
      className={classes.filter(Boolean).join(" ")}
      style={{ fontSize }}
      title={title || undefined}
      onDoubleClick={() => {
        if (selecting) uiStore.getState().setEditingNote({ uid: data.uid, fresh: false });
      }}
    >
      {data.text === "" ? "(空のテキスト)" : data.text}
      {data.diff && (
        <span
          className={`node-diff-badge${data.diff.kind === "changed" ? " changed" : ""}`}
          aria-hidden="true"
        >
          {DIFF_SYMBOLS[data.diff.kind]}
        </span>
      )}
    </div>
  );
}

/** テキストのツールチップに足す行(印が無ければ空) */
function noteDiffLines(mark: GroupDiffMark | undefined): string[] {
  if (!mark) return [];
  if (mark.kind === "added") return [`${DIFF_TOOLTIP_HEADER} 増えたテキスト`];
  return [DIFF_TOOLTIP_HEADER, ...changeDetailLines(mark.fields)];
}

/** 文字に合わせて、欄の幅と高さを広げる */
function fit(el: HTMLTextAreaElement): void {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
  el.style.width = "auto";
  el.style.width = `${Math.max(el.scrollWidth, EDITOR_MIN_WIDTH)}px`;
}

function NoteEditor({
  uid,
  text,
  fresh,
  fontSize,
}: {
  uid: string;
  text: string;
  fresh: boolean;
  fontSize: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // 確定・取り消しは 1 回だけ(Esc で閉じたあとの blur で、もう一度確定しない)
  const done = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    fit(el);
    // 置いたばかりのノードは、React Flow が大きさを測るまで見えない(フォーカスできない)ので、
    // フォーカスできるまでフレームごとに試す
    let frame = 0;
    let tries = 0;
    const focus = () => {
      el.focus();
      if (document.activeElement !== el && tries++ < FOCUS_TRIES) {
        frame = requestAnimationFrame(focus);
        return;
      }
      if (fresh) el.select();
      else el.setSelectionRange(el.value.length, el.value.length);
    };
    focus();
    return () => cancelAnimationFrame(frame);
  }, [fresh]);

  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    const value = (ref.current?.value ?? text).replace(/\s+$/, "");
    uiStore.getState().setEditingNote(undefined);
    const store = topologyStore.getState();
    if (!commit) {
      // 置いたばかりのテキストを取り消したら消す
      if (fresh) store.deleteElements({ notes: [uid] });
      return;
    }
    if (value.trim() === "") store.deleteElements({ notes: [uid] });
    else store.updateNote(uid, { text: value });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Esc で選択モードに戻すなど、アプリのキー操作に回さない
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      finish(true);
    }
  };
  return (
    <textarea
      ref={ref}
      className="note-editor nodrag nopan nowheel"
      aria-label="テキスト"
      defaultValue={text}
      wrap="off"
      spellCheck={false}
      style={{ fontSize }}
      onInput={(e) => fit(e.currentTarget)}
      onKeyDown={onKeyDown}
      onBlur={() => finish(true)}
    />
  );
}
