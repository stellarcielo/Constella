// React Flow のキャンバス。表示はストアのトポロジから作り、
// ドラッグ中の位置だけは画面側で持って、ドロップしたときに 1 回ストアへ書き込む(SPEC 8.2)。
// ドラッグ中は、ほかの機器(グリッドを使うときは方眼にも)そろうように、また同じ行・列の機器と等間隔になるように
// 吸い付かせる(SPEC 7.4)。
// 右クリックでは、右クリックのメニューを出す(SPEC 7.6)。
// まとめ表示(SPEC 7.3)では、同じ 2 台の間の 2 本以上の線を 1 本の線(まとめた線)にする。選択はリンクの ID で持ち、
// まとめた線は、まとめたリンクのどれかを選んでいれば選んでいる印を付ける。
// テキスト(SPEC 7.7)もノードとして置く(ID は noteNodeId)。機器と一緒に選んで動かせ、グリッドを使うときは左上を
// 方眼に合わせる(ほかの機器とはそろえない)。パレットや右クリックのメニューから置くと、すぐ書き換えを始める。

import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  type EdgeChange,
  type EdgeMouseHandler,
  type EdgeTypes,
  type Node,
  type NodeChange,
  type NodeMouseHandler,
  type NodePositionChange,
  type NodeTypes,
  type OnSelectionChangeParams,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  allBridges,
  bendKey,
  bondOf,
  bundleKey,
  bridgeIpLines,
  bridgeKey,
  clusterIpText,
  commonLook,
  type Endpoint,
  endpointNodeId,
  findHostBridge,
  findModel,
  type Guide,
  guestDropTarget,
  deviceIpLines,
  type DiffMarks,
  type Issue,
  type IssueTarget,
  interfaceInfo,
  linkMedia,
  lookOf,
  mergeLinkGroups,
  type ModelCatalog,
  groupBundles,
  parallelSlots,
  type Position,
  resolveGuest,
  resolveLabel,
  resolveRole,
  type Severity,
  snapPoint,
  type Topology,
  vnetTagText,
  vnetUplinkTarget,
  vlanSettingsOf,
} from "../../core";
import {
  keepGroupSelection,
  marksFor,
  nodePosition,
  type Selection,
  topologyStore,
  uiStore,
  useDiff,
  useSettings,
  useTopology,
  useUi,
} from "../../store";
import { ContextMenu } from "../ContextMenu/ContextMenu";
import { openContextMenu } from "../ContextMenu/open";
import { MODEL_DRAG_TYPE, NOTE_DRAG_TYPE } from "../dnd";
import { isTyping, releaseInputFocus } from "../shortcuts";
import { BendHandles } from "./BendHandles";
import { BridgeNode, type BridgeNodeType } from "./BridgeNode";
import { ConnectOverlay } from "./ConnectOverlay";
import { EndLabels } from "./EndLabels";
import { GroupFrames } from "./GroupFrames";
import { DEVICE_ICON_BOX, DEVICE_NODE_WIDTH, DeviceNode, type DeviceNodeType } from "./DeviceNode";
import { edgeDiff } from "./diffEdge";
import { DiffGhosts } from "./DiffGhosts";
import { iconCenter } from "./geometry";
import { LinkEdge, type LinkEdgeType } from "./LinkEdge";
import { lookClasses } from "./linkLook";
import { linksOfEdge, mergedEdgeId } from "./merged";
import { type CanvasEdge, type CanvasNode, noteNodeId, noteUidOf } from "./nodes";
import { NoteNode, type NoteNodeType } from "./NoteNode";
import { GRID, placeNote } from "./placeNote";
import { SnapGuides } from "./SnapGuides";
import { UplinkEdge, type UplinkEdgeType } from "./UplinkEdge";
import "./Canvas.css";

const nodeTypes: NodeTypes = { device: DeviceNode, bridge: BridgeNode, note: NoteNode };
const edgeTypes: EdgeTypes = { link: LinkEdge, uplink: UplinkEdge };
// 描画のたびに新しい配列を渡すと React Flow が更新を繰り返すので定数にする
const DELETE_KEYS = ["Backspace", "Delete"];
const MULTI_SELECT_KEYS = ["Shift", "Meta"];
const PAN_BUTTONS = [1, 2];
/** 右クリックのメニューを、それぞれの右クリックで出す物(何も無い所の control + クリックと分けるため) */
const MENU_OWNERS =
  ".react-flow__node, .react-flow__edge, .react-flow__nodesselection, .react-flow__controls, .group-label, .link-if-label";
/** ほかの機器とそろえる距離(画面の px) */
const SNAP = 8;
/**
 * 等間隔に吸い付かせる設定。アイコンが横から見て重なれば同じ行とする。ガイドはアイコンのすき間に、
 * 枠(2px)の少し外から引く(動かしている機器は手前に描くので、枠に重なると両端の短い線が隠れる)
 */
