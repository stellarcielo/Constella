// 機器のループバック(SPEC 4.3)。行を開くと名前・IP・説明を編集できる。
// IP は、キャンバスでは機器の名前の下に出す(SPEC 7.3)。

import { useState } from "react";
import {
  addLoopback,
  checkLogicalIfName,
  type Device,
  ifNameKey,
  type InterfaceChanges,
  type InterfaceInfo,
  logicalIfsOf,
  removeLogicalIf,
  renameLogicalIf,
  updateInterface,
} from "../../core";
import { topologyStore, useTopology } from "../../store";
import { useIfNameFormatter } from "../ifNames";
import { CommitInput, CommitTextarea, Field } from "./fields";

export function LoopbackList({ device }: { device: Device }) {
  const catalog = useTopology((s) => s.catalog);
  const show = useIfNameFormatter();
  const [open, setOpen] = useState<string | null>(null);
  const edit = topologyStore.getState().edit;
  const items = logicalIfsOf(device, "loopback");

  const add = () => {
    let name: string | undefined;
    edit((t) => {
      name = addLoopback(t, device.id, catalog);
    });
    if (name !== undefined) setOpen(name);
  };

  return (
    <section className="inspector-section">
      <div className="inspector-section-head">
        <h3>ループバック</h3>
        <button
          type="button"
          className="inspector-button"
          title="ループバック(Lo0 など)を足す"
          onClick={add}
        >
          ＋ ループバック
        </button>
      </div>
      <ul className="if-list">
        {items.map((name) => {
          const info = device.interfaces.get(name);
          if (!info) return null;
          const isOpen = open !== null && ifNameKey(open) === ifNameKey(name);
          return (
            <li key={name} className={`if-row${isOpen ? " open" : ""}`}>
              <div className="if-row-head">
                <button
                  type="button"
                  className="if-row-toggle"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : name)}
                >
                  <span className="if-name mono">{show(name)}</span>
                  <span className="if-desc mono">{(info.ip ?? []).join(", ") || "IP なし"}</span>
                </button>
              </div>
              {isOpen && (
                <LoopbackEditor
                  device={device}
                  name={name}
                  info={info}
                  onRename={(next) => setOpen(next)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {items.length === 0 && <p className="muted">まだありません</p>}
    </section>
  );
}

function LoopbackEditor({
  device,
  name,
  info,
  onRename,
}: {
  device: Device;
  name: string;
  info: InterfaceInfo;
  onRename(name: string): void;
}) {
  const catalog = useTopology((s) => s.catalog);
  const edit = topologyStore.getState().edit;
  const update = (changes: InterfaceChanges) =>
    edit((t) => updateInterface(t, device.id, name, changes, catalog));
  const rename = (next: string) => {
    let renamed: string | undefined;
    edit((t) => {
      renamed = renameLogicalIf(t, device.id, name, next);
    });
    if (renamed !== undefined) onRename(renamed);
  };

  return (
    <div className="if-editor">
      <Field label="名前">
        <CommitInput
          label="名前"
          monospace
          value={name}
          validate={(v) => checkLogicalIfName(device, v, catalog, name)}
          onCommit={rename}
        />
      </Field>
      <Field label="IP">
        <CommitTextarea
          label="IP アドレス(1 行に 1 つ)"
          monospace
          rows={2}
          placeholder={"10.255.0.1/32\n2001:db8::1/128"}
          value={(info.ip ?? []).join("\n")}
          onCommit={(v) =>
            update({
              ip: v
                .split("\n")
                .map((line) => line.trim())
                .filter((line) => line !== ""),
            })
          }
        />
      </Field>
      <Field label="説明">
        <CommitInput
          label="説明"
          value={info.description ?? ""}
          onCommit={(v) => update({ description: v })}
        />
      </Field>
      <div className="inspector-actions">
        <button
          type="button"
          className="inspector-button danger"
          onClick={() => edit((t) => removeLogicalIf(t, device.id, name))}
        >
          削除
        </button>
      </div>
    </div>
  );
}
