import { addDays, dayMs, minutesSinceEpoch, weekdayOf } from "./parse";
import { memoOn, memoHas } from "./memo";
import type {
  DayStat,
  DayStatDelta,
  HourlyDay,
  Message,
  Names,
  RangeKey,
  RangeOption,
  StreakSegment,
} from "./types";

export const RANGE_OPTIONS: RangeOption[] = [
  { key: "1W", label: "1週間", days: 7 },
  { key: "2W", label: "2週間", days: 14 },
  { key: "1M", label: "1ヶ月", days: 30 },
  { key: "ALL", label: "全期間", days: 9999 },
];

export const HOUR_SEGMENTS = [
  { key: "night", label: "深夜", range: "0–5時", hours: [0, 1, 2, 3, 4, 5], color: "#8B7CFF" },
  { key: "morning", label: "朝", range: "6–11時", hours: [6, 7, 8, 9, 10, 11], color: "#FFA63D" },
  { key: "afternoon", label: "昼", range: "12–17時", hours: [12, 13, 14, 15, 16, 17], color: "#30E07E" },
  { key: "evening", label: "夜", range: "18–23時", hours: [18, 19, 20, 21, 22, 23], color: "#5B9DFF" },
] as const;

export const LIFE_BANDS = [
  { key: "midnight", label: "深夜", range: "0–3時", hours: [0, 1, 2, 3], emoji: "🌙" },
  { key: "dawn", label: "明け方", range: "4–7時", hours: [4, 5, 6, 7], emoji: "🌅" },
  { key: "morning", label: "午前", range: "8–11時", hours: [8, 9, 10, 11], emoji: "☕" },
  { key: "noon", label: "お昼", range: "12–15時", hours: [12, 13, 14, 15], emoji: "🌞" },
  { key: "dusk", label: "夕方", range: "16–19時", hours: [16, 17, 18, 19], emoji: "🌇" },
  { key: "night", label: "夜", range: "20–23時", hours: [20, 21, 22, 23], emoji: "🌃" },
] as const;

export const TOPIC_DEFS = [
  {
    key: "food",
    label: "ご飯・食事",
    emoji: "🍚",
    keywords: ["ご飯", "ごはん", "ランチ", "ディナー", "食べ", "飲み", "カフェ", "ラーメン", "焼肉", "お腹", "お店"],
  },
  {
    key: "work",
    label: "仕事・学校",
    emoji: "💼",
    keywords: ["仕事", "会社", "学校", "授業", "会議", "バイト", "残業", "宿題", "テスト", "出勤"],
  },
  {
    key: "love",
    label: "気持ち・愛情",
    emoji: "💕",
    keywords: ["好き", "大好き", "愛", "会いたい", "寂しい", "かわいい", "ありがとう", "大切"],
  },
  {
    key: "plan",
    label: "予定・約束",
    emoji: "📅",
    keywords: ["明日", "今度", "予定", "約束", "行こう", "会おう", "週末", "来週"],
  },
  {
    key: "daily",
    label: "日常・雑談",
    emoji: "☀️",
    keywords: ["眠い", "疲れた", "天気", "暑い", "寒い", "雨", "帰り", "おはよう", "おやすみ"],
  },
] as const;

