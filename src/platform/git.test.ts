import { describe, expect, it } from "vitest";
import {
  createGitAccess,
  gitArgs,
  type GitRun,
  type GitRunOutput,
  type GitShape,
  parseCommitLine,
  splitPath,
} from "./git";

const SHA = "980267f13d4a6b47b4ff18978a0d0ed737155abf";
const encoder = new TextEncoder();

const out = (code: number | null, stdout = "", stderr = ""): GitRunOutput => ({
  code,
  stdout: encoder.encode(stdout),
  stderr: encoder.encode(stderr),
});

type Step = "xcode-select" | "head" | "info" | "blob" | "history";
type Reply = GitRunOutput | Error | "hang";

/** 偽の run。コマンドの種類ごとの返事と、呼ばれた形・引数を覚える */
function fakeRun(replies: Partial<Record<Step, Reply>>) {
  const calls: { shape: GitShape; args: string[] }[] = [];
  const run: GitRun = (shape, args) => {
    calls.push({ shape, args });
    const step: Step = shape === "xcode-select" ? shape : (shape.split("-").pop() as Step);
    const reply = replies[step];
    if (reply === "hang") return new Promise(() => {});
    if (reply instanceof Error) return Promise.reject(reply);
    return Promise.resolve(reply ?? out(0));
  };
  return { run, calls, steps: () => calls.map((c) => c.shape) };
}

const CLT = out(0, "/Library/Developer/CommandLineTools\n");
const ok: Partial<Record<Step, Reply>> = {
  "xcode-select": CLT,
  head: out(0, `${SHA}\n`),
  info: out(0, `${SHA}\u001f980267f\u001f2026-12-07T10:00:00+09:00\u001fStella\u001f機器を足す\n`),
  blob: out(0, "constella: 1\n"),
};
const FILE = "/Users/me/lab/net.constella.yaml";

