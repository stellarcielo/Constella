// トポロジのストア(SPEC 8.1 の「唯一の正」)。今の YAML 文字列も持ち、GUI と YAML エディタを同期する(SPEC 8章)。
// - GUI の編集はすべて edit() を通す。編集のたびに YAML を作り直し(コメントを残す)、
//   読み直して問題の位置を今の文字列にそろえる
// - YAML エディタの内容は setYamlDraft() で受け取り、commitYamlDraft() で読み込む(エディタが 300ms 待ってから呼ぶ)
// - YAML に構文エラーがある間、図は最後に正しく読めた状態のまま。その間の GUI の編集は確認してから当てる
// - 取り消し・やり直し(SPEC 7.4): GUI の編集 1 回、エディタの内容の読み込み 1 回(300ms の区切り)が 1 ステップ
// - 座標の無いデバイスは自動で並べる(SPEC 9章)。その位置は表示だけに使い、YAML には書かない(フェーズ2-3 Q1)

import { enableMapSet, produce } from "immer";
import { createStore } from "zustand/vanilla";
import {
  addBridge,
  addDevice,
  addGroup,
  addLink,
  addNote,
  adoptIdentity,
  allBridges,
  bridgeKey,
  checkDeviceId,
  computeLayout,
  createEmptyTopology,
  dropRemovedBends,
  dropRemovedJumps,
  dropRemovedLabels,
  type Endpoint,
  findGroup,
  ifNameKey,
  type Issue,
  type LabelOffset,
  type ModelCatalog,
  movableBendKeys,
  movableLabelKeys,
  moveDevices,
  moveJumpTag,
  moveNotes,
  type NoteSize,
  parseBridgeKey,
  parseTopology,
  placeMissing,
  placeNearHost,
  type Position,
  rebaseOnText,
  removeBridges,
  removeDevices,
  removeLinks,
  removeNotes,
  resetBends,
  resetJumpTags,
  resetLabels,
  resolveBridgeKey,
  type Routing,
  renameDevice,
  SCHEMA_COMMENT,
  serializeTopology,
  setBends,
  setJumps,
  setLabelOffset,
  shiftBends,
  type Topology,
  updateNote,
  validateTopology,
  type YamlBase,
} from "../core";

enableMapSet();

export interface Selection {
  /** デバイスID と、ブリッジの箱の ID(`ホストのデバイスID:ブリッジ名`。SPEC 4.6) */
  devices: string[];
  links: string[];
  /** 選んでいるグループの内部の識別子(uid。SPEC 7.5)。選ぶと、メンバーの機器も devices に入れる */
  group?: string;
  /** 選んでいるテキストの内部の識別子(uid。SPEC 7.7) */
  notes?: string[];
}

/**
 * キャンバスから届いた選択に、今選んでいるグループを引き継ぐ。選んでいる機器・リンクが変わらなければ
 * グループもそのまま(グループを選ぶとキャンバスが選択の印を合わせ、同じ選択が届くため)。
 * shown はキャンバスにある機器(隠したゲストなど、キャンバスに無い機器は比べない)
 */
export function keepGroupSelection(
  current: Selection,
  next: Selection,
  shown: (id: string) => boolean,
): Selection {
  if (current.group === undefined || next.group !== undefined) return next;
  const same =
    sameItems(current.devices.filter(shown), next.devices) &&
    sameItems(current.links, next.links) &&
    sameItems(current.notes ?? [], next.notes ?? []);
  return same ? { ...next, group: current.group } : next;
}

/**
 * 自動で並べた位置(autoPositions)のキー。デバイスは uid、ブリッジは「ホストの uid:ブリッジ名」
 * (ID を変えても位置が変わらないように)。無いデバイス・ブリッジなら undefined
 */
export function autoPositionKey(t: Topology, id: string): string | undefined {
  const device = t.devices.get(id);
  if (device) return device.uid;
  const bridge = resolveBridgeKey(t, id) === id ? parseBridgeKey(id) : undefined;
  const host = bridge && t.devices.get(bridge.host);
  return bridge && host ? `${host.uid}:${bridge.bridge}` : undefined;
}

