// SVG を PDF にする(SPEC 10 章の PDF への書き出し)。図の SVG(core/render.ts)を受け取り、OS の字
// (macOS ではヒラギノ)を埋め込んだ PDF を返す。用紙に合わせる計算は画面側(core/pdfPage.ts)で行う。

use std::sync::{Arc, OnceLock};

use svg2pdf::usvg::{self, fontdb};

/// OS の字。最初に使うときに 1 回だけ読み込む
fn fonts() -> Arc<fontdb::Database> {
    static FONTS: OnceLock<Arc<fontdb::Database>> = OnceLock::new();
    FONTS
        .get_or_init(|| {
            let mut db = fontdb::Database::new();
            db.load_system_fonts();
            // 名前の分からない字(-apple-system など)の代わりにする字。無ければ、字を持つほかの字を使う
            db.set_sans_serif_family("Hiragino Sans");
            db.set_monospace_family("Menlo");
            Arc::new(db)
        })
        .clone()
}

/// SVG の文字列を PDF にする(1 ページ。ページの大きさは SVG の大きさ。1px を 1pt とする)
pub fn svg_to_pdf_bytes(svg: &str) -> Result<Vec<u8>, String> {
    let options = usvg::Options {
        fontdb: fonts(),
        ..usvg::Options::default()
    };
    let tree = usvg::Tree::from_str(svg, &options).map_err(|e| e.to_string())?;
    svg2pdf::to_pdf(
        &tree,
        svg2pdf::ConversionOptions::default(),
        svg2pdf::PageOptions::default(),
    )
    .map_err(|e| e.to_string())
}

/// 画面から呼ぶ。PDF のバイト列をそのまま返す
#[tauri::command]
pub fn svg_to_pdf(svg: String) -> Result<tauri::ipc::Response, String> {
    svg_to_pdf_bytes(&svg).map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::svg_to_pdf_bytes;

    #[test]
    fn 日本語の字を埋め込んだ_pdf_にする() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">
<rect width="200" height="100" fill="#ffffff"/>
<text x="10" y="50" font-family="-apple-system, BlinkMacSystemFont, &quot;Hiragino Sans&quot;, sans-serif" font-size="20">本社 2F サーバー室</text>
</svg>"##;
        let pdf = svg_to_pdf_bytes(svg).expect("PDF にできる");
        assert!(pdf.starts_with(b"%PDF"));
        // 字を埋め込んでいる(選べる文字にする)
        assert!(pdf.windows(9).any(|w| w == b"/FontFile"));
    }

    #[test]
    fn 読めない_svg_はエラー() {
        assert!(svg_to_pdf_bytes("<svg").is_err());
    }
}
