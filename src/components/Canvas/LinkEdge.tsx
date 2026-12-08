// リンクの線(SPEC 7.3)。デバイスのアイコンの中心同士を直線で結ぶ(フローティングエッジ)。
// 曲げる点があれば、その点を順に通る折れ線にする(点のつまみは BendHandles が出す)。
// 直角の線の図では、曲げていない線は自動の道筋(routes.ts)にする。
// 中央にリンクのラベル(「リンクID」の表示のときは、その上にリンクID)を出し、同じ 2 台の間の複数リンクは平行にずらす。
// 線の見た目(色・太さ・種類。SPEC 4.3)を書いていれば、media から決まる見た目の代わりに使う(Canvas.css)。線の色と種類は media で決まる(Canvas.css)。
// まとめ表示(SPEC 7.3)では、同じ 2 台の間の 2 本以上の線を太い 1 本にして、中央に本数(×4)を出す。
// 幹にまとめた線は、枝だけを描く(幹と横の線は FanTrunks がまとめて描く)。
// 飛び先表示の線は描かない(両端と札は、IF 名ラベルの位置に合わせて JumpLinks が描く)。
// ブリッジへのリンクはブリッジの箱につなぐ。両端の IF 名(その下に IP・VLAN。フェーズ3-2)は、
// 同じデバイスに付くほかの線のラベルと重ならないよう、EndLabels がまとめて置いて描く。

import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  useInternalNode,
} from "@xyflow/react";
import type { CSSProperties, HTMLAttributes, MouseEvent, ReactNode } from "react";
import {
  type BundleEnds,
  bundleName,
  expandIfName,
  type InterfaceInfo,
  linkDiffLines,
  type JumpTags,
  type LinkLook,
  type Media,
  mergeBadge,
  type Point,
  polylineMidpoint,
  polylinePath,
  selfLoop,
} from "../../core";
import { useUi } from "../../store";
import { type EdgeDiffMark, edgeDiffMembers } from "./diffEdge";
import { type EdgeBends, iconCenter, liveBends } from "./geometry";
import { lookVars } from "./linkLook";
import { openLinksMenu, selectLinks } from "./merged";
import type { CanvasNode } from "./nodes";
import { linkLine, useRoutes } from "./routes";

export type LinkEdgeData = {
  media: Media;
  /** 線の見た目(SPEC 4.3。書いた項目だけ。まとめた線は、すべての線で同じ項目だけ) */
  look?: LinkLook;
  /** 両端の IF 名(短い形) */
  aName: string;
  bName: string;
  /** 両端の IF の追加情報(IP・VLAN をラベルに出す) */
  aInfo?: InterfaceInfo;
  bInfo?: InterfaceInfo;
  /** 両端の IP の行(クラスタのネットワークの名前を添えたもの。フェーズ4-5) */
  aIps?: string[];
  bIps?: string[];
  /** リンク中央に出す文字 */
  label?: string;
  /** リンクID(SPEC 4.3)。「リンクID」の表示のとき、リンク中央(ラベルの上)に出す */
  linkId?: string;
  /** 同じ 2 台の間(自分自身へのリンクなら同じデバイス)のリンクのうち何本目か */
  slotIndex: number;
  slotCount: number;
  /** その端がブリッジか(IF 名を出さない) */
  aBridge?: boolean;
  bBridge?: boolean;
  /** その端の IF を束ねている bond(IF 名の下に添える。フェーズ4-3 Q2) */
  aBond?: string;
  bBond?: string;
  /** VLAN の行を書く IF の情報(ポートに書いていなければ、束ねている bond。vlanSettingsOf) */
  aVlan?: InterfaceInfo;
  bVlan?: InterfaceInfo;
  /** まとめた線(まとめ表示。SPEC 7.3)。2 本以上の線を 1 本にして描くときだけある */
  merge?: MergedLinks;
  /** 飛び先表示の線(SPEC 7.3)と、手で動かした札の位置。両端と札は JumpLinks が描くので、ここでは描かない */
  jump?: JumpTags;
  /** Git の差分表示の印(SPEC 7.8)。線の下に太い半透明の線を敷き、ツールチップに変わった項目を出す */
  diff?: EdgeDiffMark;
} & EdgeBends;

