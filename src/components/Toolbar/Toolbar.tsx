// 上端のツールバー。ボタンは各機能のタスクで追加する(SPEC 6章)。

import { fileCommands } from "../../commands";
import { hasMovedJumpTags } from "../../core";
import {
  currentLayer,
  LAYER_LABELS,
  type Mode,
  topologyStore,
  uiStore,
  useTopology,
  useUi,
  VIEW_LAYERS,
} from "../../store";
import "./Toolbar.css";

const FILE_BUTTONS = [
  { label: "新規", title: "新規(⌘N)", run: () => void fileCommands.newFile() },
  { label: "開く", title: "開く(⌘O)", run: () => void fileCommands.open() },
  {
    label: "取り込む",
    title: "Proxmox VE から取り込む(scripts/proxmox-export.sh で書き出した JSON を選ぶ)",
    run: () => void fileCommands.importProxmox(),
  },
  { label: "保存", title: "保存(⌘S)", run: () => void fileCommands.save() },
];

const MODES: { mode: Mode; label: string; title: string }[] = [
  { mode: "select", label: "選択", title: "選択モード" },
  { mode: "connect", label: "接続", title: "接続モード(C)" },
];

export function Toolbar() {
  const current = useUi((s) => s.mode);
  const view = useUi((s) => s.view);
  // 手で動かした IF 名ラベルか、飛び先表示の札があれば戻せる
  const labelsMoved = useTopology(
    (s) => s.topology.labelLayout.size > 0 || hasMovedJumpTags(s.topology),
  );
  const orthogonal = useTopology((s) => s.topology.routing === "orthogonal");
  return (
    <header className="toolbar">
      <span className="toolbar-title">Constella</span>
      <div className="toolbar-group" role="group" aria-label="ファイル">
        {FILE_BUTTONS.map(({ label, title, run }) => (
          <button key={label} type="button" className="toolbar-button" title={title} onClick={run}>
            {label}
          </button>
        ))}
      </div>
      <div className="toolbar-group" role="group" aria-label="モード">
        {MODES.map(({ mode, label, title }) => (
          <button
            key={mode}
            type="button"
            className="toolbar-button"
            aria-pressed={current === mode}
            title={title}
            onClick={() => uiStore.getState().setMode(mode)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="toolbar-group" role="group" aria-label="レイアウト">
        <button
          type="button"
          className="toolbar-button"
          title="すべてのデバイスを並べ直す(⌘Z で戻せます)"
          onClick={() =>
            void topologyStore
              .getState()
              .autoArrange()
              .then(() => uiStore.getState().requestView({}))
          }
        >
          自動整列
        </button>
        <button
          type="button"
          className="toolbar-button"
          title="手で動かした IF 名ラベルと飛び先表示の札を、すべて自動の位置に戻す(⌘Z で戻せます)"
          disabled={!labelsMoved}
          onClick={() => topologyStore.getState().resetLabels()}
        >
          ラベルを戻す
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.snapToGrid}
          title="機器を動かす・置くときに、アイコンの中心を背景の点(20px ごと)に合わせる。ほかの機器にそろう位置が近くにあれば、そちらを優先する(⌥ を押している間は合わせない)"
          onClick={() => uiStore.getState().setView({ snapToGrid: !view.snapToGrid })}
        >
          グリッド
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={orthogonal}
          title="線を直角に折って引く。機器を動かすと引き直す(図ごとに YAML の layout._routing に書きます。⌘Z で戻せます)"
          onClick={() =>
            topologyStore.getState().setRouting(orthogonal ? "straight" : "orthogonal")
          }
        >
          直角の線
        </button>
      </div>
      <span className="toolbar-spacer" />
      <div className="toolbar-group" role="group" aria-label="YAML">
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.showYaml}
          title="YAML エディタを表示する"
          onClick={() => uiStore.getState().setView({ showYaml: !view.showYaml })}
        >
          YAML
        </button>
      </div>
      <div className="toolbar-group" role="group" aria-label="表示レイヤー">
        {VIEW_LAYERS.map((layer, i) => (
          <button
            key={layer}
            type="button"
            className="toolbar-button"
            aria-pressed={currentLayer(view) === layer}
            title={`${LAYER_LABELS[layer].title}(⌘${i})`}
            onClick={() => uiStore.getState().setLayer(layer)}
          >
            {LAYER_LABELS[layer].short}
          </button>
        ))}
      </div>
      <div className="toolbar-group" role="group" aria-label="表示">
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.showGroups}
          title="グループ(拠点・ラック・VLAN など)の枠を表示する"
          onClick={() => uiStore.getState().setView({ showGroups: !view.showGroups })}
        >
          グループ
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.showGuests}
          title="ゲスト(VM・コンテナ)と、ホストの枠を表示する"
          onClick={() => uiStore.getState().setView({ showGuests: !view.showGuests })}
        >
          ゲスト
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.mergeLinks}
          title="線をまとめて表示する(YAML は変えません)。同じ 2 台の間の 2 本以上の線は太い 1 本に、1 台の同じ辺から 3 台以上へ出る線は 1 本の幹から枝分かれさせる。クリックでまとめた線をすべて選ぶ"
          onClick={() => uiStore.getState().setView({ mergeLinks: !view.mergeLinks })}
        >
          線をまとめる
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.showLinkIds}
          title="リンクID(YAML のリンクの id)を、線の真ん中に表示する(リンクのラベルがあれば、その上)"
          onClick={() => uiStore.getState().setView({ showLinkIds: !view.showLinkIds })}
        >
          リンクID
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.showIfLabels}
          title="リンク両端の IF 名を表示する"
          onClick={() => uiStore.getState().setView({ showIfLabels: !view.showIfLabels })}
        >
          IF 名
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.longIfNames}
          disabled={!view.showIfLabels}
          title="IF 名を長い形(GigabitEthernet0/1)で表示する"
          onClick={() => uiStore.getState().setView({ longIfNames: !view.longIfNames })}
        >
          長い名前
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.showTransceiver}
          title="IF 名ラベルの下に、挿しているトランシーバ(光モジュール)を表示する"
          onClick={() => uiStore.getState().setView({ showTransceiver: !view.showTransceiver })}
        >
          トランシーバ
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.showIp}
          title="IF 名ラベルの下に IP アドレスを表示する"
          onClick={() => uiStore.getState().setView({ showIp: !view.showIp })}
        >
          IP
        </button>
        <button
          type="button"
          className="toolbar-button"
          aria-pressed={view.showVlan}
          title="IF 名ラベルの下に VLAN(access は VLAN 番号、trunk は通す VLAN)を表示する"
          onClick={() => uiStore.getState().setView({ showVlan: !view.showVlan })}
        >
          VLAN
        </button>
      </div>
    </header>
  );
}