const TOPIC_RES = TOPIC_DEFS.map(
  (t) => new RegExp(t.keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")),
);

export const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

// 絵文字1つ分（肌の色・異体字セレクタ・ZWJでつないだ合成絵文字もまとめて1つ）
const EMOJI_RE = /\p{Extended_Pictographic}(?:️|[\u{1F3FB}-\u{1F3FF}]|‍\p{Extended_Pictographic}️?)*/gu;
const HYPE_RE = /笑|ｗ|w{1,}|草|!|！|\?|？|♡|❤|ー{2,}/g;

/** URL（言葉や絵文字の集計からは外す） */
export const URL_RE = /https?:\/\/[^\s<>"'）)」』】\]]+/g;
/** 通話の記録の行（☎ 通話時間 1:23 / ☎ 不在着信 など） */
export const CALL_LINE_RE = /^\s*☎/;

/** 集計用に、メッセージ本文からURLを除いたもの。通話の行は空にする */
export function textForCounting(content: string): string {
  if (CALL_LINE_RE.test(content)) return "";
  return content.indexOf("http") >= 0 ? content.replace(URL_RE, " ") : content;
}

// 文字の種類ごとのかたまり（カタカナ／英数字／漢字＋ひらがな）
const SCRIPT_RUN_RE = /[ァ-ヺー]+|[a-z0-9]+|[一-鿿々〆ヵヶぁ-ゖ]+/g;

// 数えない言葉（あいづち・助詞・助動詞など、意味の薄いもの）
const STOP_WORDS = new Set([
  "これ", "それ", "あれ", "どれ", "この", "その", "あの", "どの", "ここ", "そこ", "あそこ", "どこ",
  "こう", "そう", "どう", "こんな", "そんな", "あんな", "どんな",
  "はい", "うん", "ううん", "ええ", "いや", "いえ", "まあ", "えー", "あー", "おー", "へー", "ふーん",
  "です", "ます", "でし", "まし", "でした", "ました", "ません", "だっ", "だった", "でしょ", "でしょう", "だろ", "だろう",
  "した", "して", "しよ", "しよう", "する", "しな", "しない", "され", "させ", "できる", "でき",
  "いる", "いた", "いて", "ある", "あっ", "あった", "なる", "なっ", "なった", "なり", "いう", "いっ", "言う",
  "ない", "なく", "なかっ", "たい", "たく", "れる", "られる", "せる", "てる", "てた", "とく", "ちゃう", "ちゃっ",
  "から", "まで", "より", "ので", "のに", "けど", "けれど", "けども", "でも", "だから", "そして", "それで", "じゃあ",
  "って", "とか", "など", "だけ", "しか", "ばかり", "くらい", "ぐらい", "ほど", "なら", "たら", "だら",
  "また", "もう", "まだ", "ずっと", "ちょっと", "なんか", "なに", "なん", "あと", "ほんと", "ほんとに", "けっこう",
  "じゃ", "じゃん", "じゃない", "だね", "だよ", "だよね", "よね", "かな", "かも", "もの", "こと", "よう", "ため",
  "みたい", "っぽい", "だと", "とき", "ところ", "今日", "明日", "自分",
  "さま", "さん", "ちゃん", "くん", "しょ", "でしょ", "にし", "には", "とは", "では", "にも", "どうも", "おれ", "わたし", "あなた", "なんで", "なんだ", "あれば",
  "笑", "www", "ww",
]);

type WordSegmenter = { segment(input: string): Iterable<{ segment: string; isWordLike?: boolean }> };
let segmenter: WordSegmenter | null | undefined;
function getSegmenter(): WordSegmenter | null {
  if (segmenter === undefined) {
    try {
      const I = Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => WordSegmenter };
      segmenter = I.Segmenter ? new I.Segmenter("ja", { granularity: "word" }) : null;
    } catch {
      segmenter = null;
    }
  }
  return segmenter;
}

// 漢字＋ひらがなのかたまりを、ブラウザの日本語の単語分割で分けた結果を覚えておく。
// 「ありがとう」「おやすみ」のように同じかたまりは何度も出てくるので、2回目からは一瞬で済む。
const runCache = new Map<string, string[]>();
const RUN_CACHE_MAX = 400_000;

function rememberRun(run: string, words: string[]) {
  if (runCache.size >= RUN_CACHE_MAX) runCache.clear();
  runCache.set(run, words);
}

/** ブラウザの単語分割で分けたかたまりを、数える言葉の候補にする */
function collectSegments(parts: Iterable<{ segment: string; isWordLike?: boolean }>, out: string[]) {
  // 漢字のすぐ後ろで切れたひらがな（「会|いたい」の「いたい」など送りがな・活用の切れ端）は数えない
  let prevEndsKanji = false;
  for (const p of parts) {
    const w = p.segment;
    let allHira = true;
    for (let i = 0; i < w.length; i++) {
      const c = w.charCodeAt(i);
      if (!((c >= 0x3041 && c <= 0x3096) || c === 0x30fc)) {
        allHira = false;
        break;
      }
    }
    const last = w.charCodeAt(w.length - 1);
    if (p.isWordLike !== false && !(allHira && prevEndsKanji)) out.push(w);
    prevEndsKanji = (last >= 0x4e00 && last <= 0x9fff) || last === 0x3005;
  }
}

function segmentRun(run: string, seg: WordSegmenter): string[] {
  let words = runCache.get(run);
  if (words === undefined) {
    words = [];
    collectSegments(seg.segment(run), words);
    rememberRun(run, words);
  }
  return words;
}

/** そのかたまりを、ブラウザの単語分割に通す必要があるか（カタカナ・英数字・2文字以下はそのまま1語） */
function needsSegment(run: string): boolean {
  if (run.length <= 2) return false;
  const c = run.charCodeAt(0);
  if (c >= 0x30a1 && c <= 0x30fc) return false;
  if ((c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39)) return false;
  return true;
}

/**
 * まだ分けていないかたまりを、改行でつないでまとめて単語分割する（1つずつ分けるより速い）。
 * 改行の前後は必ず区切られるので、1つずつ分けたときと同じ結果になる。
 */
function prepareRuns(runs: string[]) {
  const seg = getSegmenter();
  if (!seg) return;
  const todo: string[] = [];
  const seen = new Set<string>();
  for (const r of runs) {
    if (runCache.has(r) || seen.has(r)) continue;
    seen.add(r);
    todo.push(r);
  }
  let i = 0;
  while (i < todo.length) {
    let j = i;
    let len = 0;
    while (j < todo.length && len < 16000) {
      len += todo[j].length + 1;
      j++;
    }
    const results: string[][] = [];
    let cur: { segment: string; isWordLike?: boolean }[] = [];
    for (const p of seg.segment(todo.slice(i, j).join("\n"))) {
      if (p.segment === "\n") {
        const words: string[] = [];
        collectSegments(cur, words);
        results.push(words);
        cur = [];
      } else {
        cur.push({ segment: p.segment, isWordLike: p.isWordLike });
      }
    }
    const words: string[] = [];
    collectSegments(cur, words);
    results.push(words);
    // 念のため、数が合わないときは覚えずに1つずつ分ける方に任せる
    if (results.length === j - i) {
      for (let k = i; k < j; k++) rememberRun(todo[k], results[k - i]);
    }
    i = j;
  }
}

/** 本文を、文字の種類ごとのかたまりに分ける */
function runsOf(text: string): string[] | null {
  return text.normalize("NFKC").toLowerCase().match(SCRIPT_RUN_RE);
}

// 集計用に整えた本文（URL・通話の行を除き、全角半角と大文字小文字をそろえたもの）。
// 言葉の下ごしらえのついでに覚えておき、「言葉の推移」でもそのまま使う（整え直さなくてよいので速い）
const normTexts = new Map<string, string>();
const NORM_CACHE_MAX = 300_000;

export function countingText(content: string): string {
  let s = normTexts.get(content);
  if (s === undefined) {
    const t = textForCounting(content);
    s = t ? t.normalize("NFKC").toLowerCase() : "";
    // 整えても変わらないときは元の文字列をそのまま持つ（メモリを増やさない）
    if (s === content) s = content;
    if (normTexts.size >= NORM_CACHE_MAX) normTexts.clear();
    normTexts.set(content, s);
  }
  return s;
}

const REPEAT_RE = /^(.{2,}?)\1+$/u;

function wordsOfRuns(runs: string[] | null): string[] {
  const out: string[] = [];
  if (!runs) return out;
  const seg = getSegmenter();
  for (const run of runs) {
    if (!seg || !needsSegment(run)) out.push(run);
    else for (const w of segmentRun(run, seg)) out.push(w);
  }
  // 「ロリロリ」のような繰り返しは1語（「ロリ」）として数える
  for (let i = 0; i < out.length; i++) {
    if (out[i].length < 4) continue;
    const m = REPEAT_RE.exec(out[i]);
    if (m) out[i] = m[1];
  }
  return out;
}

/**
 * 1つのメッセージを言葉に分ける。
 * カタカナ・英数字はかたまりのまま1語（辞書にない「ロリ」なども正しく1語になる）、
 * 漢字とひらがなのかたまりは、ブラウザの日本語の単語分割でさらに分ける。
 */
export function tokenize(text: string): string[] {
  return wordsOfRuns(runsOf(text));
}

// メッセージごとの「数える言葉」を覚えておく（ランキングや口ぐせで何度使っても、分けるのは1回だけ）。
// 「おはよう！」のように同じ文面のメッセージは、文面ごとに1回だけ分ける
const wordCache = new WeakMap<Message, string[]>();
const textWords = new Map<string, string[]>();
const TEXT_CACHE_MAX = 300_000;
const NO_WORDS: string[] = [];

function wordsOfText(content: string, runs: string[] | null): string[] {
  const words = wordsOfRuns(runs).filter(isCountableWord);
  const out = words.length ? words : NO_WORDS;
  if (textWords.size >= TEXT_CACHE_MAX) textWords.clear();
  textWords.set(content, out);
  return out;
}

/** メッセージの中の、数える言葉（あいづち・URL・通話の行などを除いたもの） */
export function countableWords(m: Message): string[] {
  let w = wordCache.get(m);
  if (w === undefined) {
    if (m.type !== "text") w = NO_WORDS;
    else w = textWords.get(m.content) ?? wordsOfText(m.content, countingText(m.content).match(SCRIPT_RUN_RE));
    wordCache.set(m, w);
  }
  return w;
}

/** messages[from, to) の言葉を、まとめて分けて覚えておく（すでに覚えているものは飛ばす） */
export function prepareWords(messages: Message[], from = 0, to = messages.length): void {
  let waiting: Message[] | null = null;
  let texts: Map<string, string[] | null> | null = null;
  let toSegment: string[] | null = null;
  for (let i = from; i < to; i++) {
    const m = messages[i];
    if (wordCache.has(m)) continue;
    if (m.type !== "text") {
      wordCache.set(m, NO_WORDS);
      continue;
    }
    const known = textWords.get(m.content);
    if (known) {
      wordCache.set(m, known);
      continue;
    }
    if (!waiting) {
      waiting = [];
      texts = new Map();
      toSegment = [];
    }
    waiting.push(m);
    if (!texts!.has(m.content)) {
      const runs = countingText(m.content).match(SCRIPT_RUN_RE);
      texts!.set(m.content, runs);
      if (runs) for (const r of runs) if (needsSegment(r) && !runCache.has(r)) toSegment!.push(r);
    }
  }
  if (!waiting) return;
  prepareRuns(toSegment!);
  for (const [content, runs] of texts!) wordsOfText(content, runs);
  for (const m of waiting) wordCache.set(m, textWords.get(m.content) ?? NO_WORDS);
}

// 同じ言葉は何度も出てくるので、数えるかどうかの判定も覚えておく
const countableCache = new Map<string, boolean>();

export function isCountableWord(w: string): boolean {
  let ok = countableCache.get(w);
  if (ok === undefined) {
    ok =
      Array.from(w).length >= 2 &&
      !STOP_WORDS.has(w) &&
      !/^[0-9]+$/.test(w) &&
      !/^(.)\1+$/u.test(w) && // 「ーー」「ww」など同じ文字の繰り返し
      !/^ー/.test(w);
    if (countableCache.size > 200_000) countableCache.clear();
    countableCache.set(w, ok);
  }
  return ok;
}

export function rangeStartDate(RAW: DayStat[], key: RangeKey): string {
  const opt = RANGE_OPTIONS.find((r) => r.key === key) || RANGE_OPTIONS[0];
  const first = RAW[0].date;
  const last = RAW[RAW.length - 1].date;
  if (opt.days >= 9999) return first;
  const start = addDays(last, -(opt.days - 1));
  return start < first ? first : start;
}

export function sliceByRange<T extends DayStat>(RAW: T[], key: RangeKey): T[] {
  const start = rangeStartDate(RAW, key);
  let lo = 0;
  let hi = RAW.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (RAW[mid].date < start) lo = mid + 1;
    else hi = mid;
  }
  return RAW.slice(lo);
}