/** デバイスかブリッジ(箱の ID)の今の位置。layout に無ければ自動で並べた位置 */
export function nodePosition(
  t: Topology,
  autoPositions: ReadonlyMap<string, Position>,
  id: string,
): Position | undefined {
  const key = autoPositionKey(t, id);
  return key === undefined ? undefined : (t.layout.get(id) ?? autoPositions.get(key));
}

/** YAML 文字列を変えた出どころ。"yaml" はエディタ自身の内容なので、エディタに書き戻さない */
export type YamlOrigin = "gui" | "yaml" | "file" | "history";

export interface TopologyState {
  /** 最後に正しく読めた図。GUI の編集はここに当てる */
  topology: Topology;
  /** topology を書き出すときに差分を当てる YAML(今の文字列を読んだもの) */
  base?: YamlBase;
  catalog: ModelCatalog;
  /** 開いているファイルのパス。新規(まだ保存していない)なら undefined */
  filePath?: string;
  /** 今の YAML 文字列(エディタに出す内容)。構文エラーのときはエラーのある文字列。問題の位置はこの中の位置 */
  yamlText: string;
  yamlOrigin: YamlOrigin;
  /** 開いた・保存したときの文字列。これと違えば未保存 */
  savedText: string;
  /** エディタで打ち込んで、まだ読み込んでいない文字列 */
  yamlDraft?: string;
  /** yamlText の構文エラー。あれば図は最後に正しく読めた状態のまま */
  yamlErrors: Issue[];
  /** 今の YAML を読んだときの問題(未知のキー、不正な値など) */
  yamlIssues: Issue[];
  /** 表示する問題 = 構文エラー + YAML 由来の問題 + 検証の問題 */
  issues: Issue[];
  /** 未保存の変更があるか */
  dirty: boolean;
  selection: Selection;
  /** GUI の編集を取りやめた回数(キャンバスが動かしかけた機器を元の位置に戻すため) */
  rejectedEdits: number;
  canUndo: boolean;
  canRedo: boolean;
  /**
   * 座標の無いデバイスとブリッジを自動で並べた位置(キーは autoPositionKey)。
   * 表示だけに使い、YAML には書かない。そのデバイスを動かしたときに初めて layout に書く
   */
  autoPositions: ReadonlyMap<string, Position>;
  /** 座標の無いデバイスを並べている最中か(並べ終わってから全体を表示するため) */
  placing: boolean;

  /** ファイルを開いた(または新規)。構文エラーがあっても開き、エディタで直せるようにする */
  /** unsaved なら、保存していない文書として開く(Proxmox VE から取り込んだとき。SPEC 10章) */
  openText(text: string, filePath?: string, options?: { unsaved?: boolean }): void;
  newDocument(): void;
  /** text を filePath に保存した */
  markSaved(filePath: string, text: string): void;
  /** エディタの今の内容(読み込みは commitYamlDraft で) */
  setYamlDraft(text: string): void;
  /** 打ち込み中の内容を読み込んで図に反映する */
  commitYamlDraft(): void;

