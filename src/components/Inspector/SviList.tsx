// 機器の SVI(親の無い VLAN インターフェース。SPEC 4.3)。行を開くと名前・VLAN ID・IP・説明を編集できる。
// IP は、キャンバスでは機器の名前の下に出す(SPEC 7.3)。

import { useState } from "react";
import {
  addSvi,
  checkLogicalIfName,
  type Device,
  ifNameKey,
  type InterfaceChanges,
  type InterfaceInfo,
  nextSviVlan,
  removeLogicalIf,
  renameLogicalIf,
  svisOf,
  updateInterface,
  vlanInterface,
} from "../../core";
import { topologyStore, useTopology } from "../../store";
import { useIfNameFormatter } from "../ifNames";
import { CommitInput, CommitTextarea, Field } from "./fields";

const vidError = (value: string): string | undefined =>
  /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 4094
    ? undefined
    : "1〜4094 の整数を入力してください";

export function SviList({ device }: { device: Device }) {
  const catalog = useTopology((s) => s.catalog);
  const show = useIfNameFormatter();
  const [open, setOpen] = useState<string | null>(null);
  const edit = topologyStore.getState().edit;
  const items = svisOf(device);

  const add = () => {
    const vid = nextSviVlan(device);
    let name: string | undefined;
    edit((t) => {
      name = addSvi(t, device.id, vid, catalog);
    });
    if (name !== undefined) setOpen(name);
  };

  return (
    <section className="inspector-section">
      <div className="inspector-section-head">
        <h3>SVI</h3>
        <button
          type="button"
          className="inspector-button"
          title="VLAN の IP(SVI。Vlan10 など)を足す"
          onClick={add}
        >
          ＋ SVI
        </button>
      </div>
      <ul className="if-list">
        {items.map((name) => {
          const info = device.interfaces.get(name);
          if (!info) return null;
          const isOpen = open !== null && ifNameKey(open) === ifNameKey(name);
          const { vid } = vlanInterface(name, info);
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
                  <span className="if-meta">VLAN {vid ?? "?"}</span>
                  <span className="if-desc mono">{(info.ip ?? []).join(", ") || "IP なし"}</span>
                </button>
              </div>
              {isOpen && (
                <SviEditor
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

function SviEditor({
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
  const { vid } = vlanInterface(name, info);
  /** 名前が Vlan10 の形(VLAN ID を名前で表す)なら名前を変え、できなければ vlan に書く */
  const applyVid = (next: number) => {
    const named = /^(vlan|vl)\d+$/i.exec(name);
    const renamed = named ? `${named[1]}${next}` : undefined;
    if (
      info.vlan === undefined &&
      renamed !== undefined &&
      checkLogicalIfName(device, renamed, catalog, name) === undefined
    ) {
      rename(renamed);
    } else {
      update({ vlan: next });
    }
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
      <Field label="VLAN ID">
        <CommitInput
          label="VLAN ID"
          monospace
          value={vid === undefined ? "" : String(vid)}
          validate={vidError}
          onCommit={(v) => applyVid(Number(v))}
        />
      </Field>
      <Field label="IP">
        <CommitTextarea
          label="IP アドレス(1 行に 1 つ)"
          monospace
          rows={2}
          placeholder={"192.168.10.1/24\n2001:db8:10::1/64"}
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
