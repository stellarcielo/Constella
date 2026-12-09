// 画面の状態(モード、作りかけの接続、表示オプション)。トポロジとは分けて持ち、Undo の対象にしない。

import { createStore } from "zustand/vanilla";
import {
  type Endpoint,
  GROUP_KINDS,
  type GroupKind,
  type Guide,
  type PortType,
  type Position,
  type SourceRange,
  type Viewport,
} from "../core";
import { LAYER_GROUP_KINDS, LAYER_PRESETS, type ViewLayer } from "./viewLayers";

export type Mode = "select" | "connect";

/** A 側で選んだポート */
export interface ChosenPort {
  endpoint: Endpoint;
  type?: PortType;
}

/** 接続の進み具合(SPEC 7.2) */
export type ConnectState =
  | { stage: "idle" }
  /** A 側のポートを選んでいる */
  | { stage: "pickA"; device: string }
  /** A 側のポートを選び終え、B 側のデバイスのクリックを待っている */
  | { stage: "awaitB"; a: ChosenPort }
  /** B 側のポートを選んでいる */
  | { stage: "pickB"; a: ChosenPort; device: string };

/**
 * 右クリックのメニューを出した物(SPEC 7.6)。機器・ブリッジの箱と線は、選んでいる物にまとめて効く。
 * pane の at は、貼り付ける位置(フローの座標。パレットから置くときと同じく、アイコンの左上の基準)
 */
export type MenuTarget =
  | { kind: "nodes" }
  | { kind: "links" }
  | { kind: "group"; uid: string }
  /** at は機器を置くときの左上(右クリックした位置がアイコンの中心になる)、point は右クリックした位置 */
  | { kind: "pane"; at: Position; point: Position };

/** 開いている右クリックのメニュー。x・y は出す位置(ウィンドウの座標) */
export interface ContextMenuState {
  x: number;
  y: number;
  target: MenuTarget;
}

/** 表示オプション(SPEC 7.3)。YAML には書かず、アプリに覚えておく */
export interface ViewOptions {
  /** リンク両端の IF 名ラベルを表示する */
  showIfLabels: boolean;
  /** IF 名を長い形(GigabitEthernet0/1)で表示する */
  longIfNames: boolean;
  /** YAML エディタを表示する */
  showYaml: boolean;
  /** グループの枠を表示する(フェーズ3-1 Q5) */
  showGroups: boolean;
  /** IF 名ラベルの下にトランシーバを表示する(SPEC 5.4) */
  showTransceiver: boolean;
  /** IF 名ラベルの下に IP を表示する(フェーズ3-2 Q2) */
  showIp: boolean;
  /** IF 名ラベルの下に VLAN を表示する(フェーズ3-2 Q2) */
  showVlan: boolean;
  /** 枠を表示するグループの種類(種類なし・custom・cluster は常に表示。フェーズ3-3) */
  groupKinds: GroupKind[];
  /** ゲスト(VM・コンテナ)とホストの枠を表示する(フェーズ4-1) */
  showGuests: boolean;
  /** 同じ 2 台の間の 2 本以上の線を、1 本にまとめて描く(ツールバーの「線をまとめる」。SPEC 7.3) */
  mergeLinks: boolean;
  /** リンクID(SPEC 4.3)を線の真ん中に表示する(ツールバーの「リンクID」) */
  showLinkIds: boolean;
  /** 機器を動かす・置くときに、アイコンの中心を背景の点(方眼)に合わせる(ツールバーの「グリッド」。SPEC 7.4) */
  snapToGrid: boolean;
}

export const DEFAULT_VIEW: ViewOptions = {
  showIfLabels: true,
  longIfNames: false,
  showYaml: true,
  showGroups: true,
  showTransceiver: true,
  showIp: true,
  showVlan: true,
  groupKinds: [...LAYER_GROUP_KINDS],
  showGuests: true,
  mergeLinks: false,
  showLinkIds: false,
  snapToGrid: false,
};
const VIEW_STORAGE_KEY = "constella.view";

/** ドラッグ中の、曲げた線の点(SPEC 7.3)。キーは bendKey、点はキーの順。ドロップしたときにストアへ書く */
export interface BendDrag {
  key: string;
  points: Position[];
}

