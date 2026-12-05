// 集計結果の使い回し。
// 同じメッセージの配列（同じトーク・同じ期間）に対する同じ集計は、画面を行き来しても1回だけ計算する。
// 配列やトークを読み込み直すと別物になるので、古い結果は自動で捨てられる（WeakMap）。

const store = new WeakMap<object, Map<string, unknown>>();

export function memoOn<T>(key: object, name: string, compute: () => T): T {
  let byName = store.get(key);
  if (!byName) {
    byName = new Map();
    store.set(key, byName);
  }
  if (byName.has(name)) return byName.get(name) as T;
  const value = compute();
  byName.set(name, value);
  return value;
}

/** もう計算してあるか（計算はしない） */
export function memoHas(key: object, name: string): boolean {
  return store.get(key)?.has(name) ?? false;
}
