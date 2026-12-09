// キャンバス上のデバイス(アイコン + ラベル)。ポートが多いため接続点のハンドルは表示しない(SPEC 7.3)。

import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import {
  DIFF_SYMBOLS,
  expandIfName,
  type GuestKind,
  type NodeDiffMark,
  nodeDiffLines,
  type Role,
  type Severity,
  MOVED_SYMBOL,
  type MovedNode,
} from "../../core";
import { ModelIcon } from "../../icons/ModelIcon";
import { GUEST_LABELS } from "../../icons/roles";
import { useUi } from "../../store";

export type DeviceNodeData = {
  label: string;
  role: Role;
  /** モデルのアイコン(SPEC 5.1。無ければ role のアイコン) */
  icon?: string;
  /** ツールチップに出すモデル名 */
  modelName?: string;
  /** ゲストなら種類(アイコンに VM / CT の印を付ける) */
  guest?: GuestKind;
  /** ツールチップに出すホストと VMID */
  host?: string;
  vmid?: number;
  /** 名前の下に出す行(ホストの bond などの IP。「IP」を表示するときだけ。フェーズ4-3 Q1) */
  ipLines?: string[];
  /** そのデバイスに関する問題のうち、いちばん重いもの */
  problem?: Severity;
  /** Git の差分表示の印(SPEC 7.8) */
  diff?: NodeDiffMark;
  /** 動かした(Git の差分表示。前・今の座標) */
  moved?: MovedNode;
};

export type DeviceNodeType = Node<DeviceNodeData, "device">;

/** ノードの幅(CSS と合わせる)。ドロップ位置をアイコンの中心にするために使う */
export const DEVICE_NODE_WIDTH = 96;
export const DEVICE_ICON_BOX = 52;

/** アイコンに重ねる印(Proxmox VE の画面と同じく、コンテナは CT) */
const GUEST_BADGES: Record<GuestKind, string> = { vm: "VM", container: "CT" };

/**
 * ツールチップ。「web01(Virtual Machine)」の下に、ゲストならホストと VMID を、差分の印があれば変わった項目を添える
 */
function tooltip(id: string, data: DeviceNodeData, longIfNames: boolean): string {
  const lines = [data.modelName ? `${id}(${data.modelName})` : id];
  if (data.guest) {
    const where = data.host ? `${data.host} の上の ` : "";
    lines.push(`${where}${GUEST_LABELS[data.guest]}`);
  }
  if (data.vmid !== undefined) lines.push(`VMID ${data.vmid}`);
  lines.push(
    ...nodeDiffLines(data.diff, "device", {
      ifName: longIfNames ? expandIfName : undefined,
      moved: data.moved,
    }),
  );
  return lines.join("\n");
}

export function DeviceNode({ id, data, selected }: NodeProps<DeviceNodeType>) {
  const showIp = useUi((s) => s.view.showIp);
  const longIfNames = useUi((s) => s.view.longIfNames);
  const classes = [
    "device-node",
    selected && "selected",
    data.problem && `problem-${data.problem}`,
    data.diff && `diff-${data.diff.kind}`,
  ];
  return (
    <div className={classes.filter(Boolean).join(" ")} title={tooltip(id, data, longIfNames)}>
      <div className={`device-node-icon role-icon role-${data.role}`}>
        <ModelIcon role={data.role} icon={data.icon} size={34} />
        {data.guest && <span className="device-guest-badge">{GUEST_BADGES[data.guest]}</span>}
        {data.diff && (
          <span className={`node-diff-badge ${data.diff.kind}`} aria-hidden="true">
            {DIFF_SYMBOLS[data.diff.kind]}
          </span>
        )}
        {data.moved && (
          <span className="node-move-badge" aria-hidden="true">
            {MOVED_SYMBOL}
          </span>
        )}
      </div>
      <div className="device-node-label">{data.label}</div>
      {showIp && data.ipLines && data.ipLines.length > 0 && (
        <div className="device-node-ips">
          {data.ipLines.map((line) => (
            <div key={line} className="device-node-ip">
              {line}
            </div>
          ))}
        </div>
      )}
      {/* React Flow は線を描くのにハンドルが必要。線は中心同士を結ぶので見えないようにしておく */}
      <Handle
        type="target"
        position={Position.Top}
        isConnectable={false}
        className="device-handle"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="device-handle"
      />
    </div>
  );
}
