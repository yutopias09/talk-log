// document.fonts.ready を読むと、そのたびに画面全体のスタイル計算がその場で走ることがあるので、
// アプリの起動時に1回だけ読んで、あとはその結果を使い回す。

let loaded = false;
const ready: Promise<void> | null = (() => {
  try {
    if (typeof document === "undefined" || !document.fonts) return null;
    return document.fonts.ready.then(() => {
      loaded = true;
    });
  } catch {
    return null;
  }
})();

/** フォントの読み込みが終わったときに1回呼ぶ（もう終わっていれば何もしない） */
export function onFontsReady(f: () => void): void {
  if (!ready || loaded) return;
  ready.then(f).catch(() => {});
}