export function withDeltas(RAW: DayStat[]): DayStatDelta[] {
  return RAW.map((d, i) => {
    const prev = i === 0 ? d.total : RAW[i - 1].total;
    const delta = d.total - prev;
    return { ...d, dayDelta: delta, dayPct: prev === 0 ? 0 : (delta / prev) * 100 };
  });
}

export function streakSegments(RAW: DayStat[]): StreakSegment[] {
  if (RAW.length === 0) return [];
  const out: StreakSegment[] = [];
  let start = RAW[0].date;
  let len = 1;
  for (let i = 1; i < RAW.length; i++) {
    if (Math.round((dayMs(RAW[i].date) - dayMs(RAW[i - 1].date)) / 864e5) === 1) {
      len++;
    } else {
      out.push({ start, end: RAW[i - 1].date, length: len });
      start = RAW[i].date;
      len = 1;
    }
  }
  out.push({ start, end: RAW[RAW.length - 1].date, length: len });
  return out;
}

export function hourOf(m: Message): number {
  return (m.time.charCodeAt(0) - 48) * 10 + (m.time.charCodeAt(1) - 48);
}

export function hourlyTotals(sliced: DayStat[], hourly: HourlyDay[]): number[] {
  const map = new Map(hourly.map((h) => [h.date, h.hours]));
  const totals = new Array(24).fill(0);
  for (const d of sliced) {
    const hours = map.get(d.date);
    if (!hours) continue;
    for (let i = 0; i < 24; i++) totals[i] += hours[i];
  }
  return totals;
}

