mod pdf;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_fs::init())
        // ファイル選択画面で選んだファイルへの読み書きの許可を、再起動しても保つ(最近使った項目を開くため)。
        // fs プラグインの後に登録する
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_dialog::init())
        // Git の差分表示(SPEC 7.8)。許すコマンドは capabilities/git.json の決まった形だけ
        .plugin(tauri_plugin_shell::init())
        // PDF への書き出し(SPEC 10 章)。SVG を PDF にする
        .invoke_handler(tauri::generate_handler![pdf::svg_to_pdf])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