export interface UiState {
  mode: Mode;
  connect: ConnectState;
  view: ViewOptions;
  /** ドラッグ中の曲げた線の点(線とラベルを、ドラッグに付いていかせる) */
  bendDrag?: BendDrag;
  /** ドラッグ中に出すガイドの線(SPEC 7.4) */
  guides: Guide[];
  /** その場で書き換えているテキスト(SPEC 7.7)。fresh は置いたばかりのテキスト(取り消すと消す) */
  editingNote?: { uid: string; fresh: boolean };
  /**
   * 表示位置を合わせる要求。id が変わるたびにキャンバスが合わせる。
   * viewport があればその位置に、center があればその点が真ん中に来るように(拡大率は変えない)、
   * focus があればそのデバイスが見えるように、どれも無ければ全体が見えるようにする
   */
  viewRequest: { id: number; viewport?: Viewport; focus?: string[]; center?: Position };
  /** 問題パネルを開いているか */
  problemsOpen: boolean;
  /** 変更の一覧(Git の差分表示。SPEC 7.8)を開いているか。問題パネルと同じ場所に出し、どちらか一方だけ開く */
  changesOpen: boolean;
  /** 一覧から移った、目立たせるゴースト(消えたもの)のキー。id は、同じものを続けて選んだときも目立たせ直すため */
  ghostFocus?: { key: string; id: number };
  /** YAML エディタで、この範囲までスクロールして選択する要求(id が変わるたび) */
  editorJump: { id: number; range?: SourceRange };
  /** 開いている右クリックのメニュー(SPEC 7.6) */
  contextMenu?: ContextMenuState;

  setMode(mode: Mode): void;
  toggleConnectMode(): void;
  /** 接続モードでデバイスをクリックした */
  clickDevice(id: string): void;
  /** 接続モードにして、そのデバイスのポートを選ぶところから始める(右クリックのメニュー。SPEC 7.6) */
  startConnect(device: string): void;
  /** ポートを選んだ。B 側まで選び終えたら、作るリンクの両端を返す */
  choosePort(port: ChosenPort): { a: Endpoint; b: Endpoint } | undefined;
  /**
   * 接続モードでブリッジの箱をクリックした。ポートを選ぶ画面は出さず、そのブリッジを端にする
   * (フェーズ4-2)。B 側だったら、作るリンクの両端を返す
   */
  clickBridge(bridge: Endpoint): { a: Endpoint; b: Endpoint } | undefined;
  /** Esc。作りかけの接続があれば取りやめ、無ければ選択モードに戻る */
  escape(): void;
  /** 空いている所をクリックした。作りかけの接続を取りやめる */
  clickPane(): void;
  setView(view: Partial<ViewOptions>): void;
  setBendDrag(drag: BendDrag | undefined): void;
  setGuides(guides: Guide[]): void;
  setEditingNote(editing: { uid: string; fresh: boolean } | undefined): void;
  /** 表示レイヤーを選ぶ(表示オプションをまとめて設定する。フェーズ3-3) */
  setLayer(layer: ViewLayer): void;
  requestView(request?: { viewport?: Viewport; focus?: string[]; center?: Position }): void;
  setProblemsOpen(open: boolean): void;
  setChangesOpen(open: boolean): void;
  /** ゴースト(消えたもの)を目立たせる(SPEC 7.8) */
  focusGhost(key: string): void;
  /** ゴーストの目立たせ(と、動かした機器の前の位置と矢印)を消す */
  clearGhostFocus(): void;
  jumpToYaml(range: SourceRange): void;
  openContextMenu(menu: ContextMenuState): void;
  closeContextMenu(): void;
}

/** 表示オプションを覚えておく場所。テストでは渡さない */
export type ViewStorage = Pick<Storage, "getItem" | "setItem">;

const IDLE: ConnectState = { stage: "idle" };

