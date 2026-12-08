// 設定画面(SPEC 6.1)。「Constella」メニューの「設定…」(⌘,)で開く。タブで分け、変えるとすぐ反映して保存する。

import { type KeyboardEvent, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import {
  commandForKey,
  DEFAULT_KEYS,
  formatKey,
  isReservedKey,
  KEY_COMMAND_IDS,
  type KeyCommandId,
  keyFromStroke,
  LINE_DASHES,
  MEDIA,
  type Media,
  mediaLine,
  RESERVED_KEYS,
  type Theme,
} from "../../core";
import { platform } from "../../platform";
import { settingsStore, useSettings } from "../../store";
import { ColorSwatches } from "../ColorSwatches/ColorSwatches";
import { askDialog } from "../Dialog/dialogs";
import { IS_MAC, KEY_COMMANDS, KEY_GROUPS, keyLabel, useKeyBindings } from "../keyCommands";
import { TOOLBAR_ITEM_GROUPS } from "../Toolbar/toolbarItems";
import { closeSettings, settingsDialogStore } from "./settingsOpen";
import "../Dialog/ConfirmDialog.css";
import "./SettingsDialog.css";

export function SettingsHost() {
  const open = useStore(settingsDialogStore, (s) => s.open);
  return open ? <SettingsDialog /> : null;
}

const TABS = [
  { id: "appearance", label: "外観" },
  { id: "toolbar", label: "ツールバー" },
  { id: "linkColors", label: "線の色" },
  { id: "keys", label: "キー割り当て" },
] as const;
type SettingsTab = (typeof TABS)[number]["id"];

function SettingsDialog() {
  const titleId = useId();
  const tabsId = useId();
  const [tab, setTab] = useState<SettingsTab>("appearance");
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
          {tab === "appearance" && <AppearanceSettings />}
          {tab === "toolbar" && <ToolbarSettings />}
          {tab === "linkColors" && <LinkColorSettings />}
          {tab === "keys" && <KeySettings />}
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

const THEME_OPTIONS: { theme: Theme; label: string }[] = [
  { theme: "system", label: "システムに合わせる" },
  { theme: "light", label: "ライト" },
  { theme: "dark", label: "ダーク" },
];

/** 画面の色(外観)を選ぶ */
function AppearanceSettings() {
  const theme = useSettings((s) => s.settings.theme);
  const { setTheme } = settingsStore.getState();
  return (
    <>
      <p className="settings-description">
        画面の色を選びます。「システムに合わせる」では、システムの外観(ライト・ダーク)が変わると切り替わります。SVG・PNG・PDF
        の書き出しは、いつもライトの色です。
      </p>
      <fieldset className="settings-group">
        <legend>画面の色</legend>
        {THEME_OPTIONS.map((option) => (
          <label key={option.theme} className="settings-check">
            <input
              type="radio"
              name="settings-theme"
              checked={theme === option.theme}
              onChange={() => setTheme(option.theme)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <div className="settings-panel-actions">
        <button
          type="button"
          className="dialog-button"
          disabled={theme === "system"}
          onClick={() => setTheme("system")}
        >
          既定に戻す
        </button>
      </div>
    </>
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

/** 割り当てられないキーの説明(設定画面の下に出す) */
const RESERVED_TEXT = [
  ...RESERVED_KEYS.map((key) => formatKey(key, IS_MAC)),
  "Delete",
  "Esc",
  "Enter",
  "Tab",
  "Space",
  "矢印",
].join(" ");

/**
 * 操作ごとのキー。「変更」を押してからキーを押すと割り当てる(Esc でやめる)。ほかの操作のキーなら、
 * 付け替えるかを聞く。キーを押している間は、メニューのショートカットを止める(メニューに取られないように)
 */
function KeySettings() {
  const keys = useKeyBindings();
  const overrides = useSettings((s) => s.settings.keys);
  const [recording, setRecording] = useState<KeyCommandId | null>(null);
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    if (recording === null) return;
    void platform.suspendMenuKeys(true);
    return () => void platform.suspendMenuKeys(false);
  }, [recording]);

  const assign = async (id: KeyCommandId, key: string | null) => {
    const other = key === null ? undefined : commandForKey(keys, key);
    if (key !== null && other !== undefined && other !== id) {
      const choice = await askDialog({
        title: "キーがぶつかっています",
        message: `${formatKey(key, IS_MAC)} は「${KEY_COMMANDS[other].label}」に割り当て済みです。「${KEY_COMMANDS[id].label}」に付け替えますか?(「${KEY_COMMANDS[other].label}」はキーなしになります)`,
        actions: [{ value: "reassign", label: "付け替える", primary: true }],
      });
      if (choice !== "reassign") return;
    }
    settingsStore.getState().assignKey(id, key);
  };

  const onRecordKey = (id: KeyCommandId, e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    const noModifiers = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
    if (e.key === "Escape" && noModifiers) {
      setRecording(null);
      setMessage(undefined);
      return;
    }
    const key = keyFromStroke(e.nativeEvent, IS_MAC);
    // 修飾キーだけなら、続けて押すキーを待つ
    if (key === undefined) return;
    if (isReservedKey(key)) {
      setMessage(`${formatKey(key, IS_MAC)} は変えられないキーです。ほかのキーを押してください。`);
      return;
    }
    setRecording(null);
    setMessage(undefined);
    void assign(id, key);
  };

  return (
    <>
      <p className="settings-description">
        「変更」を押してから、割り当てたいキーを押します(Esc でやめる)。⌘ や ⌃ を使わないキー(C
        など)は、文字を入力している間は効きません。
      </p>
      {KEY_GROUPS.map(({ group, label }) => (
        <fieldset key={group} className="settings-group">
          <legend>{label}</legend>
          <div className="settings-keys">
            {KEY_COMMAND_IDS.filter((id) => KEY_COMMANDS[id].group === group).map((id) => {
              const key = keys[id];
              return (
                <div key={id} className="settings-key-row">
                  <span>{KEY_COMMANDS[id].label}</span>
                  {recording === id ? (
                    <button
                      type="button"
                      className="settings-key recording"
                      autoFocus
                      onKeyDown={(e) => onRecordKey(id, e)}
                      onBlur={() => {
                        setRecording(null);
                        setMessage(undefined);
                      }}
                    >
                      キーを押してください
                    </button>
                  ) : (
                    <kbd className={`settings-key${key === null ? " none" : ""}`}>
                      {keyLabel(key) ?? "なし"}
                    </kbd>
                  )}
                  <span className="settings-key-actions">
                    <button
                      type="button"
                      className="dialog-button"
                      disabled={recording === id}
                      onClick={() => {
                        setMessage(undefined);
                        setRecording(id);
                      }}
                    >
                      変更
                    </button>
                    {key !== null && (
                      <button
                        type="button"
                        className="dialog-button"
                        onClick={() => settingsStore.getState().assignKey(id, null)}
                      >
                        外す
                      </button>
                    )}
                    {overrides[id] !== undefined && (
                      <button
                        type="button"
                        className="dialog-button"
                        title={`既定のキー(${keyLabel(DEFAULT_KEYS[id]) ?? "なし"})に戻す`}
                        onClick={() => void assign(id, DEFAULT_KEYS[id])}
                      >
                        既定
                      </button>
                    )}
                  </span>
                  {recording === id && message && (
                    <span className="settings-key-message">{message}</span>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
      <p className="settings-description">変えられないキー: {RESERVED_TEXT}</p>
      <div className="settings-panel-actions">
        <button
          type="button"
          className="dialog-button"
          disabled={Object.keys(overrides).length === 0}
          onClick={() => settingsStore.getState().resetKeys()}
        >
          既定に戻す
        </button>
      </div>
    </>
  );
}
