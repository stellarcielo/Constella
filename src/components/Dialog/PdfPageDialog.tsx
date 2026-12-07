// PDF への書き出しの、用紙と向きを選ぶダイアログ(SPEC 10 章)。choosePdfPage(pdfPageDialogs.ts)で頼まれて出す。

import { useState } from "react";
import { useStore } from "zustand";
import {
  PAGE_ORIENTATIONS,
  PAPER_SIZES,
  type PageOrientation,
  type PaperSize,
  type PdfPageOptions,
} from "../../core";
import { ConfirmDialog } from "./ConfirmDialog";
import { pdfPageStore, saveLastPdfPage } from "./pdfPageDialogs";

const PAPER_LABELS: Record<PaperSize, string> = {
  fit: "図の大きさ",
  a3: "A3",
  a4: "A4",
  b4: "B4",
  b5: "B5",
  letter: "Letter",
};

const ORIENTATION_LABELS: Record<PageOrientation, string> = {
  auto: "自動",
  portrait: "縦",
  landscape: "横",
};

/** 頼まれたダイアログを表示する。App に 1 つだけ置く(DialogHost が置く) */
export function PdfPageDialogHost() {
  const request = useStore(pdfPageStore, (s) => s.request);
  if (!request) return null;
  const close = (options: PdfPageOptions | null) => {
    pdfPageStore.setState({ request: null });
    if (options) saveLastPdfPage(options);
    request.resolve(options);
  };
  return <PdfPageDialog initial={request.initial} onClose={close} />;
}

function PdfPageDialog({
  initial,
  onClose,
}: {
  initial: PdfPageOptions;
  onClose(options: PdfPageOptions | null): void;
}) {
  const [paper, setPaper] = useState(initial.paper);
  const [orientation, setOrientation] = useState(initial.orientation);
  return (
    <ConfirmDialog
      title="PDF として書き出す"
      actions={[{ value: "export", label: "書き出す…", primary: true }]}
      onAction={() => onClose({ paper, orientation })}
      onCancel={() => onClose(null)}
    >
      <div className="pdf-page-fields">
        <label className="pdf-page-field">
          <span>用紙</span>
          <select
            aria-label="用紙"
            value={paper}
            onChange={(e) => setPaper(PAPER_SIZES.find((p) => p === e.target.value) ?? "fit")}
          >
            {PAPER_SIZES.map((p) => (
              <option key={p} value={p}>
                {PAPER_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="pdf-page-field" disabled={paper === "fit"}>
          <legend>向き</legend>
          {PAGE_ORIENTATIONS.map((o) => (
            <label key={o}>
              <input
                type="radio"
                name="pdf-orientation"
                value={o}
                checked={orientation === o}
                onChange={() => setOrientation(o)}
              />
              {ORIENTATION_LABELS[o]}
            </label>
          ))}
        </fieldset>
        <p className="pdf-page-note">
          {paper === "fit"
            ? "図の大きさに合わせた 1 ページにします。"
            : "図を余白 10mm を残して用紙に収め、真ん中に置きます。自動の向きは、図が横長なら横、縦長なら縦です。"}
        </p>
      </div>
    </ConfirmDialog>
  );
}
