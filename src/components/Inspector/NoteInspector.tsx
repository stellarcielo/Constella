// テキストのインスペクタ(SPEC 7.7): 文字(複数行)と大きさ。空にして確定すると、そのテキストを消す。

import { type Note, NOTE_SIZES, type NoteSize } from "../../core";
import { topologyStore, useTopology } from "../../store";
import { CommitTextarea, Field } from "./fields";
import { IssueList } from "./IssueList";

const SIZE_LABELS: Record<NoteSize, string> = { small: "小", medium: "中", large: "大" };

const isSize = (value: string): value is NoteSize =>
  (NOTE_SIZES as readonly string[]).includes(value);

export function NoteInspector({ note }: { note: Note }) {
  const topology = useTopology((s) => s.topology);
  const issues = useTopology((s) => s.issues);
  const index = topology.notes.findIndex((n) => n.uid === note.uid);
  const noteIssues = issues.filter((i) => i.target.kind === "note" && i.target.index === index);
  const store = topologyStore.getState();
  return (
    <>
      <header className="inspector-header">
        <div className="inspector-heading">
          <div className="inspector-title">テキスト</div>
          <div className="inspector-subtitle">キャンバスでダブルクリックしても書き換えられます</div>
        </div>
      </header>

      <IssueList issues={noteIssues} />

      <section className="inspector-section">
        <Field label="文字">
          <CommitTextarea
            label="テキストの文字"
            value={note.text}
            rows={4}
            onCommit={(text) => {
              if (text === "") store.deleteElements({ notes: [note.uid] });
              else store.updateNote(note.uid, { text });
            }}
          />
        </Field>
        <Field label="大きさ">
          <select
            className="field-input"
            aria-label="テキストの大きさ"
            value={note.size ?? "medium"}
            onChange={(e) => {
              const value = e.target.value;
              e.currentTarget.blur();
              if (isSize(value)) store.updateNote(note.uid, { size: value });
            }}
          >
            {NOTE_SIZES.map((size) => (
              <option key={size} value={size}>
                {SIZE_LABELS[size]}
              </option>
            ))}
          </select>
        </Field>
      </section>

      <section className="inspector-actions">
        <button
          type="button"
          className="inspector-button danger"
          onClick={() => store.deleteElements({ notes: [note.uid] })}
        >
          このテキストを削除
        </button>
      </section>
    </>
  );
}
