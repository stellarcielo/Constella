// 設定画面(SPEC 6.1)。「Constella」メニューの「設定…」(⌘,)で開く。タブで分け、変えるとすぐ反映して保存する。

import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { LINE_DASHES, MEDIA, type Media, mediaLine } from "../../core";
import { settingsStore, useSettings } from "../../store";
import { ColorSwatches } from "../ColorSwatches/ColorSwatches";
import { TOOLBAR_ITEM_GROUPS } from "../Toolbar/toolbarItems";
import { closeSettings, settingsDialogStore } from "./settingsOpen";
import "../Dialog/ConfirmDialog.css";
import "./SettingsDialog.css";

export function SettingsHost() {
  const open = useStore(settingsDialogStore, (s) => s.open);
  return open ? <SettingsDialog /> : null;
}

const TABS = [
  { id: "toolbar", label: "ツールバー" },
  { id: "linkColors", label: "線の色" },
] as const;
type SettingsTab = (typeof TABS)[number]["id"];

function SettingsDialog() {
  const titleId = useId();
  const tabsId = useId();
  const [tab, setTab] = useState<SettingsTab>("toolbar");
  const broken = useSettings((s) => s.broken);
  const writeError = useSettings((s) => s.writeError);
  return createPortal(
    <div className="dialog-backdrop">
      <div
        className="dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            closeSettings();
          }
        }}
      >
        <h2 id={titleId} className="dialog-title">
          設定
        </h2>
        <div className="settings-tabs" role="tablist" aria-label="設定の種類">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              id={`${tabsId}-${id}`}
              type="button"
              role="tab"
              className="settings-tab"
              aria-selected={tab === id}
              aria-controls={`${tabsId}-${id}-panel`}
              autoFocus={tab === id}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {broken && (
          <p className="settings-notice">
            設定のファイル(settings.json)を読めなかったため、既定の設定で動いています。設定を変えると、ファイルを書き直します。
          </p>
        )}
        {writeError && <p className="settings-notice error">{writeError}</p>}
        <div
          id={`${tabsId}-${tab}-panel`}
          className="settings-panel"
          role="tabpanel"
          aria-labelledby={`${tabsId}-${tab}`}
        >
          {tab === "toolbar" && <ToolbarSettings />}
          {tab === "linkColors" && <LinkColorSettings />}
        </div>
        <div className="dialog-actions">
          <button type="button" className="dialog-button primary" onClick={closeSettings}>
            閉じる
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** ツールバーの表示の切り替えを、1 つずつ出す・隠す */
function ToolbarSettings() {
  const hidden = useSettings((s) => s.settings.toolbar.hidden);
  const { setToolbarItemHidden, resetToolbar } = settingsStore.getState();
  return (
    <>
      <p className="settings-description">
        ツールバーに出す表示の切り替えを選びます。隠した項目も、「表示」メニューから使えます。
      </p>
      {TOOLBAR_ITEM_GROUPS.map(({ label, items }) => (
        <fieldset key={label} className="settings-group">
          <legend>{label}</legend>
          {items.map(({ item, label: itemLabel }) => (
            <label key={item} className="settings-check">
              <input
                type="checkbox"
                checked={!hidden.includes(item)}
                onChange={(e) => setToolbarItemHidden(item, !e.target.checked)}
              />
              {itemLabel}
            </label>
          ))}
        </fieldset>
      ))}
      <div className="settings-panel-actions">
        <button
          type="button"
          className="dialog-button"
          disabled={hidden.length === 0}
          onClick={resetToolbar}
        >
          既定に戻す
        </button>
      </div>
    </>
  );
}

const MEDIA_LABELS: Record<Media, string> = {
  copper: "銅線",
  fiber: "光",
  dac: "DAC",
  wireless: "無線",
  virtual: "仮想",
};

/** media ごとの線の既定の色。見本の線は、今の色と線の種類で描く */
function LinkColorSettings() {
  const colors = useSettings((s) => s.settings.linkColors);
  const { setLinkColor, resetLinkColors } = settingsStore.getState();
  return (
    <>
      <p className="settings-description">
        線の色を、media(線の種類)ごとに選びます。キャンバスと、SVG・PNG・PDF の書き出し、CLI
        に使います。リンクに色を書いた線は、その色のままです。
      </p>
      <div className="settings-media-colors">
        {MEDIA.map((media) => {
          const line = mediaLine(media);
          return (
            <div key={media} className="settings-media-color">
              <span className="settings-media-name">
                {MEDIA_LABELS[media]}
                <span className="settings-media-key">{media}</span>
              </span>
              <svg className="settings-media-sample" viewBox="0 0 48 10" aria-hidden="true">
                <line
                  x1="3"
                  y1="5"
                  x2="45"
                  y2="5"
                  stroke={`var(--media-${media})`}
                  strokeWidth="2"
                  strokeDasharray={LINE_DASHES[line]}
                  strokeLinecap={line === "dotted" ? "round" : undefined}
                />
              </svg>
              <ColorSwatches
                label={`${MEDIA_LABELS[media]}の線の色`}
                value={colors[media]}
                autoLabel="既定"
                autoTitle="既定の色(テーマに合わせた色)"
                onChange={(color) => setLinkColor(media, color)}
              />
            </div>
          );
        })}
      </div>
      <div className="settings-panel-actions">
        <button
          type="button"
          className="dialog-button"
          disabled={Object.keys(colors).length === 0}
          onClick={resetLinkColors}
        >
          既定に戻す
        </button>
      </div>
    </>
  );
}
