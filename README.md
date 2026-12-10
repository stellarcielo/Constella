<img src="src-tauri/icons/icon.svg" width="128" alt="Constella のアイコン">

# Constella

ネットワークトポロジ図を作るための macOS アプリです。機器を置いてポートを選んでつなぐ GUI と、人や AI が書ける YAML が、双方向に同期します。

- **インターフェース中心**: 機器は機種(モデル)を持ち、機種に応じたポートが用意されます。リンクは必ず「機器:ポート」同士を結び、ポートの使用状況や二重使用もすぐ分かります。SFP などのポートには挿しているトランシーバ(光モジュール)も書けて、ポートやリンクの両端に合うかを確かめます。
- **GUI と YAML の双方向同期**: どちらで編集しても、もう一方にすぐ反映されます。YAML のコメントは残ります。
- **自動レイアウト**: 接続関係だけを書いた YAML も、開くと役割ごとの段に並びます。
- **ネットワーク情報の表示**: 拠点・ラック・VLAN・サブネットの枠(GUI でも作れます)、IF の IP と VLAN、L1 / L2 / L3 の表示切り替え。
- **仮想化基盤(Proxmox VE など)**: ホストとゲスト(VM・コンテナ)、ブリッジ・bond・VLAN インターフェース、クラスタ、SDN を描けます。VLAN がスイッチまで通るかも確かめます。Proxmox VE の構成から図を作ることもできます。
- **線の多い図を見やすく**: リンクの束ね(LAG・Port-channel・bond)、線のまとめ表示(同じ 2 台の間の線を 1 本に、1 台から広がる線を幹と枝に)、遠い機器への線の飛び先表示、リンクごとの色・太さ・線の種類。
- **Git の差分表示**: 最後のコミットから増えた・消えた・変わった機器とリンクを、図の印と一覧で見られます。
- **そのほか**: SVG / PNG / PDF の書き出し、設定画面(外観・ツールバーの項目・線の色・キー割り当て)、図に置くテキスト、リンクID、ループバック・SVI、取り消し・やり直し、コピー&ペースト、右クリックのメニュー、直角に折れる線(機器を動かすと自動で引き直します)、実機の機種(ユーザーモデル)の追加と管理、機種ごとのアイコンの置き換え(自分の画像も使えます)、機種とアイコンのまとめての書き出し・読み込み。

## インストール

対応: macOS 13.3 以降(Apple Silicon・Intel)