export function createUiStore(storage?: ViewStorage) {
  const store = createStore<UiState>()((set, get) => ({
    mode: "select",
    connect: IDLE,
    view: loadView(storage),
    viewRequest: { id: 0 },
    guides: [],
    problemsOpen: false,
    changesOpen: false,
    editorJump: { id: 0 },

    setMode(mode) {
      if (mode !== get().mode) set({ mode, connect: IDLE });
    },

    toggleConnectMode() {
      get().setMode(get().mode === "connect" ? "select" : "connect");
    },

    clickDevice(id) {
      const { mode, connect } = get();
      if (mode !== "connect") return;
      switch (connect.stage) {
        case "idle":
        case "pickA":
          set({ connect: { stage: "pickA", device: id } });
          break;
        case "awaitB":
        case "pickB":
          set({ connect: { stage: "pickB", a: connect.a, device: id } });
          break;
      }
    },

    startConnect(device) {
      set({ mode: "connect", connect: { stage: "pickA", device } });
    },

    choosePort(port) {
      const { connect } = get();
      if (connect.stage === "pickA") {
        set({ connect: { stage: "awaitB", a: port } });
        return undefined;
      }
      if (connect.stage === "pickB") {
        set({ connect: IDLE });
        return { a: connect.a.endpoint, b: port.endpoint };
      }
      return undefined;
    },

    clickBridge(bridge) {
      const { mode, connect } = get();
      if (mode !== "connect") return undefined;
      if (connect.stage === "awaitB" || connect.stage === "pickB") {
        set({ connect: IDLE });
        return { a: connect.a.endpoint, b: bridge };
      }
      set({ connect: { stage: "awaitB", a: { endpoint: bridge } } });
      return undefined;
    },

    escape() {
      const { mode, connect } = get();
      if (connect.stage !== "idle") set({ connect: IDLE });
      else if (mode === "connect") set({ mode: "select" });
    },

    clickPane() {
      if (get().connect.stage !== "idle") set({ connect: IDLE });
    },

    setView(view) {
      set({ view: { ...get().view, ...view } });
    },

    setBendDrag(bendDrag) {
      set({ bendDrag });
    },

    setEditingNote(editingNote) {
      set({ editingNote });
    },

    setGuides(guides) {
      // 出していないときに、空のガイドを何度も入れ直さない(ドラッグのたびに描き直さないように)
      if (guides.length === 0 && get().guides.length === 0) return;
      set({ guides });
    },

    setLayer(layer) {
      get().setView(LAYER_PRESETS[layer]);
    },

    requestView(request = {}) {
      set({ viewRequest: { ...request, id: get().viewRequest.id + 1 } });
    },

    // 問題パネルと変更の一覧は同じ場所に出すので、片方を開くともう片方を閉じる
    setProblemsOpen(problemsOpen) {
      set(problemsOpen ? { problemsOpen, changesOpen: false } : { problemsOpen });
    },

    setChangesOpen(changesOpen) {
      set(changesOpen ? { changesOpen, problemsOpen: false } : { changesOpen });
    },

    clearGhostFocus() {
      if (get().ghostFocus) set({ ghostFocus: undefined });
    },

    focusGhost(key) {
      set({ ghostFocus: { key, id: (get().ghostFocus?.id ?? 0) + 1 } });
    },

    jumpToYaml(range) {
      set({ editorJump: { id: get().editorJump.id + 1, range } });
    },

    openContextMenu(contextMenu) {
      set({ contextMenu });
    },

    closeContextMenu() {
      if (get().contextMenu) set({ contextMenu: undefined });
    },
  }));
  if (storage) {
    store.subscribe((state, prev) => {
      if (state.view === prev.view) return;
      try {
        storage.setItem(VIEW_STORAGE_KEY, JSON.stringify(state.view));
      } catch {
        // 保存できなくても表示には影響しない
      }
    });
  }
  return store;
}

function loadView(storage?: ViewStorage): ViewOptions {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(VIEW_STORAGE_KEY) ?? "null");
    if (typeof saved !== "object" || saved === null) return DEFAULT_VIEW;
    const {
      showIfLabels,
      longIfNames,
      showYaml,
      showGroups,
      showTransceiver,
      showIp,
      showVlan,
      groupKinds,
      showGuests,
      mergeLinks,
      showLinkIds,
      snapToGrid,
    } = saved as Record<string, unknown>;
    return {
      showIfLabels: typeof showIfLabels === "boolean" ? showIfLabels : DEFAULT_VIEW.showIfLabels,
      longIfNames: typeof longIfNames === "boolean" ? longIfNames : DEFAULT_VIEW.longIfNames,
      showYaml: typeof showYaml === "boolean" ? showYaml : DEFAULT_VIEW.showYaml,
      showGroups: typeof showGroups === "boolean" ? showGroups : DEFAULT_VIEW.showGroups,
      showTransceiver:
        typeof showTransceiver === "boolean" ? showTransceiver : DEFAULT_VIEW.showTransceiver,
      showIp: typeof showIp === "boolean" ? showIp : DEFAULT_VIEW.showIp,
      showVlan: typeof showVlan === "boolean" ? showVlan : DEFAULT_VIEW.showVlan,
      groupKinds: Array.isArray(groupKinds)
        ? GROUP_KINDS.filter((kind) => groupKinds.includes(kind))
        : DEFAULT_VIEW.groupKinds,
      showGuests: typeof showGuests === "boolean" ? showGuests : DEFAULT_VIEW.showGuests,
      mergeLinks: typeof mergeLinks === "boolean" ? mergeLinks : DEFAULT_VIEW.mergeLinks,
      showLinkIds: typeof showLinkIds === "boolean" ? showLinkIds : DEFAULT_VIEW.showLinkIds,
      snapToGrid: typeof snapToGrid === "boolean" ? snapToGrid : DEFAULT_VIEW.snapToGrid,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}