  /**
   * すべての GUI の編集はここを通す。
   * coalesce が直前の編集と同じで 1 秒以内なら、取り消しの 1 ステップにまとめる(矢印キーの移動など)
   */
  edit(recipe: (draft: Topology) => void, options?: EditOptions): void;
  /** 取り消す。構文エラーがあれば、最初は最後に正しく読めた状態に戻すだけ */
  undo(): void;
  redo(): void;
  /** host を渡すと、そのホストのゲストにする(フェーズ4-1 Q2) */
  addDevice(modelId: string, position: Position, host?: string): string;
  /** ホストにブリッジを足してホストの下に置き、選ぶ。足したブリッジの箱の ID を返す(フェーズ4-2 Q1) */
  addBridge(host: string): string | undefined;
  moveDevices(positions: Iterable<[string, Position]>, options?: EditOptions): void;
  /** 機器とテキスト(左上の位置。キーは uid)を、まとめて 1 回の編集で動かす */
  moveItems(
    items: { devices?: Iterable<[string, Position]>; notes?: Iterable<[string, Position]> },
    options?: EditOptions,
  ): void;
  /** テキストを足す(SPEC 7.7)。足したテキストの uid を返す */
  addNote(at: Position, text: string, size?: NoteSize): string;
  /** テキストの文字・大きさを変える(変わらなければ編集にしない) */
  updateNote(uid: string, patch: { text?: string; size?: NoteSize | undefined }): void;
  /** 手で動かしたラベルの位置を書く(ドロップしたときに 1 回呼ぶ。キーは labelKey。SPEC 7.3) */
  moveLabel(key: string, offset: LabelOffset): void;
  /**
   * ラベルを自動の位置に戻す(keys を省けばすべて。飛び先表示の札もすべて)。
   * jumpKeys を渡すと、その線(layout._jumps のキー)の両端の札も戻す
   */
  resetLabels(keys?: string[], jumpKeys?: string[]): void;
  /** 曲げた線の点を書く(ドロップしたときに 1 回呼ぶ。キーは bendKey。点が無ければまっすぐに戻す。SPEC 7.3) */
  setBends(key: string, points: Position[]): void;
  /** 線をまっすぐに戻す(keys を省けばすべて) */
  resetBends(keys?: string[]): void;
  /** 線の形を変える(layout._routing。SPEC 4.3・7.3) */
  setRouting(routing: Routing): void;
  /** 線を飛び先表示にする(on)・やめて線でつなぐ(layout._jumps。キーは bendKey。SPEC 4.3・7.3) */
  setJumps(keys: string[], on: boolean): void;
  /** 飛び先表示の札を動かす(ドロップしたときに 1 回呼ぶ。位置は node の中心から見た札の中心。SPEC 7.3) */
  moveJumpTag(key: string, node: string, offset: Position): void;
  /** 飛び先表示の札を自動の位置に戻す(ends を省けばすべて。node を省けば、その線の両端) */
  resetJumpTags(ends?: { key: string; node?: string }[]): void;
  deleteDevices(ids: string[]): void;
  addLink(a: Endpoint, b: Endpoint): string;
  /** デバイスID を変える。使えない ID ならその理由を返す。選択も新しい ID に付け替える */
  renameDevice(oldId: string, newId: string): string | undefined;
  /** 指定したデバイス(ブリッジを含む)とリンクを削除する(デバイスにつながるリンクも消える) */
  deleteElements(elements: Partial<Selection>): void;
  deleteSelection(): void;
  setSelection(selection: Selection): void;
  /** 機器でグループを作り(SPEC 7.5)、そのグループを選ぶ。作ったグループの uid を返す(機器が無ければ作らない) */
  addGroup(members: string[]): string | undefined;
  /** グループを選ぶ。メンバー(図にあるデバイス)も選ぶ */
  selectGroup(uid: string): void;
  /** モデルの一覧を差し替え、検証をやり直す(ユーザーモデルの読み込み・変更。フェーズ3-4) */
  setCatalog(catalog: ModelCatalog): void;
  /**
   * 全デバイスを並べ直して layout に書き、手で動かしたラベルを自動の位置に戻し、曲げた線をまっすぐに戻す
   * (SPEC 9章の「自動整列」。1 ステップで取り消せる)
   */
  autoArrange(): Promise<void>;
}

export interface EditOptions {
  coalesce?: string;
}

export interface TopologyStoreOptions {
  /** YAML に構文エラーがある間に GUI で編集しようとしたら呼ぶ。true なら GUI の内容で上書きする(SPEC 8.3) */
  confirmOverwrite?(): Promise<boolean>;
}

export type TopologyStore = ReturnType<typeof createTopologyStore>;

const EMPTY_SELECTION: Selection = { devices: [], links: [] };
/** 新規のファイルの内容。先頭に JSON Schema のコメントを入れ、エディタで補完と検証が効くようにする(フェーズ2-5 Q4) */
export const EMPTY_YAML = `${SCHEMA_COMMENT}\nconstella: 1\n`;
/** 取り消せるステップの数 */
const HISTORY_LIMIT = 200;
/** この時間内に同じ種類の編集が続いたら、取り消しの 1 ステップにまとめる */
const COALESCE_MS = 1000;

