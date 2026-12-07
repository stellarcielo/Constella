// PDF への書き出しのページ(SPEC 10 章)。図の大きさに合わせた 1 ページか、用紙(A3・A4 など)に収めた 1 ページにする。
// 用紙に収めるときは、図を余白を残して用紙いっぱいに拡大・縮小し、真ん中に置く(向きは選べ、自動なら図の形で決める)。
// PDF にするのは OS の側(platform)で、ここでは PDF にする SVG を作る(1px を 1pt とする)。

/** 用紙。fit は図の大きさに合わせる */
export const PAPER_SIZES = ["fit", "a3", "a4", "b4", "b5", "letter"] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

/** 用紙の向き。auto は図が横長なら横、そうでなければ縦 */
export const PAGE_ORIENTATIONS = ["auto", "portrait", "landscape"] as const;
export type PageOrientation = (typeof PAGE_ORIENTATIONS)[number];

export interface PdfPageOptions {
  paper: PaperSize;
  orientation: PageOrientation;
}

export const DEFAULT_PDF_PAGE: PdfPageOptions = { paper: "fit", orientation: "auto" };

/** 用紙の大きさ(縦長に置いたときの幅と高さ。mm。B 判は JIS) */
export const PAPER_MM: Record<Exclude<PaperSize, "fit">, { width: number; height: number }> = {
  a3: { width: 297, height: 420 },
  a4: { width: 210, height: 297 },
  b4: { width: 257, height: 364 },
  b5: { width: 182, height: 257 },
  letter: { width: 215.9, height: 279.4 },
};

/** 用紙に収めるときの余白(mm) */
export const PAGE_MARGIN_MM = 10;

const PT_PER_MM = 72 / 25.4;

/** ページの大きさ(pt)。図の大きさに合わせるなら undefined */
export function pageSize(
  options: PdfPageOptions,
  diagram: { width: number; height: number },
): { width: number; height: number } | undefined {
  if (options.paper === "fit") return undefined;
  const { width, height } = PAPER_MM[options.paper];
  const landscape =
    options.orientation === "landscape" ||
    (options.orientation === "auto" && diagram.width > diagram.height);
  const [w, h] = landscape ? [height, width] : [width, height];
  return { width: w * PT_PER_MM, height: h * PT_PER_MM };
}

const round = (v: number) => Math.round(v * 100) / 100;

/**
 * PDF にする SVG と、その大きさ(pt)。図の大きさに合わせるなら、図の SVG をそのまま使う。
 * 用紙に収めるなら、用紙の大きさの SVG の中に、図の SVG を余白を残して拡大・縮小して真ん中に置く
 */
export function pdfPageSvg(
  svg: string,
  diagram: { width: number; height: number },
  options: PdfPageOptions,
): { svg: string; width: number; height: number } {
  const page = pageSize(options, diagram);
  if (!page) return { svg, ...diagram };
  const margin = PAGE_MARGIN_MM * PT_PER_MM;
  const scale = Math.min(
    (page.width - 2 * margin) / diagram.width,
    (page.height - 2 * margin) / diagram.height,
  );
  const width = diagram.width * scale;
  const height = diagram.height * scale;
  const x = (page.width - width) / 2;
  const y = (page.height - height) / 2;
  // 図の SVG の一番外の要素を、位置と大きさを付けた入れ子の svg にする(viewBox はそのまま)
  const inner = svg.replace(
    /^<svg\b([^>]*?)\swidth="[^"]*"\sheight="[^"]*"/,
    `<svg$1 x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}"`,
  );
  const w = round(page.width);
  const h = round(page.height);
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `<rect width="${w}" height="${h}" fill="#ffffff"/>` +
      inner.trimEnd() +
      `</svg>\n`,
    width: w,
    height: h,
  };
}
