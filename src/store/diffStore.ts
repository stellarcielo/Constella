// Git の差分表示の状態(SPEC 7.8)。比べる相手(前のコミットの版)と、今の図との差分。
// アプリには覚えず、YAML と設定は書き換えない。読み出しと、いつ読み直すかは commands/gitDiff.ts が受け持つ。

import { createStore } from "zustand/vanilla";
import {
  diffCounts,
  type DiffCounts,
  diffMarks,
  type DiffMarks,
  diffTopologies,
  type Issue,
  type ModelCatalog,
  type Position,
  type Topology,
  type TopologyDiff,
} from "../core";
import type { GitBase, GitCommitInfo, GitUnavailableReason } from "../platform/git";

/** 使えない理由。unsaved は保存していない図(Git を読まない) */
export type DiffUnavailableReason = GitUnavailableReason | "unsaved";

/** 比べる相手の状態 */
export type DiffBaseline =
  | { status: "idle" }
  | { status: "loading"; path: string }
  /** 読めた。before は前の版の図、text はその YAML */
  | { status: "ready"; path: string; base: GitBase; text: string; before: Topology }
  | { status: "unavailable"; path?: string; reason: DiffUnavailableReason; detail?: string }
  /** 前の版を YAML として読めない。text は「n 行目」を出すため */
  | { status: "invalid"; path: string; base: GitBase; text: string; issues: Issue[] };

/** そのファイルを変えたコミットの一覧(比べる相手を選ぶ。変更の一覧を開いたときに読む) */
export type DiffHistory =
  | { status: "idle" }
  | { status: "loading"; path: string }
  | { status: "ready"; path: string; commits: GitCommitInfo[] }
  | { status: "unavailable"; path: string; detail?: string };

export interface DiffState {
  /** 「差分」がオンか(アプリには覚えない) */
  enabled: boolean;
  baseline: DiffBaseline;
  /**
   * 比べる相手に選んだコミット(undefined は最後のコミット。コミットしたら追う)。差分を消す・別のファイルを
   * 開くと戻る(アプリには覚えない)
   */
  pinned?: string;
  history: DiffHistory;
  /** 今の図との差分(読めていて、比べられる図があるときだけ) */
  diff?: TopologyDiff;
  /** diff の件数(diff と一緒に作るので、参照が安定している) */
  counts?: DiffCounts;
  /** 図の印(diff と一緒に作る。forTopology の図のときだけ使えるので、読むときは marksFor を通す) */
  marks?: DiffMarks;
  /** diff を計算した図(topologyStore の topology の参照)。図の印は、今の図と同じときだけ使う */
  forTopology?: Topology;
  /**
   * 座標の無かったゴースト(消えたもの)を、自動で並べた位置(前の版のノードの ID → 左上の位置)。
   * 比べる相手(baseline.before)が変わると空に戻す
   */
  ghostPositions: ReadonlyMap<string, Position>;
  /** 比べる相手に選んだコミットを変える(undefined で最後のコミット) */
  setPinned(commit: string | undefined): void;
  setHistory(history: DiffHistory): void;
  /** 選んだコミットとコミットの一覧を消す(別のファイルを開いたとき) */
  resetChoice(): void;
  /** オンにする */
  enable(baseline: DiffBaseline): void;
  /** オフにする(比べる相手と差分も消す) */
  disable(): void;
  /** 比べる相手を入れ替える。computed があれば差分も入れ、無ければ差分を消す */
  setBaseline(
    baseline: DiffBaseline,
    computed?: { diff: TopologyDiff; forTopology: Topology },
  ): void;
  /**
   * 今の図(比べられる図が無ければ undefined)との差分を計算し直す。比べる相手が読めていなければ何もしない。
   * 前と同じ図なら何もしない。catalog は、つなぎ替えを見分けるため(何本でもつなげるポートを知る)
   */
  recompute(current: Topology | undefined, catalog?: ModelCatalog): void;
  /** ゴーストの位置を足す(before が今の比べる相手のときだけ) */
  addGhostPositions(before: Topology, positions: ReadonlyMap<string, Position>): void;
}

const NO_GHOSTS: ReadonlyMap<string, Position> = new Map();
const NO_HISTORY: DiffHistory = { status: "idle" };

const NO_DIFF = {
  diff: undefined,
  counts: undefined,
  marks: undefined,
  forTopology: undefined,
};

/**
 * 今の図(topology)の印。差分を計算した図と違えば undefined(Link.id は図ごとに変わるので、古い印は使えない)。
 * ストアにある参照をそのまま返す(セレクタで使っても、描き直しが止まらなくならない)
 */
export function marksFor(
  s: Pick<DiffState, "marks" | "forTopology">,
  topology: Topology,
): DiffMarks | undefined {
  return s.forTopology === topology ? s.marks : undefined;
}

export function createDiffStore() {
  return createStore<DiffState>()((set, get) => ({
    enabled: false,
    baseline: { status: "idle" },
    history: NO_HISTORY,
    ghostPositions: NO_GHOSTS,

    setPinned(commit) {
      if (get().pinned !== commit) set({ pinned: commit });
    },

    setHistory(history) {
      set({ history });
    },

    resetChoice() {
      set({ pinned: undefined, history: NO_HISTORY });
    },

    enable(baseline) {
      set({
        enabled: true,
        baseline,
        ...NO_DIFF,
        ghostPositions: NO_GHOSTS,
        pinned: undefined,
        history: NO_HISTORY,
      });
    },

    disable() {
      set({
        enabled: false,
        baseline: { status: "idle" },
        ...NO_DIFF,
        ghostPositions: NO_GHOSTS,
        pinned: undefined,
        history: NO_HISTORY,
      });
    },

    setBaseline(baseline, computed) {
      // 前の版が変わったら、ゴーストの位置は並べ直す
      const prev = get().baseline;
      const sameBefore =
        prev.status === "ready" && baseline.status === "ready" && prev.before === baseline.before;
      const ghosts = sameBefore ? {} : { ghostPositions: NO_GHOSTS };
      if (!computed) {
        set({ baseline, ...NO_DIFF, ...ghosts });
        return;
      }
      set({
        ...ghosts,
        baseline,
        diff: computed.diff,
        counts: diffCounts(computed.diff),
        marks:
          baseline.status === "ready"
            ? diffMarks(computed.diff, baseline.before, computed.forTopology)
            : undefined,
        forTopology: computed.forTopology,
      });
    },

    addGhostPositions(before, positions) {
      const { baseline, ghostPositions } = get();
      if (baseline.status !== "ready" || baseline.before !== before || positions.size === 0) return;
      set({ ghostPositions: new Map([...ghostPositions, ...positions]) });
    },

    recompute(current, catalog) {
      const { baseline, forTopology, diff } = get();
      if (baseline.status !== "ready") return;
      if (current === undefined) {
        if (diff !== undefined) set(NO_DIFF);
        return;
      }
      if (current === forTopology) return;
      const next = diffTopologies(baseline.before, current, catalog);
      set({
        diff: next,
        counts: diffCounts(next),
        marks: diffMarks(next, baseline.before, current),
        forTopology: current,
      });
    },
  }));
}

export type DiffStore = ReturnType<typeof createDiffStore>;
