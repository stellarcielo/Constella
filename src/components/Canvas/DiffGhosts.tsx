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
  moveGhostKey,
  MOVED_SYMBOL,
  NOTE_LINE_HEIGHT,
  NOTE_PADDING,
  type Position,
  resolveLabel,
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
  // 一覧で選んだ、動かした機器・箱(前の位置と矢印を描く)
  const move = diff.layout.moved.find(
    (m) => m.before && m.after && focus?.key === moveGhostKey(m.id),
  );
  const count =
    ghosts.nodes.length + ghosts.links.length + ghosts.groups.length + ghosts.notes.length;
  if (count === 0 && !move) return null;

  /** 機器の名前(label か ID)。箱はブリッジの名前 */
  const nodeLabel = (id: string) => {
    const device = topology.devices.get(id);
    return device ? resolveLabel(device) : (id.split(":").pop() ?? id);
  };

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
        <defs>
          <marker
            id="diff-move-arrowhead"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path className="diff-move-arrowhead" d="M0,0 L10,5 L0,10 z" />
          </marker>
        </defs>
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
        {move?.before && liveNodes.get(move.id) && !liveNodes.get(move.id)?.hidden && (
          <MoveGhost
            key={keyOf(moveGhostKey(move.id))}
            kind={move.kind}
            label={nodeLabel(move.id)}
            from={move.before}
            to={liveNodes.get(move.id)?.center ?? move.before}
          />
        )}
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

/** 矢印を描かない近さ(前の位置が今の位置とほとんど重なるとき) */
const MOVE_MIN_DISTANCE = 20;
/** 矢印の先を、今の機器・箱の中心から手前で止める長さ */
const MOVE_ARROW_GAP = 30;

/** 動かした機器・箱の前の位置(薄い破線の箱と名前と「↗」)と、今の位置への矢印 */
function MoveGhost({
  kind,
  label,
  from,
  to,
}: {
  kind: "device" | "bridge";
  label: string;
  from: Position;
  to: Position;
}) {
  const device = kind === "device";
  const box = device
    ? {
        x: from.x + (DEVICE_NODE_WIDTH - DEVICE_ICON_BOX) / 2,
        y: from.y,
        width: DEVICE_ICON_BOX,
        height: DEVICE_ICON_BOX,
        rx: 12,
      }
    : { x: from.x + (DEVICE_NODE_WIDTH - BRIDGE_BOX.width) / 2, y: from.y, ...BRIDGE_BOX, rx: 6 };
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const dx = to.x - start.x;
  const dy = to.y - start.y;
  const length = Math.hypot(dx, dy);
  const end =
    length > MOVE_ARROW_GAP
      ? { x: to.x - (dx / length) * MOVE_ARROW_GAP, y: to.y - (dy / length) * MOVE_ARROW_GAP }
      : to;
  return (
    <g className="diff-ghost diff-ghost-move focused">
      <rect className="diff-ghost-box" {...box} />
      <text
        className="diff-ghost-label diff-ghost-move-label"
        x={from.x + DEVICE_NODE_WIDTH / 2}
        y={device ? from.y + DEVICE_ICON_BOX + 16 : from.y + BRIDGE_BOX.height / 2 + 4}
      >
        {label}
      </text>
      {length >= MOVE_MIN_DISTANCE && (
        <line
          className="diff-move-arrow"
          x1={start.x}
          y1={start.y}
          x2={end.x}
          y2={end.y}
          markerEnd="url(#diff-move-arrowhead)"
        />
      )}
      <g className="diff-move-badge">
        <rect x={box.x - 9} y={box.y + box.height - 8} width={14} height={14} rx={4} />
        <text x={box.x - 2} y={box.y + box.height + 3}>
          {MOVED_SYMBOL}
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
