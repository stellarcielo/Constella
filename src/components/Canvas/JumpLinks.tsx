// 飛び先表示の線(SPEC 7.3)の、両端の部分と相手の名前の札。線の真ん中は描かない。
// 端の長さと札の位置は、IF 名ラベルの位置に合わせて EndLabels が求める(jumpLayout)。
// 線の色・太さ・選んだ印・問題の色は、ふつうの線(LinkEdge)と同じ CSS を使う(React Flow の線と同じクラスを付ける)。
// 選んでいる間は、隠した真ん中を薄い点線で出す(どこへ行く線か分かるように。札を動かした線は、札どうしを結ぶ)。
// 選択モードで、線の端をクリックするとそのリンクを選び、札をクリックすると札にまとめたリンクを選んで、
// もう一方の端の札が真ん中に来るよう画面を動かす。右クリックでは、リンクのメニューを出す(SPEC 7.6)。
// 札はドラッグで動かせる(ドロップしたときに layout._jumps へ 1 回書く。Undo 可能)。機器の中心から見て水平・垂直に
// 近ければそろえて、ガイドの線を出す(⌥ を押している間はそろえない)。ダブルクリックで自動の位置に戻す。
// 線の上・機器の下に描く。IF 名ラベルと同じ入れ物(EdgeLabelRenderer)の中の、ラベルより前に置く
// (入れ物を分けると、あとから作られたほうが手前に来て、線の端がラベルの上に描かれることがある)。

import { useReactFlow } from "@xyflow/react";
import { type CSSProperties, type MouseEvent, type PointerEvent, useRef } from "react";
import { type Point, polylinePath, type Position, snapPoint } from "../../core";
import { topologyStore, uiStore, useUi } from "../../store";
import { Label } from "./LinkEdge";
import { openLinksMenu, selectLinks } from "./merged";

/** 描く線の両端。className は線(React Flow の線)と同じクラス(media・まとめた線・問題) */
export interface JumpStub {
  id: string;
  className: string;
  /** 線の色と太さ(CSS の変数。lookVars) */
  style: CSSProperties;
  selected: boolean;
  /** この線が表すリンク(まとめた線なら、まとめたリンクすべて) */
  links: string[];
  /** 両端の描く部分 */
  parts: Point[][];
  /** 隠した真ん中を含む線(選んでいるときに、薄い点線で出す) */
  points: readonly Point[];
  /** Git の差分表示の印(SPEC 7.8)と、そのツールチップ */
  diff?: "added" | "changed";
  title?: string;
}

/** 札。className は media・問題のクラス */
export interface JumpTagItem {
  key: string;
  /** 2 台の組のキー(layout._jumps のキー)と、札の付くノード */
  pair: string;
  node: string;
  /** 札の付くノードの中心(札の位置は、ここから見た位置で覚える) */
  center: Point;
  at: Point;
  /** 1 行目は相手の名前、2 行目からはリンクのラベル */
  lines: string[];
  className: string;
  /** 枠の色(CSS の変数。lookVars) */
  style: CSSProperties;
  selected: boolean;
  /** 手で動かした札か */
  moved: boolean;
  /** 札にまとめたリンク */
  links: string[];
  /** もう一方の端の札の中心(クリックで、ここを真ん中にする) */
  target: Point;
  /** Git の差分表示のツールチップ(SPEC 7.8) */
  title?: string;
}

/** ドラッグ中の札(ノードの中心から見た位置) */
export interface JumpDrag {
  pair: string;
  node: string;
  offset: Position;
}

/** 押したときの札の中心と、ポインタの位置(フロー座標と画面の座標) */
interface Dragging {
  from: Point;
  start: Point;
  client: Point;
  moved: boolean;
}

/** これより動かなければクリックとみなす(画面の px) */
const CLICK_SLOP = 3;
/** 水平・垂直にそろえる距離(画面の px。線を曲げるときと同じ) */
const SNAP = 8;
/** クリックのあと、ダブルクリックを待つ時間(ms) */
const DOUBLE_CLICK_WAIT = 250;

