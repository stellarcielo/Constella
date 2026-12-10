import { describe, expect, it, vi } from "vitest";
import { setDeviceLabel } from "../core";
import { specExample, testCatalog } from "../core/testFixtures";
import type { GitBaselineResult, GitHistoryResult } from "../platform/git";
import { createDiffStore, type DiffState } from "../store/diffStore";
import { createTopologyStore } from "../store/topologyStore";
import { createGitDiffCommands } from "./gitDiff";

const SHA1 = "1".repeat(40);
const SHA2 = "2".repeat(40);
const A = "/lab/a.constella.yaml";
const B = "/lab/b.constella.yaml";

interface Deferred {
  path: string;
  knownSha: string | undefined;
  commit: string | undefined;
  resolve(result: GitBaselineResult): void;
  reject(error: Error): void;
}

/**
 * 偽の Git。git.ts と同じく、HEAD が knownSha と同じならパスを見ずに unchanged を返す。
 * hold を true にすると、応答を止めておき、テストから好きな順に返せる
 */
function setup(options: { heads?: Record<string, string> } = {}) {
  const git = {
    headSha: SHA1,
    heads: { [A]: specExample, ...options.heads } as Record<string, string | undefined>,
    hold: false,
    failWith: undefined as GitBaselineResult | undefined,
    pending: [] as Deferred[],
    /** 過去のコミットのときのファイル(コミット ID → 中身) */
    versions: {} as Record<string, string>,
    history: { status: "ok", commits: [] } as GitHistoryResult,
  };
  const answer = (
    path: string,
    knownSha: string | undefined,
    commit?: string,
  ): GitBaselineResult => {
    if (git.failWith) return git.failWith;
    const sha = commit ?? git.headSha;
    if (knownSha === sha) return { status: "unchanged", sha };
    const text = commit === undefined ? git.heads[path] : git.versions[commit];
    if (text === undefined) return { status: "not-in-commit", detail: "fatal: path" };
    return {
      status: "ok",
      base: {
        kind: "commit",
        sha,
        shortSha: sha.slice(0, 7),
        date: "2026-12-07T10:00:00+09:00",
        author: "t",
        subject: "s",
      },
      text,
    };
  };
  const readGitBaseline = vi.fn(
    (path: string, knownSha?: string, commit?: string): Promise<GitBaselineResult> =>
      git.hold
        ? new Promise((resolve, reject) =>
            git.pending.push({ path, knownSha, commit, resolve, reject }),
          )
        : Promise.resolve(answer(path, knownSha, commit)),
  );
  const readGitHistory = vi.fn((): Promise<GitHistoryResult> => Promise.resolve(git.history));
  const store = createTopologyStore(testCatalog);
  store.getState().openText(specExample, A);
  const diff = createDiffStore();
  const commands = createGitDiffCommands({
    platform: { readGitBaseline, readGitHistory },
    store,
    diff,
  });
  /** 止めておいた応答を、git の今の答えで返す */
  const release = (d: Deferred) => d.resolve(answer(d.path, d.knownSha, d.commit));
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { git, store, diff, commands, readGitBaseline, readGitHistory, release, flush };
}