const SPACING = { band: DEVICE_ICON_BOX, inset: DEVICE_ICON_BOX / 2 + 6 };
/**
 * 選んだ線が表すリンク。まとめた線は、まとめたリンクのうち今選んでいるもの(1 本も選んでいなければ、すべて)。
 * インスペクタでまとめた線の 1 本だけを選んだときも、その選択を保つ
 */
function selectedLinksOf(edges: readonly Edge[]): string[] {
  const current = new Set(topologyStore.getState().selection.links);
  return edges.flatMap((edge) => {
    const ids = linksOfEdge(edge as CanvasEdge);
    if (ids.length <= 1) return ids;
    const kept = ids.filter((id) => current.has(id));
    return kept.length > 0 ? kept : ids;
  });
}
/** 選んだノードを、機器(ブリッジの箱も)とテキスト(uid)に分ける */
function splitNodes(nodes: readonly Node[]): { devices: string[]; notes: string[] } {
  const devices: string[] = [];
  const notes: string[] = [];
  for (const { id } of nodes) {
    const uid = noteUidOf(id);
    if (uid === undefined) devices.push(id);
    else notes.push(uid);
  }
  return { devices, notes };
}
const onDelete = ({ nodes, edges }: OnSelectionChangeParams) =>
  topologyStore.getState().deleteElements({
    ...splitNodes(nodes),
    links: selectedLinksOf(edges),
  });
/** まとめた線をクリック(⇧・⌘ なし)したら、まとめたリンクをすべて選ぶ(1 本だけ選んでいたときも) */
const onEdgeClick: EdgeMouseHandler<CanvasEdge> = (e, edge) => {
  if (e.shiftKey || e.metaKey || edge.type !== "link" || !edge.data?.merge) return;
  if (uiStore.getState().mode !== "select") return;
  topologyStore.getState().setSelection({ devices: [], links: edge.data.merge.links });
};
/** 接続モードでブリッジの箱をクリックしたら、ポートを選ばずにそのブリッジを端にする(フェーズ4-2) */
const onNodeClick: NodeMouseHandler<CanvasNode> = (_e, node) => {
  if (node.type === "note") return;
  if (node.type !== "bridge") {
    uiStore.getState().clickDevice(node.id);
    return;
  }
  const link = uiStore.getState().clickBridge({ device: node.data.host, iface: node.data.name });
  if (link) topologyStore.getState().addLink(link.a, link.b);
};

/** 機器・ブリッジの箱の右クリック(SPEC 7.6)。選んでいなければ、それだけを選ぶ */
const onNodeContextMenu: NodeMouseHandler<CanvasNode> = (e, node) => {
  e.preventDefault();
  const { devices, notes = [] } = topologyStore.getState().selection;
  const uid = noteUidOf(node.id);
  if (uid !== undefined) {
    // テキスト(SPEC 7.7)
    openContextMenu(
      e,
      { kind: "nodes" },
      notes.includes(uid) ? undefined : { devices: [], links: [], notes: [uid] },
    );
    return;
  }
  openContextMenu(
    e,
    { kind: "nodes" },
    devices.includes(node.id) ? undefined : { devices: [node.id], links: [] },
  );
};
/** 線の右クリック。ブリッジとホストの間などの点線(uplink)はリンクではないので、メニューを出さない */
const onEdgeContextMenu: EdgeMouseHandler<CanvasEdge> = (e, edge) => {
  e.preventDefault();
  if (edge.type !== "link") return;
  const { links } = topologyStore.getState().selection;
  const ids = linksOfEdge(edge);
  openContextMenu(
    e,
    { kind: "links" },
    ids.some((id) => links.includes(id)) ? undefined : { devices: [], links: ids },
  );
};
/** 範囲選択した機器を囲む枠の右クリック */
const onSelectionContextMenu = (e: ReactMouseEvent) => {
  e.preventDefault();
  openContextMenu(e, { kind: "nodes" });
};

/** 矢印キーで選択中の機器を動かす量(⇧キーを押していれば 4 倍) */
const ARROW_STEP = 5;
const ARROWS: Record<string, Position> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};
const onPaneClick = () => {
  uiStore.getState().clickPane();
  // メンバーのいないグループを選んでいると、キャンバスの選択は変わらないので、ここで外す(SPEC 7.5)
  const { selection, setSelection } = topologyStore.getState();
  if (selection.group !== undefined && selection.devices.length === 0) {
    setSelection({ devices: [], links: selection.links });
  }
};

export function Canvas() {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  );
}

