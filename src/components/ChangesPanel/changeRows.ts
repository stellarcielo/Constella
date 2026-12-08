// 変更の一覧(Git の差分表示。SPEC 7.8)の行。差分の結果から、並び順・名前・要約・非表示・クリックで選ぶものを作る。
// 画面に頼らない関数にして、単体テストで確かめる。
// 並びは、増えた → 変わった → 消えた の順に、それぞれ機器、リンクの順(各組の中は、差分の結果の順)。

import {
  changeDetailLines,
  changeSummary,
  type DiffKind,
  ghostLinkKey,
  type IssueTarget,
  isBridgeEndpoint,
  type Link,
  type ModelCatalog,
  resolveGuest,
  type Topology,
  type TopologyDiff,
} from "../../core";
import { describeLink } from "../ProblemsPanel/targets";

export interface ChangeRow {
  /** React の key(種類と、機器 ID かリンクの番号) */
  key: string;
  kind: DiffKind;
  what: "device" | "link";
  /** 機器 ID、またはリンクの表示名(「C001: rt1:Gi0/0 ↔ sw1:Gi0/1」) */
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

export interface ChangeRowOptions {
  catalog: ModelCatalog;
  /** ゲストを表示しているか(隠しているときは、ゲストとブリッジの行に「非表示」と添える) */
  showGuests: boolean;
  /** IF 名の書き方(「長い名前」の設定に合わせる) */
  ifName: (name: string) => string;
}

const KIND_ORDER: readonly DiffKind[] = ["added", "changed", "removed"];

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

/** 変更の一覧の行 */
export function changeRows(
  diff: TopologyDiff,
  before: Topology,
  after: Topology,
  options: ChangeRowOptions,
): ChangeRow[] {
  const rows: ChangeRow[] = [];
  for (const kind of KIND_ORDER) {
    for (const d of diff.devices) {
      if (d.kind !== kind) continue;
      const t = kind === "removed" ? before : after;
      const details =
        kind === "changed"
          ? changeDetailLines(d.fields, d.interfaces, { ifName: options.ifName })
          : [];
      rows.push({
        key: `device:${kind}:${d.id}`,
        kind,
        what: "device",
        name: d.id,
        summary: changeSummary(details),
        details,
        hidden: hiddenDevice(t, d.id, options),
        target: kind === "removed" ? undefined : { kind: "device", id: d.id },
        ghost: kind === "removed" ? d.id : undefined,
      });
    }
    for (const l of diff.links) {
      if (l.kind !== kind) continue;
      const t = kind === "removed" ? before : after;
      const index = kind === "removed" ? l.before : l.after;
      const link = index === undefined ? undefined : t.links[index];
      if (!link) continue;
      const details =
        kind === "changed" ? changeDetailLines(l.fields, [], { ifName: options.ifName }) : [];
      rows.push({
        key: `link:${kind}:${index}`,
        kind,
        what: "link",
        name: describeLink(link, options.ifName),
        summary: changeSummary(details),
        details,
        hidden: hiddenLink(t, link, options),
        target: kind === "removed" ? undefined : { kind: "link", id: link.id },
        ghost: kind === "removed" && index !== undefined ? ghostLinkKey(index) : undefined,
      });
    }
  }
  return rows;
}