export function weekdayTotals(sliced: DayStat[]): number[] {
  const totals = new Array(7).fill(0);
  for (const d of sliced) totals[weekdayOf(d.date)] += d.total;
  return totals;
}

function weekdayHourMatrixRaw(messages: Message[]): number[][] {
  const m = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (const msg of messages) {
    const h = hourOf(msg);
    if (h >= 0 && h < 24) m[weekdayOf(msg.date)][h]++;
  }
  return m;
}

export interface LifestyleResult {
  label: string;
  emoji: string;
  pct: number;
  concentration: string;
  weekdayLabel: string;
  detail: string;
}

function lifestyleRaw(messages: Message[], names: Names): { a: LifestyleResult; b: LifestyleResult } {
  const acc = {
    a: { hours: new Array(24).fill(0), weekday: new Array(7).fill(0) },
    b: { hours: new Array(24).fill(0), weekday: new Array(7).fill(0) },
  };
  for (const m of messages) {
    const who = m.sender === names.a ? "a" : m.sender === names.b ? "b" : null;
    if (!who) continue;
    const h = hourOf(m);
    if (h >= 0 && h < 24) acc[who].hours[h]++;
    acc[who].weekday[weekdayOf(m.date)]++;
  }
  const analyze = (x: { hours: number[]; weekday: number[] }): LifestyleResult => {
    const total = x.hours.reduce((s, v) => s + v, 0);
    if (total === 0) return { label: "データ不足", emoji: "🤔", pct: 0, concentration: "", weekdayLabel: "", detail: "" };
    const band = LIFE_BANDS.map((b) => ({
      band: b,
      share: b.hours.reduce<number>((s, h) => s + x.hours[h], 0) / total,
    })).reduce((best, cur) => (cur.share > best.share ? cur : best));
    const concentration =
      band.share >= 0.45 ? "一極集中型" : band.share >= 0.3 ? "やや集中型" : "まんべんなく型";
    const weekdaySum = [1, 2, 3, 4, 5].reduce((s, d) => s + x.weekday[d], 0);
    const weekendSum = x.weekday[0] + x.weekday[6];
    const weekdayAvg = weekdaySum / 5;
    const weekendAvg = weekendSum / 2;
    let weekdayLabel = "変わらず型";
    if (weekendAvg > weekdayAvg * 1.25) weekdayLabel = "休日おしゃべり型";
    else if (weekdayAvg > weekendAvg * 1.25) weekdayLabel = "平日おしゃべり型";
    return {
      emoji: band.band.emoji,
      label: `${band.band.label}型`,
      pct: Math.round(band.share * 100),
      concentration,
      weekdayLabel,
      detail: `${band.band.range}が中心・${concentration}・${weekdayLabel}`,
    };
  };
  return { a: analyze(acc.a), b: analyze(acc.b) };
}

export interface ReplyBucket {
  label: string;
  max: number;
  count: number;
}

export interface ReplyStats {
  buckets: ReplyBucket[];
  avgA: number | null;
  avgB: number | null;
  totalReplies: number;
}

function replyStatsRaw(messages: Message[], names: Names): ReplyStats {
  const buckets: ReplyBucket[] = [
    { label: "1分未満", max: 1, count: 0 },
    { label: "1〜5分", max: 5, count: 0 },
    { label: "5〜30分", max: 30, count: 0 },
    { label: "30分〜3時間", max: 180, count: 0 },
    { label: "3〜24時間", max: 1440, count: 0 },
    { label: "24時間以上", max: Infinity, count: 0 },
  ];
  const a: number[] = [];
  const b: number[] = [];
  for (let i = 1; i < messages.length; i++) {
    const prev = messages[i - 1];
    const cur = messages[i];
    if (prev.sender === cur.sender) continue;
    const diff = minutesSinceEpoch(cur) - minutesSinceEpoch(prev);
    if (diff < 0) continue;
    const bucket = buckets.find((x) => diff < x.max);
    if (bucket) bucket.count++;
    if (cur.sender === names.a) a.push(diff);
    else if (cur.sender === names.b) b.push(diff);
  }
  const avg = (arr: number[]) => (arr.length === 0 ? null : arr.reduce((s, v) => s + v, 0) / arr.length);
  return { buckets, avgA: avg(a), avgB: avg(b), totalReplies: a.length + b.length };
}