describe("Git の差分表示の切り替えと読み直し(SPEC 7.8)", () => {
  it("オフの間は、開く・保存・読み直しでも git を動かさない", async () => {
    const env = setup();
    env.store.getState().openText(specExample, B);
    env.store.getState().markSaved("/lab/c.constella.yaml", specExample);
    env.store.getState().markSaved("/lab/c.constella.yaml", `${specExample}\n`);
    await env.commands.refresh();
    expect(env.readGitBaseline).not.toHaveBeenCalled();
    expect(env.diff.getState().baseline).toEqual({ status: "idle" });
  });

  it("オンにすると HEAD の版を読み、今の図と比べる", async () => {
    const env = setup();
    await env.commands.toggle();
    expect(env.readGitBaseline).toHaveBeenCalledWith(A, undefined, undefined);
    const s = env.diff.getState();
    expect(s.enabled).toBe(true);
    expect(s.baseline.status).toBe("ready");
    expect(s.counts).toEqual({ added: 0, removed: 0, changed: 0 });
    expect(s.diff?.otherSections).toEqual([]);
    expect(s.forTopology).toBe(env.store.getState().topology);
  });

  it("保存していない図は、git を動かさずに unsaved。保存すると、そのファイルを読む", async () => {
    const env = setup();
    env.store.getState().newDocument();
    await env.commands.toggle();
    expect(env.diff.getState().baseline).toEqual({ status: "unavailable", reason: "unsaved" });
    await env.commands.refresh();
    expect(env.readGitBaseline).not.toHaveBeenCalled();
    env.store.getState().markSaved("/lab/new.constella.yaml", "constella: 1\n");
    await env.flush();
    expect(env.readGitBaseline).toHaveBeenCalledWith(
      "/lab/new.constella.yaml",
      undefined,
      undefined,
    );
    expect(env.diff.getState().baseline).toMatchObject({
      status: "unavailable",
      reason: "not-in-commit",
    });
    // 取り込み(保存していない図)にしても unsaved
    env.store.getState().openText(specExample, undefined, { unsaved: true });
    expect(env.diff.getState().baseline).toEqual({ status: "unavailable", reason: "unsaved" });
  });

  it("読み込み中にオフにすると応答は捨てる。もう一度オンにすると、新しく読む", async () => {
    const env = setup();
    env.git.hold = true;
    void env.commands.toggle();
    expect(env.diff.getState().baseline).toEqual({ status: "loading", path: A });
    await env.commands.toggle();
    env.release(env.git.pending[0] as Deferred);
    await env.flush();
    expect(env.diff.getState()).toMatchObject({ enabled: false, baseline: { status: "idle" } });
    expect(env.diff.getState().diff).toBeUndefined();
    void env.commands.toggle();
    expect(env.readGitBaseline).toHaveBeenCalledTimes(2);
    expect(env.git.pending[1]?.knownSha).toBeUndefined();
  });

  it("すばやくオン・オフ・オンしても、使うのは最後の要求の応答だけ", async () => {
    const env = setup();
    env.git.hold = true;
    const seen: { enabled: boolean; status: DiffState["baseline"]["status"] }[] = [];
    env.diff.subscribe((s) => seen.push({ enabled: s.enabled, status: s.baseline.status }));
    void env.commands.toggle();
    void env.commands.toggle();
    void env.commands.toggle();
    const [first, second] = env.git.pending as [Deferred, Deferred];
    env.git.heads[A] = specExample.replace("label: Edge Router", "label: Old");
    env.release(first);
    await env.flush();
    expect(env.diff.getState().baseline.status).toBe("loading");
    env.git.heads[A] = specExample;
    env.release(second);
    await env.flush();
    expect(env.diff.getState().counts).toEqual({ added: 0, removed: 0, changed: 0 });
    // オンの間に、比べる相手が空(idle)になることは無い
    expect(seen.some((x) => x.enabled && x.status === "idle")).toBe(false);
  });

  it("読み込み中に別のファイルを開いたら、応答の順によらず新しいファイルの版と比べる", async () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const env = setup({ heads: { [B]: specExample.replace("label: mgmt", "label: B") } });
      env.git.hold = true;
      void env.commands.toggle();
      env.store.getState().openText(specExample, B);
      expect(env.git.pending.map((d) => d.path)).toEqual([A, B]);
      for (const i of order) env.release(env.git.pending[i] as Deferred);
      await env.flush();
      const baseline = env.diff.getState().baseline;
      expect(baseline.status === "ready" && baseline.path).toBe(B);
      expect(baseline.status === "ready" && baseline.text).toContain("label: B");
    }
  });

  it("同じリポジトリの別のファイルを開いたら、前のファイルのコミット ID を渡さずに読み直す", async () => {
    const env = setup({ heads: { [B]: specExample.replace("label: mgmt", "label: B") } });
    await env.commands.toggle();
    env.store.getState().openText(specExample, B);
    await env.flush();
    expect(env.readGitBaseline).toHaveBeenLastCalledWith(B, undefined, undefined);
    const baseline = env.diff.getState().baseline;
    expect(baseline.status === "ready" && baseline.path).toBe(B);
    expect(baseline.status === "ready" && baseline.text).toContain("label: B");
    // B の HEAD の版と今の B(specExample)では、mgmt のラベルが違う
    expect(env.diff.getState().counts).toEqual({ added: 0, removed: 0, changed: 1 });
  });

  it("ファイルを開いている途中(空の図が一瞬入る)では、「消えた」を出さない", async () => {
    const env = setup({ heads: { [B]: specExample } });
    await env.commands.toggle();
    const removed: number[] = [];
    env.diff.subscribe((s) => removed.push(s.counts?.removed ?? 0));
    env.store.getState().openText(specExample, B);
    await env.flush();
    env.store.getState().openText(specExample.replace("Edge Router", "Edge"), B);
    await env.flush();
    expect(removed.every((n) => n === 0)).toBe(true);
    expect(env.diff.getState().forTopology?.devices.size).toBeGreaterThan(0);
  });

  it("別名で保存したら新しいパスを読む。同じパスの保存は、コミットが変わっていないかだけを確かめる", async () => {
    const env = setup();
    await env.commands.toggle();
    const before = env.diff.getState();
    env.store.getState().markSaved(A, `${specExample}\n`);
    await env.flush();
    expect(env.readGitBaseline).toHaveBeenLastCalledWith(A, SHA1, undefined);
    expect(env.diff.getState().baseline).toBe(before.baseline);
    expect(env.diff.getState().diff).toBe(before.diff);
    env.store.getState().markSaved("/lab/c.constella.yaml", specExample);
    await env.flush();
    expect(env.readGitBaseline).toHaveBeenLastCalledWith(
      "/lab/c.constella.yaml",
      undefined,
      undefined,
    );
    expect(env.diff.getState().baseline).toMatchObject({ reason: "not-in-commit" });
  });

  it("新しいコミットになっていれば、読み直して比べる相手を入れ替える。待つ間は前の件数のまま", async () => {
    const env = setup();
    env.store.getState().edit((t) => setDeviceLabel(t, "rt1", "Core"));
    await env.commands.toggle();
    expect(env.diff.getState().counts).toEqual({ added: 0, removed: 0, changed: 1 });
    env.git.headSha = SHA2;
    env.git.heads[A] = env.store.getState().yamlText;
    env.git.hold = true;
    void env.commands.refresh();
    expect(env.diff.getState().baseline.status).toBe("ready");
    expect(env.diff.getState().counts?.changed).toBe(1);
    env.release(env.git.pending[0] as Deferred);
    await env.flush();
    expect(env.diff.getState().counts).toEqual({ added: 0, removed: 0, changed: 0 });
  });

  it("読み込み中にまた頼まれたら、終わったあとに 1 回だけ読み直す", async () => {
    const env = setup();
    await env.commands.toggle();
    env.git.hold = true;
    void env.commands.refresh();
    void env.commands.refresh();
    void env.commands.refresh();
    expect(env.readGitBaseline).toHaveBeenCalledTimes(2);
    env.release(env.git.pending[0] as Deferred);
    await env.flush();
    expect(env.readGitBaseline).toHaveBeenCalledTimes(3);
    env.release(env.git.pending[1] as Deferred);
    await env.flush();
    // 読み直しは 1 回で終わる(止めている応答も増えない)
    expect(env.readGitBaseline).toHaveBeenCalledTimes(3);
    expect(env.git.pending).toHaveLength(2);
    void env.commands.refresh();
    expect(env.readGitBaseline).toHaveBeenCalledTimes(4);
  });

  it("読み出しに失敗したファイルは、手動でなければ読み直さない(SPEC 7.8)", async () => {
    const env = setup();
    env.git.failWith = { status: "error", detail: "Git の応答がありません" };
    await env.commands.toggle();
    expect(env.diff.getState().baseline).toEqual({
      status: "unavailable",
      path: A,
      reason: "error",
      detail: "Git の応答がありません",
    });
    await env.commands.refresh();
    await env.commands.refresh();
    env.store.getState().markSaved(A, `${specExample}\n`);
    await env.flush();
    expect(env.readGitBaseline).toHaveBeenCalledTimes(1);
    await env.commands.refresh({ manual: true });
    expect(env.readGitBaseline).toHaveBeenCalledTimes(2);
    await env.commands.toggle();
    await env.commands.toggle();
    expect(env.readGitBaseline).toHaveBeenCalledTimes(3);
  });

  it("編集・元に戻す・カタログの変更では git を動かさず、差分を計算し直す", async () => {
    const env = setup();
    await env.commands.toggle();
    const calls = env.readGitBaseline.mock.calls.length;
    env.store.getState().addDevice("generic-router-4", { x: 0, y: 0 });
    expect(env.diff.getState().counts).toEqual({ added: 1, removed: 0, changed: 0 });
    env.store.getState().edit((t) => setDeviceLabel(t, "srv1", "File"));
    expect(env.diff.getState().counts).toEqual({ added: 1, removed: 0, changed: 1 });
    env.store.getState().undo();
    env.store.getState().undo();
    expect(env.diff.getState().counts).toEqual({ added: 0, removed: 0, changed: 0 });
    env.store.getState().setCatalog(new Map(testCatalog));
    expect(env.readGitBaseline).toHaveBeenCalledTimes(calls);
  });

  it("図が変わらない変化(選択・打ち込み中・自動配置の印)では、差分を作り直さない", async () => {
    const env = setup();
    await env.commands.toggle();
    const diff = env.diff.getState().diff;
    env.store.getState().setSelection({ devices: ["rt1"], links: [] });
    env.store.getState().setYamlDraft(`${specExample}# memo\n`);
    env.store.setState({ placing: true });
    expect(env.diff.getState().diff).toBe(diff);
    // コメントだけを変えて読み込むと図は新しくなるが、件数は 0 のまま
    env.store.getState().commitYamlDraft();
    expect(env.diff.getState().diff).not.toBe(diff);
    expect(env.diff.getState().counts).toEqual({ added: 0, removed: 0, changed: 0 });
  });

  it("YAML に構文エラーがある間は、最後に正しく読めた図と比べ続ける", async () => {
    const env = setup();
    env.store.getState().edit((t) => setDeviceLabel(t, "rt1", "Core"));
    await env.commands.toggle();
    const diff = env.diff.getState().diff;
    env.store.getState().setYamlDraft("constella: 1\ndevices: [\n");
    env.store.getState().commitYamlDraft();
    expect(env.diff.getState().diff).toBe(diff);
    expect(env.diff.getState().counts?.changed).toBe(1);
    env.store.getState().setYamlDraft(specExample);
    env.store.getState().commitYamlDraft();
    expect(env.diff.getState().counts).toEqual({ added: 0, removed: 0, changed: 0 });
  });

  it("開いたときから構文エラーの図は、件数を出さない。直すと比べる(Q1)", async () => {
    const env = setup({ heads: { [B]: specExample } });
    await env.commands.toggle();
    env.store.getState().openText("constella: 1\ndevices: [\n", A);
    await env.flush();
    expect(env.diff.getState().baseline.status).toBe("ready");
    expect(env.diff.getState().counts).toBeUndefined();
    // 別のパスでも同じ
    env.store.getState().openText("constella: 1\ndevices: [\n", B);
    await env.flush();
    expect(env.diff.getState().baseline.status).toBe("ready");
    expect(env.diff.getState().counts).toBeUndefined();
    env.store.getState().setCatalog(new Map(testCatalog));
    expect(env.diff.getState().counts).toBeUndefined();
    env.store.getState().setYamlDraft(specExample);
    env.store.getState().commitYamlDraft();
    expect(env.diff.getState().counts).toEqual({ added: 0, removed: 0, changed: 0 });
  });

  it("カタログが変わったら、前の版の文字を今のカタログで読み直す(git は動かさず、件数は同じ)", async () => {
    const env = setup();
    await env.commands.toggle();
    const before = env.diff.getState().baseline;
    const counts = env.diff.getState().counts;
    env.store.getState().setCatalog(new Map(testCatalog));
    const after = env.diff.getState().baseline;
    expect(after.status === "ready" && before.status === "ready" && after.before).not.toBe(
      before.status === "ready" && before.before,
    );
    expect(env.diff.getState().counts).toEqual(counts);
    expect(env.readGitBaseline).toHaveBeenCalledTimes(1);
  });

  it("使えない理由はそのまま出す。読み出しが例外を投げたら error", async () => {
    for (const status of ["no-git", "not-repo", "no-commits", "not-in-commit", "lfs"] as const) {
      const env = setup();
      env.git.failWith = { status, detail: status === "not-repo" ? "fatal: x" : undefined };
      await env.commands.toggle();
      expect(env.diff.getState().baseline).toMatchObject({ status: "unavailable", reason: status });
    }
    const env = setup();
    env.readGitBaseline.mockRejectedValueOnce(new Error("boom"));
    await env.commands.toggle();
    expect(env.diff.getState().baseline).toEqual({
      status: "unavailable",
      path: A,
      reason: "error",
      detail: "boom",
    });
  });

  it("HEAD の版が YAML として読めなければ invalid(問題つき)。差分は無い", async () => {
    const env = setup({ heads: { [A]: "devices: {}\n" } });
    await env.commands.toggle();
    const baseline = env.diff.getState().baseline;
    expect(baseline.status).toBe("invalid");
    expect(baseline.status === "invalid" && baseline.issues.length).toBeGreaterThan(0);
    expect(env.diff.getState().diff).toBeUndefined();
  });

  it("ブラウザ版(開いたときの内容)はコミット ID を渡さず、同じ中身なら作り直さない", async () => {
    const env = setup();
    env.readGitBaseline.mockImplementation(async () => ({
      status: "ok",
      base: { kind: "opened" },
      text: specExample,
    }));
    await env.commands.toggle();
    const before = env.diff.getState();
    await env.commands.refresh();
    expect(env.readGitBaseline).toHaveBeenLastCalledWith(A, undefined, undefined);
    expect(env.diff.getState().baseline).toBe(before.baseline);
    expect(env.diff.getState().diff).toBe(before.diff);
  });

  it("読み込み中に頼まれた読み直しも、失敗の後は動かさない。別のファイルを開けば読む(Q3)", async () => {
    const env = setup();
    await env.commands.toggle();
    env.git.hold = true;
    void env.commands.refresh();
    void env.commands.refresh();
    expect(env.readGitBaseline).toHaveBeenCalledTimes(2);
    env.git.failWith = { status: "error", detail: "Git の応答がありません" };
    env.release(env.git.pending[0] as Deferred);
    await env.flush();
    expect(env.readGitBaseline).toHaveBeenCalledTimes(2);
    expect(env.diff.getState().baseline).toMatchObject({ status: "unavailable", reason: "error" });
    env.store.getState().openText(specExample, B);
    expect(env.readGitBaseline).toHaveBeenLastCalledWith(B, undefined, undefined);
  });

  it("前の版は着いたときのカタログで読み、カタログを戻すと git を呼ばずに読み直す", async () => {
    const head = specExample.replace(
      "    label: Edge Router\n",
      "    label: Edge Router\n    interfaces:\n      gi0/1: { description: x }\n",
    );
    const env = setup({ heads: { [A]: head } });
    env.git.hold = true;
    void env.commands.toggle();
    const noRouter = new Map(testCatalog);
    noRouter.delete("generic-router-4");
    env.store.getState().setCatalog(noRouter);
    env.release(env.git.pending[0] as Deferred);
    await env.flush();
    const keys = () => {
      const b = env.diff.getState().baseline;
      return b.status === "ready"
        ? [...(b.before.devices.get("rt1")?.interfaces.keys() ?? [])]
        : [];
    };
    expect(keys()).toEqual(["gi0/1"]);
    const counts = env.diff.getState().counts;
    env.store.getState().setCatalog(testCatalog);
    expect(keys()).toEqual(["Gi0/1"]);
    expect(env.diff.getState().counts).toEqual(counts);
    expect(env.readGitBaseline).toHaveBeenCalledTimes(1);
  });

  it("ブラウザ版で同じパスを別の中身で開き直すと、新しい中身と比べる", async () => {
    const env = setup();
    let opened = specExample;
    env.readGitBaseline.mockImplementation(async () => ({
      status: "ok",
      base: { kind: "opened" },
      text: opened,
    }));
    await env.commands.toggle();
    opened = specExample.replace("label: Edge Router", "label: Edge");
    env.store.getState().openText(opened, A);
    await env.flush();
    const b = env.diff.getState().baseline;
    expect(b.status === "ready" && b.text).toBe(opened);
    expect(env.diff.getState().counts).toEqual({ added: 0, removed: 0, changed: 0 });
  });

  it("差分を出しても、YAML と保存の状態は変えない", async () => {
    const env = setup();
    const { yamlText, savedText, dirty } = env.store.getState();
    await env.commands.toggle();
    await env.commands.refresh();
    await env.commands.toggle();
    expect(env.store.getState()).toMatchObject({ yamlText, savedText, dirty });
  });

  it("比べる相手のコミットを選ぶと、そのコミットの版を読み、固定する(読み直しでは git の中身を読まない)", async () => {
    const env = setup();
    env.git.versions[SHA2] = specExample.replace("constella: 1", "constella: 1\n# old");
    await env.commands.toggle();
    await env.commands.choose(SHA2);
    expect(env.readGitBaseline).toHaveBeenLastCalledWith(A, undefined, SHA2);
    const s = env.diff.getState();
    expect(s.pinned).toBe(SHA2);
    expect(
      s.baseline.status === "ready" && s.baseline.base.kind === "commit" && s.baseline.base.sha,
    ).toBe(SHA2);
    // ウィンドウに戻ったとき: 選んだコミットを渡し、同じなので読み直さない(HEAD が進んでも追わない)
    env.git.headSha = "3".repeat(40);
    const before = env.diff.getState().baseline;
    await env.commands.refresh();
    expect(env.readGitBaseline).toHaveBeenLastCalledWith(A, SHA2, SHA2);
    expect(env.diff.getState().baseline).toBe(before);
    // 最後のコミットに戻すと、HEAD を読む
    await env.commands.choose(undefined);
    expect(env.readGitBaseline).toHaveBeenLastCalledWith(A, undefined, undefined);
    expect(env.diff.getState().pinned).toBeUndefined();
  });

  it("別のファイルを開く・差分を消すと、選んだコミットとコミットの一覧は戻る", async () => {
    const env = setup({ heads: { [B]: specExample } });
    env.git.versions[SHA2] = specExample;
    await env.commands.toggle();
    await env.commands.loadHistory();
    await env.commands.choose(SHA2);
    env.store.getState().openText(specExample, B);
    await env.flush();
    expect(env.diff.getState()).toMatchObject({ pinned: undefined, history: { status: "idle" } });
    expect(env.readGitBaseline).toHaveBeenLastCalledWith(B, undefined, undefined);
    await env.commands.choose(SHA2);
    await env.commands.toggle();
    expect(env.diff.getState()).toMatchObject({ pinned: undefined, history: { status: "idle" } });
  });

  it("コミットの一覧を読む。一覧を読んだあとは、読み直しのときに一緒に読み直す。古い応答は捨てる", async () => {
    const env = setup({ heads: { [B]: specExample } });
    const commit = {
      sha: SHA2,
      shortSha: "2222222",
      date: "2026-12-01T10:00:00+09:00",
      author: "t",
      subject: "old",
    };
    env.git.history = { status: "ok", commits: [commit] };
    await env.commands.toggle();
    await env.commands.loadHistory();
    expect(env.diff.getState().history).toEqual({ status: "ready", path: A, commits: [commit] });
    await env.commands.refresh();
    await env.flush();
    expect(env.readGitHistory).toHaveBeenCalledTimes(2);
    // 失敗したとき
    env.git.history = { status: "error", detail: "boom" };
    await env.commands.loadHistory();
    expect(env.diff.getState().history).toEqual({ status: "unavailable", path: A, detail: "boom" });
    // ファイルを替えたあとに届いた、前のファイルの一覧は捨てる
    let resolve: (r: GitHistoryResult) => void = () => undefined;
    env.readGitHistory.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const pending = env.commands.loadHistory();
    env.store.getState().openText(specExample, B);
    resolve({ status: "ok", commits: [commit] });
    await pending;
    expect(env.diff.getState().history).toEqual({ status: "idle" });
  });
});
