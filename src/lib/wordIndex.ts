import { useEffect, useSyncExternalStore } from "react";
import { countingText, createWordCounter, emojisOf, prepareWords, rememberCountingTexts, rememberWordCounts } from "./analytics";
import type { Message } from "./types";
import { userBusy } from "./busy";

// トーク全体の「言葉」の下ごしらえを、画面の操作をじゃましないよう少しずつ裏で進める。
// 読み込んだ直後から始めておくので、「ことば」や「思い出」を開くころには終わっていることが多い。
// 終わる前に開いた場合は、その画面に「集計中」を出しながら、少し大きめの区切りで急いで進める。

interface Job {
  messages: Message[];
  /** 下ごしらえのあとに、裏で先に計算しておく集計（1つずつ、間をあけて実行） */
  extras: (() => unknown)[];
  pos: number;
  /** 下ごしらえと同時に数えている、言葉ごとの回数（終わったらランキングや口ぐせでそのまま使う） */
  counter: ReturnType<typeof createWordCounter>;
  /** 集計用に整えた本文（「言葉の推移」でそのまま使う） */
  texts: string[];
  done: boolean;
  urgent: number;
  timer: ReturnType<typeof setTimeout> | null;
}

let job: Job | null = null;
const listeners = new Set<() => void>();

const CHUNK = 200;

function step(j: Job) {
  j.timer = null;
  if (job !== j || j.done) return;
  // 待っている画面がなく、画面を触っているあいだは後回し
  if (j.urgent === 0 && userBusy()) {
    j.timer = setTimeout(() => step(j), 150);
    return;
  }
  // ふだんは1回あたり約8ms、待っている画面があるときは約40msずつ進める
  const budget = j.urgent > 0 ? 40 : 8;
  const t0 = performance.now();
  while (j.pos < j.messages.length && performance.now() - t0 < budget) {
    const next = Math.min(j.messages.length, j.pos + CHUNK);
    prepareWords(j.messages, j.pos, next);
    j.counter.add(j.messages, j.pos, next);
    for (let i = j.pos; i < next; i++) {
      const m = j.messages[i];
      j.texts[i] = m.type === "text" ? countingText(m.content) : "";
      // 絵文字もついでに探しておく（年ごと・期間ごとの絵文字ランキングが、探し直さずに出せる）
      emojisOf(m);
    }
    j.pos = next;
  }
  if (j.pos >= j.messages.length) {
    j.done = true;
    rememberWordCounts(j.messages, j.counter.result());
    rememberCountingTexts(j.messages, j.texts);
    listeners.forEach((f) => f());
    j.timer = setTimeout(() => runExtras(j), 50);
  } else {
    j.timer = setTimeout(() => step(j), 0);
  }
}

function runExtras(j: Job) {
  j.timer = null;
  if (job !== j) return;
  if (userBusy()) {
    j.timer = setTimeout(() => runExtras(j), 200);
    return;
  }
  const task = j.extras.shift();
  if (!task) return;
  try {
    task();
  } catch {
    /* 先に計算しておくだけなので、失敗しても画面を開いたときに計算し直す */
  }
  if (j.extras.length) j.timer = setTimeout(() => runExtras(j), 30);
}

/**
 * このトークの言葉の下ごしらえを始める（同じトークならそのまま続ける）。
 * extras には、下ごしらえのあとで裏で先に計算しておきたい集計を渡す（結果は使い回される）
 */
export function warmWords(messages: Message[], delay = 0, extras: (() => unknown)[] = []): void {
  if (job && job.messages === messages) {
    if (extras.length && !job.extras.length) job.extras = [...extras];
    if (!job.done && job.timer === null) job.timer = setTimeout(() => step(job!), delay);
    return;
  }
  if (job?.timer) clearTimeout(job.timer);
  const j: Job = { messages, extras: [...extras], pos: 0, counter: createWordCounter(), texts: new Array<string>(messages.length), done: messages.length === 0, urgent: 0, timer: null };
  job = j;
  j.timer = j.done ? setTimeout(() => runExtras(j), delay) : setTimeout(() => step(j), delay);
}

/** この件数までなら、下ごしらえが済んでいなくてもその場で数えて大丈夫（一瞬で終わる） */
export const SMALL_ENOUGH = 20000;

function isReady(messages: Message[]): boolean {
  return !!job && job.messages === messages && job.done;
}

function subscribe(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

export function isWordsReady(messages: Message[]): boolean {
  return isReady(messages);
}

/**
 * subset（トークの一部の期間など）の言葉を、今その場で数えてよいか。
 * 件数が少なければすぐ数えられるので true。多いときは全体の下ごしらえが済むまで待つ（まだなら急がせる）
 */
export function useWordsReadyFor(all: Message[], subset: Message[]): boolean {
  const small = subset.length <= SMALL_ENOUGH;
  const ready = useWordsReady(all, !small);
  return small || ready;
}

/** 言葉の集計がすぐ出せる状態か。まだなら下ごしらえを急がせる（wait が false なら急がせない） */
export function useWordsReady(messages: Message[], wait = true): boolean {
  const ready = useSyncExternalStore(
    subscribe,
    () => isReady(messages),
    () => false,
  );
  useEffect(() => {
    if (!wait || isReady(messages)) return;
    warmWords(messages);
    const j = job;
    if (!j || j.messages !== messages) return;
    j.urgent++;
    return () => {
      j.urgent--;
    };
  }, [messages, wait]);
  return ready;
}
