// いろいろなアプリの会話を、LINE の「トーク履歴」と同じ形の文章に直すための共通の部品。
// （Discord・Instagram の読み込みで使う。LINE の読み込みには手を入れない）

import type { ChatExtra, ConvStat, ReactionStat, ReactionTop } from "./types";

/** 読めない形式だったときの、画面にそのまま出せる説明つきのエラー */
export class ChatFormatError extends Error {}

export interface When {
  key: number;
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
}

export interface Row extends When {
  author: string;
  text: string;
}

/** 日時（この端末の時刻として） */
export function fromDate(dt: Date): When | null {
  if (Number.isNaN(dt.getTime())) return null;
  const y = dt.getFullYear();
  if (y < MIN_YEAR || y > MAX_YEAR) return null;
  return {
    key: dt.getTime(),
    y,
    mo: dt.getMonth() + 1,
    d: dt.getDate(),
    h: dt.getHours(),
    mi: dt.getMinutes(),
  };
}

/** 配列のはずの値を、配列として使う（壊れていて配列でなければ空の配列） */
export function arr<T>(x: T[] | null | undefined | unknown): T[] {
  return Array.isArray(x) ? (x as T[]) : [];
}

/** 読み込む年の範囲（これより前・後の日付は、壊れた値とみなす） */
export const MIN_YEAR = 1990;
export const MAX_YEAR = 2100;

