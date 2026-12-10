import { describe, expect, it } from "vitest";
import { type Issue, parseTopology } from "../../core";
import { specExample, testCatalog } from "../../core/testFixtures";
import type { GitBase } from "../../platform/git";
import type { DiffBaseline } from "../../store";
import { describeBase, formatCommitDate, UNAVAILABLE_TEXTS } from "../diffTexts";
import { type DiffStatusInput, diffStatusView, formatDiffCounts } from "./diffStatus";

const parsed = parseTopology(specExample, { catalog: testCatalog });
if (!parsed.ok) throw new Error("parse");
const commit: GitBase = {
  kind: "commit",
  sha: "1".repeat(40),
  shortSha: "a1b2c3d",
  date: "2026-12-05T14:03:12+09:00",
  author: "t",
  subject: "機器を足す",
};
const ready: DiffBaseline = {
  status: "ready",
  path: "/a.yaml",
  base: commit,
  text: specExample,
  before: parsed.topology,
};
const input = (patch: Partial<DiffStatusInput>): DiffStatusInput => ({
  enabled: true,
  baseline: ready,
  counts: { added: 0, removed: 0, changed: 0 },
  otherSections: [],
  yamlBroken: false,
  noValidDiagram: false,
  ...patch,
});

describe("ステータスバーの差分(SPEC 7.8)", () => {
  it("オフなら出さない。読み込み中は「読み込み中…」", () => {
    expect(diffStatusView(input({ enabled: false }))).toBeUndefined();
    expect(
      diffStatusView(input({ baseline: { status: "loading", path: "/a.yaml" } })),
    ).toMatchObject({
      tone: "loading",
      text: "読み込み中…",
    });
  });

  it("件数は、0 でない部分だけを ＋ − ～ の順に出す(全角の記号)", () => {
    expect(formatDiffCounts({ added: 2, removed: 1, changed: 3 })).toBe("＋2 −1 ～3");
    expect(formatDiffCounts({ added: 2, removed: 1, changed: 3 })).toBe("＋2 −1 ～3");
    expect(formatDiffCounts({ added: 1, removed: 0, changed: 1 })).toBe("＋1 ～1");
    expect(formatDiffCounts({ added: 0, removed: 1, changed: 0 })).toBe("−1");
    const view = diffStatusView(input({ counts: { added: 2, removed: 1, changed: 3 } }));
    expect(view).toMatchObject({
      tone: "counts",
      text: "＋2 −1 ～3",
      spoken: "増えた 2・消えた 1・変わった 3",
    });
    expect(view?.title.split("\n")).toEqual([
      "最後のコミットと比べています: a1b2c3d 2026-12-05 14:03 機器を足す",
      "増えた 2・消えた 1・変わった 3",
    ]);
  });

  it("変更が無ければ「変更なし」。ほかの節だけが変わったら、その知らせを出す(Q2)", () => {
    expect(diffStatusView(input({}))).toMatchObject({ tone: "same", text: "変更なし" });
    const other = diffStatusView(input({ otherSections: ["extra"] }));
    expect(other).toMatchObject({
      tone: "other",
      text: "一覧のほかにも変更があります(そのほかの項目)",
    });
    expect(other?.title.split("\n")).toEqual([
      "最後のコミットと比べています: a1b2c3d 2026-12-05 14:03 機器を足す",
      "一覧に出すものの増減・変更はありません",
      "一覧のほかにも変更があります(そのほかの項目)",
    ]);
    const all = diffStatusView(input({ otherSections: ["sdn", "extra"] }));
    expect(all?.title).toContain("一覧のほかにも変更があります(SDN・そのほかの項目)");
    // 件数があれば、ほかの変更はツールチップだけ
    const both = diffStatusView(
      input({ counts: { added: 1, removed: 0, changed: 0 }, otherSections: ["extra"] }),
    );
    expect(both?.text).toBe("＋1");
    expect(both?.title).toContain("一覧のほかにも変更があります(そのほかの項目)");
    // 位置だけが変わったら「位置 N」。件数があれば、位置はツールチップだけ(件数には入れない)
    const moved = diffStatusView(input({ positions: 3 }));
    expect(moved).toMatchObject({ tone: "other", text: "位置 3" });
    expect(moved?.title).toContain("位置の変更 3(件数には入れていません)");
    const withCounts = diffStatusView(
      input({ counts: { added: 0, removed: 0, changed: 1 }, positions: 2 }),
    );
    expect(withCounts?.text).toBe("～1");
    expect(withCounts?.title).toContain("位置の変更 2(件数には入れていません)");
  });

  it("構文エラーの間はツールチップで知らせ(Q5)、正しく読めた図が無ければ件数を出さない(Q1)", () => {
    const broken = diffStatusView(input({ yamlBroken: true }));
    expect(broken?.text).toBe("変更なし");
    expect(broken?.title).toContain("YAML にエラーがあるため、最後に正しく読めた図と比べています");
    expect(diffStatusView(input({ noValidDiagram: true, yamlBroken: true }))).toMatchObject({
      tone: "unavailable",
      text: "YAML のエラーを直すと比べられます",
    });
  });

  it("使えない理由は SPEC 7.8 の文。詳しい理由と、読み直しの説明はツールチップに出す", () => {
    expect(UNAVAILABLE_TEXTS).toEqual({
      unsaved: "保存していない図は比べられません",
      "no-git": "Git が見つかりません(ターミナルで xcode-select --install を実行すると入ります)",
      "not-repo": "Git のリポジトリの中のファイルではありません",
      "no-commits": "まだコミットがありません",
      "not-in-commit": "前のコミットにこのファイルはありません",
      lfs: "Git LFS のファイルは比べられません",
      error: "Git の読み出しに失敗しました",
    });
    const repo = diffStatusView(
      input({
        baseline: { status: "unavailable", path: "/a", reason: "not-repo", detail: "fatal: x" },
      }),
    );
    expect(repo?.title).toBe("Git のリポジトリの中のファイルではありません\n詳しく: fatal: x");
    expect(repo?.spoken).toBe("Git のリポジトリの中のファイルではありません。詳しく: fatal: x");
    const error = diffStatusView(
      input({ baseline: { status: "unavailable", path: "/a", reason: "error" } }),
    );
    expect(error?.title).toContain("「差分」を押し直すと読み直します");
    const unsaved = diffStatusView(
      input({ baseline: { status: "unavailable", reason: "unsaved" } }),
    );
    expect(unsaved?.title).toContain("保存すると、そのファイルの前のコミットと比べます");
  });

  it("前の版が読めないときは、問題を 3 件まで行番号つきで出す", () => {
    const text = "a\nb\nc\n";
    const issue = (start: number): Issue => ({
      severity: "error",
      code: "yaml-syntax",
      message: `m${start}`,
      target: { kind: "document" },
      range: { start, end: start + 1 },
    });
    const view = diffStatusView(
      input({
        baseline: {
          status: "invalid",
          path: "/a",
          base: commit,
          text,
          issues: [issue(0), issue(2), issue(4), issue(4), issue(4)],
        },
      }),
    );
    expect(view?.text).toBe("前のコミットの図を読めません");
    expect(view?.title.split("\n").slice(2)).toEqual([
      "1 行目: m0",
      "2 行目: m2",
      "3 行目: m4",
      "ほか 2 件",
    ]);
  });

  it("比べる相手の説明と日時", () => {
    expect(describeBase({ kind: "opened" })).toBe("開いたときの内容(ブラウザ版)と比べています");
    expect(formatCommitDate("2026-12-05T14:03:12+09:00")).toBe("2026-12-05 14:03");
    expect(formatCommitDate("yesterday")).toBe("yesterday");
  });

  it("過去のコミットを選んでいるときは「選んだコミットと比べています」", () => {
    const view = diffStatusView(
      input({ counts: { added: 1, removed: 0, changed: 0 }, pinned: true }),
    );
    expect(view?.title.split("\n")[0]).toBe(
      "選んだコミットと比べています: a1b2c3d 2026-12-05 14:03 機器を足す",
    );
  });
});