1. [Releases](https://github.com/stellarcielo/Constella/releases) から `Constella_<バージョン>_universal.dmg` をダウンロードします。
2. DMG を開き、Constella を「アプリケーション」フォルダにドラッグします。
3. 初めて開くと、「Apple は “Constella” を検証できませんでした」のような表示が出ます。Apple の Developer ID での署名・公証をしていないためです。次の手順で開けます。
   1. 表示を「完了」(または「OK」)で閉じます。
   2. システム設定 > プライバシーとセキュリティ を開き、下の方にある「“Constella” は…」の横の「このまま開く」を押します。
   3. もう一度確認が出たら、「このまま開く」を押します。

2 回目からは、普通に開けます。

## 使い方

- 左のパレットから機器をキャンバスにドラッグして置き、「接続」モード(C キー)で 2 台をクリックしてポートを選ぶと、つながります。AP の無線のポート(wlan0 など)には、何本でもつなげます。
- 機器・線・枠のラベル・何も無い所を右クリックすると、その場でできること(接続を始める・コピー・グループにする・まっすぐに戻す・ここにペースト など)が出ます。
- リンクの両端の IF 名ラベルは、ドラッグで好きな位置に動かせます。ダブルクリックすると自動の位置に戻り、ツールバーの「ラベルを戻す」ですべて戻せます。
- リンクを選ぶと線につまみが出て、線を曲げられます。区間の真ん中の丸をドラッグすると曲げる点が増え、四角い点はドラッグで動かし、ダブルクリックで消せます。同じ 2 台の間の線(LAG など)は、まとめて曲がります。
- ツールバーの「直角の線」を入れると、線を直角に折って引きます。機器を動かすと自動で引き直し、つまみをドラッグすると、その形のまま手で直せます。右クリックかインスペクタの「直角の線に戻す」で、自動の線に戻ります。
- 機器を動かすと、ほかの機器と縦・横がそろう位置や、同じ行・列の機器と等間隔になる位置で吸い付き、ガイドの線が出ます(⌥ を押している間は吸い付きません)。ツールバーの「グリッド」を入れると、背景の点にも合わせます。
- 2 本以上のリンクを選んで右クリックの「リンクを束ねる」を押すと、両端の機器に bond を作って束ねます(LAG・Port-channel)。
- 線が多いときは、ツールバーの「線をまとめる」で、同じ 2 台の間の線を太い 1 本に、1 台から 3 台以上へ広がる線を 1 本の幹と枝にまとめて描けます(YAML は変えません)。
- 遠い機器への線は、右クリックの「飛び先表示にする」で、真ん中を描かずに両端へ相手の名前の札を出せます。札をクリックすると向こうの端へ移動し、ドラッグで線の向きと長さを変えられます。
- リンクのインスペクタで、線の色・太さ・種類(実線・破線・点線)と、リンクID(`C001` など)を付けられます。リンクを複数選ぶと、見た目をまとめて変えられます。ツールバーの「リンクID」で、ID を線の真ん中に出せます。
- パレットの「テキスト」をキャンバスにドラッグすると(何も無い所の右クリックからも)、説明の文字を置けます。ダブルクリックで書き換えられます。
- ファイル > SVG / PNG / PDF として書き出す… で、図を書き出せます。PDF は、図の大きさのほか A3・A4 などの用紙に収めて書き出せます。
- 機器を選んで ⌘G(編集 > グループにする)を押すと、グループ(拠点・ラック・VLAN などの枠)を作れます。枠のラベルをクリックするとグループを選べ、インスペクタで種類・ラベル・メンバーを変えられます。⇧⌘G で解除します(機器は残ります)。
- 右下の YAML エディタで、直接書くこともできます。書き方は [docs/SPEC.md](docs/SPEC.md) の 4 章と、[examples/](examples/) のサンプルを見てください。
- YAML の先頭に次の行を書くと、VS Code の YAML 拡張機能などで補完と検証が効きます(アプリで新規作成したファイルには、最初から入っています)。

  ```yaml
  # yaml-language-server: $schema=https://raw.githubusercontent.com/stellarcielo/Constella/main/schema/constella.schema.json
  ```

- 実機の機種は、パレットの「＋」から追加できます。保存先は `~/Library/Application Support/Constella/models/` です。
- パレットの「管理」(ファイル > モデルの管理…)で、機種の一覧・複製・編集・削除と、アイコンの設定ができます。アイコンは、組み込みのアイコンから選ぶか、自分の画像(SVG・PNG)を取り込んで使えます。取り込んだ画像は `~/Library/Application Support/Constella/icons/` に入り、SVG・PNG の書き出しにも埋め込まれます。
- モデルの管理画面の「書き出す…」で、自分の機種と、それが使うアイコンの画像を 1 つのファイル(`constella-models.yaml`)にまとめられます。別の Mac では「読み込む…」で取り込めます。
- 「Constella」メニューの「設定…」(⌘,)で、外観(システムに合わせる・ライト・ダーク)・ツールバーに出す表示の項目・media ごとの線の色・キー割り当てを変えられます。設定は `~/Library/Application Support/Constella/settings.json` に入ります。

### 前のコミットとの差分(Git)

Git で管理している図なら、最後のコミットからの変更を図に出せます。

- ステータスバーの「差分」(または 表示 > 前のコミットとの差分)を押すと、開いている図をそのファイルの最後のコミットと比べ、件数(＋2 −1 ～3)を出します。保存していない変更も比べます。
- 増えた機器・線には青緑の実線の枠と「＋」、変わったものには赤紫の破線の枠と「～」が付きます。マウスを載せると、何が変わったか(「model: c1111 → c8200」など)が出ます。消えた機器・線は、前の位置に薄い灰色の破線で描きます。
- 件数を押すと、変更の一覧が開きます。行をクリックすると、その機器・線(消えたものは前の位置)へ移ります。
- ターミナルでコミットしてからウィンドウに戻ると、比べる相手を読み直します。
- Git が見つからないと出たときは、ターミナルで `xcode-select --install` を実行すると入ります。
- 差分を出しても YAML は変わらず、SVG・PNG・PDF の書き出しにも印は入りません。

### Proxmox VE から取り込む

Proxmox VE のクラスタ(ノード 1 台だけでも)の構成から、図を作れます。

1. [scripts/proxmox-export.sh](scripts/proxmox-export.sh) を、どれか 1 台のノードにコピーし、root で実行します。設定を読むだけで、変えることはありません。

   ```bash
   sh proxmox-export.sh > constella-proxmox.json
   ```

2. できた `constella-proxmox.json` を Mac にコピーし、ツールバーの「取り込む」(ファイル > Proxmox VE から取り込む…)で選びます。
3. ノード・bond・ブリッジ・VLAN インターフェース・VM・コンテナと、そのつながりが、新しい図になります。クラスタ(corosync・移行・Ceph のネットワーク)と、SDN のゾーン・VNet も取り込みます。スイッチと物理的な配線は取り込めないので、図に足してつなぎます。

### コマンドライン(CLI)

図の YAML を確かめたり、SVG にしたり、2 つの版を比べたりできます。CI や AI のツールからも使えます。Node.js 20 以降が要ります。

[Releases](https://github.com/stellarcielo/Constella/releases) から `constella.mjs` をダウンロードします(このファイル 1 つで動きます)。最新版は https://github.com/stellarcielo/Constella/releases/latest/download/constella.mjs から直接ダウンロードできます。

```bash
node constella.mjs validate network.constella.yaml
node constella.mjs render network.constella.yaml -o network.svg --layer l2
node constella.mjs diff network.constella.yaml --git            # 最後のコミットと比べる
node constella.mjs diff old.constella.yaml new.constella.yaml -o diff.svg
```

- `validate` は、問題を `ファイル:行:桁: error: メッセージ` の形で出し、エラーがあると終了コード 1 で終わります。`--json` を付けると JSON で出します。
- `render` は、アプリの書き出しと同じ SVG を作ります(`-o` を省くと標準出力に出します)。座標の無い機器は、自動で並べます。`--merge-links` で線をまとめて、`--link-ids` でリンクID を付けて描きます。
- `diff` は、2 つの版を比べ、アプリの変更の一覧と同じ行(＋ 増えた・− 消えた・～ 変わった・↗ 動かした)と件数を出します。`--git [<コミット>]` で、ファイルと Git のコミット(省けば最後のコミット)の版を比べます。`--json` で JSON に、`-o` で差分の印と凡例を入れた SVG にします。終了コードは `diff` コマンドと同じく、変更が無ければ 0、あれば 1 です(`--ignore-layout` で位置の変更を数えません)。
- アプリと同じユーザーモデルとアイコンを使います。オプションの一覧は `--help` で出ます。
- ソースから作るときは、`npm install` のあと `npm run build:cli` で `dist-cli/constella.mjs` ができます。

### AI から使う(MCP サーバー)

`constella mcp` で MCP サーバーとして動きます。Claude などの AI アシスタントに登録すると、AI が図を確かめたり、SVG にしたり、書き換えた図を前の版と比べたり、使えるモデルやポートを調べたりできます。図の YAML は書き換えません。

Claude Code に登録するには(パスは、ダウンロードした `constella.mjs` を置いた場所に合わせてください):

```bash
claude mcp add constella -- node /path/to/constella.mjs mcp
```

Claude Desktop では、設定ファイル `claude_desktop_config.json` に次のように書きます:

```json
{
  "mcpServers": {
    "constella": { "command": "node", "args": ["/path/to/constella.mjs", "mcp"] }
  }
}
```

ツール: `validate`(確かめる)、`render`(SVG にする)、`diff`(前の版や Git のコミットと比べる)、`list_models`・`get_model`(モデルとポートを調べる)、`get_schema`・`get_example`(書き方と例)。

## 開発

必要なもの: Node.js、Rust、Xcode の Command Line Tools

```bash
npm install
npm run tauri dev
```

- `npm run tauri dev` の間、画面の部品(`.tsx`)と CSS の変更はその場で反映し、ほかのファイルを変えるとアプリを読み直します。読み直すと、開いていた図は閉じます(保存していない変更は消えます)。
- 確認: `npm run typecheck && npm run lint && npm test && npm run format:check`
- 配布用のビルド(ユニバーサル版): `npm run build:mac`(Intel 用のターゲットが必要: `rustup target add x86_64-apple-darwin`)
- リリース: `v0.1.0` のようなタグを push すると、GitHub Actions がビルドして、下書きの Release に DMG を載せます。

仕様は [docs/SPEC.md](docs/SPEC.md)、開発の進め方は [CLAUDE.md](CLAUDE.md) にあります。

## ライセンス

[MIT License](LICENSE) で公開しています。