/** 取り消し・やり直しで戻す状態 */
interface Snapshot {
  topology: Topology;
  base?: YamlBase;
  yamlText: string;
  yamlIssues: Issue[];
}

export function createTopologyStore(
  initialCatalog: ModelCatalog,
  options: TopologyStoreOptions = {},
) {
  /** モデルの一覧。ユーザーモデルを読み込んだり変えたりすると差し替わる(setCatalog) */
  let catalog = initialCatalog;
  let confirming = false;
  let past: Snapshot[] = [];
  let future: Snapshot[] = [];
  let lastCoalesce: { key: string; time: number } | undefined;
  /**
   * 最後に正しく読めた YAML 文字列(構文エラーの間も、取り消しの状態として使う)。
   * 構文エラーのあるファイルを開いた直後など、まだ無ければ undefined
   */
  let validText: string | undefined = EMPTY_YAML;

  const store = createStore<TopologyState>()((set, get) => {
    /** 今の(最後に正しく読めた)状態。正しく読めた状態がまだ無ければ undefined */
    const snapshot = (): Snapshot | undefined => {
      const { topology, base, yamlIssues } = get();
      return validText === undefined
        ? undefined
        : { topology, base, yamlText: validText, yamlIssues };
    };

    const updateHistoryFlags = () =>
      set({
        canUndo: past.length > 0 || (get().yamlErrors.length > 0 && validText !== undefined),
        canRedo: future.length > 0,
      });

    /** 変更前の状態を履歴に積む。新しい編集をしたら、やり直しの履歴は消える */
    const record = (coalesce?: string) => {
      const now = Date.now();
      const merge =
        coalesce !== undefined &&
        lastCoalesce?.key === coalesce &&
        now - lastCoalesce.time < COALESCE_MS;
      lastCoalesce = coalesce === undefined ? undefined : { key: coalesce, time: now };
      future = [];
      const current = snapshot();
      if (merge || !current) return;
      past.push(current);
      if (past.length > HISTORY_LIMIT) past.shift();
    };

    const resetHistory = () => {
      past = [];
      future = [];
      lastCoalesce = undefined;
    };

    /** 履歴の状態をそのまま戻す(識別子や選択も元どおりになる) */
    const restore = (s: Snapshot) => {
      validText = s.yamlText;
      set({
        topology: s.topology,
        base: s.base,
        yamlIssues: s.yamlIssues,
        yamlText: s.yamlText,
        yamlOrigin: "history",
        yamlDraft: undefined,
        yamlErrors: [],
        issues: computeIssues(s.topology, catalog, s.base, s.yamlIssues),
        dirty: s.yamlText !== get().savedText,
        selection: keepExisting(get().selection, s.topology),
      });
    };

    /** YAML 文字列を読み込んで図に反映する。構文エラーなら図はそのまま */
    const applyText = (text: string, origin: YamlOrigin) => {
      const { topology, base, yamlIssues, savedText, selection } = get();
      const parsed = parseTopology(text, { catalog });
      // エディタで書き換えたら、やり直しの履歴は消える。正しく読めたときだけ取り消しのステップにする
      if (origin === "yaml") {
        if (parsed.ok) record();
        else future = [];
      }
      if (!parsed.ok) {
        set({
          yamlText: text,
          yamlOrigin: origin,
          yamlDraft: undefined,
          yamlErrors: parsed.issues,
          // 最後に正しく読めた図の問題は、位置が今の文字列と合わないので位置を外す
          issues: [
            ...parsed.issues,
            ...computeIssues(topology, catalog, base, yamlIssues).map((i) => ({
              ...i,
              range: undefined,
            })),
          ],
          dirty: text !== savedText,
        });
        return;
      }
      const adopted = adoptIdentity(topology, parsed);
      validText = text;
      set({
        topology: adopted.topology,
        base: adopted.base,
        yamlIssues: adopted.issues,
        yamlText: text,
        yamlOrigin: origin,
        yamlDraft: undefined,
        yamlErrors: [],
        issues: computeIssues(adopted.topology, catalog, adopted.base, adopted.issues),
        dirty: text !== savedText,
        selection: keepExisting(selection, adopted.topology),
      });
    };

    /** 構文エラーのある YAML を捨てて、最後に正しく読めた文字列(無ければ今の図から作った文字列)に戻す */
    const discardInvalidYaml = () => {
      const { topology, base } = get();
      applyText(validText ?? serializeTopology(topology, base).text, "history");
      updateHistoryFlags();
    };

    const initial = parseTopology(EMPTY_YAML, { catalog });
    if (!initial.ok) throw new Error("unreachable");

    return {
      topology: initial.topology,
      base: initial.base,
      catalog,
      yamlText: EMPTY_YAML,
      yamlOrigin: "file",
      savedText: EMPTY_YAML,
      yamlErrors: [],
      yamlIssues: [],
      issues: validateTopology(initial.topology, catalog, initial.base),
      dirty: false,
      selection: EMPTY_SELECTION,
      rejectedEdits: 0,
      canUndo: false,
      canRedo: false,
      autoPositions: new Map(),
      placing: false,

      openText(text, filePath, options) {
        // 前のファイルの図や識別子は引き継がない
        set({
          topology: createEmptyTopology(),
          base: undefined,
          yamlIssues: [],
          filePath,
          savedText: options?.unsaved ? "" : text,
          selection: EMPTY_SELECTION,
          autoPositions: new Map(),
        });
        resetHistory();
        validText = undefined;
        applyText(text, "file");
        updateHistoryFlags();
      },

      newDocument() {
        get().openText(EMPTY_YAML);
      },

      markSaved(filePath, text) {
        set({ filePath, savedText: text, dirty: get().yamlText !== text });
      },

      setYamlDraft(text) {
        if (text !== get().yamlDraft) set({ yamlDraft: text });
      },

      commitYamlDraft() {
        const { yamlDraft, yamlText } = get();
        if (yamlDraft === undefined) return;
        if (yamlDraft === yamlText) set({ yamlDraft: undefined });
        else applyText(yamlDraft, "yaml");
        updateHistoryFlags();
      },

      undo() {
        // 打ち込み中の内容を 1 ステップにしてから取り消す
        get().commitYamlDraft();
        if (get().yamlErrors.length > 0) {
          // 正しく読めた状態がまだ無ければ(構文エラーのファイルを開いた直後)、戻す先が無い
          if (validText === undefined) return;
          discardInvalidYaml();
        } else {
          const prev = past.pop();
          const current = snapshot();
          if (!prev || !current) return;
          future.push(current);
          restore(prev);
        }
        lastCoalesce = undefined;
        updateHistoryFlags();
      },

      redo() {
        get().commitYamlDraft();
        const current = snapshot();
        const next = current && future.pop();
        if (!current || !next) return;
        past.push(current);
        restore(next);
        lastCoalesce = undefined;
        updateHistoryFlags();
      },

      edit(recipe, editOptions = {}) {
        // 打ち込み中の内容を先に読み込む(GUI の編集で上書きして消さないように)
        get().commitYamlDraft();
        if (get().yamlErrors.length > 0) {
          set({ rejectedEdits: get().rejectedEdits + 1 });
          if (confirming || !options.confirmOverwrite) return;
          confirming = true;
          void options.confirmOverwrite().then((ok) => {
            confirming = false;
            if (!ok) return;
            discardInvalidYaml();
            get().edit(recipe, editOptions);
          });
          return;
        }
        const { topology, base, selection, savedText } = get();
        // 編集でラベルが無くなった端(消したリンクやデバイスなど)の、手で動かした位置も消す。
        // 線が無くなった 2 台の、曲げた点と飛び先表示も消す
        const movable = topology.labelLayout.size > 0 ? movableLabelKeys(topology) : undefined;
        const bendable =
          topology.bends.size > 0 || topology.jumps.size > 0
            ? movableBendKeys(topology)
            : undefined;
        const next = produce(topology, (draft) => {
          recipe(draft);
          if (movable) dropRemovedLabels(draft, movable);
          if (bendable) {
            dropRemovedBends(draft, bendable);
            dropRemovedJumps(draft, bendable);
          }
        });
        if (next === topology) return;
        record(editOptions.coalesce);
        const written = serializeTopology(next, base);
        // 書き出した YAML を読み直して、問題の位置を今の文字列にそろえる
        const rebased = rebaseOnText(written.text, next, catalog);
        const nextBase = rebased?.base ?? written.base;
        const yamlIssues = rebased?.fileIssues ?? get().yamlIssues;
        validText = written.text;
        set({
          topology: next,
          base: nextBase,
          yamlIssues,
          yamlText: written.text,
          yamlOrigin: "gui",
          issues: computeIssues(next, catalog, nextBase, yamlIssues),
          dirty: written.text !== savedText,
          selection: keepExisting(selection, next),
        });
        updateHistoryFlags();
      },

      addDevice(modelId, position, host) {
        let id = "";
        get().edit((t) => {
          id = addDevice(t, { model: modelId, position, host }, get().catalog);
        });
        return id;
      },

      addBridge(host) {
        const { topology, autoPositions, catalog: models } = get();
        const device = topology.devices.get(host);
        if (!device) return undefined;
        // ホストの下の段に、ほかのホストの枠や機器と重ならないように置く
        const position = placeNearHost(
          topology,
          (id) => nodePosition(topology, autoPositions, id),
          host,
          "bridge",
        );
        let key: string | undefined;
        get().edit((t) => {
          const name = addBridge(t, host, models, position);
          if (name !== undefined) key = bridgeKey(host, name);
        });
        if (key !== undefined) get().setSelection({ devices: [key], links: [] });
        return key;
      },

      moveDevices(positions, moveOptions) {
        get().moveItems({ devices: positions }, moveOptions);
      },

      moveItems({ devices = [], notes = [] }, moveOptions) {
        // 位置が変わっていなければ編集にしない(クリックだけで未保存にならないように)
        const { topology, autoPositions } = get();
        const changed = changedPositions(topology.layout, devices);
        const movedNotes = [...notes].filter(([uid, p]) => {
          const note = topology.notes.find((n) => n.uid === uid);
          return note !== undefined && (note.x !== Math.round(p.x) || note.y !== Math.round(p.y));
        });
        if (changed.length === 0 && movedNotes.length === 0) return;
        // 両端をそろって動かした線は、曲げた点も一緒に動かす(SPEC 7.3)
        const moved = new Map<string, Position>();
        for (const [id, pos] of changed) {
          const from = nodePosition(topology, autoPositions, id);
          if (from) moved.set(id, { x: pos.x - from.x, y: pos.y - from.y });
        }
        get().edit((t) => {
          moveDevices(t, changed);
          shiftBends(t, moved);
          moveNotes(t, movedNotes);
        }, moveOptions);
      },

      addNote(at, text, size) {
        let uid = "";
        get().edit((t) => {
          uid = addNote(t, at, text, size);
        });
        return uid;
      },

      updateNote(uid, patch) {
        const note = get().topology.notes.find((n) => n.uid === uid);
        if (!note) return;
        const sameText = patch.text === undefined || patch.text === note.text;
        const sameSize = !("size" in patch) || (patch.size ?? "medium") === (note.size ?? "medium");
        if (sameText && sameSize) return;
        get().edit((t) => updateNote(t, uid, patch));
      },

      moveLabel(key, offset) {
        const cur = get().topology.labelLayout.get(key);
        if (cur?.along === Math.round(offset.along) && cur.side === Math.round(offset.side)) return;
        get().edit((t) => setLabelOffset(t, key, offset));
      },

      resetLabels(keys, jumpKeys) {
        get().edit((t) => {
          resetLabels(t, keys);
          resetJumpTags(
            t,
            keys === undefined ? undefined : (jumpKeys ?? []).map((key) => ({ key })),
          );
        });
      },

      setBends(key, points) {
        const cur = get().topology.bends.get(key) ?? [];
        const same =
          cur.length === points.length &&
          cur.every((p, i) => p.x === Math.round(points[i].x) && p.y === Math.round(points[i].y));
        if (same) return;
        get().edit((t) => setBends(t, key, points));
      },

      resetBends(keys) {
        get().edit((t) => resetBends(t, keys));
      },

      setRouting(routing) {
        if (get().topology.routing === routing) return;
        get().edit((t) => {
          t.routing = routing;
        });
      },

      setJumps(keys, on) {
        const { jumps } = get().topology;
        if (keys.every((key) => jumps.has(key) === on)) return;
        get().edit((t) => setJumps(t, keys, on));
      },

      moveJumpTag(key, node, offset) {
        const cur = get().topology.jumps.get(key)?.[node];
        if (cur?.x === Math.round(offset.x) && cur.y === Math.round(offset.y)) return;
        get().edit((t) => moveJumpTag(t, key, node, offset));
      },

      resetJumpTags(ends) {
        get().edit((t) => resetJumpTags(t, ends));
      },

      deleteDevices(ids) {
        if (ids.length === 0) return;
        get().edit((t) => removeDevices(t, ids));
      },

      addLink(a, b) {
        let id = "";
        get().edit((t) => {
          id = addLink(t, a, b, get().catalog);
        });
        return id;
      },

      renameDevice(oldId, newId) {
        if (oldId === newId) return undefined;
        const error = checkDeviceId(get().topology, newId, oldId);
        if (error) return error;
        const wasSelected = get().selection.devices.includes(oldId);
        get().edit((t) => renameDevice(t, oldId, newId));
        if (wasSelected && get().topology.devices.has(newId)) {
          const { selection } = get();
          get().setSelection({ ...selection, devices: [...selection.devices, newId] });
        }
        return undefined;
      },

      deleteElements({ devices = [], links = [], notes = [] }) {
        if (devices.length === 0 && links.length === 0 && notes.length === 0) return;
        get().edit((t) => {
          removeLinks(t, links);
          removeBridges(
            t,
            devices.filter((id) => !t.devices.has(id)),
          );
          removeDevices(t, devices);
          removeNotes(t, notes);
        });
      },

      deleteSelection() {
        get().deleteElements(get().selection);
      },

      setSelection(selection) {
        if (!sameSelection(get().selection, selection)) set({ selection });
      },

      addGroup(members) {
        const { topology } = get();
        if (!members.some((id) => topology.devices.has(id))) return undefined;
        let uid: string | undefined;
        get().edit((t) => {
          uid = addGroup(t, members);
        });
        if (uid !== undefined) get().selectGroup(uid);
        return uid;
      },

      selectGroup(uid) {
        const { topology } = get();
        const group = findGroup(topology, uid);
        if (!group) return;
        const devices = [...new Set(group.members)].filter((id) => topology.devices.has(id));
        get().setSelection({ devices, links: [], group: uid });
      },

      setCatalog(next) {
        catalog = next;
        const { topology, base, yamlIssues, yamlErrors } = get();
        const issues = computeIssues(topology, next, base, yamlIssues);
        set({
          catalog: next,
          // 構文エラーの間は、最後に正しく読めた図の問題の位置を外す(applyText と同じ)
          issues:
            yamlErrors.length > 0
              ? [...yamlErrors, ...issues.map((i) => ({ ...i, range: undefined }))]
              : issues,
        });
      },

      async autoArrange() {
        get().commitYamlDraft();
        const positions = await computeLayout(get().topology, catalog);
        // 並べている間に消えたデバイスは飛ばす(moveDevices が無い ID を無視する)。
        // 並べ直すと手で動かしたラベル・飛び先表示の札の位置と曲げた点が合わなくなるので、
        // 自動の位置・まっすぐに戻す(SPEC 9章)
        const changed = changedPositions(get().topology.layout, positions);
        get().edit((t) => {
          moveDevices(t, changed);
          resetLabels(t);
          resetJumpTags(t);
          resetBends(t);
        });
      },
    };
  });

  // 座標の無いデバイスとブリッジが現れたら並べる。並べている間にまた現れたら、終わってからもう一度並べる
  let placingRun: Promise<void> | undefined;
  let again = false;
  const missingDevices = () => {
    const { topology, autoPositions } = store.getState();
    return [...topology.devices.keys(), ...allBridges(topology).map((bridge) => bridge.key)].filter(
      (id) => {
        const key = autoPositionKey(topology, id);
        return !topology.layout.has(id) && key !== undefined && !autoPositions.has(key);
      },
    );
  };
  const placeAll = async () => {
    try {
      do {
        again = false;
        const missing = missingDevices();
        if (missing.length === 0) break;
        const { topology, autoPositions } = store.getState();
        const laid = await placeMissing(topology, catalog, missing, (id) =>
          nodePosition(topology, autoPositions, id),
        );
        const next = new Map(store.getState().autoPositions);
        for (const id of missing) {
          const pos = laid.get(id);
          const key = autoPositionKey(topology, id);
          if (pos && key !== undefined) next.set(key, pos);
        }
        store.setState({ autoPositions: next });
      } while (again);
    } finally {
      store.setState({ placing: false });
    }
  };
  const schedulePlacement = () => {
    if (missingDevices().length === 0) return;
    if (placingRun) {
      again = true;
      return;
    }
    store.setState({ placing: true });
    placingRun = placeAll().finally(() => {
      placingRun = undefined;
    });
  };
  store.subscribe((state, prev) => {
    if (state.topology !== prev.topology || state.autoPositions !== prev.autoPositions) {
      schedulePlacement();
    }
  });
  return store;
}

