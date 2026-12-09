// Git の差分表示の、消えた機器・ブリッジの箱・線・グループ(ゴースト。SPEC 7.8)。前のコミットの位置に、薄い破線で描く。
// グループの枠と同じく、線や機器より後ろの別の層に描き、クリックは拾わない(選ぶ・つなぐ・動かす対象にならない)。
// 線の端の機器が今もあれば、今の位置(ドラッグ中も)に付いていく。飛び先表示の 2 台の間の線は、一覧で選んだときだけ描く。
// 一覧から移ったゴーストは点滅させる(動きを減らす設定のときは、しばらく強調するだけ)。ReactFlow の子として置く。

import { useNodes, ViewportPortal } from "@xyflow/react";
import { useMemo } from "react";
import {
  BRIDGE_BOX,
  DIFF_SYMBOLS,
  diffGhosts,
  diffRenames,
  groupKindFilter,
  NOTE_LINE_HEIGHT,
  NOTE_PADDING,
  type Position,
} from "../../core";
import { marksFor, useDiff, useTopology, useUi } from "../../store";
import { DEVICE_ICON_BOX, DEVICE_NODE_WIDTH } from "./DeviceNode";
import {
  ghostScene,
  type LiveNode,
  type SceneGroup,
  type SceneNode,
  type SceneNote,
} from "./ghostGeometry";
import type { CanvasNode } from "./nodes";

export function DiffGhosts() {
  const baseline = useDiff((s) => s.baseline);
  const diff = useDiff((s) => s.diff);
  const forTopology = useDiff((s) => s.forTopology);
  const placed = useDiff((s) => s.ghostPositions);
  const topology = useTopology((s) => s.topology);
  const catalog = useTopology((s) => s.catalog);
  const showGuests = useUi((s) => s.view.showGuests);
  const showGroups = useUi((s) => s.view.showGroups);
  const groupKinds = useUi((s) => s.view.groupKinds);
  const focus = useUi((s) => s.ghostFocus);
  const marks = useDiff((s) => marksFor(s, topology));
  const nodes = useNodes<CanvasNode>();

  const ghosts = useMemo(
    () =>
      baseline.status === "ready" && diff && forTopology === topology
        ? diffGhosts(diff, baseline.before, topology, catalog)
        : undefined,
    [baseline, diff, forTopology, topology, catalog],
  );
  if (!ghosts || !diff || baseline.status !== "ready") return null;
  const count =
    ghosts.nodes.length + ghosts.links.length + ghosts.groups.length + ghosts.notes.length;
  if (count === 0) return null;

  // 今のノードの位置(ドラッグ中も含む)
  const liveNodes = new Map<string, LiveNode>();
  const positions = new Map<string, Position>();
  for (const node of nodes) {
    if (node.type !== "device" && node.type !== "bridge") continue;
    const height = node.type === "bridge" ? BRIDGE_BOX.height : DEVICE_ICON_BOX;
    const width = node.measured?.width ?? DEVICE_NODE_WIDTH;
    liveNodes.set(node.id, {
      position: node.position,
      center: { x: node.position.x + width / 2, y: node.position.y + height / 2 },
      hidden: node.hidden === true,
    });
    positions.set(node.id, node.position);
  }
  // 増えた機器・箱(同じ位置のゴーストは、少しずらす)
  const added = [...(marks?.nodes ?? [])]
    .filter(([, mark]) => mark.kind === "added")
    .map(([id]) => ({
      id,
      kind: topology.devices.has(id) ? ("device" as const) : ("bridge" as const),
      position: positions.get(id),
    }));
  const scene = ghostScene({
    ghosts,
    before: baseline.before,
    placed,
    live: (id) => liveNodes.get(id),
    added,
    showGuests,
    renames: diffRenames(diff),
    groupVisible: showGroups ? groupKindFilter(groupKinds) : () => false,
  });
  const focused = (key: string) => focus?.key === key;
  // 目立たせ直すときは、作り直して点滅をやり直す
  const keyOf = (key: string) => (focused(key) ? `${key}#${focus?.id}` : key);

  return (
    <ViewportPortal>
      <svg className="diff-ghosts" aria-hidden="true">
        {scene.groups.map((group) => (
          <GhostFrame key={keyOf(group.key)} group={group} focused={focused(group.key)} />
        ))}
        {scene.notes.map((note) => (
          <GhostNote key={keyOf(note.key)} note={note} focused={focused(note.key)} />
        ))}
        {scene.links
          .filter((link) => !link.hidden && (!link.jump || focused(link.key)))
          .map((link) => (
            <line
              key={keyOf(link.key)}
              className={`diff-ghost-link${focused(link.key) ? " focused" : ""}`}
              x1={link.from.x}
              y1={link.from.y}
              x2={link.to.x}
              y2={link.to.y}
            />
          ))}
        {scene.nodes
          .filter((node) => !node.hidden)
          .map((node) => (
            <GhostNode key={keyOf(node.id)} node={node} focused={focused(node.id)} />
          ))}
      </svg>
    </ViewportPortal>
  );
}