describe("Git から前のコミットの版を読む(SPEC 7.8)", () => {
  it("HEAD のコミット ID・情報・中身を、ファイルのフォルダで読む", async () => {
    const fake = fakeRun(ok);
    const result = await createGitAccess(fake.run).readBaseline(FILE);
    expect(result).toEqual({
      status: "ok",
      base: {
        kind: "commit",
        sha: SHA,
        shortSha: "980267f",
        date: "2026-12-07T10:00:00+09:00",
        author: "Stella",
        subject: "機器を足す",
      },
      text: "constella: 1\n",
    });
    expect(fake.steps()).toEqual(["xcode-select", "git-clt-head", "git-clt-info", "git-clt-blob"]);
    expect(fake.calls[3]?.args).toEqual(
      gitArgs("blob", "/Users/me/lab", SHA, "net.constella.yaml"),
    );
  });

  it("xcode-select -p の場所で、どの git を動かすかを決める(標準外なら /usr/bin/git)", async () => {
    const xcode = fakeRun({
      ...ok,
      "xcode-select": out(0, "/Applications/Xcode.app/Contents/Developer\n"),
    });
    await createGitAccess(xcode.run).readBaseline(FILE);
    expect(xcode.steps()[1]).toBe("git-xcode-head");
    const beta = fakeRun({
      ...ok,
      "xcode-select": out(0, "/Applications/Xcode-beta.app/Contents/Developer\n"),
    });
    await createGitAccess(beta.run).readBaseline(FILE);
    expect(beta.steps()[1]).toBe("git-shim-head");
  });

  it("デベロッパツールが無ければ、git を動かさずに no-git", async () => {
    const missing = fakeRun({
      "xcode-select": out(2, "", "xcode-select: error: unable to get active developer directory"),
    });
    expect(await createGitAccess(missing.run).readBaseline(FILE)).toEqual({ status: "no-git" });
    expect(missing.steps()).toEqual(["xcode-select"]);
    const cannotStart = fakeRun({ "xcode-select": new Error("spawn failed") });
    expect(await createGitAccess(cannotStart.run).readBaseline(FILE)).toEqual({ status: "no-git" });
  });

  it("git の本体を起動できない・中継役がデベロッパツールの無いことを知らせたら no-git", async () => {
    const broken = fakeRun({ ...ok, head: new Error("No such file or directory") });
    expect(await createGitAccess(broken.run).readBaseline(FILE)).toEqual({ status: "no-git" });
    const shim = fakeRun({
      ...ok,
      "xcode-select": out(0, "/Applications/Xcode-beta.app/Contents/Developer\n"),
      head: out(1, "", "xcrun: error: invalid active developer path"),
    });
    expect(await createGitAccess(shim.run).readBaseline(FILE)).toEqual({ status: "no-git" });
    // 標準の場所の本体なら、同じ文面でも終了コードで決める
    const clt = fakeRun({ ...ok, head: out(1, "", "xcrun: something") });
    expect(await createGitAccess(clt.run).readBaseline(FILE)).toEqual({ status: "no-commits" });
  });

  it("終了コードで判定する(コミットが無い・リポジトリの外・そのほか・ファイルが無い)", async () => {
    const read = (replies: Partial<Record<Step, Reply>>) =>
      createGitAccess(fakeRun({ ...ok, ...replies }).run).readBaseline(FILE);
    expect(await read({ head: out(1) })).toEqual({ status: "no-commits" });
    expect(await read({ head: out(128, "", "fatal: not a git repository\nmore") })).toEqual({
      status: "not-repo",
      detail: "fatal: not a git repository",
    });
    expect(await read({ head: out(2, "", "fatal: odd") })).toEqual({
      status: "error",
      detail: "fatal: odd",
    });
    expect(await read({ head: out(0, "not-a-sha\n") })).toMatchObject({ status: "error" });
    expect(await read({ blob: out(128, "", "fatal: path 'x' does not exist") })).toEqual({
      status: "not-in-commit",
      detail: "fatal: path 'x' does not exist",
    });
    expect(await read({ info: out(128, "", "fatal: bad object") })).toMatchObject({
      status: "error",
    });
  });

  it("Git LFS のポインタなら lfs", async () => {
    const lfs = fakeRun({
      ...ok,
      blob: out(0, "version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 12\n"),
    });
    expect(await createGitAccess(lfs.run).readBaseline(FILE)).toEqual({ status: "lfs" });
  });

  it("HEAD が前回と同じコミットなら、情報と中身を読み直さない。xcode-select の結果は覚えておく", async () => {
    const fake = fakeRun(ok);
    const access = createGitAccess(fake.run);
    await access.readBaseline(FILE);
    expect(await access.readBaseline(FILE, SHA)).toEqual({ status: "unchanged", sha: SHA });
    expect(fake.steps()).toEqual([
      "xcode-select",
      "git-clt-head",
      "git-clt-info",
      "git-clt-blob",
      "git-clt-head",
    ]);
  });

  it("見つからなかったときの xcode-select の結果は覚えない(後から入れても使える)", async () => {
    let installed = false;
    const run: GitRun = (shape) => {
      if (shape === "xcode-select") return Promise.resolve(installed ? CLT : out(2));
      return Promise.resolve(shape.endsWith("head") ? out(1) : out(0));
    };
    const access = createGitAccess(run);
    expect(await access.readBaseline(FILE)).toEqual({ status: "no-git" });
    installed = true;
    expect(await access.readBaseline(FILE)).toEqual({ status: "no-commits" });
  });

  it("許可の形に合わない場所のファイルでは、git を動かさない", async () => {
    const fake = fakeRun(ok);
    const access = createGitAccess(fake.run);
    const bad = { status: "error", detail: "このファイルの場所では Git を使えません" };
    expect(await access.readBaseline("relative/net.yaml")).toEqual(bad);
    expect(await access.readBaseline("/Users/me/odd\nname.yaml")).toEqual(bad);
    expect(await access.readBaseline("/Users/me/")).toEqual(bad);
    expect(fake.calls).toEqual([]);
  });

  it("xcode-select が応答しなければ、no-git ではなく error にする(ウィンドウに戻るたびに読み直さないように)", async () => {
    const fake = fakeRun({ "xcode-select": "hang" });
    const result = await createGitAccess(fake.run, { timeoutMs: 10 }).readBaseline(FILE);
    expect(result).toEqual({ status: "error", detail: "Git の応答がありません" });
  });

  it("応答が無ければ、待つのをやめて error にする", async () => {
    const fake = fakeRun({ ...ok, head: "hang" });
    const result = await createGitAccess(fake.run, { timeoutMs: 10 }).readBaseline(FILE);
    expect(result).toEqual({ status: "error", detail: "Git の応答がありません" });
  });
});

