// 図を確かめる・SVG にする・2 つの版を比べる(SPEC 11 章)。CLI のコマンドと MCP サーバーで同じ処理を使う。

import {
  allBridges,
  type DiffEntry,
  diffCounts,
  type DiffCounts,
  diffEntries,
  diffFromText,
  diffGhosts,
  ghostsToPlace,
  diffMarks,
  diffRenames,
  ghostCenter,
  ghostScene,
  groupKindFilter,
  type Issue,
  type LayoutDiff,
  layoutChangeCount,
  placeGhostPositions,
  type Position,
  renamedNodeId,
  resolveBridgeKey,
  resolveGuest,
  type TopologyDiff,
  LAYER_PRESETS,
  lineColumn,
  type MediaColors,
  type ModelCatalog,
  type ParseResult,
  parseTopology,
  placeMissing,
  type RenderedSvg,
  renderSvg,
  type Topology,
  VIEW_LAYERS,
  type ViewLayer,
  validateTopology,
} from "../core";

/** 位置(行と桁)を付けた問題 */
export interface PlacedIssue extends Issue {
  line?: number;
  column?: number;
}

export interface CheckedDiagram {
  parsed: ParseResult;
  /** アプリの問題パネルと同じ問題。位置の順に並べ、位置の無い問題は最後 */
  issues: PlacedIssue[];
  errors: number;
  warnings: number;
}

/** 図の YAML(text)を読んで確かめる */
export function checkDiagram(text: string, catalog: ModelCatalog): CheckedDiagram {
  const parsed = parseTopology(text, { catalog });
  const found = parsed.ok
    ? [...parsed.issues, ...validateTopology(parsed.topology, catalog, parsed.base)]
    : parsed.issues;
  const issues = found
    .map((issue, i) => ({ issue, i }))
    .sort(
      (p, q) =>
        (p.issue.range?.start ?? Infinity) - (q.issue.range?.start ?? Infinity) || p.i - q.i,
    )
    .map(({ issue }) =>
      issue.range ? { ...issue, ...lineColumn(text, issue.range.start) } : issue,
    );
  const errors = issues.filter((i) => i.severity === "error").length;
  return { parsed, issues, errors, warnings: issues.length - errors };
}

/** 問題の 1 行(ファイル:行:桁: error: メッセージ。位置が無ければ ファイル: error: メッセージ) */
export function issueLine(file: string, issue: PlacedIssue): string {
  const at = issue.line === undefined ? file : `${file}:${issue.line}:${issue.column}`;
  return `${at}: ${issue.severity}: ${issue.message}`;
}

export const isViewLayer = (value: string): value is ViewLayer =>
  (VIEW_LAYERS as readonly string[]).includes(value);

/**
 * SVG の表示(CLI の --layer・--long-names・--no-if-labels・--no-guests・--no-groups・--merge-links・
 * --link-ids)
 */
export interface DiagramSvgOptions {
  layer: ViewLayer;
  longIfNames: boolean;
  showIfLabels: boolean;
  showGuests: boolean;
  showGroups: boolean;
  /** 同じ 2 台の間の 2 本以上の線を、1 本にまとめて描く */
  mergeLinks: boolean;
  /** リンクID を線の真ん中に描く */
  showLinkIds: boolean;
  /** アイコンの画像(ファイル名 → data: URL) */
  iconImages: ReadonlyMap<string, string>;
  /** media ごとの線の色(アプリの設定。SPEC 6.1) */
  mediaColors: MediaColors;
}

/** 印を付けて描く差分(diagramSvg の diff) */
export interface DiagramDiff {
  before: Topology;
  diff: TopologyDiff;
  /** 凡例の、比べた相手 */
  base: string;
}

/** 図を SVG にする(アプリの書き出しと同じ)。diff を渡すと、差分の印・消えたもの・凡例も描く(SPEC 7.8) */
export async function diagramSvg(
  t: Topology,
  catalog: ModelCatalog,
  options: DiagramSvgOptions,
  diff?: DiagramDiff,
): Promise<RenderedSvg> {
  // 座標の無いデバイスとブリッジは、アプリで開いたときと同じく自動で並べる(SPEC 9 章)
  const missing = [...t.devices.keys(), ...allBridges(t).map((b) => b.key)].filter(
    (id) => !t.layout.has(id),
  );
  const fallbackPositions =
    missing.length > 0
      ? await placeMissing(t, catalog, missing, (id) => t.layout.get(id))
      : undefined;
  const layer = LAYER_PRESETS[options.layer];
  const showGuests = layer.showGuests && options.showGuests;
  const showGroups = layer.showGroups && options.showGroups;
  const positionOf = (id: string) => t.layout.get(id) ?? fallbackPositions?.get(id);
  const rendered =
    diff && (await renderDiffFor(t, catalog, diff, positionOf, { showGuests, showGroups, layer }));
  return renderSvg(t, catalog, {
    ...layer,
    showIfLabels: layer.showIfLabels && options.showIfLabels,
    showGuests: layer.showGuests && options.showGuests,
    showGroups: layer.showGroups && options.showGroups,
    longIfNames: options.longIfNames,
    mergeLinks: options.mergeLinks,
    showLinkIds: options.showLinkIds,
    fallbackPositions,
    iconImages: options.iconImages,
    mediaColors: options.mediaColors,
    ...(rendered && { diff: rendered }),
  });
}

