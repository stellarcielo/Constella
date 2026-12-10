// Git から、開いているファイルの前のコミット(HEAD か、選んだコミット)の版と、そのファイルを変えたコミットの
// 一覧を読む(Git の差分表示。SPEC 7.8)。
// コマンドの組み立てと結果の判定だけを持ち、コマンドを動かす処理(run)は呼ぶ側から渡す
// (Tauri 版は公式 shell プラグイン、テストは偽の run。将来の CLI は Node の execFile)。
//
// - 動かすのは、読むだけの決まった形のコマンドだけ。形は src-tauri/capabilities/git.json の許可と
//   そろえる(git.scope.test.ts で確かめる)。
// - git は /usr/bin/git(Xcode の中継役)ではなく、デベロッパツールの中の本体を絶対パスで動かす。
//   本体が無ければ起動に失敗するだけなので、インストールの画面は出ない。
// - リポジトリの設定で外のプログラムやネットワークへの接続が動かないように、決まった設定と環境変数を付ける。
// - 結果はエラーの文面ではなく、終了コードで判定する。

/** git の置き場所。xcode-select -p の結果で選ぶ */
export const GIT_PROGRAMS = {
  /** コマンドライン・デベロッパ・ツール */
  clt: "/Library/Developer/CommandLineTools/usr/bin/git",
  /** Xcode */
  xcode: "/Applications/Xcode.app/Contents/Developer/usr/bin/git",
  /** 標準外の場所(Xcode-beta など)のとき。Xcode の中継役 */
  shim: "/usr/bin/git",
} as const;
export type GitProgram = keyof typeof GIT_PROGRAMS;

/** xcode-select -p が返す、標準の場所 */
const DEVELOPER_DIRS: Record<string, GitProgram> = {
  "/Library/Developer/CommandLineTools": "clt",
  "/Applications/Xcode.app/Contents/Developer": "xcode",
};

export const XCODE_SELECT = "/usr/bin/xcode-select";

/**
 * 読むコマンドの種類: HEAD のコミット ID・そのコミットの情報・そのコミットのファイルの中身・
 * そのファイルを変えたコミットの一覧
 */
export type GitStep = "head" | "info" | "blob" | "history";

/** コミットの一覧の件数(許可の形で決めるので、変えられない) */
export const HISTORY_LIMIT = 50;

/** 許可の形の名前(capabilities/git.json の name) */
export type GitShape = "xcode-select" | `git-${GitProgram}-${GitStep}`;

export const gitShape = (program: GitProgram, step: GitStep): GitShape => `git-${program}-${step}`;

/** git に必ず渡す環境変数(英語で出す・ロックを取らない・パスワードを聞かない・ネットワークから取ってこない) */
export const GIT_ENV: Readonly<Record<string, string>> = {
  LC_ALL: "C",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  GIT_NO_LAZY_FETCH: "1",
};

/** どのコマンドにも付ける設定(リポジトリの設定の fsmonitor やネットワークへの接続を止める) */
export const SAFE_OPTIONS: readonly string[] = [
  "-c",
  "core.fsmonitor=false",
  "-c",
  "protocol.allow=never",
  "--no-optional-locks",
];

/** log で読むコミットの情報の形(区切りは 0x1f) */
export const LOG_FORMAT = "--format=%H%x1f%h%x1f%aI%x1f%an%x1f%s";

/** 変わる引数の決まった書き方(capabilities/git.json の validator と同じ) */
export const GIT_VALIDATORS = {
  /** -C に渡すフォルダ(絶対パス。改行などは使えない) */
  dir: "^/[^\\n\\r\\u0000]*$",
  /** コミット ID(16 進数の 40 桁か 64 桁) */
  sha: "^[0-9a-f]{40}(?:[0-9a-f]{24})?$",
  /** コミット ID とファイル名(-C のフォルダから見た ./ファイル名) */
  blob: "^[0-9a-f]{40}(?:[0-9a-f]{24})?:\\./[^/\\n\\r\\u0000]+$",
  /** ファイル名(-C のフォルダから見た ./ファイル名) */
  path: "^\\./[^/\\n\\r\\u0000]+$",
} as const;

const matches = (pattern: string, value: string) => new RegExp(pattern).test(value);

export const isCommitId = (value: string): boolean => matches(GIT_VALIDATORS.sha, value);

/** 各コマンドの引数。dir はファイルのあるフォルダ、sha はコミット ID、file はファイル名 */
export function gitArgs(step: GitStep, dir: string, sha = "", file = ""): string[] {
  const head = [...SAFE_OPTIONS, "-C", dir];
  switch (step) {
    case "head":
      return [...head, "rev-parse", "--verify", "--quiet", "--end-of-options", "HEAD^{commit}"];
    case "info":
      return [
        ...head,
        "log",
        "-1",
        "--no-show-signature",
        LOG_FORMAT,
        "--end-of-options",
        sha,
        "--",
      ];
    case "blob":
      return [...head, "cat-file", "blob", "--end-of-options", `${sha}:./${file}`];
    case "history":
      // HEAD からたどって、そのファイルを変えたコミット(新しい順。名前を変える前はたどらない)
      return [
        ...head,
        "log",
        `--max-count=${HISTORY_LIMIT}`,
        "--no-show-signature",
        LOG_FORMAT,
        "--end-of-options",
        "HEAD",
        "--",
        `./${file}`,
      ];
  }
}