describe("引数とパス", () => {
  it("どのコマンドにも、決まった設定とフォルダを付け、リビジョンの前に --end-of-options を付ける", () => {
    const safe = [
      "-c",
      "core.fsmonitor=false",
      "-c",
      "protocol.allow=never",
      "--no-optional-locks",
    ];
    expect(gitArgs("head", "/d")).toEqual([
      ...safe,
      "-C",
      "/d",
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      "HEAD^{commit}",
    ]);
    expect(gitArgs("info", "/d", SHA)).toEqual([
      ...safe,
      "-C",
      "/d",
      "log",
      "-1",
      "--no-show-signature",
      "--format=%H%x1f%h%x1f%aI%x1f%an%x1f%s",
      "--end-of-options",
      SHA,
      "--",
    ]);
    expect(gitArgs("blob", "/d", SHA, "a b.yaml")).toEqual([
      ...safe,
      "-C",
      "/d",
      "cat-file",
      "blob",
      "--end-of-options",
      `${SHA}:./a b.yaml`,
    ]);
  });

  it("選んだコミットの版は、HEAD を調べずに、そのコミットの情報と中身を読む", async () => {
    const OTHER = "1".repeat(40);
    const fake = fakeRun(ok);
    const access = createGitAccess(fake.run);
    const result = await access.readBaseline(FILE, undefined, OTHER);
    expect(result.status).toBe("ok");
    expect(fake.steps()).toEqual(["xcode-select", "git-clt-info", "git-clt-blob"]);
    expect(fake.calls[2]?.args).toEqual(
      gitArgs("blob", "/Users/me/lab", OTHER, "net.constella.yaml"),
    );
    // 前回と同じコミットなら読み直さない。コミット ID でない値では git を動かさない
    expect(await access.readBaseline(FILE, OTHER, OTHER)).toEqual({
      status: "unchanged",
      sha: OTHER,
    });
    const before = fake.calls.length;
    expect((await access.readBaseline(FILE, undefined, "HEAD")).status).toBe("error");
    expect(fake.calls.length).toBe(before);
  });

  it("そのファイルを変えたコミットの一覧を、新しい順に読む(読めない行は飛ばす)", async () => {
    const line = (sha: string, subject: string) =>
      `${sha}\u001f${sha.slice(0, 7)}\u001f2026-12-0${subject.length % 9}T10:00:00+09:00\u001fStella\u001f${subject}`;
    const A = "a".repeat(40);
    const B = "b".repeat(40);
    const fake = fakeRun({
      ...ok,
      history: out(0, `${line(A, "新しい")}\nbroken line\n${line(B, "古い")}\n`),
    });
    const result = await createGitAccess(fake.run).readHistory(FILE);
    expect(result.status === "ok" && result.commits.map((c) => [c.sha, c.subject])).toEqual([
      [A, "新しい"],
      [B, "古い"],
    ]);
    expect(fake.steps()).toEqual(["xcode-select", "git-clt-history"]);
    expect(fake.calls[1]?.args).toEqual(
      gitArgs("history", "/Users/me/lab", "", "net.constella.yaml"),
    );
    expect(fake.calls[1]?.args.slice(-3)).toEqual(["HEAD", "--", "./net.constella.yaml"]);
    // 失敗したとき・デベロッパツールが無いとき
    expect(
      await createGitAccess(
        fakeRun({ ...ok, history: out(128, "", "fatal: bad revision") }).run,
      ).readHistory(FILE),
    ).toEqual({ status: "error", detail: "fatal: bad revision" });
    expect(
      await createGitAccess(fakeRun({ "xcode-select": out(2) }).run).readHistory(FILE),
    ).toEqual({
      status: "no-git",
    });
  });

  it("パスをフォルダとファイル名に分ける(/ と \\ のどちらでも)", () => {
    expect(splitPath("/Users/me/lab/net.yaml")).toEqual({ dir: "/Users/me/lab", file: "net.yaml" });
    expect(splitPath("/net.yaml")).toEqual({ dir: "/", file: "net.yaml" });
    expect(splitPath("C:\\work\\net.yaml")).toEqual({ dir: "C:\\work", file: "net.yaml" });
    expect(splitPath("net.yaml")).toEqual({ dir: "", file: "net.yaml" });
  });

  it("コミットの情報の行を読む(件名の中の区切り文字はそのまま残す)", () => {
    expect(parseCommitLine(`${SHA}\u001fabc\u001f2026\u001fA\u001fx\u001fy\n`)).toEqual({
      sha: SHA,
      shortSha: "abc",
      date: "2026",
      author: "A",
      subject: "x\u001fy",
    });
    expect(parseCommitLine("nope")).toBeUndefined();
  });
});
