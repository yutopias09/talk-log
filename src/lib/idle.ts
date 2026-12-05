// 手が空いているときに、あとで使いそうな集計を1つずつ先に計算しておく仕組み。
// 1つ計算するごとに少し間をあけるので、画面の操作やスクロールのじゃまにならない。
// 同じ名前のグループを渡し直すと、まだやっていない古い分は取り消して新しい分に入れ替える。

import { userBusy } from "./busy";

const groups = new Map<string, { tasks: (() => unknown)[]; timer: ReturnType<typeof setTimeout> | null }>();

function runNext(name: string) {
  const g = groups.get(name);
  if (!g) return;
  g.timer = null;
  // 画面を触っているあいだは待つ（スクロールやタップがかくつかないように）
  if (userBusy()) {
    g.timer = setTimeout(() => runNext(name), 200);
    return;
  }
  const task = g.tasks.shift();
  if (!task) {
    groups.delete(name);
    return;
  }
  try {
    task();
  } catch {
    /* 先に計算しておくだけなので、失敗しても画面を開いたときに計算し直す */
  }
  g.timer = setTimeout(() => runNext(name), 30);
}

export function prefetch(name: string, tasks: (() => unknown)[], delay = 1000): void {
  const old = groups.get(name);
  if (old?.timer) clearTimeout(old.timer);
  const g = { tasks: [...tasks], timer: null as ReturnType<typeof setTimeout> | null };
  groups.set(name, g);
  g.timer = setTimeout(() => runNext(name), delay);
}