/** 言葉ごとの回数（全体と、送った人ごと）。ランキング・口ぐせ・人ごとの言葉で使い回す */
export interface WordCounts {
  /** 全員ぶん（最初に出てきた順） */
  total: Map<string, number>;
  /** 送った人ごと（その人が最初に使った順） */
  bySender: Map<string, Map<string, number>>;
  /** 送った人ごとの言葉の総数 */
  words: Map<string, number>;
}

/** 言葉を順に数えていく入れもの（下ごしらえと同時に少しずつ数えられる） */
export function createWordCounter() {
  const c: WordCounts = { total: new Map(), bySender: new Map(), words: new Map() };
  let lastSender: string | null = null;
  let mine: Map<string, number> | null = null;
  return {
    /** messages[from, to) を数える（言葉の下ごしらえが済んでいる範囲で呼ぶ） */
    add(messages: Message[], from = 0, to = messages.length) {
      const total = c.total;
      for (let i = from; i < to; i++) {
        const m = messages[i];
        const ws = countableWords(m);
        if (!ws.length) continue;
        if (m.sender !== lastSender || !mine) {
          lastSender = m.sender;
          mine = c.bySender.get(m.sender) ?? null;
          if (!mine) {
            mine = new Map();
            c.bySender.set(m.sender, mine);
          }
        }
        for (const w of ws) {
          total.set(w, (total.get(w) || 0) + 1);
          mine.set(w, (mine.get(w) || 0) + 1);
        }
        c.words.set(m.sender, (c.words.get(m.sender) || 0) + ws.length);
      }
    },
    result: () => c,
  };
}

export function wordCounts(messages: Message[]): WordCounts {
  return memoOn(messages, "wordCounts", () => {
    prepareWords(messages);
    const counter = createWordCounter();
    counter.add(messages);
    return counter.result();
  });
}

/** 裏で数え終えた結果を、このメッセージの配列の結果として覚えておく */
export function rememberWordCounts(messages: Message[], counts: WordCounts): void {
  memoOn(messages, "wordCounts", () => counts);
}

const EMPTY_COUNTS = new Map<string, number>();

// 期間でしぼったメッセージの配列は、同じ範囲なら毎回同じ配列を返す。
// 集計の結果は配列ごとに覚えているので、ほかの画面やストーリーで同じ期間を使ったときに計算し直さずに済む
const sliceCache = new WeakMap<Message[], Map<string, Message[]>>();
const SLICE_KEEP = 12;

/** messages[start, end) を取り出す。全部なら元の配列そのもの */
export function sliceMessages(messages: Message[], start: number, end: number): Message[] {
  start = Math.max(0, start);
  end = Math.min(messages.length, end);
  if (start === 0 && end === messages.length) return messages;
  let cache = sliceCache.get(messages);
  if (!cache) {
    cache = new Map();
    sliceCache.set(messages, cache);
  }
  const key = `${start}:${end}`;
  let out = cache.get(key);
  if (out) {
    // 最近使ったものとして後ろへ
    cache.delete(key);
  } else {
    out = messages.slice(start, end);
    // 覚えておくのは最近の数個だけ（比べる期間をいろいろ変えても、メモリが増え続けないように）
    if (cache.size >= SLICE_KEEP) cache.delete(cache.keys().next().value as string);
  }
  cache.set(key, out);
  return out;
}

/** メッセージごとの集計用の本文（countingText）を、配列と同じ順に並べたもの（文字以外のメッセージは空） */
export function countingTexts(messages: Message[]): string[] {
  return memoOn(messages, "countingTexts", () => {
    const out = new Array<string>(messages.length);
    for (let i = 0; i < messages.length; i++) out[i] = messages[i].type === "text" ? countingText(messages[i].content) : "";
    return out;
  });
}

/** 裏で並べ終えた集計用の本文を、このメッセージの配列の結果として覚えておく */
export function rememberCountingTexts(messages: Message[], texts: string[]): void {
  memoOn(messages, "countingTexts", () => texts);
}

/** 回数の多い順に limit 個（同じ回数なら先に出てきた順。全部並べ替えるより速い） */
export function topCounts(counts: Map<string, number>, limit: number): [string, number][] {
  const top: [string, number][] = [];
  if (limit <= 0) return top;
  for (const e of counts) {
    if (top.length >= limit && e[1] <= top[top.length - 1][1]) continue;
    let i = top.length;
    while (i > 0 && top[i - 1][1] < e[1]) i--;
    top.splice(i, 0, e);
    if (top.length > limit) top.pop();
  }
  return top;
}

export function wordRanking(messages: Message[], limit = 12): { word: string; count: number }[] {
  return memoOn(messages, `wordRanking:${limit}`, () => topCounts(wordCounts(messages).total, limit).map(([word, count]) => ({ word, count })));
}