/**
 * コミットの書き方(ブランチ名・HEAD~1 など)をコミット ID にする引数(CLI の diff --git だけで使う。
 * アプリの許可の形には無い)
 */
export function revParseArgs(dir: string, revision: string): string[] {
  return [
    ...SAFE_OPTIONS,
    "-C",
    dir,
    "rev-parse",
    "--verify",
    "--quiet",
    "--end-of-options",
    `${revision}^{commit}`,
  ];
}

/** パスのフォルダとファイル名(/ と \ のどちらでも区切る) */
export function splitPath(path: string): { dir: string; file: string } {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (i < 0) return { dir: "", file: path };
  return { dir: i === 0 ? path.slice(0, 1) : path.slice(0, i), file: path.slice(i + 1) };
}

/** 比べた相手のコミット */
export interface GitCommitInfo {
  sha: string;
  shortSha: string;
  /** コミットの日時(作者の日時。ISO 8601) */
  date: string;
  author: string;
  subject: string;
}

/** 比べる相手: Git のコミット、またはブラウザ版の「開いたときの内容」 */
export type GitBase = ({ kind: "commit" } & GitCommitInfo) | { kind: "opened" };

/** 使えない理由 */
export type GitUnavailableReason =
  "no-git" | "not-repo" | "no-commits" | "not-in-commit" | "lfs" | "error";

/** そのファイルを変えたコミットの一覧(新しい順) */
export type GitHistoryResult =
  { status: "ok"; commits: GitCommitInfo[] } | { status: GitUnavailableReason; detail?: string };

export type GitBaselineResult =
  | { status: "ok"; base: GitBase; text: string }
  /** HEAD のコミットが、渡したコミット ID と同じ(読み直さなかった) */
  | { status: "unchanged"; sha: string }
  | { status: GitUnavailableReason; detail?: string };

/** コマンドの結果。code は終了コード(シグナルで止まったときは null) */
export interface GitRunOutput {
  code: number | null;
  stdout: Uint8Array;
  stderr: Uint8Array;
}

/** 許可の形の名前と引数でコマンドを動かす。起動できなければ例外を投げる */
export type GitRun = (shape: GitShape, args: string[]) => Promise<GitRunOutput>;

/** 応答を待つ時間(読むだけのコマンドで履歴をたどらないので、ふつうはすぐ終わる) */
export const GIT_TIMEOUT_MS = 30_000;

const decoder = new TextDecoder("utf-8");
const text = (bytes: Uint8Array) => decoder.decode(bytes);
const firstLine = (bytes: Uint8Array) => text(bytes).trim().split("\n")[0] ?? "";

/** 中継役(/usr/bin/git)が、デベロッパツールが無いときに出す句 */
const SHIM_MISSING = /xcrun:|xcode-select:|license/i;

/** Git LFS のポインタ(中身の代わりに置かれる小さなファイル)か */
export function isLfsPointer(content: string): boolean {
  return content.startsWith("version https://git-lfs.github.com/spec/v1");
}

/** log の 1 行(0x1f 区切り)を読む。読めなければ undefined */
export function parseCommitLine(line: string): GitCommitInfo | undefined {
  const [sha, shortSha, date, author, ...subject] = line.replace(/\n$/, "").split("\u001f");
  if (sha === undefined || !isCommitId(sha) || !shortSha || !date || author === undefined) {
    return undefined;
  }
  return { sha, shortSha, date, author, subject: subject.join("\u001f") };
}

class GitTimeout extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new GitTimeout()), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export interface GitAccess {
  /**
   * filePath のファイルの、HEAD のとき(commit を渡せば、そのコミットのとき)の中身を読む。
   * 読むコミットが knownSha と同じなら unchanged を返す(コミットの情報と中身を読み直さない)
   */
  readBaseline(filePath: string, knownSha?: string, commit?: string): Promise<GitBaselineResult>;
  /** filePath のファイルを変えたコミットの一覧(HEAD から新しい順に、HISTORY_LIMIT 件まで) */
  readHistory(filePath: string): Promise<GitHistoryResult>;
}

