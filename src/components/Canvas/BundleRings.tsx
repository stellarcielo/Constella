// 束ねた線(LAG)を囲む輪と、bond の名前(SPEC 7.3)。位置は EndLabels が求める(IF 名ラベルをよけるため)。
// 名前をクリックすると、束ねた線をすべて選ぶ。右クリックでは、選んで右クリックのメニューを出す(SPEC 7.6)。

import { EdgeLabelRenderer, ViewportPortal } from "@xyflow/react";
import type { MouseEvent } from "react";
import type { BundleRing } from "../../core";
import { topologyStore, useTopology, useUi } from "../../store";
import { openContextMenu } from "../ContextMenu/open";
import { Label } from "./LinkEdge";

export function BundleRings({ rings, showNames }: { rings: BundleRing[]; showNames: boolean }) {
  const selected = useTopology((s) => s.selection.links);
  const mode = useUi((s) => s.mode);
  if (rings.length === 0) return null;
  const classOf = (base: string, ring: BundleRing) =>
    ring.links.every((id) => selected.includes(id)) ? `${base} selected` : base;
  return (
    <>
      <ViewportPortal>
        <svg className="bundle-rings">
          {rings.map((ring) => (
            <ellipse
              key={ring.bundle}
              className={classOf("bundle-ring", ring)}
              cx={ring.center.x}
              cy={ring.center.y}
              rx={ring.rx}
              ry={ring.ry}
              transform={`rotate(${ring.angle} ${ring.center.x} ${ring.center.y})`}
            />
          ))}
        </svg>
      </ViewportPortal>
      {showNames && (
        <EdgeLabelRenderer>
          {rings.map((ring) => {
            const selection = { devices: [], links: ring.links };
            // 接続モードでは触れない(下の機器や線を触れるように)
            const handlers =
              mode === "select"
                ? {
                    title: "クリックで、束ねた線をすべて選択",
                    onClick: () => topologyStore.getState().setSelection(selection),
                    onContextMenu: (e: MouseEvent<HTMLDivElement>) => {
                      e.preventDefault();
                      openContextMenu(e, { kind: "links" }, selection);
                    },
                  }
                : {};
            return (
              <Label
                key={ring.bundle}
                at={ring.label}
                className={`${classOf("link-label bundle-label", ring)}${mode === "select" ? " clickable nodrag nopan" : ""}`}
                {...handlers}
              >
                {ring.name}
              </Label>
            );
          })}
        </EdgeLabelRenderer>
      )}
    </>
  );
}
