import { wordCounts } from "./analytics";
import { memoOn } from "./memo";
import type { Message, Names, ParsedChat } from "./types";

// グループトーク（3人以上）のための集計。
// 2人用の画面は「比べる2人」（names.a / names.b）の数字を出し、全員の数字はメンバー画面で出す。

/** メンバーの色（2人用の a / b とは別。トーク全体で多い順の上位5人と、その他） */
export const MEMBER_COLORS = ["var(--m1)", "var(--m2)", "var(--m3)", "var(--m4)", "var(--m5)"];

export function memberColor(chat: ParsedChat, name: string): string {
  const i = (chat.members || []).findIndex((m) => m.name === name);
  return i >= 0 && i < MEMBER_COLORS.length ? MEMBER_COLORS[i] : "var(--m-other)";
}

export function isGroup(chat: ParsedChat): boolean {
  return (chat.members?.length || 0) >= 3;
}

/**
 * 自分の発言しか入っていないトーク（Discord の公式データ）。
 * 2人を比べる表示（割合・返信の速さ・話しかけた回数など）は出さない
 */
export function isSolo(chat: ParsedChat): boolean {
  return !!chat.ownOnly && (chat.members?.length || 0) < 2;
}

/** 文中の「ふたり」をグループでは「みんな」、自分の発言だけのトークでは「あなた」にする */
export function groupWord(chat: ParsedChat): "ふたり" | "みんな" | "あなた" {
  return isGroup(chat) ? "みんな" : isSolo(chat) ? "あなた" : "ふたり";
}

export function swapFutari(text: string, chat: ParsedChat): string {
  if (isGroup(chat)) return text.replace(/ふたり/g, "みんな");
  // 自分の発言だけのトークは「あなた」（口ぐせは2人を比べるので出さない）
  if (isSolo(chat))
    return text
      .replace("、ふたりの口ぐせ", "")
      .replace("返信速度・", "")
      .replace("返信の速さ・バランスの", "")
      .replace(/ふたり/g, "あなた");
  return text;
}

/** 吹き出しの色分け：比べる2人は a / b、それ以外のメンバーは o */
export function whoClass(sender: string, names: Names): "a" | "b" | "o" {
  return sender === names.a ? "a" : sender === names.b ? "b" : "o";
}

/** その日のメッセージ数を人ごとに（比べる2人を入れ替えるときに使う） */
function daySenderCounts(messages: Message[]): Map<string, Map<string, number>> {
  return memoOn(messages, "daySenderCounts", () => {
    const out = new Map<string, Map<string, number>>();
    let day: Map<string, number> | undefined;
    let dayKey = "";
    for (const m of messages) {
      if (m.date !== dayKey) {
        dayKey = m.date;
        day = out.get(dayKey);
        if (!day) {
          day = new Map();
          out.set(dayKey, day);
        }
      }
      day!.set(m.sender, (day!.get(m.sender) || 0) + 1);
    }
    return out;
  });
}

/** 比べる2人を入れ替えたトーク（メッセージはそのまま。人ごとの日別の数だけ数え直す） */
export function withPair(chat: ParsedChat, a: string, b: string): ParsedChat {
  if (chat.names.a === a && chat.names.b === b) return chat;
  return memoOn(chat, `pair:${a}\u0000${b}`, () => {
    const counts = daySenderCounts(chat.messages);
    const RAW = chat.RAW.map((d) => {
      const m = counts.get(d.date);
      return { ...d, a: m?.get(a) || 0, b: m?.get(b) || 0 };
    });
    return { ...chat, names: { a, b }, RAW };
  });
}

export interface MemberStat {
  name: string;
  messages: number;
  share: number;
  chars: number;
  avgChars: number;
  stamps: number;
  photos: number;
  /** 0〜4時のメッセージ */
  night: number;
  /** 5〜8時のメッセージ */
  morning: number;
  /** 会話（3時間以上あいたあと）を始めた回数 */
  starts: number;
  /** ほかの人のメッセージに返すまでの時間（分）の中央値。返信が少ない人は null */
  replyMedian: number | null;
  /** 最後にメッセージを送った日 */
  lastDate: string;
}

const SESSION_GAP = 180;
const REPLY_WINDOW = 360;

