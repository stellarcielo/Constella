// PDF への書き出しの、用紙と向きを選んでもらう(SPEC 10 章)。保存先を選ぶ前に出す(PdfPageDialog が表示する)。
// 前回選んだものを覚えておき、次に開いたときの初めの値にする(この環境に覚えておけなければ、図の大きさから)。

import { createStore } from "zustand/vanilla";
import { DEFAULT_PDF_PAGE, PAGE_ORIENTATIONS, PAPER_SIZES, type PdfPageOptions } from "../../core";

const STORAGE_KEY = "constella.pdfPage";

/** 前回選んだ用紙と向き */
function loadLast(): PdfPageOptions {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (typeof saved !== "object" || saved === null) return DEFAULT_PDF_PAGE;
    const { paper, orientation } = saved as Record<string, unknown>;
    return {
      paper: PAPER_SIZES.find((p) => p === paper) ?? DEFAULT_PDF_PAGE.paper,
      orientation: PAGE_ORIENTATIONS.find((o) => o === orientation) ?? DEFAULT_PDF_PAGE.orientation,
    };
  } catch {
    return DEFAULT_PDF_PAGE;
  }
}

export function saveLastPdfPage(options: PdfPageOptions): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  } catch {
    // 覚えておけない環境では、覚えない
  }
}

export interface PdfPageRequest {
  initial: PdfPageOptions;
  resolve(options: PdfPageOptions | null): void;
}

export const pdfPageStore = createStore<{ request: PdfPageRequest | null }>(() => ({
  request: null,
}));

/** 用紙と向きを選んでもらう。キャンセルなら null */
export function choosePdfPage(): Promise<PdfPageOptions | null> {
  return new Promise((resolve) => {
    pdfPageStore.getState().request?.resolve(null);
    pdfPageStore.setState({ request: { initial: loadLast(), resolve } });
  });
}
