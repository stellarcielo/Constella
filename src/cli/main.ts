// constella コマンドの入口(SPEC 11 章)。Node.js のファイル・標準入出力をコマンドにつなぐ。
// `npm run build:cli` で、依存する部品ごと dist-cli/constella.mjs の 1 ファイルにまとめる(vite.cli.config.ts)。

import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { version } from "../../package.json";
import { isIconImageName, parseSettings } from "../core";
import { constellaDataDir } from "../platform/dataDir";
import {
  createGitAccess,
  GIT_ENV,
  type GitRun,
  type GitRunOutput,
  isCommitId,
  revParseArgs,
} from "../platform/git";
import { cliCatalog, iconDataUrls, isModelFile, readFolder } from "./catalog";
import { type CliDeps, runCli } from "./commands";

const dataDir = constellaDataDir({
  platform: process.platform,
  home: homedir(),
  vars: process.env,
});
const defaultDirs = {
  models: join(dataDir, "models"),
  icons: join(dataDir, "icons"),
  settings: join(dataDir, "settings.json"),
};
const decoder = new TextDecoder();

/** git を動かす(PATH の git。アプリと同じ環境変数を付ける)。起動できなければ例外 */
function runGit(args: string[]): Promise<GitRunOutput> {
  return new Promise((done, fail) => {
    execFile(
      "git",
      args,
      { env: { ...process.env, ...GIT_ENV }, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === "number" ? error.code : null;
        if (error !== null && code === null) {
          fail(error);
          return;
        }
        done({ code, stdout: new Uint8Array(stdout), stderr: new Uint8Array(stderr) });
      },
    );
  });
}
// 許可の形の名前は使わない(CLI は PATH の git だけを動かす。xcode-select も使わない)
const gitRun: GitRun = (_shape, args) => runGit(args);
const gitAccess = createGitAccess(gitRun, { program: "clt", anyPlace: true });

const deps: CliDeps = {
  version,
  defaultDirs,
  readText: (path) => readFile(path, "utf8"),
  writeText: (path, text) => writeFile(path, text, "utf8"),
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
  async catalog(source) {
    if (!source.userModels) return cliCatalog([]);
    const files = await readFolder(source.models ?? defaultDirs.models, isModelFile);
    return cliCatalog(files.map(({ file, data }) => ({ file, text: decoder.decode(data) })));
  },
  async iconImages(source) {
    if (!source.userModels) return new Map();
    return iconDataUrls(await readFolder(source.icons ?? defaultDirs.icons, isIconImageName));
  },
  async mediaColors() {
    let text: string;
    try {
      text = await readFile(defaultDirs.settings, "utf8");
    } catch (e) {
      // ファイルが無ければ、既定の色
      if (e instanceof Error && "code" in e && e.code === "ENOENT") return {};
      process.stderr.write(
        `constella: 設定のファイルを読めないので、線の色は既定にします: ${String(e)}\n`,
      );
      return {};
    }
    const { settings, ok } = parseSettings(text);
    if (!ok) {
      process.stderr.write(
        `constella: 設定のファイル(${defaultDirs.settings})を読めないので、線の色は既定にします\n`,
      );
    }
    return settings.linkColors;
  },
  async gitBaseline(file, revision) {
    const path = resolve(file);
    let commit: string | undefined;
    if (revision !== undefined) {
      let output: GitRunOutput;
      try {
        output = await runGit(revParseArgs(dirname(path), revision));
      } catch {
        return { status: "no-git" };
      }
      const sha = decoder.decode(output.stdout).trim();
      if (output.code !== 0 || !isCommitId(sha)) {
        return { status: "error", detail: `コミットが見つかりません: ${revision}` };
      }
      commit = sha;
    }
    return gitAccess.readBaseline(path, undefined, commit);
  },
  // 相手(AI アシスタント)が標準入力を閉じるまで動き続ける
  serveMcp: (server) => server.connect(new StdioServerTransport()),
};

process.exitCode = await runCli(process.argv.slice(2), deps);