export function daysInMonth(y: number, mo: number): number {
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** 書いてある時刻のまま */
export function literal(y: number, mo: number, d: number, h: number, mi: number): When | null {
  // ありえない日時（2月30日・25時など）や、極端な年は読まない
  if (!(y >= MIN_YEAR && y <= MAX_YEAR) || !(mo >= 1 && mo <= 12) || !(d >= 1 && d <= daysInMonth(y, mo)) || !(h >= 0 && h <= 23) || !(mi >= 0 && mi <= 59)) return null;
  return { key: Date.UTC(y, mo - 1, d, h, mi), y, mo, d, h, mi };
}

export function cleanName(s: string | null | undefined): string {
  // 文字以外（数や入れもの）が来ても壊れないように、文字にしてから整える
  const str = typeof s === "string" ? s : typeof s === "number" && Number.isFinite(s) ? String(s) : "";
  // 昔の Discord の名前の後ろの「#1234」や、今の「#0」は外す
  const n = str.replace(/[\r\n\t]+/g, " ").replace(/#(?:0|\d{4})$/, "").trim();
  return n || "名無し";
}

/** 添付ファイルの名前から、写真・動画・音声・ファイルを見分ける */
export function markerFor(fileName: string): string {
  const ext = (/\.([a-z0-9]+)(?:\?|$)/i.exec(fileName)?.[1] || "").toLowerCase();
  if (["png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "bmp", "avif"].includes(ext)) return "[写真]";
  if (["mp4", "mov", "webm", "mkv", "avi", "m4v"].includes(ext)) return "[動画]";
  if (["mp3", "ogg", "m4a", "wav", "aac", "flac", "opus"].includes(ext)) return "[音声メッセージ]";
  return "[ファイル]";
}

export function callText(sec: number | null): string {
  if (sec === null || sec <= 0) return "☎ 不在着信";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `☎ 通話時間 ${h}:${pad(m)}:${pad(s)}` : `☎ 通話時間 ${m}:${pad(s)}`;
}

const WEEK = "日月火水木金土";

/**
 * 行を、LINE のトーク履歴と同じ形の文章にする。
 * 1行目の「[Discord]」「[Instagram]」と3行目の注記で、parse.ts がどこから来た会話かを見分ける
 */
export type SourceTag = "Discord" | "Instagram" | "Messenger" | "X" | "Telegram" | "WhatsApp";

/** ヘッダーの、追加の集計を入れる行の始まり（LINE の読み込みはこの行を読み飛ばす） */
export const EXTRA_PREFIX = "※分析データ:";

export function toLineText(rows: Row[], title: string, source: SourceTag, note: string, extra?: ChatExtra): string {
  // 多くのアプリは古い順に並んでいるので、そのときは並べ替えない（大きなトークで速くなる）
  let sorted = true;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].key < rows[i - 1].key) {
      sorted = false;
      break;
    }
  }
  let ordered = rows;
  if (!sorted) {
    const idx = rows.map((_, i) => i);
    idx.sort((x, y) => rows[x].key - rows[y].key || x - y);
    ordered = idx.map((i) => rows[i]);
  }
  const pad = (n: number) => (n < 10 ? "0" + n : "" + n);
  const out: string[] = [
    `[${source}] ${title.replace(/[\r\n]+/g, " ")}のトーク履歴`,
    `保存日時：${new Date().toLocaleString("ja-JP")}`,
    note,
  ];
  if (extra && (extra.convs?.length || extra.reactions?.total)) out.push(EXTRA_PREFIX + JSON.stringify(extra));
  out.push("");
  let day = "";
  for (const r of ordered) {
    const d = `${r.y}/${pad(r.mo)}/${pad(r.d)}`;
    if (d !== day) {
      day = d;
      out.push(`${d}(${WEEK[new Date(r.y, r.mo - 1, r.d).getDay()]})`);
    }
    out.push(`${pad(r.h)}:${pad(r.mi)}\t${r.author}\t${r.text}`);
  }
  return out.join("\n");
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** 行の日付 "YYYY-MM-DD" */
export function rowDate(w: When): string {
  return `${w.y}-${pad2(w.mo)}-${pad2(w.d)}`;
}

/** 会話ごとの件数（Discord の「すべての会話」用）。rows は1つの会話の行 */
export function convStat(name: string, kind: string, rows: Row[]): ConvStat {
  const days: Record<string, number> = {};
  const hours = new Array<number>(24).fill(0);
  let chars = 0;
  for (const r of rows) {
    const d = rowDate(r);
    days[d] = (days[d] || 0) + 1;
    hours[r.h]++;
    if (!/^\[[^\]]+\]$/.test(r.text) && !r.text.startsWith("☎")) chars += Array.from(r.text).length;
  }
  return { name, kind, count: rows.length, chars, days, hours };
}

/** 1つのメッセージについたリアクション */
export interface ReactionItem {
  when: When;
  sender: string;
  content: string;
  list: { emoji: string; actor?: string }[];
}

/** リアクションを集計する（どのアプリからでも同じ形） */
export function reactionStat(items: ReactionItem[]): ReactionStat | undefined {
  const emojis = new Map<string, number>();
  const pairs = new Map<string, number>();
  const received = new Map<string, number>();
  const given = new Map<string, number>();
  const months: Record<string, number> = {};
  let total = 0;
  const withCount: { item: ReactionItem; n: number }[] = [];
  for (const it of items) {
    const list = it.list.filter((r) => r.emoji);
    if (!list.length) continue;
    total += list.length;
    withCount.push({ item: { ...it, list }, n: list.length });
    const ym = `${it.when.y}-${pad2(it.when.mo)}`;
    months[ym] = (months[ym] || 0) + list.length;
    received.set(it.sender, (received.get(it.sender) || 0) + list.length);
    for (const r of list) {
      emojis.set(r.emoji, (emojis.get(r.emoji) || 0) + 1);
      if (r.actor) {
        given.set(r.actor, (given.get(r.actor) || 0) + 1);
        const k = `${r.actor}\u0000${it.sender}`;
        pairs.set(k, (pairs.get(k) || 0) + 1);
      }
    }
  }
  if (!total) return undefined;
  const sorted = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  withCount.sort((a, b) => b.n - a.n || b.item.when.key - a.item.when.key);
  const top: ReactionTop[] = withCount.slice(0, 5).map(({ item }) => ({
    date: rowDate(item.when),
    time: `${pad2(item.when.h)}:${pad2(item.when.mi)}`,
    sender: item.sender,
    content: item.content.length > 120 ? `${Array.from(item.content).slice(0, 120).join("")}…` : item.content,
    reactions: item.list.slice(0, 30),
  }));
  return {
    total,
    emojis: sorted(emojis).slice(0, 30),
    pairs: sorted(pairs)
      .slice(0, 60)
      .map(([k, n]) => {
        const [a, b] = k.split("\u0000");
        return [a, b, n] as [string, string, number];
      }),
    received: sorted(received).slice(0, 30),
    given: sorted(given).slice(0, 30),
    months,
    top,
  };
}
