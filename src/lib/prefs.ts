// 表示の設定（テーマ色・効果音）。この端末の中だけに保存する

export type AccentKey = "blue" | "sakura" | "mint" | "sunset" | "lavender";

export const ACCENTS: { key: AccentKey; label: string; swatch: [string, string] }[] = [
  { key: "blue", label: "ブルー", swatch: ["#2f6feb", "#b45309"] },
  { key: "sakura", label: "さくら", swatch: ["#e0457b", "#0e9f8a"] },
  { key: "mint", label: "ミント", swatch: ["#0f9d75", "#7c4dde"] },
  { key: "sunset", label: "サンセット", swatch: ["#e8590c", "#2563eb"] },
  { key: "lavender", label: "ラベンダー", swatch: ["#7c4dde", "#db2777"] },
];

const ACCENT_KEY = "talklog-accent";
const SOUND_KEY = "talklog-sound";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 保存できない環境では、その場だけ反映 */
  }
}

export function getAccent(): AccentKey {
  const v = read(ACCENT_KEY);
  return ACCENTS.some((a) => a.key === v) ? (v as AccentKey) : "blue";
}

/** テーマ色を画面に反映する（起動時にも呼んで、色がちらつかないようにする） */
export function applyAccent(key: AccentKey = getAccent()): void {
  if (key === "blue") delete document.documentElement.dataset.accent;
  else document.documentElement.dataset.accent = key;
}

export function setAccent(key: AccentKey): void {
  write(ACCENT_KEY, key);
  applyAccent(key);
}

let soundOn = read(SOUND_KEY) !== "off";

/** 効果音と振動を使うか */
export function isSoundOn(): boolean {
  return soundOn;
}

export function setSoundOn(on: boolean): void {
  soundOn = on;
  write(SOUND_KEY, on ? "on" : "off");
}
