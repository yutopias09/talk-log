import { useState } from "react";
import { Icon } from "./Icon";
import { Segmented, useEscape } from "./ui";
import { ACCENTS, getAccent, isSoundOn, setAccent, setSoundOn, type AccentKey } from "../lib/prefs";
import { playTick } from "../lib/feedback";
import type { ThemePref } from "../lib/useStats";

const THEME_OPTIONS: { key: ThemePref; label: string }[] = [
  { key: "light", label: "ライト" },
  { key: "dark", label: "ダーク" },
  { key: "auto", label: "端末に合わせる" },
];

/** 表示の設定：テーマ色・明るさ・効果音と振動 */
export function SettingsSheet({
  themePref,
  onThemePref,
  onClose,
}: {
  themePref: ThemePref;
  onThemePref: (p: ThemePref) => void;
  onClose: () => void;
}) {
  const [accent, setAccentState] = useState<AccentKey>(getAccent);
  const [sound, setSound] = useState(isSoundOn);
  useEscape(onClose);

  return (
    <div className="sheet-backdrop sheet-anywhere" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="表示の設定" onClick={(e) => e.stopPropagation()}>
        <div className="spread" style={{ marginBottom: 14 }}>
          <strong style={{ fontFamily: "var(--font-display)", fontSize: 16 }}>表示の設定</strong>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="閉じる">
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="settings-section">
          <span className="settings-label">テーマ色</span>
          <div className="accent-list">
            {ACCENTS.map((a) => (
              <button
                key={a.key}
                type="button"
                className="accent-option"
                aria-pressed={accent === a.key}
                onClick={() => {
                  setAccent(a.key);
                  setAccentState(a.key);
                }}
              >
                <span className="accent-dots" aria-hidden="true">
                  <i style={{ background: a.swatch[0] }} />
                  <i style={{ background: a.swatch[1] }} />
                </span>
                {a.label}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-section">
          <span className="settings-label">明るさ</span>
          <Segmented options={THEME_OPTIONS} value={themePref} onChange={onThemePref} ariaLabel="明るさ" />
        </div>

        <div className="settings-section">
          <label className="switch-row">
            <span>
              <span className="settings-label" style={{ marginBottom: 2 }}>
                効果音と振動
              </span>
              <span className="small muted">タップしたときの音や、再生の「しゅぽっ」など</span>
            </span>
            <span className="switch">
              <input
                type="checkbox"
                checked={sound}
                onChange={(e) => {
                  setSoundOn(e.target.checked);
                  setSound(e.target.checked);
                  if (e.target.checked) playTick();
                }}
              />
              <span />
            </span>
          </label>
        </div>
      </div>
    </div>
  );
}