/** 消えたグループ(前の版のメンバーの位置に、薄い破線の枠と、元のラベルと「−」) */
function GhostFrame({ group, focused }: { group: SceneGroup; focused: boolean }) {
  const { x, y, width, height } = group;
  return (
    <g className={`diff-ghost diff-ghost-group${focused ? " focused" : ""}`}>
      <rect className="diff-ghost-frame" x={x} y={y} width={width} height={height} rx={10} />
      <text className="diff-ghost-label diff-ghost-frame-label" x={x + 14} y={y + 16}>
        {group.title}
      </text>
      <g className="diff-ghost-badge">
        <rect x={x - 7} y={y - 7} width={14} height={14} rx={4} />
        <text x={x} y={y + 4}>
          {DIFF_SYMBOLS.removed}
        </text>
      </g>
    </g>
  );
}

/** 消えたテキスト(前の位置に、薄い破線の枠と、取り消し線の文字と「−」) */
function GhostNote({ note, focused }: { note: SceneNote; focused: boolean }) {
  const { x, y, width, height, fontSize } = note;
  const lineHeight = fontSize * NOTE_LINE_HEIGHT;
  return (
    <g className={`diff-ghost diff-ghost-note${focused ? " focused" : ""}`}>
      <rect className="diff-ghost-box" x={x} y={y} width={width} height={height} rx={3} />
      <text className="diff-ghost-label diff-ghost-note-text" style={{ fontSize }}>
        {note.lines.map((line, i) => (
          <tspan key={i} x={x + NOTE_PADDING.x} y={y + NOTE_PADDING.y + lineHeight * (i + 0.75)}>
            {line === "" ? " " : line}
          </tspan>
        ))}
      </text>
      <g className="diff-ghost-badge">
        <rect x={x - 9} y={y - 7} width={14} height={14} rx={4} />
        <text x={x - 2} y={y + 4}>
          {DIFF_SYMBOLS.removed}
        </text>
      </g>
    </g>
  );
}

/** 消えた機器・箱(薄い破線の箱と、元の名前と「−」) */
function GhostNode({ node, focused }: { node: SceneNode; focused: boolean }) {
  const { x, y } = node.position;
  const device = node.kind === "device";
  const box = device
    ? {
        x: x + (DEVICE_NODE_WIDTH - DEVICE_ICON_BOX) / 2,
        y,
        width: DEVICE_ICON_BOX,
        height: DEVICE_ICON_BOX,
        rx: 12,
      }
    : { x: x + (DEVICE_NODE_WIDTH - BRIDGE_BOX.width) / 2, y, ...BRIDGE_BOX, rx: 6 };
  return (
    <g className={`diff-ghost${focused ? " focused" : ""}`}>
      <rect className="diff-ghost-box" {...box} />
      <text
        className="diff-ghost-label"
        x={x + DEVICE_NODE_WIDTH / 2}
        y={device ? y + DEVICE_ICON_BOX + 16 : y + BRIDGE_BOX.height / 2 + 4}
      >
        {node.label}
      </text>
      <g className="diff-ghost-badge">
        <rect x={box.x - 9} y={box.y - 6} width={14} height={14} rx={4} />
        <text x={box.x - 2} y={box.y + 5}>
          {DIFF_SYMBOLS.removed}
        </text>
      </g>
    </g>
  );
}
