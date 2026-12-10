// 差分の文言のうち、画面と CLI で共通に使うもの(Git の差分表示。SPEC 7.8)。

import {
  type DiffKind,
  type DiffValue,
  type FieldChange,
  type InterfaceDiff,
  type MovedNode,
  OTHER_SECTIONS,
  type OtherSection,
} from "./diff";
import type { LinkDiffMark, NodeDiffMark } from "./diffMarks";

/** 増えた・消えた・変わったの記号(全角のプラス・マイナス記号・全角のチルダ) */
export const DIFF_SYMBOLS = {
  added: "＋",
  removed: "−",
  changed: "～",
} as const satisfies Record<DiffKind, string>;

/** 動かした機器・箱の記号(増えた・消えた・変わったとは別) */
export const MOVED_SYMBOL = "↗";

/** 一覧に出すもののほかに、変わったかどうかだけを調べる節の名前 */
export const OTHER_SECTION_LABELS = {
  sdn: "SDN",
  extra: "そのほかの項目",
} as const satisfies Record<OtherSection, string>;

/** 節の名前を、OTHER_SECTIONS の順に「・」でつなぐ */
export function otherSectionNames(sections: readonly OtherSection[]): string {
  return OTHER_SECTIONS.filter((s) => sections.includes(s))
    .map((s) => OTHER_SECTION_LABELS[s])
    .join("・");
}

/** 一覧に出すもののほかに変わった節があることの知らせ(SPEC 7.8 の文) */
export function otherChangesMessage(sections: readonly OtherSection[]): string {
  return `一覧のほかにも変更があります(${otherSectionNames(sections)})`;
}

/** コミットの日時を「2026-12-05 14:03」の形にする(作者の時刻のまま。形が合わなければそのまま) */
export function formatCommitDate(date: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(date);
  return m ? `${m[1]} ${m[2]}` : date;
}

/** コミットの 1 行(「a1b2c3d 2026-12-05 14:03 件名」) */
export function commitLine(commit: { shortSha: string; date: string; subject: string }): string {
  return `${commit.shortSha} ${formatCommitDate(commit.date)} ${commit.subject}`;
}

/** 比べた相手の名前(「最後のコミット a1b2c3d …」「選んだコミット …」「開いたときの内容」) */
export function diffBaseLabel(
  base: { kind: "commit"; shortSha: string; date: string; subject: string } | { kind: "opened" },
  pinned: boolean,
): string {
  if (base.kind === "opened") return "開いたときの内容";
  return `${pinned ? "選んだコミット" : "最後のコミット"} ${commitLine(base)}`;
}

/** ツールチップの、変わった項目の前に置く行 */
export const DIFF_TOOLTIP_HEADER = "前のコミットから:";

/** ツールチップの項目の行の上限(超えたら「ほか N 件」) */
const MAX_DETAIL_LINES = 10;
/** 値の文字の上限(超えたら「…」で切る) */
const MAX_VALUE_LENGTH = 40;

