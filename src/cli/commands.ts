// CLI のコマンド(SPEC 11 章)。validate は図を確かめて問題を出し、render は SVG を書き出し、
// diff は 2 つの版(ファイルどうし、またはファイルと Git のコミット)を比べ、mcp は MCP サーバーとして動く。
// ファイルの読み書き・Git・出力は CliDeps から使う(テストで差し替えられるように)。戻り値は終了コード。

import { parseArgs } from "node:util";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  diffBaseLabel,
  diffCountsLine,
  diffEntryLine,
  expandIfName,
  layoutChangeCount,
  type MediaColors,
  otherChangesMessage,
  VIEW_LAYERS,
  type ViewLayer,
} from "../core";
import type { GitBaselineResult, GitUnavailableReason } from "../platform/git";
import type { CliCatalog } from "./catalog";
import {
  checkDiagram,
  compareDiagrams,
  diagramSvg,
  isViewLayer,
  issueLine,
  type PlacedIssue,
} from "./diagram";
import { createMcpServer } from "./mcp";

/** 終了コード: エラーなし、図にエラーがある、使い方の間違い・ファイルが読めない */
export const EXIT = { ok: 0, problems: 1, usage: 2 } as const;

/** ユーザーモデルとアイコンの画像を読むフォルダ(--models・--icons・--no-user-models) */
export interface ModelSource {
  models?: string;
  icons?: string;
  userModels: boolean;
}

export interface CliDeps {
  version: string;
  /** 既定のフォルダと、設定のファイル(--help に出す) */
  defaultDirs: { models: string; icons: string; settings: string };
  readText(path: string): Promise<string>;
  writeText(path: string, text: string): Promise<void>;
  stdout(text: string): void;
  stderr(text: string): void;
  catalog(source: ModelSource): Promise<CliCatalog>;
  iconImages(source: ModelSource): Promise<ReadonlyMap<string, string>>;
  /**
   * アプリの設定(settings.json。SPEC 6.1)の、media ごとの線の色。ファイルが無い・読めないときは空
   * (読めないときは標準エラー出力に知らせる)
   */
  mediaColors(): Promise<MediaColors>;
  /**
   * Git のコミット(revision。省けば最後のコミット)のときの、ファイルの中身を読む(diff --git)。
   * revision はコミット ID・ブランチ名・HEAD~1 などの書き方
   */
  gitBaseline(file: string, revision?: string): Promise<GitBaselineResult>;
  /** MCP サーバーを標準入出力につなぐ */
  serveMcp(server: McpServer): Promise<void>;
}

/** 使い方の間違い(終了コード 2 で、理由を出す) */
class UsageError extends Error {}

