// ポートと bond の VLAN の設定(mode・vlan・vlans。SPEC 4.3)の欄。

import {
  checkVlanList,
  INTERFACE_MODES,
  type InterfaceChanges,
  type InterfaceInfo,
  type InterfaceMode,
} from "../../core";
import { CommitInput, Field } from "./fields";

const isMode = (value: string): value is InterfaceMode =>
  (INTERFACE_MODES as readonly string[]).includes(value);

const vlanError = (value: string): string | undefined =>
  value === "" || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 4094)
    ? undefined
    : "1〜4094 の整数を入力してください";

/** 空にすると許可 VLAN を消す */
const vlansError = (value: string): string | undefined =>
  value === "" ? undefined : checkVlanList(value);

export function VlanModeFields({
  info,
  update,
}: {
  info?: InterfaceInfo;
  update(changes: InterfaceChanges): void;
}) {
  const mode = info?.mode;
  return (
    <>
      <Field label="モード">
        <select
          className="field-input"
          aria-label="モード"
          value={mode ?? ""}
          onChange={(e) => {
            const value = e.target.value;
            e.currentTarget.blur();
            update({ mode: isMode(value) ? value : undefined });
          }}
        >
          <option value="">指定なし</option>
          {INTERFACE_MODES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </Field>
      {(mode === "access" || info?.vlan !== undefined) && (
        <Field label="VLAN">
          <CommitInput
            label="VLAN"
            monospace
            placeholder="1〜4094"
            value={info?.vlan?.toString() ?? ""}
            validate={vlanError}
            onCommit={(v) => update({ vlan: v === "" ? undefined : Number(v) })}
          />
        </Field>
      )}
      {(mode === "trunk" || info?.vlans !== undefined) && (
        <Field label="許可 VLAN">
          <CommitInput
            label="許可 VLAN"
            monospace
            placeholder="10,20,100-110"
            value={info?.vlans ?? ""}
            validate={vlansError}
            onCommit={(v) => update({ vlans: v })}
          />
        </Field>
      )}
    </>
  );
}