/** 値の書き方(書いていない値は「(なし)」、配列は「, 」でつなぐ) */
export function diffValueText(value: DiffValue | undefined): string {
  let text: string;
  if (value === undefined) return "(なし)";
  if (value === null) text = "null";
  else if (value === "") text = '""';
  // 改行は「↵」にして 1 行にする(テキストの文字など)
  else if (typeof value === "string") text = value.replace(/\r?\n/g, "↵");
  else if (typeof value === "number" || typeof value === "boolean") text = String(value);
  else if (Array.isArray(value)) {
    text =
      value.length === 0
        ? "[]"
        : value
            .map((v) => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v)))
            .join(", ");
  } else text = JSON.stringify(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…` : text;
}

/** IF 名の書き方(「長い名前」の設定に合わせる) */
type IfNameFormat = (name: string) => string;

/** 位置の書き方(「(x, y)」。書いていなければ「自動」) */
function positionText(value: DiffValue | undefined): string {
  if (value === undefined) return "自動";
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const { x, y } = value;
    if (x !== undefined && y !== undefined) return `(${diffValueText(x)}, ${diffValueText(y)})`;
  }
  return diffValueText(value);
}

/** 両端(「a ↔ b」)の書き方。それぞれの端の IF 名(最初の : の後ろ)を、IF 名の書き方に合わせる */
function endsText(value: DiffValue | undefined, ifName: IfNameFormat): string {
  if (!Array.isArray(value)) return diffValueText(value);
  return value
    .map((end) => {
      if (typeof end !== "string") return diffValueText(end);
      const i = end.indexOf(":");
      return i < 0 ? end : `${end.slice(0, i + 1)}${ifName(end.slice(i + 1))}`;
    })
    .join(" ↔ ");
}

/** 1 つの端(「sw1:Gi0/1」)の書き方。IF 名(最初の : の後ろ)を、IF 名の書き方に合わせる */
function endText(value: DiffValue | undefined, ifName: IfNameFormat): string {
  return typeof value === "string" ? endsText([value], ifName) : diffValueText(value);
}

/**
 * 変わった項目の 1 行(「model: c1111 → c8200」「Gi0/2 の vlan: 10 → 20」「両端: a ↔ b → c ↔ d」
 * 「つなぎ替え: srv1:eth0 → srv2:eth0」)
 */
export function fieldChangeText(
  change: FieldChange,
  options: { prefix?: string; ifName?: IfNameFormat } = {},
): string {
  const ifName = options.ifName ?? ((name: string) => name);
  const head = options.prefix ? `${options.prefix} の ` : "";
  if (change.field === "ends") {
    return `${head}両端: ${endsText(change.before, ifName)} → ${endsText(change.after, ifName)}`;
  }
  if (change.field === "end") {
    return `${head}つなぎ替え: ${endText(change.before, ifName)} → ${endText(change.after, ifName)}`;
  }
  if (change.field === "position") {
    return `${head}位置: ${positionText(change.before)} → ${positionText(change.after)}`;
  }
  // グループのメンバーは、増えた・消えたメンバーだけを出す(「members: ＋srv3 −srv1」)
  const list = !options.prefix && change.field === "members" && membersDelta(change);
  if (list) return `members: ${list}`;
  let before = diffValueText(change.before);
  let after = diffValueText(change.after);
  // 書き方だけが違う(10 と "10" など)ときは、違いが分かる書き方にする
  if (before === after) {
    before = JSON.stringify(change.before ?? null);
    after = JSON.stringify(change.after ?? null);
    if (before === after) return `${head}${change.field}: ${before} → ${after} (書き方の違い)`;
  }
  return `${head}${change.field}: ${before} → ${after}`;
}

/** 文字の配列か、書いていない(undefined) */
const asNames = (value: DiffValue | undefined): string[] | undefined =>
  value === undefined
    ? []
    : Array.isArray(value) && value.every((v): v is string => typeof v === "string")
      ? value
      : undefined;

/** メンバーの増減(「＋srv3 −srv1」。重複も数える)。文字の配列でなければ undefined */
function membersDelta(change: FieldChange): string | undefined {
  const before = asNames(change.before);
  const after = asNames(change.after);
  if (!before || !after) return undefined;
  const left = [...before];
  const added: string[] = [];
  for (const name of after) {
    const i = left.indexOf(name);
    if (i >= 0) left.splice(i, 1);
    else added.push(name);
  }
  const parts = [
    ...added.map((n) => `${DIFF_SYMBOLS.added}${n}`),
    ...left.map((n) => `${DIFF_SYMBOLS.removed}${n}`),
  ];
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/** 項目の行が多すぎるときは「ほか N 件」にまとめる */
function capLines(lines: string[]): string[] {
  if (lines.length <= MAX_DETAIL_LINES) return lines;
  const rest = lines.length - (MAX_DETAIL_LINES - 1);
  return [...lines.slice(0, MAX_DETAIL_LINES - 1), `ほか ${rest} 件`];
}

/** 印の付く物の種類(ツールチップの「増えた機器」などに使う) */
export type DiffNodeWhat = "device" | "bridge" | "vnet";

const ADDED_NODE_TEXTS: Record<DiffNodeWhat, string> = {
  device: "増えた機器",
  bridge: "増えたブリッジ",
  vnet: "増えた VNet",
};

/** 動かした機器・箱の行(「位置: (x, y) → (x, y)」) */
export function movedText(moved: Pick<MovedNode, "before" | "after">): string {
  return fieldChangeText({
    field: "position",
    aspect: "style",
    ...(moved.before && { before: { ...moved.before } }),
    ...(moved.after && { after: { ...moved.after } }),
  });
}

/** 機器・箱のツールチップに足す行(印が無く、動かしてもいなければ空) */
export function nodeDiffLines(
  mark: NodeDiffMark | undefined,
  what: DiffNodeWhat,
  options: { ifName?: IfNameFormat; moved?: MovedNode } = {},
): string[] {
  const moved = options.moved ? [movedText(options.moved)] : [];
  if (!mark) return moved.length > 0 ? [DIFF_TOOLTIP_HEADER, ...moved] : [];
  const ifName = options.ifName ?? ((name: string) => name);
  if (mark.kind === "added") {
    return [
      `${DIFF_TOOLTIP_HEADER} ${ADDED_NODE_TEXTS[what]}`,
      ...capLines(mark.fields.map((f) => fieldChangeText(f, { ifName }))),
    ];
  }
  return [
    DIFF_TOOLTIP_HEADER,
    ...capLines([
      ...changeDetailLines(mark.fields, mark.interfaces, { ifName }),
      ...(mark.zone?.fields.map((f) =>
        fieldChangeText(f, { prefix: `ゾーン ${mark.zone?.id ?? ""}` }),
      ) ?? []),
      ...moved,
    ]),
  ];
}

/**
 * 変わった項目の行(機器・リンクの項目と、IF の増減・変更)。ツールチップ(7-4)と変更の一覧(7-5)で使う
 */
export function changeDetailLines(
  fields: readonly FieldChange[],
  interfaces: readonly InterfaceDiff[] = [],
  options: { ifName?: IfNameFormat } = {},
): string[] {
  const ifName = options.ifName ?? ((name: string) => name);
  return [
    ...fields.map((f) => fieldChangeText(f, { ifName })),
    ...interfaces.flatMap((i) => {
      const name = ifName(i.name);
      if (i.kind === "added") return [`IF ${name} が増えた`];
      if (i.kind === "removed") return [`IF ${name} が消えた`];
      return i.fields.map((f) => fieldChangeText(f, { prefix: name, ifName }));
    }),
  ];
}

/** 変わった項目を 1 行にまとめる(「、」でつなぎ、max 件を超えたら「ほか N 件」) */
export function changeSummary(lines: readonly string[], max = 3): string {
  if (lines.length <= max) return lines.join("、");
  return `${lines.slice(0, max).join("、")}、ほか ${lines.length - max} 件`;
}

/** 線のツールチップの、1 本の線(name は「Gi0/1 ↔ Gi0/5」の形) */
export interface LinkDiffMember {
  mark?: LinkDiffMark;
  name: string;
}

/** 線のツールチップに足す行。まとめた線・飛び先表示の札は、メンバーごとに名前を付ける。印が無ければ空 */
export function linkDiffLines(
  members: readonly LinkDiffMember[],
  options: { ifName?: IfNameFormat } = {},
): string[] {
  const marked = members.filter((m): m is LinkDiffMember & { mark: LinkDiffMark } => !!m.mark);
  if (marked.length === 0) return [];
  const ifName = options.ifName;
  if (members.length === 1) {
    const { mark } = marked[0];
    if (mark.kind === "added") return [`${DIFF_TOOLTIP_HEADER} 増えた線`];
    return [
      DIFF_TOOLTIP_HEADER,
      ...capLines(mark.fields.map((f) => fieldChangeText(f, { ifName }))),
    ];
  }
  const details = marked.flatMap(({ mark, name }) =>
    mark.kind === "added"
      ? [`${name}: 増えた線`]
      : mark.fields.map((f) => fieldChangeText(f, { prefix: name, ifName })),
  );
  return [DIFF_TOOLTIP_HEADER, ...capLines(details)];
}