// 絵文字になりうる文字（これを1つも含まないメッセージは、絵文字を探さずに飛ばす。日本語の文はほとんどこれ）
const EMOJI_HINT = /[\u00A9\u00AE\u203C\u2049\u2122\u2139\u2194-\u2199\u21A9\u21AA\u231A-\u23FF\u24C2\u25AA-\u27BF\u2934\u2935\u2B05-\u2B55\u3030\u303D\u3297\u3299\uD83C-\uD83F]/;

/** 絵文字ごとの回数と、月ごとの絵文字の数（ランキングと推移で1回の数え結果を使い回す） */
// メッセージごとの絵文字（一度探したら覚えておく。年ごと・期間ごとに数え直すときに、探し直さずに済む）。
// 絵文字になりうる文字を含まないメッセージは、覚えずにすぐ飛ばす（そのほうが速く、メモリも使わない）
const emojiCache = new WeakMap<Message, RegExpMatchArray | null>();

/** このメッセージの絵文字（なければ null） */
export function emojisOf(m: Message): RegExpMatchArray | null {
  if (m.type !== "text" || !EMOJI_HINT.test(m.content)) return null;
  let found = emojiCache.get(m);
  if (found === undefined) {
    found = textForCounting(m.content).match(EMOJI_RE);
    emojiCache.set(m, found);
  }
  return found;
}

function emojiCounts(messages: Message[]): { counts: Map<string, number>; byMonth: Map<string, number> } {
  return memoOn(messages, "emojiCounts", () => {
    const counts = new Map<string, number>();
    const byMonth = new Map<string, number>();
    let lastDate = "";
    let ym = "";
    for (const m of messages) {
      const found = emojisOf(m);
      if (!found) continue;
      for (const e of found) counts.set(e, (counts.get(e) || 0) + 1);
      if (m.date !== lastDate) {
        lastDate = m.date;
        ym = m.date.slice(0, 7);
      }
      byMonth.set(ym, (byMonth.get(ym) || 0) + found.length);
    }
    return { counts, byMonth };
  });
}

function emojiRankingRaw(messages: Message[], limit = 12): { emoji: string; count: number }[] {
  return topCounts(emojiCounts(messages).counts, limit).map(([emoji, count]) => ({ emoji, count }));
}

function topicCountsRaw(messages: Message[]) {
  const counts: Record<string, number> = Object.fromEntries(TOPIC_DEFS.map((t) => [t.key, 0]));
  let total = 0;
  for (const m of messages) {
    if (m.type !== "text") continue;
    for (let i = 0; i < TOPIC_RES.length; i++) {
      if (TOPIC_RES[i].test(m.content)) {
        counts[TOPIC_DEFS[i].key]++;
        total++;
        break;
      }
    }
  }
  return TOPIC_DEFS.map((t) => ({
    ...t,
    count: counts[t.key],
    pct: total === 0 ? 0 : Math.round((counts[t.key] / total) * 100),
  })).sort((x, y) => y.count - x.count);
}

export type TypeKey = "text" | "stamp" | "photo" | "video" | "file" | "other";
export type TypeCounts = Record<"a" | "b", Record<TypeKey, number>>;

function typeCountsRaw(messages: Message[], names: Names): TypeCounts {
  const empty = (): Record<TypeKey, number> => ({ text: 0, stamp: 0, photo: 0, video: 0, file: 0, other: 0 });
  const out: TypeCounts = { a: empty(), b: empty() };
  for (const m of messages) {
    const who = m.sender === names.a ? "a" : m.sender === names.b ? "b" : null;
    if (who) out[who][m.type] = (out[who][m.type] || 0) + 1;
  }
  return out;
}

function emojiTrendRaw(messages: Message[]): { ym: string; label: string; count: number }[] {
  return [...emojiCounts(messages).byMonth.entries()]
    .sort((x, y) => (x[0] < y[0] ? -1 : 1))
    .map(([ym, count]) => ({ ym, label: `${parseInt(ym.split("-")[1])}月`, count }));
}

export interface MonthlyStat {
  ym: string;
  total: number;
  a: number;
  b: number;
  chars: number;
  days: number;
  topDay: DayStat;
}

function monthlyStatsRaw(RAW: DayStat[]): MonthlyStat[] {
  const map = new Map<string, MonthlyStat>();
  for (const d of RAW) {
    const ym = d.date.slice(0, 7);
    let cur = map.get(ym);
    if (!cur) {
      cur = { ym, total: 0, a: 0, b: 0, chars: 0, days: 0, topDay: d };
      map.set(ym, cur);
    }
    cur.total += d.total;
    cur.a += d.a;
    cur.b += d.b;
    cur.chars += d.chars || 0;
    cur.days += 1;
    if (d.total > cur.topDay.total) cur.topDay = d;
  }
  return [...map.values()].sort((x, y) => (x.ym < y.ym ? 1 : -1));
}

export interface CalendarDay {
  date: string;
  total: number;
  weekday: number;
}