const COMMON_OPTIONS = {
  models: { type: "string" },
  icons: { type: "string" },
  "no-user-models": { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

const VALIDATE_OPTIONS = {
  ...COMMON_OPTIONS,
  json: { type: "boolean" },
  strict: { type: "boolean" },
} as const;

const DISPLAY_OPTIONS = {
  layer: { type: "string" },
  "long-names": { type: "boolean" },
  "no-if-labels": { type: "boolean" },
  "no-guests": { type: "boolean" },
  "no-groups": { type: "boolean" },
  "merge-links": { type: "boolean" },
  "link-ids": { type: "boolean" },
  "no-settings": { type: "boolean" },
} as const;

const DIFF_OPTIONS = {
  ...COMMON_OPTIONS,
  ...DISPLAY_OPTIONS,
  output: { type: "string", short: "o" },
  json: { type: "boolean" },
  git: { type: "boolean" },
  "ignore-layout": { type: "boolean" },
} as const;

/** Git を使えないときの文(SPEC 7.8 の「使えないとき」と同じ。CLI ではコミットを選べるので少し変える) */
export const GIT_REASON_TEXTS: Record<GitUnavailableReason, string> = {
  "no-git": "Git が見つかりません",
  "not-repo": "Git のリポジトリの中のファイルではありません",
  "no-commits": "まだコミットがありません",
  "not-in-commit": "そのコミットにこのファイルはありません",
  lfs: "Git LFS のファイルは比べられません",
  error: "Git の読み出しに失敗しました",
};

const RENDER_OPTIONS = {
  ...COMMON_OPTIONS,
  output: { type: "string", short: "o" },
  layer: { type: "string" },
  "long-names": { type: "boolean" },
  "no-if-labels": { type: "boolean" },
  "no-guests": { type: "boolean" },
  "no-groups": { type: "boolean" },
  "merge-links": { type: "boolean" },
  "link-ids": { type: "boolean" },
  "no-settings": { type: "boolean" },
} as const;

export function helpText(deps: Pick<CliDeps, "version" | "defaultDirs">): string {
  return `Constella ${deps.version} — ネットワークトポロジ図の YAML を確かめ、SVG にする

使い方:
  constella validate <ファイル…> [--json] [--strict]
  constella render <ファイル> [-o <出力.svg>] [--layer all|l1|l2|l3] [--long-names]
                   [--no-if-labels] [--no-guests] [--no-groups] [--merge-links]
                   [--link-ids] [--no-settings]
  constella diff <前のファイル> <今のファイル> [--json] [-o <出力.svg>] [--ignore-layout]
  constella diff <ファイル> --git [<コミット>] [--json] [-o <出力.svg>] [--ignore-layout]
  constella mcp

validate  図を確かめ、問題を「ファイル:行:桁: error / warning: メッセージ」の形で出す
  --json             問題を JSON で出す
  --strict           警告があっても、終了コードを 1 にする
render    図を SVG にする(-o を省くと標準出力に出す)
  -o, --output       書き出す SVG のファイル
  --layer            表示レイヤー(all・l1・l2・l3。既定は all)
  --long-names       IF 名を長い形で出す
  --no-if-labels     IF 名ラベルを出さない
  --no-guests        ゲスト(VM・コンテナ)とブリッジを出さない
  --no-groups        グループの枠を出さない
  --merge-links      線をまとめて描く(同じ 2 台の間の線は太い 1 本に、
                     1 台から 3 台以上へ広がる線は幹と枝に)
  --link-ids         リンクID(リンクの id)を線の真ん中に描く
  --no-settings      アプリの設定の線の色を使わず、既定の色で描く
                     (設定: ${deps.defaultDirs.settings})
diff      2 つの版を比べ、増えた・消えた・変わったもの(アプリの変更の一覧と同じ行)と件数を出す
  --git              ファイルと、Git のコミット(省けば最後のコミット)の版を比べる
  --json             結果を JSON で出す
  -o, --output       差分の印と凡例を入れた SVG を書き出す(render の表示のオプションも使える)
  --ignore-layout    位置(座標・ラベルの位置・曲げた線など)の変更を数えない
  終了コード: 0 = 変更なし、1 = 変更あり、2 = 使い方の間違い・ファイルや Git を読めない
mcp       MCP サーバーとして動く(標準入出力でやり取りする。AI アシスタントに登録して使う)

共通のオプション:
  --models <フォルダ>  ユーザーモデルのフォルダ(既定: ${deps.defaultDirs.models})
  --icons <フォルダ>   アイコンの画像のフォルダ(既定: ${deps.defaultDirs.icons})
  --no-user-models    組み込みのモデルだけを使う
  -h, --help          この説明を出す
  -v, --version       版を出す

終了コード: 0 = エラーなし、1 = 図にエラーがある(--strict では警告も)、
            2 = 使い方の間違い・ファイルが読めない
`;
}

export async function runCli(args: readonly string[], deps: CliDeps): Promise<number> {
  const [command, ...rest] = args;
  try {
    switch (command) {
      case undefined:
        // コマンドが無いのは使い方の間違い(説明は標準エラー出力に出す)
        deps.stderr(helpText(deps));
        return EXIT.usage;
      case "-h":
      case "--help":
      case "help":
        deps.stdout(helpText(deps));
        return EXIT.ok;
      case "-v":
      case "--version":
        deps.stdout(`${deps.version}\n`);
        return EXIT.ok;
      case "validate": {
        const { values, positionals } = parse(rest, VALIDATE_OPTIONS);
        if (values.help) {
          deps.stdout(helpText(deps));
          return EXIT.ok;
        }
        if (positionals.length === 0) throw new UsageError("確かめるファイルを指定してください");
        return await validate(positionals, values, sourceOf(values), deps);
      }
      case "render": {
        const { values, positionals } = parse(rest, RENDER_OPTIONS);
        if (values.help) {
          deps.stdout(helpText(deps));
          return EXIT.ok;
        }
        if (positionals.length !== 1)
          throw new UsageError("SVG にするファイルを 1 つ指定してください");
        const layer = values.layer ?? "all";
        if (!isViewLayer(layer)) {
          throw new UsageError(`--layer は ${VIEW_LAYERS.join("・")} のどれかにしてください`);
        }
        return await render(positionals[0], { ...values, layer }, sourceOf(values), deps);
      }
      case "diff": {
        const { values, positionals } = parse(rest, DIFF_OPTIONS);
        if (values.help) {
          deps.stdout(helpText(deps));
          return EXIT.ok;
        }
        const layer = values.layer ?? "all";
        if (!isViewLayer(layer)) {
          throw new UsageError(`--layer は ${VIEW_LAYERS.join("・")} のどれかにしてください`);
        }
        if (values.git) {
          if (positionals.length < 1 || positionals.length > 2) {
            throw new UsageError("--git では、ファイルを 1 つ(とコミット)を指定してください");
          }
          const [file = "", revision] = positionals;
          return await diff(
            { kind: "git", file, revision },
            { ...values, layer },
            sourceOf(values),
            deps,
          );
        }
        if (positionals.length !== 2) {
          throw new UsageError(
            "比べる 2 つのファイル(前のファイルと今のファイル)を指定してください",
          );
        }
        const [beforeFile = "", afterFile = ""] = positionals;
        return await diff(
          { kind: "files", before: beforeFile, after: afterFile },
          { ...values, layer },
          sourceOf(values),
          deps,
        );
      }
      case "mcp": {
        const { values, positionals } = parse(rest, COMMON_OPTIONS);
        if (values.help) {
          deps.stdout(helpText(deps));
          return EXIT.ok;
        }
        if (positionals.length > 0) throw new UsageError("mcp にはファイルを指定できません");
        // 標準出力は MCP のやり取りに使うので、ここからは何も出さない
        await deps.serveMcp(createMcpServer(deps, sourceOf(values)));
        return EXIT.ok;
      }
      default:
        throw new UsageError(`知らないコマンドです: ${command}`);
    }
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    deps.stderr(`constella: ${e.message}(constella --help で使い方を出します)\n`);
    return EXIT.usage;
  }
}

/** 引数を読む。知らないオプション・値の無いオプションは UsageError にする */
function parse<
  T extends
    typeof COMMON_OPTIONS | typeof VALIDATE_OPTIONS | typeof RENDER_OPTIONS | typeof DIFF_OPTIONS,
>(args: readonly string[], options: T) {
  try {
    return parseArgs({ args: [...args], options, allowPositionals: true, strict: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // Node.js の英語のメッセージから、オプションの名前だけを取り出す
    const option = /'([^']+)'/.exec(message)?.[1];
    const code = e instanceof Error && "code" in e ? e.code : undefined;
    if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
      throw new UsageError(`このコマンドでは使えないオプションです: ${option ?? message}`);
    }
    if (code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
      throw new UsageError(`オプションの値がありません: ${option ?? message}`);
    }
    throw new UsageError(message);
  }
}

function sourceOf(values: {
  models?: string;
  icons?: string;
  "no-user-models"?: boolean;
}): ModelSource {
  return { models: values.models, icons: values.icons, userModels: !values["no-user-models"] };
}

/** 読めなかったユーザーモデルを知らせる(図は組み込みのモデルとほかのユーザーモデルで確かめる) */
function reportModelProblems({ problems }: CliCatalog, deps: CliDeps): void {
  for (const problem of problems) {
    deps.stderr(`constella: 読めないユーザーモデルは使いません: ${problem}\n`);
  }
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function validate(
  files: readonly string[],
  options: { json?: boolean; strict?: boolean },
  source: ModelSource,
  deps: CliDeps,
): Promise<number> {
  const models = await deps.catalog(source);
  reportModelProblems(models, deps);
  const results: { file: string; issues?: PlacedIssue[]; error?: string }[] = [];
  for (const file of files) {
    try {
      const text = await deps.readText(file);
      results.push({ file, issues: checkDiagram(text, models.catalog).issues });
    } catch (e) {
      results.push({ file, error: `ファイルを読めません: ${reason(e)}` });
    }
  }
  const all = results.flatMap((r) => r.issues ?? []);
  const errors = all.filter((i) => i.severity === "error").length;
  const warnings = all.length - errors;

  if (options.json) {
    const json = {
      files: results.map(({ file, issues, error }) =>
        error !== undefined
          ? { file, error }
          : {
              file,
              issues: (issues ?? []).map(({ severity, code, message, line, column }) => ({
                severity,
                code,
                message,
                ...(line === undefined ? {} : { line, column }),
              })),
            },
      ),
      errors,
      warnings,
    };
    deps.stdout(`${JSON.stringify(json, null, 2)}\n`);
  } else {
    for (const { file, issues, error } of results) {
      if (error !== undefined) deps.stderr(`constella: ${file}: ${error}\n`);
      for (const issue of issues ?? []) deps.stdout(`${issueLine(file, issue)}\n`);
    }
    deps.stdout(`${files.length} ファイル: エラー ${errors} 件、警告 ${warnings} 件\n`);
  }
  if (results.some((r) => r.error !== undefined)) return EXIT.usage;
  return errors > 0 || (options.strict && warnings > 0) ? EXIT.problems : EXIT.ok;
}

async function render(
  file: string,
  options: {
    output?: string;
    layer: ViewLayer;
    "long-names"?: boolean;
    "no-if-labels"?: boolean;
    "no-guests"?: boolean;
    "no-groups"?: boolean;
    "merge-links"?: boolean;
    "link-ids"?: boolean;
    "no-settings"?: boolean;
  },
  source: ModelSource,
  deps: CliDeps,
): Promise<number> {
  let text: string;
  try {
    text = await deps.readText(file);
  } catch (e) {
    deps.stderr(`constella: ${file}: ファイルを読めません: ${reason(e)}\n`);
    return EXIT.usage;
  }
  const models = await deps.catalog(source);
  reportModelProblems(models, deps);
  const { catalog } = models;
  const { parsed, issues, errors } = checkDiagram(text, catalog);
  if (!parsed.ok) {
    for (const issue of issues) deps.stderr(`${issueLine(file, issue)}\n`);
    deps.stderr(`constella: ${file} は YAML として読めないので、SVG にできません\n`);
    return EXIT.problems;
  }
  // 図にエラーがあっても描く(アプリと同じ)。知らせるだけ
  if (errors > 0) {
    deps.stderr(
      `constella: ${file} にはエラーが ${errors} 件あります(constella validate で確かめられます)\n`,
    );
  }
  const { svg } = await diagramSvg(parsed.topology, catalog, {
    layer: options.layer,
    longIfNames: options["long-names"] ?? false,
    showIfLabels: !options["no-if-labels"],
    showGuests: !options["no-guests"],
    showGroups: !options["no-groups"],
    mergeLinks: options["merge-links"] ?? false,
    showLinkIds: options["link-ids"] ?? false,
    iconImages: await deps.iconImages(source),
    // 線の色は、アプリの設定に合わせる(SPEC 6.1)
    mediaColors: options["no-settings"] ? {} : await deps.mediaColors(),
  });
  if (options.output === undefined) {
    deps.stdout(svg);
    return EXIT.ok;
  }
  try {
    await deps.writeText(options.output, svg);
  } catch (e) {
    deps.stderr(`constella: ${options.output} に書き出せません: ${reason(e)}\n`);
    return EXIT.usage;
  }
  return EXIT.ok;
}

type DiffTarget =
  | { kind: "files"; before: string; after: string }
  | { kind: "git"; file: string; revision?: string };

/** 2 つの版を比べる(SPEC 11 章)。終了コードは diff コマンドと同じ(0 = 変更なし、1 = 変更あり、2 = 間違い) */
async function diff(
  target: DiffTarget,
  options: {
    output?: string;
    json?: boolean;
    "ignore-layout"?: boolean;
    layer: ViewLayer;
    "long-names"?: boolean;
    "no-if-labels"?: boolean;
    "no-guests"?: boolean;
    "no-groups"?: boolean;
    "merge-links"?: boolean;
    "link-ids"?: boolean;
    "no-settings"?: boolean;
  },
  source: ModelSource,
  deps: CliDeps,
): Promise<number> {
  const afterFile = target.kind === "files" ? target.after : target.file;
  const read = async (file: string) => {
    try {
      return await deps.readText(file);
    } catch (e) {
      deps.stderr(`constella: ${file}: ファイルを読めません: ${reason(e)}\n`);
      return undefined;
    }
  };
  const afterText = await read(afterFile);
  if (afterText === undefined) return EXIT.usage;
  let beforeText: string | undefined;
  let base: string;
  let beforeLabel: string;
  if (target.kind === "files") {
    beforeText = await read(target.before);
    base = target.before;
    beforeLabel = target.before;
  } else {
    const result = await deps.gitBaseline(target.file, target.revision);
    if (result.status !== "ok") {
      const why =
        result.status === "unchanged"
          ? GIT_REASON_TEXTS.error
          : `${GIT_REASON_TEXTS[result.status]}${result.detail ? `(${result.detail})` : ""}`;
      deps.stderr(`constella: ${target.file}: ${why}\n`);
      return EXIT.usage;
    }
    beforeText = result.text;
    base =
      result.base.kind === "commit"
        ? diffBaseLabel(result.base, target.revision !== undefined && target.revision !== "HEAD")
        : "開いたときの内容";
    beforeLabel = `${target.file}(${base})`;
  }
  if (beforeText === undefined) return EXIT.usage;

  const models = await deps.catalog(source);
  reportModelProblems(models, deps);
  const { catalog } = models;
  const longNames = options["long-names"] ?? false;
  const compared = compareDiagrams(beforeText, afterText, catalog, {
    ignoreLayout: options["ignore-layout"],
    ifName: longNames ? expandIfName : undefined,
  });
  if (!compared.ok) {
    const label = compared.side === "before" ? beforeLabel : afterFile;
    for (const issue of compared.issues) deps.stderr(`${issueLine(label, issue)}\n`);
    deps.stderr(`constella: ${label} は YAML として読めないので、比べられません\n`);
    return EXIT.usage;
  }
  const { diff: result, entries, counts } = compared;
  if (options.json) {
    const json = {
      before: base,
      after: afterFile,
      counts,
      positions: layoutChangeCount(result.layout),
      changes: entries.map(({ kind, what, name, details }) => ({ kind, what, name, details })),
      otherSections: result.otherSections,
      diff: result,
    };
    deps.stdout(`${JSON.stringify(json, null, 2)}\n`);
  } else {
    for (const entry of entries) deps.stdout(`${diffEntryLine(entry)}\n`);
    if (result.otherSections.length > 0) {
      deps.stdout(`${otherChangesMessage(result.otherSections)}\n`);
    }
    deps.stdout(compared.changed ? `${diffCountsLine(counts, result)}\n` : "変更はありません\n");
  }
  if (options.output !== undefined) {
    const { svg } = await diagramSvg(
      compared.after,
      catalog,
      {
        layer: options.layer,
        longIfNames: longNames,
        showIfLabels: !options["no-if-labels"],
        showGuests: !options["no-guests"],
        showGroups: !options["no-groups"],
        mergeLinks: options["merge-links"] ?? false,
        showLinkIds: options["link-ids"] ?? false,
        iconImages: await deps.iconImages(source),
        mediaColors: options["no-settings"] ? {} : await deps.mediaColors(),
      },
      { before: compared.before, diff: result, base },
    );
    try {
      await deps.writeText(options.output, svg);
    } catch (e) {
      deps.stderr(`constella: ${options.output} に書き出せません: ${reason(e)}\n`);
      return EXIT.usage;
    }
  }
  return compared.changed ? EXIT.problems : EXIT.ok;
}