export function memberStats(chat: ParsedChat): MemberStat[] {
  return memoOn(chat.messages, "memberStats", () => {
    const by = new Map<
      string,
      Omit<MemberStat, "share" | "avgChars" | "replyMedian"> & { textCount: number; replies: number[] }
    >();
    const get = (name: string) => {
      let s = by.get(name);
      if (!s) {
        s = { name, messages: 0, chars: 0, stamps: 0, photos: 0, night: 0, morning: 0, starts: 0, lastDate: "", textCount: 0, replies: [] };
        by.set(name, s);
      }
      return s;
    };
    let prev: Message | null = null;
    for (const m of chat.messages) {
      const s = get(m.sender);
      s.messages++;
      s.lastDate = m.date;
      if (m.type === "text") {
        s.textCount++;
        s.chars += m.content.length;
      } else if (m.type === "stamp") s.stamps++;
      else if (m.type === "photo" || m.type === "video") s.photos++;
      const h = (m.time.charCodeAt(0) - 48) * 10 + (m.time.charCodeAt(1) - 48);
      if (h < 5) s.night++;
      else if (h < 9) s.morning++;
      if (!prev || m.t - prev.t >= SESSION_GAP) s.starts++;
      else if (prev.sender !== m.sender && m.t - prev.t <= REPLY_WINDOW) s.replies.push(m.t - prev.t);
      prev = m;
    }
    const total = chat.messages.length || 1;
    return [...by.values()]
      .map((s) => {
        const r = s.replies.sort((x, y) => x - y);
        return {
          name: s.name,
          messages: s.messages,
          share: (s.messages / total) * 100,
          chars: s.chars,
          avgChars: s.textCount ? s.chars / s.textCount : 0,
          stamps: s.stamps,
          photos: s.photos,
          night: s.night,
          morning: s.morning,
          starts: s.starts,
          replyMedian: r.length >= 5 ? r[Math.floor(r.length / 2)] : null,
          lastDate: s.lastDate,
        };
      })
      .sort((x, y) => y.messages - x.messages);
  });
}

export interface ReplyPair {
  a: string;
  b: string;
  count: number;
}

/** だれとだれがよく話すか：前の人のメッセージに30分以内に別の人が続けた回数（2人の組ごと） */
export function replyPairs(chat: ParsedChat, limit = 8): ReplyPair[] {
  return memoOn(chat.messages, `replyPairs:${limit}`, () => {
    const counts = new Map<string, ReplyPair>();
    let prev: Message | null = null;
    for (const m of chat.messages) {
      if (prev && prev.sender !== m.sender && m.t - prev.t <= 30) {
        const [x, y] = prev.sender < m.sender ? [prev.sender, m.sender] : [m.sender, prev.sender];
        const key = `${x}\u0000${y}`;
        const c = counts.get(key);
        if (c) c.count++;
        else counts.set(key, { a: x, b: y, count: 1 });
      }
      prev = m;
    }
    return [...counts.values()].sort((p, q) => q.count - p.count).slice(0, limit);
  });
}

export interface MemberMonth {
  ym: string;
  label: string;
  /** members の順に、その月のメッセージ数 */
  counts: number[];
  other: number;
  total: number;
}

/** 月ごとの、メンバーそれぞれの割合（多い順に top 人まで。残りは「その他」） */
export function memberMonths(chat: ParsedChat, top = 5): { members: string[]; months: MemberMonth[] } {
  return memoOn(chat.messages, `memberMonths:${top}`, () => {
    const members = (chat.members || []).slice(0, top).map((m) => m.name);
    const index = new Map(members.map((n, i) => [n, i]));
    const months = new Map<string, MemberMonth>();
    for (const m of chat.messages) {
      const ym = m.date.slice(0, 7);
      let mo = months.get(ym);
      if (!mo) {
        mo = {
          ym,
          label: `${parseInt(ym.slice(0, 4), 10) % 100}/${parseInt(ym.slice(5, 7), 10)}`,
          counts: members.map(() => 0),
          other: 0,
          total: 0,
        };
        months.set(ym, mo);
      }
      const i = index.get(m.sender);
      if (i === undefined) mo.other++;
      else mo.counts[i]++;
      mo.total++;
    }
    return { members, months: [...months.values()].sort((x, y) => (x.ym < y.ym ? -1 : 1)) };
  });
}

/** メンバーそれぞれの口ぐせ（ほかの人より特によく使う言葉）。言葉の下ごしらえが済んでから呼ぶ */
export function memberSignatureWords(chat: ParsedChat, limit = 3, maxMembers = 8): { name: string; words: string[] }[] {
  return memoOn(chat.messages, `memberSignatureWords:${limit}:${maxMembers}`, () => {
    const names = (chat.members || []).slice(0, maxMembers).map((m) => m.name);
    // 言葉の回数は、ランキングと同じ数え結果を使い回す
    const wc = wordCounts(chat.messages);
    const all = wc.total;
    let grand = 0;
    for (const n of wc.words.values()) grand += n;
    const none = new Map<string, number>();
    return names.map((name) => {
      const mine = wc.bySender.get(name) ?? none;
      const n = wc.words.get(name) || 0;
      const rest = Math.max(1, grand - n);
      const scored: { w: string; score: number }[] = [];
      for (const [w, c] of mine) {
        if (c < 3) continue;
        const others = (all.get(w) || 0) - c;
        // その人の中での割合が、ほかの人の中での割合よりどれだけ高いか（少ない回数のぶれは抑える）
        const score = Math.log((c + 0.5) / (n + 1)) - Math.log((others + 0.5) / (rest + 1));
        if (score > 0.3) scored.push({ w, score: score * Math.log(1 + c) });
      }
      scored.sort((x, y) => y.score - x.score);
      return { name, words: scored.slice(0, limit).map((x) => x.w) };
    });
  });
}

/** その期間の、人ごとのメッセージ数（多い順） */
export function memberCountsIn(messages: Message[]): { name: string; count: number }[] {
  return memoOn(messages, "memberCountsIn", () => {
    const by = new Map<string, number>();
    for (const m of messages) by.set(m.sender, (by.get(m.sender) || 0) + 1);
    return [...by.entries()].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count);
  });
}
