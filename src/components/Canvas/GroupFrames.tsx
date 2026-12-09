// グループの枠(SPEC 4.3・フェーズ3-1)とホストの枠(SPEC 4.6・フェーズ4-1)。
// メンバーの機器を囲む四角を、機器の今の位置から描く(ドラッグ中も追従する)。
// 枠は線や機器より後ろ、ラベルは線より手前・機器より後ろに描き、ラベルのクリックでメンバーをまとめて選択する
// (グループの枠なら、そのグループも選んでインスペクタに出す。選んだグループの枠は強調する。SPEC 7.5)。
// ラベルの右クリックでは、メンバーを選んで右クリックのメニューを出す(SPEC 7.6)。
// ReactFlow の子として置く(フローの座標変換を使うため)。

import { EdgeLabelRenderer, useNodes, ViewportPortal } from "@xyflow/react";
import {
  changeDetailLines,
  DIFF_SYMBOLS,
  DIFF_TOOLTIP_HEADER,
  type Frame,
  type GroupDiffMark,
  groupFrames,
  groupKindFilter,
  groupTitle,
  hostFrameTitle,
  type Position,
} from "../../core";
import {
  marksFor,
  type Selection,
  topologyStore,
  uiStore,
  useDiff,
  useTopology,
  useUi,
} from "../../store";
import { openContextMenu } from "../ContextMenu/open";
import type { CanvasNode } from "./nodes";

/** 枠のメンバーの選択(グループの枠なら、そのグループも選ぶ) */
function frameSelection(frame: Frame): Selection {
  return frame.type === "group"
    ? { devices: frame.members, links: [], group: frame.group.uid }
    : { devices: frame.members, links: [] };
}

/** 枠のラベルをクリックしたら、メンバーをまとめて選択する(そのままドラッグで一緒に動かせる) */
function selectMembers(frame: Frame): void {
  if (uiStore.getState().mode !== "select") return;
  topologyStore.getState().setSelection(frameSelection(frame));
}

const keyOf = (frame: Frame) => (frame.type === "host" ? `host:${frame.host}` : frame.index);
const kindOf = (frame: Frame) =>
  `kind-${frame.type === "host" ? "host" : (frame.group.kind ?? "none")}`;

export function GroupFrames() {
  const topology = useTopology((s) => s.topology);
  const catalog = useTopology((s) => s.catalog);
  const showGroups = useUi((s) => s.view.showGroups);
  const kinds = useUi((s) => s.view.groupKinds);
  const selectedGroup = useTopology((s) => s.selection.group);
  // Git の差分表示の印(SPEC 7.8)。今の図の印だけ
  const marks = useDiff((s) => marksFor(s, topology));
  const nodes = useNodes<CanvasNode>();

  // 機器とブリッジの今の位置(ドラッグ中の位置も含む)。まだ並べていない機器と、隠したゲストは除く
  const positions = new Map<string, Position>();
  for (const node of nodes) {
    if (!node.hidden) positions.set(node.id, node.position);
  }
  // グループの枠は「グループ」と表示レイヤーで選んだ種類だけ(フェーズ3-3)。
  // ホストの枠は、ゲストを表示しているときに描く(フェーズ4-1)
  const visible = showGroups ? groupKindFilter(kinds) : () => false;
  const frames = groupFrames(topology, (id) => positions.get(id), visible);
  if (frames.length === 0) return null;
  const titleOf = (frame: Frame) =>
    frame.type === "host" ? hostFrameTitle(topology, catalog, frame) : groupTitle(frame.group);
  const classOf = (frame: Frame) =>
    `${kindOf(frame)}${frame.type === "group" && frame.group.uid === selectedGroup ? " selected" : ""}`;
  const markOf = (frame: Frame) =>
    frame.type === "group" ? marks?.groups.get(frame.group.uid) : undefined;

  return (
    <>
      <ViewportPortal>
        <svg className="group-frames">
          {frames.map((frame) => (
            <rect
              key={keyOf(frame)}
              className={`group-frame ${classOf(frame)}`}
              x={frame.x}
              y={frame.y}
              width={frame.width}
              height={frame.height}
              rx={10}
            />
          ))}
          {/* 差分の印は、枠の線(種類ごとの線の種類・選んだときの色)とは別の、太い半透明の線にする */}
          {frames.map((frame) => {
            const mark = markOf(frame);
            return (
              mark && (
                <rect
                  key={`diff:${keyOf(frame)}`}
                  className={`group-frame-diff diff-${mark.kind}`}
                  x={frame.x}
                  y={frame.y}
                  width={frame.width}
                  height={frame.height}
                  rx={10}
                />
              )
            );
          })}
        </svg>
      </ViewportPortal>
      {/* ラベルは背景を付けて線より手前に描く(上から機器に入る線が横切っても読めるように) */}
      <EdgeLabelRenderer>
        {frames.map((frame) => (
          <div
            key={keyOf(frame)}
            className={`group-label ${classOf(frame)} nodrag nopan`}
            style={{ transform: `translate(${frame.x + 8}px, ${frame.y + 4}px)` }}
            title={[
              frame.type === "host"
                ? `${frame.host} のゲスト。クリックでホストとゲストを選択`
                : "クリックでグループとメンバーを選択",
              ...groupDiffLines(markOf(frame)),
            ].join("\n")}
            onClick={() => selectMembers(frame)}
            onContextMenu={(e) => {
              e.preventDefault();
              // ホストの枠は、ホストとゲストを選んだときと同じメニューにする
              const target =
                frame.type === "group"
                  ? ({ kind: "group", uid: frame.group.uid } as const)
                  : ({ kind: "nodes" } as const);
              openContextMenu(e, target, frameSelection(frame));
            }}
          >
            {titleOf(frame)}
            <GroupDiffBadge mark={markOf(frame)} />
          </div>
        ))}
      </EdgeLabelRenderer>
    </>
  );
}

/** グループのラベルのツールチップに足す行(印が無ければ空) */
function groupDiffLines(mark: GroupDiffMark | undefined): string[] {
  if (!mark) return [];
  if (mark.kind === "added") return [`${DIFF_TOOLTIP_HEADER} 増えたグループ`];
  return [DIFF_TOOLTIP_HEADER, ...changeDetailLines(mark.fields)];
}

/** グループのラベルの左上の「＋」「～」 */
function GroupDiffBadge({ mark }: { mark: GroupDiffMark | undefined }) {
  if (!mark) return null;
  return (
    <span
      className={`node-diff-badge group-diff-badge${mark.kind === "changed" ? " changed" : ""}`}
      aria-hidden="true"
    >
      {DIFF_SYMBOLS[mark.kind]}
    </span>
  );
}
