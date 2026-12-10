// Git の差分表示(SPEC 7.8)の切り替えと読み直し。前の版を platform.readGitBaseline で読み、今の図との差分を
// diffStore に入れる。図のストアの変化を 1 か所で見て、次の順に判断する。
//   1. ファイルのパスが変わった(開く・新規・取り込み・別名で保存) → 読み直す
//   2. 同じパスで保存した中身が変わった(保存・同じファイルを開き直した) → コミットが変わっていないか確かめる
//   3. カタログが変わった → 前の版の文字を、今のカタログで読み直す(git は動かさない)
//   4. 図が変わった(編集・YAML の読み込み・Undo/Redo) → 差分を計算し直す(git は動かさない)
// 要求に番号を付け、ファイルを切り替えた後や、オフにした後に届いた古い応答は捨てる。
// 比べる相手に過去のコミットを選んだら(choose)、そのコミットに固定する(別のファイルを開く・オフにすると戻る)。

import { diffFromText, type Topology } from "../core";
import type { GitBase, GitBaselineResult, GitHistoryResult } from "../platform/git";
import type { Platform } from "../platform/types";
import type { DiffBaseline, DiffStore } from "../store/diffStore";
import type { TopologyState, TopologyStore } from "../store/topologyStore";

export interface GitDiffCommandDeps {
  /** 前の版と、コミットの一覧を読む */
  platform: Pick<Platform, "readGitBaseline" | "readGitHistory">;
  /** 今の図 */
  store: TopologyStore;
  /** 差分の状態 */
  diff: DiffStore;
}

export interface GitDiffCommands {
  /** 「差分」を切り替える */
  toggle(): Promise<void>;
  /**
   * 前の版を読み直す(ウィンドウに戻ったとき・保存したとき)。オフのとき・保存していない図では何もしない。
   * 読み出しに失敗したファイルは、manual(一覧の「再読み込み」)でなければ読み直さない(SPEC 7.8)
   */
  refresh(options?: { manual?: boolean }): Promise<void>;
  /** 比べる相手のコミットを選ぶ(undefined で最後のコミット。コミットしたら追う) */
  choose(commit: string | undefined): Promise<void>;
  /** そのファイルを変えたコミットの一覧を読む(変更の一覧を開いたとき) */
  loadHistory(): Promise<void>;
}

/**
 * 比べられる今の図。開いたときから構文エラーがある図(正しく読めた図が無い)と、ファイルを開いている途中
 * (新しいパスと空の図が一瞬入る)は undefined にして、全部が「消えた」と出ないようにする
 */
function comparable(s: TopologyState): Topology | undefined {
  return s.base === undefined ? undefined : s.topology;
}

/** 同じ比べる相手か(コミットならコミット ID、ブラウザ版なら「開いたときの内容」どうし) */
function sameBase(a: GitBase, b: GitBase): boolean {
  if (a.kind === "opened" || b.kind === "opened") return a.kind === b.kind;
  return a.sha === b.sha;
}