export function JumpLinks({
  stubs,
  tags,
  onDrag,
}: {
  stubs: JumpStub[];
  tags: JumpTagItem[];
  onDrag: (drag: JumpDrag | undefined) => void;
}) {
  const selecting = useUi((s) => s.mode === "select");
  const { screenToFlowPosition, getZoom } = useReactFlow();
  const dragging = useRef<Dragging | undefined>(undefined);
  const clickTimer = useRef<number | undefined>(undefined);
  // ドラッグのあとのクリックは、札のクリックとして扱わない
  const dragged = useRef(false);
  if (stubs.length === 0) return null;

  const jump = (tag: JumpTagItem) => {
    selectLinks(tag.links);
    uiStore.getState().requestView({ center: tag.target });
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>, tag: JumpTagItem) => {
    if (e.button !== 0) return;
    // 範囲選択やキャンバスの移動を始めない
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const client = { x: e.clientX, y: e.clientY };
    dragging.current = { from: tag.at, start: screenToFlowPosition(client), client, moved: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>, tag: JumpTagItem) => {
    const d = dragging.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.client.x, e.clientY - d.client.y) < CLICK_SLOP) {
      return;
    }
    d.moved = true;
    const now = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const at = { x: d.from.x + now.x - d.start.x, y: d.from.y + now.y - d.start.y };
    const snapped = e.altKey
      ? { point: at, guides: [] }
      : snapPoint(at, [tag.center], SNAP / getZoom());
    uiStore.getState().setGuides(snapped.guides);
    onDrag({
      pair: tag.pair,
      node: tag.node,
      offset: { x: snapped.point.x - tag.center.x, y: snapped.point.y - tag.center.y },
    });
  };
  const onPointerUp = (tag: JumpTagItem) => {
    const d = dragging.current;
    dragging.current = undefined;
    if (!d?.moved) return;
    dragged.current = true;
    uiStore.getState().setGuides([]);
    // 描いている位置(自動の長さより近づけたときは、押し出した位置)で覚える
    topologyStore
      .getState()
      .moveJumpTag(tag.pair, tag.node, { x: tag.at.x - tag.center.x, y: tag.at.y - tag.center.y });
    onDrag(undefined);
  };
  const onPointerCancel = () => {
    dragging.current = undefined;
    uiStore.getState().setGuides([]);
    onDrag(undefined);
  };
  const onClick = (e: MouseEvent<HTMLDivElement>, tag: JumpTagItem) => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    window.clearTimeout(clickTimer.current);
    // ダブルクリック(札を戻す)のときは、向こうの端へ動かない
    if (e.detail === 1) clickTimer.current = window.setTimeout(() => jump(tag), DOUBLE_CLICK_WAIT);
  };
  const onDoubleClick = (tag: JumpTagItem) => {
    window.clearTimeout(clickTimer.current);
    if (tag.moved) topologyStore.getState().resetJumpTags([{ key: tag.pair, node: tag.node }]);
  };

  return (
    <>
      <svg className="jump-links">
        {stubs.map(({ id, selected, points }) =>
          selected ? (
            <path key={`ghost:${id}`} className="jump-ghost" d={polylinePath(points)} />
          ) : null,
        )}
        {stubs.map(({ id, className, style, selected, links, parts, diff, title }) => (
          <g
            key={id}
            className={`react-flow__edge jump-link ${className}${selected ? " selected" : ""}`}
            style={style}
          >
            {/* 差分の印(SPEC 7.8): 線の下に太い半透明の線を敷く */}
            {diff &&
              parts.map((part, i) => (
                <path key={`diff:${i}`} className="link-diff-halo" d={polylinePath(part)} />
              ))}
            {parts.map((part, i) => (
              <path key={i} className="react-flow__edge-path" d={polylinePath(part)} />
            ))}
            {/* 接続モードでは触れない(下の機器や線を触れるように) */}
            {selecting &&
              parts.map((part, i) => (
                <path
                  key={`hit:${i}`}
                  className="jump-hit nodrag nopan"
                  d={polylinePath(part)}
                  onClick={() => selectLinks(links)}
                  onContextMenu={(e: MouseEvent<SVGPathElement>) => openLinksMenu(e, links)}
                >
                  {title && <title>{title}</title>}
                </path>
              ))}
          </g>
        ))}
      </svg>
      {tags.map((tag) => (
        <Label
          key={tag.key}
          at={tag.at}
          style={tag.style}
          className={[
            "jump-tag",
            tag.className,
            tag.selected && "selected",
            selecting && "clickable nodrag nopan",
          ]
            .filter(Boolean)
            .join(" ")}
          {...(selecting
            ? {
                title: [
                  `${tag.lines[0]} へ。クリックで向こうの端へ移動、ドラッグで動かす、ダブルクリックで自動の位置に戻す`,
                  tag.title,
                ]
                  .filter(Boolean)
                  .join("\n"),
                onPointerDown: (e: PointerEvent<HTMLDivElement>) => onPointerDown(e, tag),
                onPointerMove: (e: PointerEvent<HTMLDivElement>) => onPointerMove(e, tag),
                onPointerUp: () => onPointerUp(tag),
                onPointerCancel,
                onClick: (e: MouseEvent<HTMLDivElement>) => onClick(e, tag),
                onDoubleClick: () => onDoubleClick(tag),
                onContextMenu: (e: MouseEvent<HTMLDivElement>) => openLinksMenu(e, tag.links),
              }
            : {})}
        >
          {tag.lines.map((line, i) => (
            <div key={i} className={i === 0 ? undefined : "jump-tag-detail"}>
              {line}
            </div>
          ))}
        </Label>
      ))}
    </>
  );
}
