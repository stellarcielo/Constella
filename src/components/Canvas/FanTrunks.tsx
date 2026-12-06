// 幹にまとめた線(まとめ表示。SPEC 7.3)の、幹と横の線と分かれ目の点。枝は、それぞれのリンクの線(LinkEdge)が描く。
// 幹と横の線は、線の種類が混ざっていれば銅線と同じ灰色の実線にする。選んだ枝は、幹の根元からその枝までを選んだ色にする。
// 選択モードで幹か横の線をクリックすると、幹にまとめた線をすべて選び、右クリックではそのメニューを出す(SPEC 7.6)。
// 線の上・機器の下に描く。位置は EndLabels が求め、IF 名ラベルと同じ入れ物(EdgeLabelRenderer)の中の、
// ラベルより前に置く(入れ物を分けると、あとから作られたほうが手前に来て、幹がラベルの上に描かれることがある)。

import type { MouseEvent } from "react";
import { type FanShape, type LinkLook, type Media, type Point, polylinePath } from "../../core";
import { useUi } from "../../store";
import { lookClasses, lookVars } from "./linkLook";
import { openLinksMenu, selectLinks } from "./merged";

/** 描く幹。links は幹にまとめたリンク、highlights は選んだ枝の、幹の根元から枝の始まりまで */
export interface FanTrunk {
  shape: FanShape;
  links: string[];
  media: Media;
  /** 幹の見た目(SPEC 4.3。幹にまとめた線すべてで同じ項目だけ) */
  look: LinkLook;
  highlights: Point[][];
}

export function FanTrunks({ fans }: { fans: FanTrunk[] }) {
  const selecting = useUi((s) => s.mode === "select");
  if (fans.length === 0) return null;
  return (
    <svg className="fan-trunks">
      {fans.map(({ shape, links, media, look, highlights }) => {
        const d = [shape.trunk, ...(shape.bus ? [shape.bus] : [])]
          .map((part) => polylinePath(part))
          .join(" ");
        return (
          <g
            key={shape.key}
            className={["fan-trunk", `media-${media}`, ...lookClasses(look)].join(" ")}
            style={lookVars(look)}
          >
            <path className="fan-trunk-line" d={d} />
            {highlights.map((points, i) => (
              <path key={i} className="fan-trunk-selected" d={polylinePath(points)} />
            ))}
            {shape.dots.map((p, i) => (
              <circle key={i} className="fan-dot" cx={p.x} cy={p.y} r={3.5} />
            ))}
            {/* 接続モードでは触れない(下の機器や線を触れるように) */}
            {selecting && (
              <path
                className="fan-trunk-hit nodrag nopan"
                d={d}
                onClick={() => selectLinks(links)}
                onContextMenu={(e: MouseEvent<SVGPathElement>) => openLinksMenu(e, links)}
              >
                <title>{`幹にまとめた ${links.length} 本の線。クリックで、すべて選択`}</title>
              </path>
            )}
          </g>
        );
      })}
    </svg>
  );
}
