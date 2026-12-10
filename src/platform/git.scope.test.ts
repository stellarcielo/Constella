// shell プラグインの許可(src-tauri/capabilities/git.json)と、git.ts で組み立てるコマンドがずれていないかを
// 確かめる。許可は、決まった位置の値を許可の値に黙って置き換え、余分な引数を黙って捨てるので、ずれていると
// アプリで別のコマンドが動いたり、黙って失敗したりする(テストでしか見つからない)。

import { describe, expect, it } from "vitest";
import capability from "../../src-tauri/capabilities/git.json";
import {
  GIT_PROGRAMS,
  GIT_VALIDATORS,
  gitArgs,
  type GitProgram,
  gitShape,
  type GitStep,
  XCODE_SELECT,
} from "./git";

type ScopeArg = string | { validator: string };
interface ScopeEntry {
  name: string;
  cmd: string;
  args: ScopeArg[];
  sidecar: boolean;
}

const execute = capability.permissions.find(
  (p): p is (typeof capability.permissions)[number] => p.identifier === "shell:allow-execute",
);
const entries = (execute?.allow ?? []) as ScopeEntry[];

const SHA = "980267f13d4a6b47b4ff18978a0d0ed737155abf";
const PROGRAMS = Object.keys(GIT_PROGRAMS) as GitProgram[];
const STEPS: GitStep[] = ["head", "info", "blob", "history"];

/** 変わる引数の位置に置く例の値と、その位置で使う決まった書き方 */
const SAMPLE = { dir: "/Users/me/ラボ の図", file: "net.constella.yaml" };

describe("shell プラグインの許可(capabilities/git.json)", () => {
  it("macOS だけで、xcode-select -p と、3 か所の git × 4 つのコマンドだけを許す", () => {
    expect(capability.platforms).toEqual(["macOS"]);
    expect(capability.permissions).toHaveLength(1);
    const names = entries.map((e) => e.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.sort()).toEqual(
      ["xcode-select", ...PROGRAMS.flatMap((p) => STEPS.map((s) => gitShape(p, s)))].sort(),
    );
    expect(entries.every((e) => e.sidecar === false)).toBe(true);
    const xcodeSelect = entries.find((e) => e.name === "xcode-select");
    expect(xcodeSelect).toEqual({
      name: "xcode-select",
      cmd: XCODE_SELECT,
      args: ["-p"],
      sidecar: false,
    });
  });

  for (const program of PROGRAMS) {
    for (const step of STEPS) {
      it(`${gitShape(program, step)}: 許可の引数が、git.ts で組み立てる引数と同じ位置・同じ値`, () => {
        const entry = entries.find((e) => e.name === gitShape(program, step));
        expect(entry?.cmd).toBe(GIT_PROGRAMS[program]);
        const args = gitArgs(step, SAMPLE.dir, SHA, SAMPLE.file);
        expect(entry?.args).toHaveLength(args.length);
        entry?.args.forEach((allowed, i) => {
          const value = args[i] ?? "";
          if (typeof allowed === "string") {
            expect(value, `${i} 番目`).toBe(allowed);
            return;
          }
          // 変わる引数は、決まった書き方が git.ts と同じで、例の値が通る
          expect(Object.values(GIT_VALIDATORS)).toContain(allowed.validator);
          expect(new RegExp(allowed.validator).test(value), `${i} 番目: ${value}`).toBe(true);
        });
      });
    }
  }

  it("決まった書き方は、おかしな値を通さない", () => {
    const test = (pattern: string, value: string) => new RegExp(pattern).test(value);
    expect(test(GIT_VALIDATORS.dir, "relative/dir")).toBe(false);
    expect(test(GIT_VALIDATORS.dir, "/a\nb")).toBe(false);
    expect(test(GIT_VALIDATORS.dir, "-c")).toBe(false);
    expect(test(GIT_VALIDATORS.sha, SHA.toUpperCase())).toBe(false);
    expect(test(GIT_VALIDATORS.sha, SHA.slice(0, 39))).toBe(false);
    expect(test(GIT_VALIDATORS.sha, `${SHA}0`)).toBe(false);
    expect(test(GIT_VALIDATORS.sha, "a".repeat(64))).toBe(true);
    expect(test(GIT_VALIDATORS.blob, `${SHA}:./net.yaml`)).toBe(true);
    expect(test(GIT_VALIDATORS.blob, `${SHA}:./sub/net.yaml`)).toBe(false);
    expect(test(GIT_VALIDATORS.blob, `${SHA}:../net.yaml`)).toBe(false);
    expect(test(GIT_VALIDATORS.blob, `HEAD:./net.yaml`)).toBe(false);
    // 一覧で読むファイル名(フォルダの外・オプションに見える値は通さない)
    expect(test(GIT_VALIDATORS.path, "./net.constella.yaml")).toBe(true);
    expect(test(GIT_VALIDATORS.path, "./sub/net.yaml")).toBe(false);
    expect(test(GIT_VALIDATORS.path, "../net.yaml")).toBe(false);
    expect(test(GIT_VALIDATORS.path, "--all")).toBe(false);
    expect(test(GIT_VALIDATORS.path, "./a\nb")).toBe(false);
  });
});