/** 差分の印・消えたもの(座標の無いものは、アプリと同じく自動で並べる)・凡例を集める */
async function renderDiffFor(
  t: Topology,
  catalog: ModelCatalog,
  { before, diff, base }: DiagramDiff,
  positionOf: (id: string) => Position | undefined,
  view: { showGuests: boolean; showGroups: boolean; layer: (typeof LAYER_PRESETS)[ViewLayer] },
) {
  const marks = diffMarks(diff, before, t);
  const ghosts = diffGhosts(diff, before, t, catalog);
  const renames = diffRenames(diff);
  /** 前の版のノードの、今の図での位置(今もあれば) */
  const current = (oldId: string) => {
    const id = renamedNodeId(oldId, renames);
    const live = t.devices.has(id) ? id : resolveBridgeKey(t, id);
    return live === undefined ? undefined : positionOf(live);
  };
  const occupied = [...t.devices.keys(), ...allBridges(t).map((b) => b.key)].flatMap((id) => {
    const p = positionOf(id);
    return p ? [p] : [];
  });
  const ids = ghostsToPlace(ghosts, before, new Map());
  const placed =
    ids.length > 0
      ? await placeGhostPositions(
          ids,
          before,
          catalog,
          (id) => before.layout.get(id) ?? current(id),
          occupied,
        )
      : new Map<string, Position>();
  const hidden = (id: string) => {
    if (view.showGuests) return false;
    const device = t.devices.get(id);
    return device ? resolveGuest(device, catalog) !== undefined : true;
  };
  const scene = ghostScene({
    ghosts,
    before,
    placed,
    live: (id) => {
      const position = positionOf(id);
      const kind = t.devices.has(id) ? "device" : "bridge";
      return position && { position, center: ghostCenter(kind, position), hidden: hidden(id) };
    },
    added: [...marks.nodes]
      .filter(([, mark]) => mark.kind === "added")
      .map(([id]) => ({
        id,
        kind: t.devices.has(id) ? ("device" as const) : ("bridge" as const),
        position: positionOf(id),
      })),
    showGuests: view.showGuests,
    renames,
    groupVisible: view.showGroups ? groupKindFilter(view.layer.groupKinds) : () => false,
  });
  return {
    marks,
    ghosts: scene,
    legend: { base, counts: diffCounts(diff), positions: layoutChangeCount(diff.layout) },
  };
}

/** 位置の差分を数えない(--ignore-layout) */
const NO_LAYOUT: LayoutDiff = { moved: [], labels: 0, bends: 0, jumps: 0 };

/** 2 つの版を比べた結果 */
export type ComparedDiagrams =
  | {
      ok: true;
      before: Topology;
      after: Topology;
      diff: TopologyDiff;
      entries: DiffEntry[];
      counts: DiffCounts;
      /** 変更があるか(一覧に出すもの・位置・知らない項目のどれか) */
      changed: boolean;
    }
  /** どちらかの版が YAML として読めない */
  | { ok: false; side: "before" | "after"; issues: PlacedIssue[] };

/**
 * 前の版(beforeText)と今の版(afterText)を比べる(アプリの Git の差分表示と同じ。名前の変更・つなぎ替えも
 * 見分ける)。ignoreLayout なら、位置の変更は数えない
 */
export function compareDiagrams(
  beforeText: string,
  afterText: string,
  catalog: ModelCatalog,
  options: { ignoreLayout?: boolean; ifName?: (name: string) => string } = {},
): ComparedDiagrams {
  const now = checkDiagram(afterText, catalog);
  if (!now.parsed.ok) return { ok: false, side: "after", issues: now.issues };
  const after = now.parsed.topology;
  const compared = diffFromText(beforeText, after, { catalog });
  if (!compared.ok) {
    const issues = compared.issues.map((issue) =>
      issue.range ? { ...issue, ...lineColumn(beforeText, issue.range.start) } : issue,
    );
    return { ok: false, side: "before", issues };
  }
  const diff = options.ignoreLayout ? { ...compared.diff, layout: NO_LAYOUT } : compared.diff;
  const entries = diffEntries(diff, compared.before, after, { ifName: options.ifName });
  return {
    ok: true,
    before: compared.before,
    after,
    diff,
    entries,
    counts: diffCounts(diff),
    changed: entries.length > 0 || diff.otherSections.length > 0,
  };
}