export function createGitAccess(
  run: GitRun,
  options: {
    timeoutMs?: number;
    /**
     * 動かす git を決めておく(xcode-select -p を使わない)。CLI は PATH の git を使うので、run の側で
     * 形の名前に関係なく git を動かす
     */
    program?: GitProgram;
    /** フォルダの書き方を問わない(Tauri の許可の形に合わせなくてよい CLI。改行などは断る) */
    anyPlace?: boolean;
  } = {},
): GitAccess {
  const timeoutMs = options.timeoutMs ?? GIT_TIMEOUT_MS;
  // xcode-select -p で選んだ git(見つかったときだけ、アプリを動かしている間覚えておく)
  let program: GitProgram | undefined = options.program;

  const exec = (shape: GitShape, args: string[]) => withTimeout(run(shape, args), timeoutMs);

  async function resolveProgram(): Promise<GitProgram | undefined> {
    if (program) return program;
    let output: GitRunOutput;
    try {
      output = await exec("xcode-select", ["-p"]);
    } catch (e) {
      // 応答が無いのは「Git が無い」ではなく、読み出しの失敗(ウィンドウに戻るたびに読み直さないように)
      if (e instanceof GitTimeout) throw e;
      return undefined;
    }
    if (output.code !== 0) return undefined;
    program = DEVELOPER_DIRS[text(output.stdout).trim()] ?? "shim";
    return program;
  }

  /** 中継役が、デベロッパツールの無いことを知らせたか */
  const missing = (p: GitProgram, output: GitRunOutput) =>
    p === "shim" && SHIM_MISSING.test(text(output.stderr));

  /** ファイルの場所(Git に渡せる形でなければ undefined) */
  function placeOf(filePath: string): { dir: string; file: string } | undefined {
    const { dir, file } = splitPath(filePath);
    const placeOk = options.anyPlace
      ? dir !== "" && !/[\n\r\0]/.test(dir)
      : matches(GIT_VALIDATORS.dir, dir);
    if (!placeOk || file === "" || /[\n\r\0]/.test(file)) return undefined;
    return { dir, file };
  }
  const BAD_PLACE = { status: "error", detail: "このファイルの場所では Git を使えません" } as const;

  async function readBaseline(
    filePath: string,
    knownSha?: string,
    commit?: string,
  ): Promise<GitBaselineResult> {
    const place = placeOf(filePath);
    if (!place) return BAD_PLACE;
    const { dir, file } = place;
    if (commit !== undefined && !isCommitId(commit)) {
      return { status: "error", detail: `読めないコミット ID: ${commit}` };
    }
    try {
      const p = await resolveProgram();
      if (!p) return { status: "no-git" };

      let sha = commit;
      if (sha === undefined) {
        let head: GitRunOutput;
        try {
          head = await exec(gitShape(p, "head"), gitArgs("head", dir));
        } catch (e) {
          // git の本体を起動できない(デベロッパツールが壊れているなど)
          if (e instanceof GitTimeout) throw e;
          return { status: "no-git" };
        }
        if (missing(p, head)) return { status: "no-git" };
        if (head.code === 1) return { status: "no-commits" };
        if (head.code === 128) return { status: "not-repo", detail: firstLine(head.stderr) };
        if (head.code !== 0) return { status: "error", detail: firstLine(head.stderr) };
        sha = text(head.stdout).trim();
        if (!isCommitId(sha)) return { status: "error", detail: `読めないコミット ID: ${sha}` };
      }
      if (sha === knownSha) return { status: "unchanged", sha };

      const [info, blob] = await Promise.all([
        exec(gitShape(p, "info"), gitArgs("info", dir, sha)),
        exec(gitShape(p, "blob"), gitArgs("blob", dir, sha, file)),
      ]);
      if (missing(p, blob)) return { status: "no-git" };
      if (blob.code === 128) return { status: "not-in-commit", detail: firstLine(blob.stderr) };
      if (blob.code !== 0) return { status: "error", detail: firstLine(blob.stderr) };
      if (info.code !== 0) return { status: "error", detail: firstLine(info.stderr) };
      const read = parseCommitLine(text(info.stdout));
      if (!read) return { status: "error", detail: "コミットの情報を読めません" };
      const content = text(blob.stdout);
      if (isLfsPointer(content)) return { status: "lfs" };
      return { status: "ok", base: { kind: "commit", ...read }, text: content };
    } catch (e) {
      if (e instanceof GitTimeout) return { status: "error", detail: "Git の応答がありません" };
      return { status: "error", detail: e instanceof Error ? e.message : String(e) };
    }
  }

  async function readHistory(filePath: string): Promise<GitHistoryResult> {
    const place = placeOf(filePath);
    if (!place) return BAD_PLACE;
    try {
      const p = await resolveProgram();
      if (!p) return { status: "no-git" };
      let output: GitRunOutput;
      try {
        output = await exec(gitShape(p, "history"), gitArgs("history", place.dir, "", place.file));
      } catch (e) {
        if (e instanceof GitTimeout) throw e;
        return { status: "no-git" };
      }
      if (missing(p, output)) return { status: "no-git" };
      if (output.code !== 0) return { status: "error", detail: firstLine(output.stderr) };
      // 読めない行は飛ばす
      const commits = text(output.stdout)
        .split("\n")
        .flatMap((line) => {
          const commit = line === "" ? undefined : parseCommitLine(line);
          return commit ? [commit] : [];
        });
      return { status: "ok", commits };
    } catch (e) {
      if (e instanceof GitTimeout) return { status: "error", detail: "Git の応答がありません" };
      return { status: "error", detail: e instanceof Error ? e.message : String(e) };
    }
  }

  return { readBaseline, readHistory };
}