export function createGitDiffCommands({
  platform,
  store,
  diff,
}: GitDiffCommandDeps): GitDiffCommands {
  // 要求番号(新しく読み始めるたび・オフにするたびに進める。番号の合わない応答は捨てる)
  let request = 0;
  // 読み込み中の要求
  let inFlight: { id: number; path: string; promise: Promise<void> } | undefined;
  // 読み込み中にまた頼まれた(終わったあとに 1 回だけ読み直す)
  let again = false;

  /** 前の版の文字を、そのときのカタログで読んで、比べる相手と差分を入れる */
  function setFromText(path: string, base: GitBase, text: string): void {
    const s = store.getState();
    const current = comparable(s);
    const parsed = diffFromText(text, current ?? s.topology, { catalog: s.catalog });
    if (!parsed.ok) {
      diff.getState().setBaseline({ status: "invalid", path, base, text, issues: parsed.issues });
      return;
    }
    diff
      .getState()
      .setBaseline(
        { status: "ready", path, base, text, before: parsed.before },
        current ? { diff: parsed.diff, forTopology: current } : undefined,
      );
  }

  function apply(path: string, result: GitBaselineResult): void {
    const now = diff.getState().baseline;
    if (result.status === "unchanged") return;
    if (result.status === "ok") {
      const same =
        (now.status === "ready" || now.status === "invalid") &&
        now.path === path &&
        sameBase(now.base, result.base) &&
        now.text === result.text;
      if (!same) setFromText(path, result.base, result.text);
      return;
    }
    const same =
      now.status === "unavailable" &&
      now.path === path &&
      now.reason === result.status &&
      now.detail === result.detail;
    if (!same) {
      diff
        .getState()
        .setBaseline({ status: "unavailable", path, reason: result.status, detail: result.detail });
    }
  }

  function track(id: number, path: string, knownSha: string | undefined): Promise<void> {
    const commit = diff.getState().pinned;
    const promise = (async () => {
      let result: GitBaselineResult;
      try {
        result = await platform.readGitBaseline(path, knownSha, commit);
      } catch (e) {
        result = { status: "error", detail: e instanceof Error ? e.message : String(e) };
      }
      const stale =
        id !== request || !diff.getState().enabled || store.getState().filePath !== path;
      if (!stale) apply(path, result);
    })().finally(() => {
      if (inFlight?.id !== id) return;
      inFlight = undefined;
      if (again) {
        again = false;
        void refresh();
      }
    });
    inFlight = { id, path, promise };
    return promise;
  }

  // コミットの一覧の要求番号(古い応答は捨てる)
  let historyRequest = 0;

  async function loadHistory(): Promise<void> {
    const path = store.getState().filePath;
    if (!diff.getState().enabled || path === undefined) return;
    const id = ++historyRequest;
    const now = diff.getState().history;
    // 読み直すときは、今の一覧を出したままにする
    if (!(now.status === "ready" && now.path === path)) {
      diff.getState().setHistory({ status: "loading", path });
    }
    let result: GitHistoryResult;
    try {
      result = await platform.readGitHistory(path);
    } catch (e) {
      result = { status: "error", detail: e instanceof Error ? e.message : String(e) };
    }
    if (id !== historyRequest || !diff.getState().enabled || store.getState().filePath !== path) {
      return;
    }
    diff
      .getState()
      .setHistory(
        result.status === "ok"
          ? { status: "ready", path, commits: result.commits }
          : { status: "unavailable", path, detail: result.detail },
      );
  }

  /** 新しく読み始める(オンにしたとき・パスが変わったとき)。前のファイルのコミット ID は渡さない */
  function begin(path: string | undefined, put: (baseline: DiffBaseline) => void): Promise<void> {
    const id = ++request;
    again = false;
    historyRequest++;
    if (path === undefined) {
      inFlight = undefined;
      put({ status: "unavailable", reason: "unsaved" });
      return Promise.resolve();
    }
    put({ status: "loading", path });
    return track(id, path, undefined);
  }

  function refresh(options: { manual?: boolean } = {}): Promise<void> {
    const { enabled, baseline } = diff.getState();
    const path = store.getState().filePath;
    if (!enabled || path === undefined) return Promise.resolve();
    // 同じファイルを読み込み中なら、終わったあとに 1 回だけ読み直す
    if (inFlight && inFlight.id === request && inFlight.path === path) {
      again = true;
      return inFlight.promise;
    }
    // 読み出しに失敗したファイルは、手動でなければ読み直さない(git が応答しないときに、増え続けないように)
    if (
      !options.manual &&
      baseline.status === "unavailable" &&
      baseline.reason === "error" &&
      baseline.path === path
    ) {
      return Promise.resolve();
    }
    // 同じファイルのコミット ID だけを渡す(読むコミットが同じなら、中身を読み直さない)
    const knownSha =
      (baseline.status === "ready" || baseline.status === "invalid") &&
      baseline.path === path &&
      baseline.base.kind === "commit"
        ? baseline.base.sha
        : undefined;
    // 一覧を読んだことがあれば、一緒に読み直す(新しいコミットを並べるため)
    const { history } = diff.getState();
    if (history.status !== "idle" && history.status !== "loading" && history.path === path) {
      void loadHistory();
    }
    return track(++request, path, knownSha);
  }

  store.subscribe((s, p) => {
    if (!diff.getState().enabled) return;
    // 1. ファイルが変わった。開くときは、最初に「新しいパスと空の図」が一緒に入るので、図より先に見る。
    //    選んだコミットは、そのファイルのものなので戻す
    if (s.filePath !== p.filePath) {
      diff.getState().resetChoice();
      void begin(s.filePath, (baseline) => diff.getState().setBaseline(baseline));
      return;
    }
    // 2. 同じパスで保存した中身が変わった(保存・同じファイルを開き直した)
    if (s.savedText !== p.savedText) void refresh();
    // 3. カタログが変わった(図は読み直されないので、前の版の文字だけを読み直す)
    const baseline = diff.getState().baseline;
    if (s.catalog !== p.catalog && baseline.status === "ready") {
      setFromText(baseline.path, baseline.base, baseline.text);
    }
    // 4. 図が変わった(3. で計算済みなら、同じ図なので何もしない)
    if (s.topology !== p.topology) {
      diff.getState().recompute(comparable(store.getState()), store.getState().catalog);
    }
  });

  return {
    toggle() {
      if (diff.getState().enabled) {
        request++;
        inFlight = undefined;
        again = false;
        diff.getState().disable();
        return Promise.resolve();
      }
      return begin(store.getState().filePath, (baseline) => diff.getState().enable(baseline));
    },
    refresh,
    choose(commit) {
      const path = store.getState().filePath;
      const state = diff.getState();
      if (!state.enabled || path === undefined || state.pinned === commit) return Promise.resolve();
      state.setPinned(commit);
      const id = ++request;
      again = false;
      state.setBaseline({ status: "loading", path });
      return track(id, path, undefined);
    },
    loadHistory,
  };
}