/** まとめた線の中身(source 側・target 側の IF 名は、線ごとに links と同じ順) */
export interface MergedLinks {
  links: string[];
  aNames: string[];
  bNames: string[];
  /** 線ごとの束(LAG)。束ねていなければ undefined */
  bundles: (BundleEnds | undefined)[];
}

export type LinkEdgeType = Edge<LinkEdgeData, "link">;

export function LinkEdge({ id, source, target, data, selected }: EdgeProps<LinkEdgeType>) {
  const s = useInternalNode<CanvasNode>(source);
  const t = useInternalNode<CanvasNode>(target);
  // この線の点をドラッグしている間だけ、描き直す
  const drag = useUi((u) => (u.bendDrag?.key === data?.bendKey ? u.bendDrag : undefined));
  const routing = useRoutes();
  const longIfNames = useUi((u) => u.view.longIfNames);
  const showLinkIds = useUi((u) => u.view.showLinkIds);
  const selecting = useUi((u) => u.mode === "select");
  if (!s || !t || !data || (data.jump && source !== target)) return null;

  let path: string;
  let center: Point;
  if (source === target) {
    const loop = selfLoop(iconCenter(s), data.slotIndex, data.label);
    path = loop.path;
    center = loop.label;
  } else {
    const bends = liveBends(data, s, t, drag);
    const { points, fan } = linkLine({ id, source, target, data }, s, t, bends, routing);
    const drawn = fan ? fan.branch : points;
    path = polylinePath(drawn);
    center = polylineMidpoint(drawn);
  }

  const showIf = (n: string) => (longIfNames ? expandIfName(n) : n);
  // 差分の印のツールチップ(まとめた線は、線ごとに名前を付ける)
  const diffLines = data.diff ? linkDiffLines(edgeDiffMembers(data, showIf)) : [];
  return (
    <>
      {/* SVG の中の <title> だけを使う(HTML の <title> は、React がウィンドウのタイトルにしてしまう) */}
      {data.diff && <title>{diffLines.join("\n")}</title>}
      {data.diff && (
        <path
          className="link-diff-halo"
          d={path}
          style={lookVars(data.look, data.merge !== undefined)}
        />
      )}
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={14}
        style={lookVars(data.look, data.merge !== undefined)}
      />
      {data.merge && (
        <EdgeLabelRenderer>
          <Label
            at={center}
            className={`link-label merge-badge${selected ? " selected" : ""}${selecting ? " clickable nodrag nopan" : ""}`}
            {...(selecting
              ? {
                  title: [
                    `まとめた ${data.merge.links.length} 本の線。クリックで、すべて選択`,
                    ...diffLines,
                  ].join("\n"),
                  onClick: () => data.merge && selectLinks(data.merge.links),
                  onContextMenu: (e: MouseEvent<HTMLDivElement>) =>
                    data.merge && openLinksMenu(e, data.merge.links),
                }
              : {})}
          >
            {mergeBadge(
              data.merge.bundles.map((ends) =>
                ends ? bundleName(ends, (n) => (longIfNames ? expandIfName(n) : n)) : undefined,
              ),
            )}
          </Label>
        </EdgeLabelRenderer>
      )}
      {(data.label || (showLinkIds && data.linkId)) && !data.merge && (
        <EdgeLabelRenderer>
          <Label at={center} className={`link-label${selected ? " selected" : ""}`}>
            {showLinkIds && data.linkId && <div className="link-id">{data.linkId}</div>}
            {data.label && <div>{data.label}</div>}
          </Label>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/**
 * at を中心にして置くラベル(IF 名ラベルは EndLabels が使う。ドラッグなどの操作も渡せる)。
 * style は位置のほかに足すもの(飛び先表示の札の、線の色の変数など)
 */
export function Label({
  at,
  className,
  children,
  style,
  ...props
}: {
  at: Point;
  className: string;
  children: ReactNode;
  style?: CSSProperties;
} & Omit<HTMLAttributes<HTMLDivElement>, "className" | "style" | "children">) {
  return (
    <div
      {...props}
      className={className}
      style={{ ...style, transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}
    >
      {children}
    </div>
  );
}
