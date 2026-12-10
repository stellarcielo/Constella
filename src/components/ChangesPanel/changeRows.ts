// 変更の一覧(Git の差分表示。SPEC 7.8)の行。並び順・名前・変わった項目の文は core の diffEntries
// (CLI・MCP と同じ文)で作り、画面で使う「非表示」と「クリックで選ぶもの・移るゴースト」を足す。
// 画面に頼らない関数にして、単体テストで確かめる。

import {
  allBridges,
  DIFF_ENTRY_LABELS,
  type DiffEntry,
  type DiffEntryWhat,
  diffEntries,
  type DiffKind,
  ghostGroupKey,
  ghostLinkKey,
  ghostNoteKey,
  type GroupKind,
  groupKindFilter,
  type IssueTarget,
  isBridgeEndpoint,
  type Link,
  type ModelCatalog,
  moveGhostKey,
  parseBridgeKey,
  resolveGuest,
  type Topology,
  type TopologyDiff,
} from "../../core";

export interface ChangeRow {
  /** React の key(種類と、機器 ID かリンクの番号) */
  key: string;
  kind: DiffKind;
  /** meta は図の情報(タイトル・説明など。クリックで、図全体のインスペクタを出す) */
  what: ChangeWhat;
  /** 機器 ID、リンクの表示名(「C001: rt1:Gi0/0 ↔ sw1:Gi0/1」)、グループの名前(「ラック: R1」) */
  name: string;
  /** 変わった項目の 1 行の要約(変わったものだけ) */
  summary: string;
  /** 変わった項目のすべての行(マウスを載せると出す) */
  details: string[];
  /** 図に出ていない(隠したゲストと、そこにつながるリンク・ブリッジへのリンク) */
  hidden: boolean;
  /** クリックで選ぶもの(今あるものだけ。消えたものは undefined) */
  target?: IssueTarget;
  /** 消えたもののゴーストのキー(クリックで、その位置へ移って目立たせる) */
  ghost?: string;
}

export type ChangeWhat = DiffEntryWhat;

/** 行の種類の名前 */
export const CHANGE_WHAT_LABELS = DIFF_ENTRY_LABELS;

export interface ChangeRowOptions {
  catalog: ModelCatalog;
  /** ゲストを表示しているか(隠しているときは、ゲストとブリッジの行に「非表示」と添える) */
  showGuests: boolean;
  /** グループの枠を出しているか(隠しているときは、グループの行に「非表示」と添える) */
  showGroups: boolean;
  /** 表示レイヤーで出すグループの種類 */
  groupKinds: readonly GroupKind[];
  /** IF 名の書き方(「長い名前」の設定に合わせる) */
  ifName: (name: string) => string;
}

/** 隠しているゲストか */
function hiddenDevice(t: Topology, id: string | undefined, o: ChangeRowOptions): boolean {
  if (o.showGuests || id === undefined) return false;
  const device = t.devices.get(id);
  return device !== undefined && resolveGuest(device, o.catalog) !== undefined;
}

/** 隠しているゲストにつながるリンクか、ブリッジ(ゲストと一緒に隠す箱)へのリンクか */
function hiddenLink(t: Topology, link: Link, o: ChangeRowOptions): boolean {
  if (o.showGuests) return false;
  return [link.a, link.b].some(
    (ep) => ep !== undefined && (hiddenDevice(t, ep.device, o) || isBridgeEndpoint(t, ep)),
  );
}

/** 画面で使うこと(非表示・選ぶもの・ゴースト)を足す */
function rowOf(
  entry: DiffEntry,
  before: Topology,
  after: Topology,
  options: ChangeRowOptions,
): ChangeRow {
  const { key, kind, what, name, summary, details, source } = entry;
  const removed = kind === "removed";
  const t = removed ? before : after;
  const row = (hidden: boolean, target?: IssueTarget, ghost?: string): ChangeRow => ({
    key,
    kind,
    what,
    name,
    summary,
    details,
    hidden,
    ...(target && { target }),
    ...(ghost !== undefined && { ghost }),
  });
  switch (source.what) {
    case "device":
      return removed
        ? row(hiddenDevice(t, source.id, options), undefined, source.id)
        : row(hiddenDevice(t, source.id, options), { kind: "device", id: source.id });
    case "link":
      return removed
        ? row(hiddenLink(t, source.link, options), undefined, ghostLinkKey(source.index))
        : row(hiddenLink(t, source.link, options), { kind: "link", id: source.link.id });
    case "group": {
      const shown = options.showGroups ? groupKindFilter(options.groupKinds) : () => false;
      return removed
        ? row(!shown(source.group), undefined, ghostGroupKey(source.index))
        : row(!shown(source.group), { kind: "group", index: source.index });
    }
    case "meta":
      return row(false);
    case "zone":
    case "vnet": {
      // 図に出ている VNet の箱(ゾーンは、そのゾーンの VNet の箱)。ゲストと一緒に隠す
      const boxes = allBridges(t).filter(
        (box) =>
          box.vnet &&
          (source.what === "vnet"
            ? box.bridge === source.id
            : t.sdn.vnets.get(box.bridge)?.zone === source.id),
      );
      const hidden = !options.showGuests || boxes.length === 0;
      if (removed)
        return row(hidden, undefined, source.what === "vnet" ? boxes[0]?.key : undefined);
      return row(hidden, {
        kind: "sdn",
        section: source.what === "vnet" ? "vnets" : "zones",
        id: source.id,
      });
    }
    case "note":
      return removed
        ? row(false, undefined, ghostNoteKey(source.index))
        : row(false, { kind: "note", index: source.index });
    case "position": {
      const m = source.moved;
      // まとめた行(ラベル・曲げた線・飛び先表示・線の形)は、選ぶものが無い
      if (!m) return row(false);
      // 前と今の両方に座標があれば、クリックで前の位置と矢印を出す
      const hidden = parseBridgeKey(m.id)
        ? !options.showGuests
        : hiddenDevice(after, m.id, options);
      return row(
        hidden,
        { kind: "layout", id: m.id },
        m.before && m.after ? moveGhostKey(m.id) : undefined,
      );
    }
  }
}

/** 変更の一覧の行 */
export function changeRows(
  diff: TopologyDiff,
  before: Topology,
  after: Topology,
  options: ChangeRowOptions,
): ChangeRow[] {
  return diffEntries(diff, before, after, { ifName: options.ifName }).map((entry) =>
    rowOf(entry, before, after, options),
  );
}
