# Constella — Claude Code 作業ルール

## プロジェクト概要
ネットワークトポロジ図の作成に特化したデスクトップアプリ。
Tauri 2 + React + TypeScript。詳細な仕様は `docs/SPEC.md` を必ず読むこと。

## コミュニケーション
- ユーザーへの説明・質問・報告は**日本語**で行う。英語の専門用語には簡単な日本語の補足を付ける。
- **実装に入る前に、必ず作業計画(変更するファイル・やること)を提示して確認をとる。** 確認が取れるまでコードを書かない。
- 仕様にない判断が必要になったら、勝手に決めずに選択肢を示して質問する。

## 進め方
- `docs/SPEC.md` の「12. フェーズ計画」の順に進める。フェーズ単位、さらに小さなタスク単位で計画 → 確認 → 実装 → テスト → 報告を繰り返す。
- タスクが終わったら SPEC.md のチェックボックスを更新する。
- 機能を変えたら README.md の該当箇所も確かめて直す。SPEC.md を直したら先頭の「最終更新」を、版を上げたら SPEC.md の「バージョン」も直す。
- 仕様を変更する必要がある場合は、先に SPEC.md の修正案を提示して確認をとる。

## 設計上の約束
- `src/core/` は React・Tauri に依存しない純粋な TypeScript にする(将来の CLI / MCP サーバーで再利用するため)。
- OS 固有の処理は `src/platform/` に閉じ込める(将来 Windows / Linux 対応するため)。
- Rust 側は最小限。ファイル操作は Tauri 公式プラグインを使う。
- TypeScript は strict。`any` は使わない。

## コマンド
- 開発起動: `npm run tauri dev`
- アプリのビルド: `npm run tauri build`
- テスト: `npm test`(監視モード: `npm run test:watch`)
- Lint: `npm run lint`
- 型チェック: `npm run typecheck`
- 整形: `npm run format`(確認のみ: `npm run format:check`)
- Rust: `src-tauri/` で `cargo fmt` / `cargo clippy`
- 作業の区切りでは `npm run typecheck && npm run lint && npm test && npm run format:check` を通すこと。