function calendarDaysRaw(RAW: DayStat[]): CalendarDay[] {
  const map = Object.fromEntries(RAW.map((d) => [d.date, d.total]));
  const start = new Date(`${RAW[0].date}T00:00:00`);
  const end = new Date(`${RAW[RAW.length - 1].date}T00:00:00`);
  const out: CalendarDay[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, "0");
    const d = String(cursor.getDate()).padStart(2, "0");
    const date = `${y}-${m}-${d}`;
    out.push({ date, total: map[date] || 0, weekday: cursor.getDay() });
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

export interface Milestone {
  type: "day" | "anniv";
  label: string;
  date?: string;
  dateObj?: Date;
}

export interface MilestoneInfo {
  distinctDays: number;
  nextTarget: number;
  isExact: boolean;
  anniversaryYears: number | null;
  achieved: Milestone[];
}

export function milestones(RAW: DayStat[]): MilestoneInfo {
  const days = RAW.length;
  const nextTarget = days % 50 === 0 && days > 0 ? days : Math.ceil((days + 1) / 50) * 50;
  const isExact = days > 0 && days % 50 === 0;
  const first = new Date(`${RAW[0].date}T00:00:00`);
  const last = new Date(`${RAW[RAW.length - 1].date}T00:00:00`);
  let anniversaryYears: number | null = null;
  const achieved: Milestone[] = [];
  for (let y = 1; y <= 20; y++) {
    const d = new Date(first);
    d.setFullYear(first.getFullYear() + y);
    if (d > last) break;
    achieved.push({ type: "anniv", label: `${y}周年`, dateObj: d });
    if (Math.abs(d.getTime() - last.getTime()) <= 3 * 864e5) anniversaryYears = y;
  }
  for (let n = 50; n <= days; n += 50) {
    achieved.push({ type: "day", label: `累計${n}日目`, date: RAW[n - 1].date });
  }
  achieved.sort((x, y) => {
    const tx = x.dateObj ? x.dateObj.getTime() : new Date(`${x.date}T00:00:00`).getTime();
    const ty = y.dateObj ? y.dateObj.getTime() : new Date(`${y.date}T00:00:00`).getTime();
    return tx - ty;
  });
  return { distinctDays: days, nextTarget, isExact, anniversaryYears, achieved };
}

export interface HotConversation {
  date: string;
  start: string;
  end: string;
  endDate: string;
  count: number;
  durMin: number;
  highlights: Message[];
}

function hypeScore(m: Message): number {
  const c = m.content;
  const marks = (c.match(HYPE_RE) || []).length + (c.match(EMOJI_RE) || []).length;
  return Math.min(4, marks) * 2 + Math.min(c.length, 40) / 10;
}

/** Finds the liveliest back-and-forth burst on or after `fromDate`. */
function hotConversationRaw(messages: Message[], fromDate: string): HotConversation | null {
  let lo = 0;
  let hi = messages.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (messages[mid].date < fromDate) lo = mid + 1;
    else hi = mid;
  }
  const bursts: { i0: number; i1: number; startT: number; lastT: number }[] = [];
  let cur: { i0: number; i1: number; startT: number; lastT: number } | null = null;
  for (let i = lo; i < messages.length; i++) {
    const t = minutesSinceEpoch(messages[i]);
    if (cur && t - cur.lastT <= 30) {
      cur.i1 = i;
      cur.lastT = t;
    } else {
      cur = { i0: i, i1: i, startT: t, lastT: t };
      bursts.push(cur);
    }
  }
  const candidates: { burst: typeof bursts[number]; n: number; base: number; ub: number }[] = [];
  // 人ごとの数は、同じ Map を使い回して数え、いちばん多い2人だけを1回なめて探す（並べ替えない）
  const bySender = new Map<string, number>();
  for (const b of bursts) {
    const n = b.i1 - b.i0 + 1;
    if (n < 6) continue;
    bySender.clear();
    for (let i = b.i0; i <= b.i1; i++) {
      const s = messages[i].sender;
      bySender.set(s, (bySender.get(s) || 0) + 1);
    }
    if (bySender.size < 2) continue;
    let top1 = 0;
    let top2 = 0;
    for (const v of bySender.values()) {
      if (v > top1) {
        top2 = top1;
        top1 = v;
      } else if (v > top2) top2 = v;
    }
    const ratio = top2 / top1;
    const dur = Math.max(1, b.lastT - b.startT);
    const base = n * (0.5 + ratio) + Math.min(dur, 120) * 0.05;
    candidates.push({ burst: b, n, base, ub: base + 6 * n });
  }
  candidates.sort((x, y) => y.ub - x.ub);
  let best: { score: number; burst: typeof bursts[number]; texts: Message[] } | null = null;
  for (const c of candidates) {
    if (best && c.ub < best.score) break;
    const b = c.burst;
    const texts: Message[] = [];
    let bonus = 0;
    for (let i = b.i0; i <= b.i1; i++) {
      const m = messages[i];
      if (m.type === "text") {
        texts.push(m);
        bonus += Math.min(4, (m.content.match(HYPE_RE) || []).length + (m.content.match(EMOJI_RE) || []).length);
      }
    }
    const score = c.base + bonus * 1.5;
    if (!best || score > best.score || (score === best.score && b.i0 < best.burst.i0)) {
      best = { score, burst: b, texts };
    }
  }
  if (!best) return null;
  const b = best.burst;
  const highlights = best.texts
    .filter((m) => m.content.trim().length >= 3 && !/https?:\/\//.test(m.content))
    .map((m, i) => ({ m, i, sc: hypeScore(m) }))
    .sort((x, y) => y.sc - x.sc)
    .slice(0, 4)
    .sort((x, y) => x.i - y.i)
    .map((x) => x.m);
  const first = messages[b.i0];
  const last = messages[b.i1];
  return {
    date: first.date,
    start: first.time,
    end: last.time,
    endDate: last.date,
    count: b.i1 - b.i0 + 1,
    durMin: Math.round(b.lastT - b.startT),
    highlights,
  };
}

export function weeklyReport(RAW_D: DayStat[]) {
  const n = RAW_D.length;
  const last7 = RAW_D.slice(Math.max(0, n - 7));
  const prev7 = RAW_D.slice(Math.max(0, n - 14), Math.max(0, n - 7));
  const sum = (arr: DayStat[]) => arr.reduce((s, d) => s + d.total, 0);
  const last7Total = sum(last7);
  const prev7Total = sum(prev7);
  return {
    last7Total,
    prev7Total,
    diff: last7Total - prev7Total,
    busiest: last7.reduce((best, d) => (d.total > best.total ? d : best), last7[0]),
    days: last7.length,
  };
}

export function rangeSummary(sliced: DayStat[]) {
  const total = sliced.reduce((s, d) => s + d.total, 0);
  const chars = sliced.reduce((s, d) => s + (d.chars || 0), 0);
  const a = sliced.reduce((s, d) => s + d.a, 0);
  const b = sliced.reduce((s, d) => s + d.b, 0);
  const peak = sliced.reduce((best, d) => (d.total > best.total ? d : best), sliced[0]);
  const low = sliced.reduce((worst, d) => (d.total < worst.total ? d : worst), sliced[0]);
  const days = Math.max(1, sliced.length);
  return {
    total,
    chars,
    a,
    b,
    avg: total / days,
    avgChars: chars / days,
    peak,
    low,
    aShare: total === 0 ? 50 : Math.round((a / total) * 100),
    days,
  };
}

export function bestWeekday(weekday: number[]): { index: number; total: number } {
  let index = 0;
  for (let i = 1; i < 7; i++) if (weekday[i] > weekday[index]) index = i;
  return { index, total: weekday[index] };
}

export function busiestHour(hours: number[]): { hour: number; total: number } {
  let hour = 0;
  for (let i = 1; i < 24; i++) if (hours[i] > hours[hour]) hour = i;
  return { hour, total: hours[hour] };
}

export function hourSegmentTotals(hours: number[]) {
  const total = hours.reduce((s, v) => s + v, 0);
  return HOUR_SEGMENTS.map((seg) => {
    const count = seg.hours.reduce<number>((s, h) => s + hours[h], 0);
    return { ...seg, count, pct: total === 0 ? 0 : Math.round((count / total) * 100) };
  });
}


// ---- 同じ配列への同じ集計は使い回す（画面を行き来しても計算し直さない） ----

export function weekdayHourMatrix(messages: Message[]): ReturnType<typeof weekdayHourMatrixRaw> {
  return memoOn(messages, "weekdayHourMatrix", () => weekdayHourMatrixRaw(messages));
}

export function lifestyle(messages: Message[], names: Names): ReturnType<typeof lifestyleRaw> {
  return memoOn(messages, `lifestyle:${names.a}\u0000${names.b}`, () => lifestyleRaw(messages, names));
}

export function replyStats(messages: Message[], names: Names): ReturnType<typeof replyStatsRaw> {
  return memoOn(messages, `replyStats:${names.a}\u0000${names.b}`, () => replyStatsRaw(messages, names));
}

export function emojiRanking(messages: Message[], limit = 12): ReturnType<typeof emojiRankingRaw> {
  return memoOn(messages, `emojiRanking:${limit}`, () => emojiRankingRaw(messages, limit));
}

export function topicCounts(messages: Message[]): ReturnType<typeof topicCountsRaw> {
  return memoOn(messages, "topicCounts", () => topicCountsRaw(messages));
}

export function typeCounts(messages: Message[], names: Names): ReturnType<typeof typeCountsRaw> {
  return memoOn(messages, `typeCounts:${names.a}\u0000${names.b}`, () => typeCountsRaw(messages, names));
}

export function emojiTrend(messages: Message[]): ReturnType<typeof emojiTrendRaw> {
  return memoOn(messages, "emojiTrend", () => emojiTrendRaw(messages));
}

/** 何件目から数えるか（日付が違っても、同じところから始まるなら同じ結果なので、覚える名前をそろえる） */
function startIndex(messages: Message[], fromDate: string): number {
  let lo = 0;
  let hi = messages.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (messages[mid].date < fromDate) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function hotConversation(messages: Message[], fromDate: string): ReturnType<typeof hotConversationRaw> {
  return memoOn(messages, `hotConversation@${startIndex(messages, fromDate)}`, () => hotConversationRaw(messages, fromDate));
}

/** 盛り上がった話をもう計算してあるか（概要で、まだなら最初の表示のあとに計算するため） */
export function hotConversationReady(messages: Message[], fromDate: string): boolean {
  return memoHas(messages, `hotConversation@${startIndex(messages, fromDate)}`);
}

export function monthlyStats(RAW: DayStat[]): ReturnType<typeof monthlyStatsRaw> {
  return memoOn(RAW, "monthlyStats", () => monthlyStatsRaw(RAW));
}

export function calendarDays(RAW: DayStat[]): ReturnType<typeof calendarDaysRaw> {
  return memoOn(RAW, "calendarDays", () => calendarDaysRaw(RAW));
}

/** 送った人を指定して（null ならふたりとも）よく使った言葉を数える。人ごとの結果も使い回す */
export function wordRankingFor(messages: Message[], sender: string | null, limit = 12): { word: string; count: number }[] {
  if (!sender) return wordRanking(messages, limit);
  return memoOn(messages, `wordRankingFor:${sender}:${limit}`, () =>
    topCounts(wordCounts(messages).bySender.get(sender) ?? EMPTY_COUNTS, limit).map(([word, count]) => ({ word, count })),
  );
}