function computeIssues(
  t: Topology,
  catalog: ModelCatalog,
  base: YamlBase | undefined,
  yamlIssues: Issue[],
): Issue[] {
  return [...yamlIssues.filter((i) => targetExists(i, t)), ...validateTopology(t, catalog, base)];
}

/**
 * 問題の対象がまだあるか。読み直しに失敗したとき(通常は起きない)に、
 * 削除したデバイスやリンクの古い問題を出さないための安全策。
 */
function targetExists(issue: Issue, t: Topology): boolean {
  const target = issue.target;
  switch (target.kind) {
    // layout の不正な値は、デバイスを消しても YAML に残る(保存処理は解釈できた座標しか消さない)
    case "document":
    case "layout":
    case "label":
    case "bend":
    case "jump":
      return true;
    case "note":
      return target.index < t.notes.length;
    case "device":
      return t.devices.has(target.id);
    case "interface": {
      const device = t.devices.get(target.device);
      const key = ifNameKey(target.name);
      return !!device && [...device.interfaces.keys()].some((name) => ifNameKey(name) === key);
    }
    case "link":
      return t.links.some((l) => l.id === target.id);
    case "group":
      return target.index < t.groups.length;
    case "sdn":
      return t.sdn[target.section].has(target.id);
  }
}

/** 位置が変わったものだけを残す(ドラッグせずに離しただけで編集にしないため) */
function changedPositions(
  layout: ReadonlyMap<string, Position>,
  positions: Iterable<[string, Position]>,
): [string, Position][] {
  return [...positions].filter(([id, p]) => {
    const cur = layout.get(id);
    return !cur || cur.x !== Math.round(p.x) || cur.y !== Math.round(p.y);
  });
}

/** 消えた要素を選択から外す */
function keepExisting(selection: Selection, t: Topology): Selection {
  const devices = selection.devices.filter(
    (id) => t.devices.has(id) || resolveBridgeKey(t, id) === id,
  );
  const links = selection.links.filter((id) => t.links.some((l) => l.id === id));
  const group =
    selection.group !== undefined && findGroup(t, selection.group) ? selection.group : undefined;
  const notes = (selection.notes ?? []).filter((uid) => t.notes.some((n) => n.uid === uid));
  const next: Selection = {
    devices,
    links,
    ...(group === undefined ? {} : { group }),
    ...(notes.length === 0 ? {} : { notes }),
  };
  return sameSelection(selection, next) ? selection : next;
}

function sameSelection(a: Selection, b: Selection): boolean {
  return (
    sameItems(a.devices, b.devices) &&
    sameItems(a.links, b.links) &&
    sameItems(a.notes ?? [], b.notes ?? []) &&
    a.group === b.group
  );
}

function sameItems(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((x) => set.has(x));
}