function CanvasInner() {
  const topology = useTopology((s) => s.topology);
  const catalog = useTopology((s) => s.catalog);
  const selection = useTopology((s) => s.selection);
  const issues = useTopology((s) => s.issues);
  const rejectedEdits = useTopology((s) => s.rejectedEdits);
  const autoPositions = useTopology((s) => s.autoPositions);
  const placing = useTopology((s) => s.placing);
  const mode = useUi((s) => s.mode);
  const showGuests = useUi((s) => s.view.showGuests);
  const mergeLinks = useUi((s) => s.view.mergeLinks);
  // 外観(SPEC 6.1)。React Flow の部品(拡大・縮小のボタンなど)の色を合わせる
  const theme = useSettings((s) => s.settings.theme);
  // Git の差分表示の印(SPEC 7.8)。今の図の印だけ(古い図の印は使わない)。ストアにある参照なので描き直しは増えない
  const marks = useDiff((s) => marksFor(s, topology));
  const {
    screenToFlowPosition,
    getNodes,
    getInternalNode,
    fitView,
    setViewport,
    setCenter,
    getZoom,
  } = useReactFlow();

  // 表示位置の要求: ファイルを開いたとき・新規のとき(_viewport が無ければ全体が見えるように)と、
  // 問題パネルで項目を選んだとき(そのデバイスが見えるように。今より拡大はしない)と、
  // 飛び先表示の札をクリックしたとき(もう一方の端の札が真ん中に来るように。拡大率は変えない。SPEC 7.3)。
  // 座標の無いデバイスを並べている間は、並べ終わるまで待つ
  const viewRequest = useUi((s) => s.viewRequest);
  const handledView = useRef(0);
  useEffect(() => {
    if (viewRequest.id === handledView.current || placing) return;
    handledView.current = viewRequest.id;
    if (viewRequest.viewport) {
      void setViewport(viewRequest.viewport);
    } else if (viewRequest.center) {
      const { x, y } = viewRequest.center;
      void setCenter(x, y, { zoom: getZoom(), duration: 300 });
    } else if (viewRequest.focus) {
      void fitView({
        nodes: viewRequest.focus.map((id) => ({ id })),
        padding: 0.6,
        maxZoom: Math.max(getZoom(), 1),
        duration: 300,
      });
    } else {
      void fitView({ padding: 0.2, maxZoom: 1.5 });
    }
  }, [viewRequest, placing, fitView, setViewport, setCenter, getZoom]);

  // 矢印キーで選択中の機器を動かす。React Flow 標準の矢印キー操作は機器にフォーカスがあるときしか
  // 効かないので止め(disableKeyboardA11y)、delete キーや C と同じくフォーカスの位置に関係なく効かせる
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const dir = ARROWS[e.key];
      if (!dir || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (e.target instanceof Element && e.target.closest("[aria-modal]")) return;
      if (uiStore.getState().mode !== "select") return;
      const { selection } = topologyStore.getState();
      const selected = new Set([...selection.devices, ...(selection.notes ?? []).map(noteNodeId)]);
      if (selected.size === 0) return;
      e.preventDefault();
      const step = ARROW_STEP * (e.shiftKey ? 4 : 1);
      const moved = getNodes().filter((n) => selected.has(n.id));
      const to = (n: Node): Position => ({
        x: n.position.x + dir.x * step,
        y: n.position.y + dir.y * step,
      });
      topologyStore.getState().moveItems(
        {
          devices: moved.flatMap((n) => (noteUidOf(n.id) === undefined ? [[n.id, to(n)]] : [])),
          notes: moved.flatMap((n) => {
            const uid = noteUidOf(n.id);
            return uid === undefined ? [] : [[uid, to(n)]];
          }),
        },
        // 同じ機器を続けて動かしたら、取り消しは 1 回で戻るようにまとめる
        { coalesce: `arrow:${[...selected].sort().join(",")}` },
      );
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [getNodes]);

  // ゲストを隠したら、ゲストとブリッジを選択からも外す(見えないものを delete キーで消さないように)
  useEffect(() => {
    if (showGuests) return;
    const { selection, topology, catalog } = topologyStore.getState();
    const isGuest = (id: string | undefined) => {
      const device = id === undefined ? undefined : topology.devices.get(id);
      return device !== undefined && resolveGuest(device, catalog) !== undefined;
    };
    // デバイスでない ID はブリッジの箱
    const devices = selection.devices.filter((id) => topology.devices.has(id) && !isGuest(id));
    const links = selection.links.filter((id) => {
      const link = topology.links.find((l) => l.id === id);
      return !isGuest(link?.a?.device) && !isGuest(link?.b?.device);
    });
    if (devices.length !== selection.devices.length || links.length !== selection.links.length) {
      topologyStore.getState().setSelection({ ...selection, devices, links });
    }
  }, [showGuests]);

  const derived = useMemo(
    () => ({
      nodes: buildNodes(topology, autoPositions, catalog, issues, showGuests, marks),
      edges: buildEdges(topology, autoPositions, catalog, issues, mergeLinks, marks),
    }),
    [topology, autoPositions, catalog, issues, showGuests, mergeLinks, marks],
  );

  // ストア側が変わったら作り直す。React Flow が測ったノードの大きさは引き継ぐ
  const [nodes, setNodes] = useState<CanvasNode[]>(derived.nodes);
  const [edges, setEdges] = useState<CanvasEdge[]>(derived.edges);
  const [prevDerived, setPrevDerived] = useState(derived);
  // GUI の編集が取りやめになったとき(YAML の構文エラー中など)も、ストアの位置に戻す
  const [prevRejected, setPrevRejected] = useState(rejectedEdits);
  // キャンバスで選んだ選択(React Flow の印が先に付いている)は、キャンバスに書き戻さない。
  // 範囲選択の最中はノードとリンクの選択が別々に届くので、書き戻すと選択が行き来し続ける
  const [canvasSelection, setCanvasSelection] = useState<Selection>();
  const onSelectionChange = useCallback(
    ({ nodes, edges }: OnSelectionChangeParams) => {
      // 選んでいる機器が変わらなければ、選んでいるグループもそのまま(SPEC 7.5)
      const shown = new Set(getNodes().map((n) => n.id));
      const { devices, notes } = splitNodes(nodes);
      const next = keepGroupSelection(
        topologyStore.getState().selection,
        {
          devices,
          links: selectedLinksOf(edges),
          ...(notes.length > 0 ? { notes } : {}),
        },
        (id) => shown.has(id),
      );
      setCanvasSelection(next);
      topologyStore.getState().setSelection(next);
    },
    [getNodes],
  );
  const [prevSelection, setPrevSelection] = useState(selection);
  if (derived !== prevDerived || rejectedEdits !== prevRejected) {
    setPrevDerived(derived);
    setPrevRejected(rejectedEdits);
    setPrevSelection(selection);
    const measured = new Map(nodes.map((n) => [n.id, n.measured]));
    setNodes(
      withSelection(
        derived.nodes.map((n) => ({ ...n, measured: measured.get(n.id) })),
        selectedNodeIds(selection),
      ),
    );
    setEdges(withEdgeSelection(derived.edges, selection.links));
  } else if (selection !== prevSelection) {
    // 選択だけが変わったとき(インスペクタ・貼り付け・⌘A など)は、選択の印だけを合わせる
    setPrevSelection(selection);
    if (selection !== canvasSelection) {
      setNodes((ns) => withSelection(ns, selectedNodeIds(selection)));
      setEdges((es) => withEdgeSelection(es, selection.links));
    }
  }

  // ドラッグ中のスナップ(SPEC 7.4)。つかんでいる機器のアイコンの中心を、ほかの機器・ブリッジの箱の中心に
  // そろえ(グリッドを使うときは、そろう機器が近くに無い向きを方眼に合わせ)、一緒に動かす機器も同じだけずらす。
  // ⌥ を押している間はそろえない
  const dragPrimary = useRef<string | undefined>(undefined);
  const altDown = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      altDown.current = e.altKey;
    };
    const onBlur = () => {
      altDown.current = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
  const onNodeDragStart = useCallback((_e: unknown, node: Node) => {
    dragPrimary.current = node.id;
  }, []);
  const snapDrag = useCallback(
    (changes: NodeChange<CanvasNode>[]): NodeChange<CanvasNode>[] => {
      const moving = changes.filter(
        (c): c is NodePositionChange => c.type === "position" && c.position !== undefined,
      );
      if (moving.length === 0) return changes;
      const ending = moving.some((c) => c.dragging === false);
      // 範囲選択の枠をつかんで動かしたときは、最初の機器を基準にする
      const primary = moving.find((c) => c.id === dragPrimary.current) ?? moving[0];
      const node = getInternalNode(primary.id);
      let offset = { x: 0, y: 0 };
      let guides: Guide[] = [];
      const grid = uiStore.getState().view.snapToGrid ? GRID : undefined;
      if (node?.type === "note") {
        // テキストは、グリッドを使うときだけ左上を方眼に合わせる(ほかの機器とはそろえない)
        if (primary.position && grid && !altDown.current) {
          const { x, y } = primary.position;
          offset = { x: Math.round(x / grid) * grid - x, y: Math.round(y / grid) * grid - y };
        }
      } else if (node && primary.position && !altDown.current) {
        const center = iconCenter(node);
        const { x, y } = node.internals.positionAbsolute;
        const at = { x: primary.position.x + center.x - x, y: primary.position.y + center.y - y };
        const ids = new Set(moving.map((c) => c.id));
        // テキストには、そろえない
        const targets = getNodes().flatMap((n) => {
          const skip = n.hidden || ids.has(n.id) || n.type === "note";
          const other = skip ? undefined : getInternalNode(n.id);
          return other ? [iconCenter(other)] : [];
        });
        const snapped = snapPoint(at, targets, SNAP / getZoom(), grid, SPACING);
        offset = { x: snapped.point.x - at.x, y: snapped.point.y - at.y };
        guides = snapped.guides;
      }
      uiStore.getState().setGuides(ending ? [] : guides);
      if (ending) dragPrimary.current = undefined;
      if (offset.x === 0 && offset.y === 0) return changes;
      return changes.map((c) =>
        c.type === "position" && c.position
          ? { ...c, position: { x: c.position.x + offset.x, y: c.position.y + offset.y } }
          : c,
      );
    },
    [getInternalNode, getNodes, getZoom],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange<CanvasNode>[]) => {
      const snapped = snapDrag(changes);
      setNodes((ns) => applyNodeChanges(snapped, ns));
      // ドラッグを終えたときは dragging: false の位置の変化が届く(吸い付かせた位置で、1 回だけ保存する)。
      // 機器とテキストは、まとめて 1 回の編集にする
      const devices: [string, Position][] = [];
      const notes: [string, Position][] = [];
      for (const change of snapped) {
        if (change.type === "position" && change.dragging === false && change.position) {
          const uid = noteUidOf(change.id);
          if (uid === undefined) devices.push([change.id, change.position]);
          else notes.push([uid, change.position]);
        }
      }
      if (devices.length > 0 || notes.length > 0) {
        topologyStore.getState().moveItems({ devices, notes });
      }
    },
    [snapDrag],
  );
  const onEdgesChange = useCallback((changes: EdgeChange<CanvasEdge>[]) => {
    setEdges((es) => applyEdgeChanges(changes, es));
  }, []);

  const onDragOver = useCallback((e: DragEvent) => {
    const types = e.dataTransfer.types;
    if (!types.includes(MODEL_DRAG_TYPE) && !types.includes(NOTE_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, []);

  const onDrop = useCallback(
    (e: DragEvent) => {
      if (e.dataTransfer.types.includes(NOTE_DRAG_TYPE)) {
        e.preventDefault();
        placeNote(screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        return;
      }
      const modelId = e.dataTransfer.getData(MODEL_DRAG_TYPE);
      if (!modelId) return;
      e.preventDefault();
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      // カーソルの位置がアイコンの中心になるように置く。グリッドを使うときは、中心を方眼に合わせる(SPEC 7.4)
      const store = topologyStore.getState();
      const center = uiStore.getState().view.snapToGrid
        ? { x: Math.round(p.x / GRID) * GRID, y: Math.round(p.y / GRID) * GRID }
        : p;
      let position: Position = {
        x: center.x - DEVICE_NODE_WIDTH / 2,
        y: center.y - DEVICE_ICON_BOX / 2,
      };
      // VM・コンテナは、ホストの上か枠の中に落とせば、そのホストのゲストにする(フェーズ4-1 Q2)
      let host: string | undefined;
      if (store.catalog.get(modelId)?.guest !== undefined) {
        const visible = new Map(getNodes().flatMap((n) => (n.hidden ? [] : [[n.id, n.position]])));
        const drop = guestDropTarget(store.topology, store.catalog, (id) => visible.get(id), p);
        host = drop?.host;
        if (drop?.position) position = drop.position;
      }
      const id = store.addDevice(modelId, position, host);
      if (uiStore.getState().mode === "select") store.setSelection({ devices: [id], links: [] });
    },
    [screenToFlowPosition, getNodes],
  );

  // 何も無い所の右クリック。右ボタンは図を動かすドラッグにも使うので、React Flow が
  // 動かさずに離したときだけ知らせる(SPEC 7.6)。貼り付けた機器の真ん中のアイコンの中心が、
  // 右クリックした位置に来るようにする(パレットから置くときと同じ)
  const onPaneContextMenu = useCallback(
    (e: MouseEvent | ReactMouseEvent) => {
      e.preventDefault();
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      openContextMenu(e, {
        kind: "pane",
        at: { x: p.x - DEVICE_NODE_WIDTH / 2, y: p.y - DEVICE_ICON_BOX / 2 },
        point: p,
      });
    },
    [screenToFlowPosition],
  );

  const selecting = mode === "select";
  return (
    <div
      className={`canvas mode-${mode}`}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onContextMenu={(e) => {
        // キャンバスでは、WebView の標準のメニューを出さない
        e.preventDefault();
        // 何も無い所の control + クリック(左ボタン)は React Flow が知らせないので、ここで開く
        const target = e.target instanceof Element ? e.target : null;
        if (
          e.button === 0 &&
          target?.closest(".react-flow__pane") &&
          !target.closest(MENU_OWNERS)
        ) {
          onPaneContextMenu(e);
        }
      }}
      // キャンバスを触ったら、インスペクタなどの入力欄からフォーカスを外す(キー操作をキャンバスに効かせる)。
      // body に出すポート選択ポップアップの中の操作もここを通るが、その検索欄からは外さない
      onPointerDownCapture={(e) => {
        if (e.target instanceof Node && e.currentTarget.contains(e.target)) {
          releaseInputFocus(e.currentTarget);
          // テキストを書き換えている欄の外を押したら、書き換えを確定する(SPEC 7.7)
          const active = document.activeElement;
          if (active instanceof HTMLElement && active.matches(".note-editor")) {
            if (!active.contains(e.target)) active.blur();
          }
        }
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStart={onNodeDragStart}
        onSelectionChange={onSelectionChange}
        onDelete={onDelete}
        onNodeClick={onNodeClick}
        onEdgeClick={onEdgeClick}
        onPaneClick={onPaneClick}
        onNodeContextMenu={onNodeContextMenu}
        onEdgeContextMenu={onEdgeContextMenu}
        onSelectionContextMenu={onSelectionContextMenu}
        onPaneContextMenu={onPaneContextMenu}
        deleteKeyCode={DELETE_KEYS}
        disableKeyboardA11y
        // 線にフォーカスを置かない(クリックした線に、React Flow のフォーカスの色が付いて、選んだ色にならないため)
        edgesFocusable={false}
        multiSelectionKeyCode={MULTI_SELECT_KEYS}
        // 接続モードでは、うっかり動かしたり選択したりしないように止める
        nodesDraggable={selecting}
        elementsSelectable={selecting}
        nodesConnectable={false}
        // 空いている所のドラッグは範囲選択。移動はトラックパッドのスクロールか中ボタン/右ボタンのドラッグ
        selectionOnDrag={selecting}
        panOnDrag={PAN_BUTTONS}
        panOnScroll
        colorMode={theme}
        minZoom={0.2}
        maxZoom={4}
      >
        <Background variant={BackgroundVariant.Dots} gap={GRID} size={1} />
        <Controls showInteractive={false} />
        {/* IF 名ラベルは、グループの枠のラベルより先に(後ろに)描く(今までどおり) */}
        <EndLabels />
        <BendHandles />
        <SnapGuides />
        <GroupFrames />
        {/* Git の差分表示の、消えたもの(SPEC 7.8)。線や機器より後ろに描き、クリックは拾わない */}
        <DiffGhosts />
        <ConnectOverlay />
      </ReactFlow>
      <ContextMenu />
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * 座標の無いデバイスは、自動で並べた位置(autoPositions)に出す(SPEC 9章)。
 * その位置は layout には書かない(動かしたときに初めて書く)。並べ終わるまでは隠しておく
 */
function buildNodes(
  t: Topology,
  autoPositions: ReadonlyMap<string, Position>,
  catalog: ModelCatalog,
  issues: Issue[],
  showGuests: boolean,
  marks: DiffMarks | undefined,
): CanvasNode[] {
  // ブリッジの IF の問題は、ホストではなくブリッジの箱に出す
  const problems = worstProblems(issues, (target) => {
    if (target.kind === "device") return target.id;
    if (target.kind !== "interface") return undefined;
    const bridge = findHostBridge(t, target.device, target.name);
    return bridge === undefined ? target.device : bridgeKey(target.device, bridge);
  });
  // VNet の問題(SDN。フェーズ4-6)は、その VNet の箱すべてに出す
  const vnetProblems = worstProblems(issues, (target) =>
    target.kind === "sdn" && target.section === "vnets" ? target.id : undefined,
  );
  // IP の行には、クラスタのネットワークの名前を添える(SPEC 4.6・フェーズ4-5)
  const ipText = clusterIpText(t);
  const devices = [...t.devices.values()].map((device): DeviceNodeType => {
    const model = findModel(device, catalog);
    const position = nodePosition(t, autoPositions, device.id);
    const guest = resolveGuest(device, catalog);
    return {
      id: device.id,
      type: "device",
      position: position ?? { x: 0, y: 0 },
      // ゲストを表示しないときは隠す(つながるリンクも React Flow が隠す。SPEC 7.3)
      hidden: !position || (!showGuests && guest !== undefined),
      data: {
        label: resolveLabel(device),
        role: resolveRole(device, catalog),
        icon: model?.icon,
        modelName: model?.name ?? device.model,
        guest,
        host: device.host,
        vmid: device.vmid,
        ipLines: deviceIpLines(device, ipText(device.id)),
        problem: problems.get(device.id),
        diff: marks?.nodes.get(device.id),
        moved: marks?.moved.get(device.id),
      },
    };
  });
  // ブリッジと VNet の箱(SPEC 4.6)。ゲストと一緒に隠す
  const bridges = allBridges(t).map(({ key, host, bridge, vnet }): BridgeNodeType => {
    const device = t.devices.get(host);
    const info = device?.interfaces.get(bridge);
    const position = nodePosition(t, autoPositions, key);
    const node = {
      id: key,
      type: "bridge" as const,
      position: position ?? { x: 0, y: 0 },
      hidden: !position || !showGuests,
    };
    if (vnet) {
      // VNet の箱: 下に tag と subnets(フェーズ4-6 Q2)
      return {
        ...node,
        data: {
          name: bridge,
          host,
          vlanAware: false,
          ip: t.sdn.vnets.get(bridge)?.subnets ?? [],
          vnet: { zone: t.sdn.vnets.get(bridge)?.zone, tag: vnetTagText(t, bridge) },
          problem: worse(problems.get(key), vnetProblems.get(bridge)),
          diff: marks?.nodes.get(key),
          moved: marks?.moved.get(key),
        },
      };
    }
    return {
      ...node,
      data: {
        name: bridge,
        host,
        vlanAware: info?.vlanAware === true,
        vlans: info?.vlans,
        // ブリッジの IP と、ブリッジの上の VLAN インターフェースの IP(フェーズ4-3 Q1)
        ip: device ? bridgeIpLines(device, bridge, ipText(host)) : [],
        problem: problems.get(key),
        diff: marks?.nodes.get(key),
        moved: marks?.moved.get(key),
      },
    };
  });
  // テキスト(SPEC 7.7)。機器より先に並べて、機器の下に描く
  const notes = t.notes.map((note): NoteNodeType => ({
    id: noteNodeId(note.uid),
    type: "note",
    position: { x: note.x, y: note.y },
    data: {
      uid: note.uid,
      text: note.text,
      size: note.size ?? "medium",
      diff: marks?.notes.get(note.uid),
    },
  }));
  return [...notes, ...devices, ...bridges];
}

function buildEdges(
  t: Topology,
  autoPositions: ReadonlyMap<string, Position>,
  catalog: ModelCatalog,
  issues: Issue[],
  mergeLinks: boolean,
  marks: DiffMarks | undefined,
): CanvasEdge[] {
  const problems = worstProblems(issues, (target) =>
    target.kind === "link" ? target.id : undefined,
  );
  // 端が不正なリンクや、存在しないデバイスへのリンクは描けない(問題パネルに出る)。
  // ブリッジへのリンクは、ブリッジの箱につなぐ
  const ends: {
    link: (typeof t.links)[number];
    a: Endpoint;
    b: Endpoint;
    na: string;
    nb: string;
    aBond?: string;
    bBond?: string;
  }[] = [];
  for (const link of t.links) {
    if (link.a && link.b && t.devices.has(link.a.device) && t.devices.has(link.b.device)) {
      const na = endpointNodeId(t, link.a);
      const nb = endpointNodeId(t, link.b);
      const aBond = bondOf(t.devices.get(link.a.device), link.a.iface);
      const bBond = bondOf(t.devices.get(link.b.device), link.b.iface);
      ends.push({ link, a: link.a, b: link.b, na, nb, aBond, bBond });
    }
  }
  // 束ねた線(SPEC 7.3)は隣り合うように並べる(render.ts と同じ)
  const drawable = groupBundles(ends, ({ na, nb, aBond, bBond }) =>
    bundleKey({ a: na, b: nb, aBond, bBond }),
  );
  // まとめ表示(SPEC 7.3)では、同じ 2 台の間の 2 本以上の線を 1 本にする(組の最初の線で描く。render.ts と同じ)
  const items = (
    mergeLinks
      ? mergeLinkGroups(drawable, ({ na, nb }) => ({ a: na, b: nb }))
      : drawable.map((d) => [d])
  ).map((members) => ({ ...members[0], members }));
  const slots = parallelSlots(
    items.map(({ link, na, nb }) => ({ id: link.id, source: na, target: nb })),
  );
  const ipText = clusterIpText(t);
  const links = items.map(({ link, a, b, na, nb, aBond, bBond, members }): LinkEdgeType => {
    const slot = slots.get(link.id) ?? { index: 0, count: 1 };
    // 曲げた線の点(SPEC 7.3)。同じ 2 台の間の線は、同じ点を通る
    const key = bendKey(na, nb);
    const bends = {
      bendKey: key,
      bends: (key !== undefined && t.bends.get(key)) || [],
      sourceAt: nodePosition(t, autoPositions, na),
      targetAt: nodePosition(t, autoPositions, nb),
      // 飛び先表示の線(SPEC 7.3)と、手で動かした札の位置。両端だけを描く(EndLabels・JumpLinks)
      ...(key !== undefined && t.jumps.has(key) ? { jump: t.jumps.get(key) } : {}),
    };
    if (members.length > 1) {
      // まとめた線。線の種類が混ざっていれば、銅線と同じ灰色の実線にする。問題はいちばん重いもの
      const medias = new Set(members.map((m) => linkMedia(m.link, t, catalog)));
      const media = medias.size === 1 ? [...medias][0] : "copper";
      const problem = members.reduce<Severity | undefined>(
        (w, m) => worse(w, problems.get(m.link.id)),
        undefined,
      );
      const sideOf = (m: (typeof members)[number], node: string) => (m.na === node ? m.a : m.b);
      // 線の見た目(SPEC 4.3)は、まとめた線すべてで同じ項目だけを使う
      const look = commonLook(members.map((m) => lookOf(m.link)));
      // 差分の印は、メンバーの線の印を合わせる(SPEC 7.8)
      const diff = edgeDiff(members.map((m) => marks?.links.get(m.link.id)));
      return {
        id: mergedEdgeId(link.id),
        type: "link",
        source: na,
        target: nb,
        className: [
          `media-${media}`,
          "merged",
          ...lookClasses(look),
          ...(problem ? [`problem-${problem}`] : []),
          ...(diff ? [`diff-${diff.kind}`] : []),
        ].join(" "),
        data: {
          media,
          look,
          diff,
          aName: a.iface,
          bName: b.iface,
          slotIndex: slot.index,
          slotCount: slot.count,
          aBridge: na !== a.device,
          bBridge: nb !== b.device,
          merge: {
            links: members.map((m) => m.link.id),
            aNames: members.map((m) => sideOf(m, na).iface),
            bNames: members.map((m) => sideOf(m, nb).iface),
            bundles: members.map((m) => {
              const ends = { a: m.na, b: m.nb, aBond: m.aBond, bBond: m.bBond };
              return bundleKey(ends) === undefined ? undefined : ends;
            }),
          },
          ...bends,
        },
      };
    }
    const media = linkMedia(link, t, catalog);
    const problem = problems.get(link.id);
    const aInfo = interfaceInfo(t.devices.get(a.device), a.iface);
    const bInfo = interfaceInfo(t.devices.get(b.device), b.iface);
    const look = lookOf(link);
    const diff = edgeDiff([marks?.links.get(link.id)]);
    return {
      id: link.id,
      type: "link",
      source: na,
      target: nb,
      className: [
        `media-${media}`,
        ...lookClasses(look),
        ...(problem ? [`problem-${problem}`] : []),
        ...(diff ? [`diff-${diff.kind}`] : []),
      ].join(" "),
      data: {
        media,
        look,
        diff,
        aName: a.iface,
        bName: b.iface,
        aInfo,
        bInfo,
        aIps: aInfo?.ip?.map(ipText(a.device)),
        bIps: bInfo?.ip?.map(ipText(b.device)),
        label: link.label,
        linkId: link.linkId,
        slotIndex: slot.index,
        slotCount: slot.count,
        aBridge: na !== a.device,
        bBridge: nb !== b.device,
        aBond,
        bBond,
        aVlan: vlanSettingsOf(t.devices.get(a.device), a.iface)?.info,
        bVlan: vlanSettingsOf(t.devices.get(b.device), b.iface)?.info,
        ...bends,
      },
    };
  });
  // ブリッジとホストの間の線(フェーズ4-2 Q3)。members の無いブリッジは、ホストの中だけのネットワーク。
  // VNet の箱からは、ゾーンのブリッジの箱かホストへ引く(simple は引かない。フェーズ4-6 Q2)
  const uplinks = allBridges(t).flatMap(({ key, host, bridge, vnet }): UplinkEdgeType[] => {
    if (vnet) {
      const target = vnetUplinkTarget(t, host, bridge);
      if (target === undefined) return [];
      return [
        {
          id: `uplink:${key}`,
          type: "uplink",
          source: key,
          target,
          className: "media-virtual uplink",
          selectable: false,
          deletable: false,
          focusable: false,
          data: { bridge, vnet: true },
        },
      ];
    }
    const members = t.devices.get(host)?.interfaces.get(bridge)?.members ?? [];
    if (members.length === 0) return [];
    return [
      {
        id: `uplink:${key}`,
        type: "uplink",
        source: key,
        target: host,
        className: "media-virtual uplink",
        selectable: false,
        deletable: false,
        focusable: false,
        data: { bridge },
      },
    ];
  });
  return [...links, ...uplinks];
}

/** 重いほうの問題 */
function worse(a: Severity | undefined, b: Severity | undefined): Severity | undefined {
  return a === "error" || b === "error" ? "error" : (a ?? b);
}

/** 対象ごとに、いちばん重い問題を求める(赤 = エラー、黄 = 警告) */
function worstProblems(
  issues: Issue[],
  keyOf: (target: IssueTarget) => string | undefined,
): Map<string, Severity> {
  const result = new Map<string, Severity>();
  for (const issue of issues) {
    const key = keyOf(issue.target);
    if (key === undefined || result.get(key) === "error") continue;
    result.set(key, issue.severity);
  }
  return result;
}

/** 線の選択の印を、選んでいるリンクに合わせる。まとめた線は、まとめたリンクのどれかを選んでいれば選ぶ */
function withEdgeSelection(edges: CanvasEdge[], links: string[]): CanvasEdge[] {
  const selected = new Set(links);
  const shown = edges.flatMap((edge) =>
    linksOfEdge(edge).some((id) => selected.has(id)) ? [edge.id] : [],
  );
  return withSelection(edges, shown);
}

/** 選択の印を ids に合わせる。変わらない要素や、何も変わらない配列はそのまま返す */
/** 選んでいるノードの ID(機器・ブリッジの箱と、テキスト) */
function selectedNodeIds(selection: Selection): string[] {
  return [...selection.devices, ...(selection.notes ?? []).map(noteNodeId)];
}

function withSelection<T extends { id: string; selected?: boolean }>(
  items: T[],
  ids: string[],
): T[] {
  const selected = new Set(ids);
  let changed = false;
  const next = items.map((item) => {
    const on = selected.has(item.id);
    if (!!item.selected === on) return item;
    changed = true;
    return { ...item, selected: on };
  });
  return changed ? next : items;
}
