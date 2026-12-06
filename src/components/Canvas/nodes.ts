// キャンバスに置くノードと線の種類。
import type { BridgeNodeType } from "./BridgeNode";
import type { DeviceNodeType } from "./DeviceNode";
import type { LinkEdgeType } from "./LinkEdge";
import type { NoteNodeType } from "./NoteNode";
import type { UplinkEdgeType } from "./UplinkEdge";

/** デバイスと、ブリッジの箱(SPEC 4.6)と、テキスト(SPEC 7.7) */
export type CanvasNode = DeviceNodeType | BridgeNodeType | NoteNodeType;

/**
 * テキストのノードの ID。デバイスID・ブリッジの箱の ID と重ならないよう、デバイスID に使えない # を入れる
 */
export const noteNodeId = (uid: string) => `note#${uid}`;

/** テキストのノードの ID なら、そのテキストの uid */
export function noteUidOf(nodeId: string): string | undefined {
  return nodeId.startsWith("note#") ? nodeId.slice("note#".length) : undefined;
}

/** YAML のリンクと、ブリッジとホストの間の線 */
export type CanvasEdge = LinkEdgeType | UplinkEdgeType;
