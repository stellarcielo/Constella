// 図を SVG / PNG / PDF に書き出す(フェーズ2-4・SPEC 10 章)。SVG は core の renderSvg で作り、PNG はそれを画像にする。
// Git の差分を出しているときは、差分の印と凡例も入れる(SPEC 7.8)。
// PDF は、先に用紙と向きを選んでもらい(choosePdfPage)、用紙に合わせた SVG(pdfPageSvg)を OS の側で PDF にする。

import {
  allBridges,
  type GroupKind,
  type MediaColors,
  type PdfPageOptions,
  pdfPageSvg,
  type RenderDiff,
  renderSvg,
} from "../core";
import { basename, type ImageFormat, type Platform } from "../platform/types";
import { nodePosition, type TopologyStore } from "../store/topologyStore";
import { defaultFileName } from "./files";

/** PNG の倍率(Retina 相当。フェーズ2-4 Q3) */
export const PNG_SCALE = 2;

export interface ExportCommandDeps {
  platform: Pick<Platform, "chooseExportPath" | "writeTextFile" | "writeBinaryFile" | "svgToPdf">;
  store: TopologyStore;
  /** ツールバーの表示設定(IF 名・トランシーバ・IP・VLAN・グループ・ゲスト・線をまとめる。書き出しにも反映する) */
  view(): {
    showIfLabels: boolean;
    longIfNames: boolean;
    showGroups: boolean;
    showTransceiver: boolean;
    showIp: boolean;
    showVlan: boolean;
    groupKinds: GroupKind[];
    showGuests: boolean;
    mergeLinks: boolean;
    showLinkIds: boolean;
  };
  /** アイコンの画像(ファイル名 → data: URL。SPEC 5.1)。書き出しに埋め込む */
  iconImages(): ReadonlyMap<string, string>;
  /** media ごとの線の既定の色(設定。SPEC 6.1) */
  mediaColors(): MediaColors;
  /** SVG を PNG のバイト列にする(width × height を scale 倍した大きさ) */
  rasterize(
    svg: string,
    width: number,
    height: number,
    scale: number,
  ): Promise<Uint8Array<ArrayBuffer>>;
  showError(title: string, message: string, details?: string[]): Promise<void>;
  /** PDF の用紙と向きを選んでもらう(SPEC 10 章)。キャンセルなら null */
  choosePdfPage(): Promise<PdfPageOptions | null>;
  /** 書き出しに入れる Git の差分(差分を出しているときだけ。SPEC 7.8) */
  diff?(): RenderDiff | undefined;
}

export interface ExportCommands {
  /** 書き出せたら true(キャンセルや失敗なら false) */
  exportImage(format: ImageFormat): Promise<boolean>;
}

/** 書き出し画面の初期のファイル名。保存済みならそのファイル名の拡張子を替え、無ければタイトルから作る */
export function exportFileName(format: ImageFormat, title?: string, filePath?: string): string {
  const base = defaultFileName(title, filePath).replace(/(\.constella)?\.ya?ml$/i, "");
  return `${base}.${format}`;
}

export function createExportCommands(deps: ExportCommandDeps): ExportCommands {
  const { platform, store } = deps;

  return {
    async exportImage(format) {
      // 打ち込み中の YAML も反映してから描く
      store.getState().commitYamlDraft();
      const { topology, catalog, autoPositions, filePath } = store.getState();
      // PDF は、保存先を選ぶ前に用紙と向きを選んでもらう
      const page = format === "pdf" ? await deps.choosePdfPage() : undefined;
      if (page === null) return false;
      const path = await platform.chooseExportPath(
        exportFileName(format, topology.meta.title, filePath),
        format,
      );
      if (!path) return false;
      // 座標の無いデバイスとブリッジは、キャンバスと同じく自動配置の位置に描く
      const fallbackPositions = new Map<string, { x: number; y: number }>();
      for (const id of [...topology.devices.keys(), ...allBridges(topology).map((b) => b.key)]) {
        const pos = nodePosition(topology, autoPositions, id);
        if (pos) fallbackPositions.set(id, pos);
      }
      const { svg, width, height } = renderSvg(topology, catalog, {
        ...deps.view(),
        fallbackPositions,
        iconImages: deps.iconImages(),
        mediaColors: deps.mediaColors(),
        // 差分を出しているときは、画面と同じく差分の印と凡例を入れる
        diff: deps.diff?.(),
      });
      try {
        if (format === "svg") await platform.writeTextFile(path, svg);
        else if (format === "png")
          await platform.writeBinaryFile(path, await deps.rasterize(svg, width, height, PNG_SCALE));
        else {
          const pdf = pdfPageSvg(
            svg,
            { width, height },
            page ?? { paper: "fit", orientation: "auto" },
          );
          await platform.writeBinaryFile(path, await platform.svgToPdf(pdf.svg));
        }
      } catch (e) {
        await deps.showError("書き出せませんでした", `${basename(path)} に書き出せませんでした。`, [
          String(e),
        ]);
        return false;
      }
      return true;
    },
  };
}
