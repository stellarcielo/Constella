import { describe, expect, it } from "vitest";
import { pageSize, pdfPageSvg } from "./pdfPage";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300" viewBox="-20 -20 600 300"><rect/></svg>\n`;

describe("PDF のページ(SPEC 10 章)", () => {
  it("図の大きさに合わせるなら、図の SVG をそのまま使う", () => {
    expect(
      pdfPageSvg(svg, { width: 600, height: 300 }, { paper: "fit", orientation: "auto" }),
    ).toEqual({ svg, width: 600, height: 300 });
    expect(
      pageSize({ paper: "fit", orientation: "auto" }, { width: 1, height: 1 }),
    ).toBeUndefined();
  });

  it("用紙の大きさは pt。自動の向きは、図が横長なら横、そうでなければ縦", () => {
    const a4 = (orientation: "auto" | "portrait" | "landscape", width: number, height: number) => {
      const size = pageSize({ paper: "a4", orientation }, { width, height });
      return size && [Math.round(size.width), Math.round(size.height)];
    };
    expect(a4("auto", 600, 300)).toEqual([842, 595]);
    expect(a4("auto", 300, 600)).toEqual([595, 842]);
    expect(a4("auto", 300, 300)).toEqual([595, 842]);
    expect(a4("portrait", 600, 300)).toEqual([595, 842]);
    expect(a4("landscape", 300, 600)).toEqual([842, 595]);
    const b4 = pageSize({ paper: "b4", orientation: "portrait" }, { width: 1, height: 1 });
    expect(b4 && Math.round(b4.width)).toBe(729);
  });

  it("用紙に収めるときは、余白 10mm を残して拡大・縮小し、真ん中に置く(図の viewBox はそのまま)", () => {
    const page = pdfPageSvg(svg, { width: 600, height: 300 }, { paper: "a4", orientation: "auto" });
    expect([page.width, page.height]).toEqual([841.89, 595.28]);
    // 横に収める: (841.89 - 2 × 28.35) / 600 = 1.3087… 倍。高さは 392.6、上下の余白は (595.28 - 392.6) / 2
    expect(page.svg).toContain(
      '<svg xmlns="http://www.w3.org/2000/svg" x="28.35" y="101.34" width="785.2" height="392.6" viewBox="-20 -20 600 300"><rect/></svg>',
    );
    expect(
      page.svg.startsWith(
        '<svg xmlns="http://www.w3.org/2000/svg" width="841.89" height="595.28" viewBox="0 0 841.89 595.28"><rect width="841.89" height="595.28" fill="#ffffff"/>',
      ),
    ).toBe(true);
    // 小さい図は、用紙いっぱいまで拡大する
    const small = pdfPageSvg(
      svg.replace('width="600" height="300"', 'width="60" height="30"'),
      { width: 60, height: 30 },
      { paper: "a4", orientation: "auto" },
    );
    expect(small.svg).toContain('width="785.2" height="392.6"');
  });
});
