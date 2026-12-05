import { textForCounting, WEEKDAY_LABELS } from "./analytics";
import { memoOn } from "./memo";
import type { Message, ParsedChat } from "./types";

// 「変化」の画面のための集計：気持ち・返信の速さ・バランス・話しかけの、月ごとの移り変わり

function monthLabel(ym: string): string {
  return `${parseInt(ym.slice(0, 4), 10) % 100}/${parseInt(ym.slice(5, 7), 10)}`;
}

/** トークの最初の月から最後の月まで、抜けのない月の一覧 */
function monthsOf(chat: ParsedChat): string[] {
  if (!chat.RAW.length) return [];
  const first = chat.RAW[0].date.slice(0, 7);
  const last = chat.RAW[chat.RAW.length - 1].date.slice(0, 7);
  const out: string[] = [];
  let [y, m] = first.split("-").map(Number);
  for (let guard = 0; guard < 600; guard++) {
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    out.push(ym);
    if (ym === last) break;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 気持ちの移り変わり（言葉と絵文字から、ざっくり判定） */

const POSITIVE_WORDS = [
  "好き", "すき", "大好き", "ありがと", "感謝", "嬉し", "うれし", "楽し", "たのし", "最高", "さいこう",
  "かわい", "可愛", "幸せ", "しあわせ", "おめでと", "すごい", "すご", "素敵", "すてき", "面白", "おもしろ",
  "やった", "いいね", "助かる", "たすかる", "癒", "天才", "神", "笑", "草", "わーい", "よかった", "良かった",
  "最強", "ナイス", "ラブ", "会いたい", "たのしみ", "楽しみ",
];
const NEGATIVE_WORDS = [
  "疲れ", "つかれ", "つらい", "辛い", "しんど", "悲し", "かなし", "寂し", "さみし", "さびし", "ごめん",
  "最悪", "さいあく", "むかつ", "ムカつ", "イライラ", "いらいら", "無理", "むり", "泣", "不安", "怖", "こわい",
  "病む", "病み", "落ち込", "憂鬱", "ゆううつ", "嫌い", "きらい", "だるい", "ダルい", "めんどくさ", "面倒",
  "死んだ", "しにたい", "絶望", "やばい…", "残念", "がっかり",
];
const POSITIVE_EMOJI = /[😊😄😆😂🤣🥰😍😘❤💕💖✨🎉🥳👍🙌😁☺💗💓🤗😋💞🫶]/u;
const NEGATIVE_EMOJI = /[😢😭😞😔😩😫😡😠💢😰😱🥲😓💔😣😖🤬]/u;
const LAUGH_END = /(?:w|ｗ){2,}$|(?:笑)$/;

export type Mood = 1 | -1 | 0;

const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// 言葉はまとめて1つの正規表現にして、1回で数える（1語ずつ探すより速い）
const POSITIVE_RE = new RegExp(POSITIVE_WORDS.map(escapeRe).join("|"), "g");
const NEGATIVE_RE = new RegExp(NEGATIVE_WORDS.map(escapeRe).join("|"), "g");
// 同じ文面は何度も出てくるので、判定の結果を覚えておく
const moodCache = new Map<string, Mood>();

/** 1通のメッセージの気持ち：ポジティブ 1 / ネガティブ -1 / どちらでもない 0 */
export function moodOf(m: Message): Mood {
  if (m.type !== "text") return 0;
  const cached = moodCache.get(m.content);
  if (cached !== undefined) return cached;
  const text = textForCounting(m.content);
  let mood: Mood = 0;
  if (text) {
    const pos = (text.match(POSITIVE_RE)?.length || 0) + (POSITIVE_EMOJI.test(text) || LAUGH_END.test(text) ? 1 : 0);
    const neg = (text.match(NEGATIVE_RE)?.length || 0) + (NEGATIVE_EMOJI.test(text) ? 1 : 0);
    mood = pos > neg ? 1 : neg > pos ? -1 : 0;
  }
  if (moodCache.size > 300_000) moodCache.clear();
  moodCache.set(m.content, mood);
  return mood;
}

export interface MoodMonth {
  ym: string;
  label: string;
  pos: number;
  neg: number;
  /** ポジティブの割合（ポジティブ＋ネガティブのうち）。気持ちの出たメッセージがない月は null */
  score: number | null;
  posA: number;
  negA: number;
  posB: number;
  negB: number;
}

export interface MoodTrend {
  months: MoodMonth[];
  totalPos: number;
  totalNeg: number;
  /** 全期間のポジティブの割合 */
  score: number;
  best: MoodMonth | null;
  worst: MoodMonth | null;
  /** ポジティブだったメッセージの例（新しい順に少し） */
  samples: Message[];
}

export function moodTrend(chat: ParsedChat): MoodTrend {
  return memoOn(chat.messages, `moodTrend:${chat.names.a}\u0000${chat.names.b}`, () => {
    const map = new Map<string, MoodMonth>(
      monthsOf(chat).map((ym) => [ym, { ym, label: monthLabel(ym), pos: 0, neg: 0, score: null, posA: 0, negA: 0, posB: 0, negB: 0 }]),
    );
    const samples: Message[] = [];
    // 同じ日のメッセージは続いて並んでいるので、月の入れものは日が変わったときだけ探す
    let lastDate = "";
    let mo: MoodMonth | undefined;
    for (const m of chat.messages) {
      const mood = moodOf(m);
      if (!mood) continue;
      if (m.date !== lastDate) {
        lastDate = m.date;
        mo = map.get(m.date.slice(0, 7));
      }
      if (!mo) continue;
      const isA = m.sender === chat.names.a;
      const isB = m.sender === chat.names.b;
      if (mood > 0) {
        mo.pos++;
        if (isA) mo.posA++;
        else if (isB) mo.posB++;
        if (m.content.length >= 6 && m.content.length <= 40) samples.push(m);
      } else {
        mo.neg++;
        if (isA) mo.negA++;
        else if (isB) mo.negB++;
      }
    }
    const months = [...map.values()];
    let totalPos = 0;
    let totalNeg = 0;
    for (const mo of months) {
      totalPos += mo.pos;
      totalNeg += mo.neg;
      const n = mo.pos + mo.neg;
      mo.score = n >= 8 ? (mo.pos / n) * 100 : null;
    }
    const scored = months.filter((mo) => mo.score !== null);
    const best = scored.length ? scored.reduce((x, y) => (y.score! > x.score! ? y : x)) : null;
    const worst = scored.length ? scored.reduce((x, y) => (y.score! < x.score! ? y : x)) : null;
    return {
      months,
      totalPos,
      totalNeg,
      score: totalPos + totalNeg ? (totalPos / (totalPos + totalNeg)) * 100 : 50,
      best,
      worst,
      samples: samples.slice(-200).reverse().filter((_, i) => i % 23 === 0).slice(0, 5),
    };
  });
}

/* ------------------------------------------------------------------ */
/* 返信の速さ・バランス・話しかけの変化（比べる2人） */

export interface RelationMonth {
  ym: string;
  label: string;
  /** その月の、返すまでの時間（分）の真ん中の値。少なすぎる月は null */
  replyA: number | null;
  replyB: number | null;
  a: number;
  b: number;
  /** a の割合（2人の合計のうち、%） */
  shareA: number | null;
  /** 3時間以上あいたあと、a から話しかけた割合（%） */
  startA: number | null;
  startsA: number;
  startsB: number;
}

function median(arr: number[]): number | null {
  if (arr.length < 5) return null;
  // 数の配列は型付き配列で並べ替えるほうがずっと速い（結果は同じ）
  const s = Float64Array.from(arr).sort();
  return s[Math.floor(s.length / 2)];
}

export function relationTrend(chat: ParsedChat): RelationMonth[] {
  return memoOn(chat.messages, `relationTrend:${chat.names.a}\u0000${chat.names.b}`, () => {
    const { a: nameA, b: nameB } = chat.names;
    const acc = new Map<string, { ra: number[]; rb: number[]; a: number; b: number; sa: number; sb: number }>(
      monthsOf(chat).map((ym) => [ym, { ra: [], rb: [], a: 0, b: 0, sa: 0, sb: 0 }]),
    );
    let prev: Message | null = null;
    let lastDate = "";
    let mo: ReturnType<typeof acc.get>;
    for (const m of chat.messages) {
      if (m.date !== lastDate) {
        lastDate = m.date;
        mo = acc.get(m.date.slice(0, 7));
      }
      const isA = m.sender === nameA;
      const isB = m.sender === nameB;
      if (mo && (isA || isB)) {
        if (isA) mo.a++;
        else mo.b++;
        if (!prev || m.t - prev.t >= 180) {
          if (isA) mo.sa++;
          else mo.sb++;
        } else if (prev.sender !== m.sender && m.t - prev.t <= 720) {
          if (isA) mo.ra.push(m.t - prev.t);
          else mo.rb.push(m.t - prev.t);
        }
      }
      prev = m;
    }
    return [...acc.entries()].map(([ym, v]) => ({
      ym,
      label: monthLabel(ym),
      replyA: median(v.ra),
      replyB: median(v.rb),
      a: v.a,
      b: v.b,
      shareA: v.a + v.b >= 10 ? (v.a / (v.a + v.b)) * 100 : null,
      startA: v.sa + v.sb >= 3 ? (v.sa / (v.sa + v.sb)) * 100 : null,
      startsA: v.sa,
      startsB: v.sb,
    }));
  });
}

/** 直近 recent か月と、その前 base か月の平均を比べる（どちらかが足りなければ null） */
export function recentChange(values: (number | null)[], recent = 3, base = 6): { recent: number; before: number } | null {
  const vals = values.map((v, i) => ({ v, i })).filter((x) => x.v !== null) as { v: number; i: number }[];
  if (vals.length < recent + 2) return null;
  const last = vals.slice(-recent);
  const prevVals = vals.slice(-(recent + base), -recent);
  if (!prevVals.length) return null;
  const avg = (xs: { v: number }[]) => xs.reduce((s, x) => s + x.v, 0) / xs.length;
  return { recent: avg(last), before: avg(prevVals) };
}

/** null の月は、前の月の値でうめる（最初のほうは最初の値） */
export function fillGaps(values: (number | null)[]): number[] {
  const first = values.find((v) => v !== null) ?? 0;
  let last = first;
  return values.map((v) => {
    if (v !== null) last = v;
    return last;
  });
}

/* ------------------------------------------------------------------ */
/* 盛り上がった日ランキング */

export interface HotDay {
  date: string;
  weekday: string;
  total: number;
  a: number;
  b: number;
  /** その日いちばん長かったメッセージ（雰囲気が分かるように） */
  sample: Message | null;
  /** その日いちばんメッセージが多かった1時間 */
  peakHour: number;
}

export function hotDays(chat: ParsedChat, limit = 10): HotDay[] {
  return memoOn(chat.messages, `hotDays:${limit}:${chat.names.a}\u0000${chat.names.b}`, () => {
    const top = [...chat.RAW].sort((x, y) => y.total - x.total).slice(0, limit);
    return top.map((d) => {
      const day = messagesOfDay(chat.messages, d.date);
      const hours = new Array(24).fill(0);
      let sample: Message | null = null;
      for (const m of day) {
        hours[parseInt(m.time.slice(0, 2), 10)]++;
        if (
          m.type === "text" &&
          !m.content.startsWith("☎") &&
          !m.content.includes("http") &&
          m.content.length <= 60 &&
          (!sample || m.content.length > sample.content.length)
        )
          sample = m;
      }
      const dt = new Date(`${d.date}T00:00:00`);
      return {
        date: d.date,
        weekday: WEEKDAY_LABELS[dt.getDay()],
        total: d.total,
        a: d.a,
        b: d.b,
        sample,
        peakHour: hours.indexOf(Math.max(...hours)),
      };
    });
  });
}

function messagesOfDay(messages: Message[], date: string): Message[] {
  let lo = 0;
  let hi = messages.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (messages[mid].date < date) lo = mid + 1;
    else hi = mid;
  }
  const out: Message[] = [];
  for (let i = lo; i < messages.length && messages[i].date === date; i++) out.push(messages[i]);
  return out;
}

