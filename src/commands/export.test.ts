import { describe, expect, it, vi } from "vitest";
import type { GroupKind, MediaColors, PdfPageOptions } from "../core";
import { specExample, testCatalog } from "../core/testFixtures";
import { createTopologyStore } from "../store/topologyStore";
import { createExportCommands, exportFileName, PNG_SCALE } from "./export";

function setup(
  choose: string | null = "/tmp/out.svg",
  page: PdfPageOptions | null = { paper: "fit", orientation: "auto" },
) {
  const store = createTopologyStore(testCatalog);
  store.getState().openText(specExample, "/docs/lab.constella.yaml");
  const written: { path: string; data: string | Uint8Array }[] = [];
  const view = {
    showIfLabels: true,
    longIfNames: false,
    showGroups: true,
    showTransceiver: true,
    showIp: true,
    showVlan: true,
    groupKinds: ["site", "rack", "vlan", "subnet", "as"] as GroupKind[],
    showGuests: true,
    mergeLinks: false,
    showLinkIds: false,
  };
  const deps = {
    platform: {
      chooseExportPath: vi.fn(async () => choose),
      writeTextFile: vi.fn(async (path: string, text: string) => {
        written.push({ path, data: text });
      }),
      writeBinaryFile: vi.fn(async (path: string, data: Uint8Array<ArrayBuffer>) => {
        written.push({ path, data });
      }),
      svgToPdf: vi.fn(
        async (svg: string) => new Uint8Array([37, 80, 68, 70, svg.length > 0 ? 1 : 0]),
      ),
    },
    store,
    view: () => view,
    iconImages: () => new Map<string, string>(),
    mediaColors: vi.fn((): MediaColors => ({})),
    rasterize: vi.fn(async () => new Uint8Array([1, 2, 3])),
    showError: vi.fn(async () => {}),
    choosePdfPage: vi.fn(async () => page),
  };
  return { store, deps, written, view, commands: createExportCommands(deps) };
}

const placed = (env: ReturnType<typeof setup>) =>
  vi.waitFor(() => expect(env.store.getState().placing).toBe(false));

describe("exportFileName", () => {
  it("保存済みならファイル名の拡張子を替え、無ければタイトルから作る", () => {
    expect(exportFileName("svg", "x", "/a/lab.constella.yaml")).toBe("lab.svg");
    expect(exportFileName("png", "x", "/a/net.yml")).toBe("net.png");
    expect(exportFileName("svg", "自宅/ラボ")).toBe("自宅_ラボ.svg");
    expect(exportFileName("png")).toBe("無題.png");
  });
});

describe("exportImage", () => {
  it("SVG を、自動配置したデバイスも含めて書き出す", async () => {
    const env = setup();
    await placed(env);
    expect(await env.commands.exportImage("svg")).toBe(true);
    expect(env.deps.platform.chooseExportPath).toHaveBeenCalledWith("lab.svg", "svg");
    const svg = String(env.written[0]?.data);
    expect(env.written[0]?.path).toBe("/tmp/out.svg");
    expect(svg).toContain(">Edge Router</text>");
    // srv1 と isp は layout に座標が無い(自動配置の位置で描く)
    expect(svg).toContain(">srv1</text>");
    expect(svg).toContain(">isp</text>");
  });

  it("IF 名の表示設定を反映する", async () => {
    const env = setup();
    env.view.longIfNames = true;
    await env.commands.exportImage("svg");
    expect(String(env.written[0]?.data)).toContain("GigabitEthernet0/1");
  });

  it("線の既定の色(設定。SPEC 6.1)を反映する", async () => {
    const env = setup();
    env.deps.mediaColors.mockReturnValue({ copper: "#336699" });
    await env.commands.exportImage("svg");
    const svg = String(env.written[0]?.data);
    expect(svg).toContain('stroke="#336699"');
    expect(svg).not.toContain('stroke="#8c959f"');
  });

  it("PNG は SVG を 2 倍で画像にして書き出す", async () => {
    const env = setup("/tmp/out.png");
    expect(await env.commands.exportImage("png")).toBe(true);
    const [svg, width, height, scale] = env.deps.rasterize.mock.calls[0] as unknown as [
      string,
      number,
      number,
      number,
    ];
    expect(svg).toContain("<svg");
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
    expect(scale).toBe(PNG_SCALE);
    expect(env.written[0]).toEqual({ path: "/tmp/out.png", data: new Uint8Array([1, 2, 3]) });
  });

  it("キャンセルなら何もしない", async () => {
    const env = setup(null);
    expect(await env.commands.exportImage("svg")).toBe(false);
    expect(env.written).toEqual([]);
  });

  it("書き込めなければエラーを出す", async () => {
    const env = setup();
    env.deps.platform.writeTextFile.mockRejectedValueOnce(new Error("denied"));
    expect(await env.commands.exportImage("svg")).toBe(false);
    expect(env.deps.showError).toHaveBeenCalledWith(
      "書き出せませんでした",
      "out.svg に書き出せませんでした。",
      ["Error: denied"],
    );
  });

  it("打ち込み中の YAML も反映して描く", async () => {
    const env = setup();
    env.store.getState().setYamlDraft(specExample.replace("label: Edge Router", "label: Core"));
    await env.commands.exportImage("svg");
    expect(String(env.written[0]?.data)).toContain(">Core</text>");
  });

  it("PDF は、先に用紙と向きを選んでもらい、用紙に合わせた SVG を PDF にして書き出す", async () => {
    const env = setup("/tmp/out.pdf", { paper: "a4", orientation: "landscape" });
    expect(await env.commands.exportImage("pdf")).toBe(true);
    expect(env.deps.choosePdfPage).toHaveBeenCalled();
    expect(env.deps.platform.chooseExportPath).toHaveBeenCalledWith("lab.pdf", "pdf");
    const [svg] = env.deps.platform.svgToPdf.mock.calls[0];
    // A4 横(297mm × 210mm)の SVG の中に、図の SVG を入れ子にする
    expect(svg).toMatch(
      /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="841.89" height="595.28"/,
    );
    expect(svg).toContain(">Edge Router</text>");
    expect(env.written[0]).toEqual({
      path: "/tmp/out.pdf",
      data: new Uint8Array([37, 80, 68, 70, 1]),
    });
  });

  it("PDF の用紙を選ぶ画面でキャンセルしたら、保存先を聞かずに何もしない", async () => {
    const env = setup("/tmp/out.pdf", null);
    expect(await env.commands.exportImage("pdf")).toBe(false);
    expect(env.deps.platform.chooseExportPath).not.toHaveBeenCalled();
    expect(env.written).toEqual([]);
  });

  it("差分を出しているときは、差分の印と凡例を入れて書き出す(SPEC 7.8)", async () => {
    const env = setup("/tmp/out.svg");
    await placed(env);
    const withDiff = createExportCommands({
      ...env.deps,
      diff: () => ({
        marks: {
          nodes: new Map(),
          links: new Map(),
          groups: new Map(),
          notes: new Map(),
          moved: new Map(),
        },
        ghosts: { nodes: [], links: [], groups: [], notes: [] },
        legend: {
          base: "最後のコミット a1b2c3d",
          counts: { added: 0, removed: 0, changed: 1 },
          positions: 0,
        },
      }),
    });
    await withDiff.exportImage("svg");
    expect(String(env.written[env.written.length - 1]?.data)).toContain(
      "Git の差分: 最後のコミット a1b2c3d と比べて",
    );
    // 差分を出していなければ入れない
    await env.commands.exportImage("svg");
    expect(String(env.written[env.written.length - 1]?.data)).not.toContain("Git の差分");
  });
});
