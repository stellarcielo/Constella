// 上端のツールバー。ボタンは各機能のタスクで追加する(SPEC 6章)。表示の切り替えは、設定画面で隠せる(SPEC 6.1)。

import { fileCommands } from "../../commands";
import { hasMovedJumpTags, type ToolbarItem } from "../../core";
import {
  currentLayer,
  LAYER_LABELS,
  type Mode,
  topologyStore,
  uiStore,
  useTopology,
  useSettings,
  useUi,
  VIEW_LAYERS,
} from "../../store";
import { toggledView } from "../viewMenu";
import { VIEW_TOGGLES } from "./toolbarItems";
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
  const hiddenList = useSettings((s) => s.settings.toolbar.hidden);
  const hidden = new Set<ToolbarItem>(hiddenList);
  const toggles = VIEW_TOGGLES.filter(({ option }) => !hidden.has(option));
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
      {!hidden.has("showYaml") && (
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
      )}
      {!hidden.has("layers") && (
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
      )}
      {/* 設定画面で隠した項目は出さない。すべて隠したら枠も出さない(SPEC 6.1) */}
      {toggles.length > 0 && (
        <div className="toolbar-group" role="group" aria-label="表示">
          {toggles.map(({ option, label, title }) => (
            <button
              key={option}
              type="button"
              className="toolbar-button"
              aria-pressed={view[option]}
              // 長い名前は、IF 名を出している間だけ選べる
              disabled={option === "longIfNames" && !view.showIfLabels}
              title={title}
              onClick={() => uiStore.getState().setView(toggledView(view, option))}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
