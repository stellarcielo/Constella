// 飛び先表示の線(SPEC 7.3)の、両端の部分と相手の名前の札。線の真ん中は描かない。
// 端の長さと札の位置は、IF 名ラベルの位置に合わせて EndLabels が求める(jumpLayout)。
// 線の色・太さ・選んだ印・問題の色は、ふつうの線(LinkEdge)と同じ CSS を使う(React Flow の線と同じクラスを付ける)。
// 選んでいる間は、隠した真ん中を薄い点線で出す(どこへ行く線か分かるように)。
// 選択モードで、線の端をクリックするとそのリンクを選び、札をクリックすると札にまとめたリンクを選んで、
// もう一方の端の札が真ん中に来るよう画面を動かす。右クリックでは、リンクのメニューを出す(SPEC 7.6)。
// 線の上・機器の下に描く(IF 名ラベルと同じ層)。

import { EdgeLabelRenderer } from "@xyflow/react";
import type { MouseEvent } from "react";
import { type Point, polylinePath } from "../../core";
import { uiStore, useUi } from "../../store";
import { Label } from "./LinkEdge";
import { openLinksMenu, selectLinks } from "./merged";

/** 描く線の両端。className は線(React Flow の線)と同じクラス(media・まとめた線・問題) */
export interface JumpStub {
  id: string;
  className: string;
  selected: boolean;
  /** この線が表すリンク(まとめた線なら、まとめたリンクすべて) */
  links: string[];
  /** 両端の描く部分 */
  parts: Point[][];
  /** 道筋どおりの線(選んでいるときに、薄い点線で出す) */
  points: readonly Point[];
}

/** 札。className は media・問題のクラス */
export interface JumpTagItem {
  key: string;
  at: Point;
  /** 1 行目は相手の名前、2 行目からはリンクのラベル */
  lines: string[];
  className: string;
  selected: boolean;
  /** 札にまとめたリンク */
  links: string[];
  /** もう一方の端の札の中心(クリックで、ここを真ん中にする) */
  target: Point;
}

export function JumpLinks({ stubs, tags }: { stubs: JumpStub[]; tags: JumpTagItem[] }) {
  const selecting = useUi((s) => s.mode === "select");
  if (stubs.length === 0) return null;
  const onTagClick = (tag: JumpTagItem) => {
    selectLinks(tag.links);
    uiStore.getState().requestView({ center: tag.target });
  };
  return (
    <EdgeLabelRenderer>
      <svg className="jump-links">
        {stubs.map(({ id, selected, points }) =>
          selected ? (
            <path key={`ghost:${id}`} className="jump-ghost" d={polylinePath(points)} />
          ) : null,
        )}
        {stubs.map(({ id, className, selected, links, parts }) => (
          <g
            key={id}
            className={`react-flow__edge jump-link ${className}${selected ? " selected" : ""}`}
          >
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
                />
              ))}
          </g>
        ))}
      </svg>
      {tags.map((tag) => (
        <Label
          key={tag.key}
          at={tag.at}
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
                title: `${tag.lines[0]} へ。クリックで、線を選んで向こうの端へ移動`,
                onClick: () => onTagClick(tag),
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
    </EdgeLabelRenderer>
  );
}
