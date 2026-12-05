import { readZipText, type ZipEntry } from "./zip";
import { arr, ChatFormatError, fromDate, markerFor, reactionStat, toLineText, type ReactionItem, type Row } from "./convert";
import type { ArchiveChannel, ChatArchive } from "./archive";

// X（旧Twitter）の「データのアーカイブ」の DM を読む。
// zip の中の data/direct-messages.js（グループは direct-messages-group.js）に、会話ごとのメッセージが入っている。
// 送った人は数字の ID でしか書かれていないので、名前は会話を選ぶときに付けてもらう（この端末に覚えておく）。

/** zip の中の DM のファイル（昔のアーカイブは direct-message.js、長いと -part1.js に分かれる） */
export const X_DM_RE = /(?:^|\/)direct-messages?(?:-group)?(?:-part\d+)?\.js$/i;
const X_ACCOUNT_RE = /(?:^|\/)account\.js$/i;

/** 名前を覚えておく場所（この端末の中だけ） */
const NAMES_KEY = "talklog-x-names";

// Worker の中では localStorage が使えないので、画面から渡された名前をここに置く
let memoryNames: Record<string, string> = {};

/** 画面から渡された、覚えている名前（Worker 用） */
export function setXNameStore(names: Record<string, string>): void {
  memoryNames = { ...names };
}

export function loadXNames(): Record<string, string> {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(NAMES_KEY);
      const v: unknown = raw ? JSON.parse(raw) : {};
      // 壊れていたら（文字以外が入っているなど）、使える名前だけ残す
      const out: Record<string, string> = {};
      if (v && typeof v === "object" && !Array.isArray(v)) {
        for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === "string" && k !== "__proto__") out[k] = x;
      }
      return out;
    }
  } catch {
    /* 読めなくても続ける */
  }
  return memoryNames;
}

export function saveXNames(names: Record<string, string>): void {
  memoryNames = { ...memoryNames, ...names };
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(NAMES_KEY, JSON.stringify({ ...loadXNames(), ...names }));
  } catch {
    /* 保存できなくても続ける */
  }
}

interface XMessage {
  /** createdAt を数にしたもの（並べ替えのために1回だけ計算する） */
  ts?: number;
  senderId?: string;
  recipientId?: string;
  text?: string;
  createdAt?: string;
  mediaUrls?: string[];
  urls?: { url?: string; expanded?: string }[];
  reactions?: XReaction[];
}

interface XReaction {
  senderId?: string;
  reactionKey?: string;
  emoji?: string;
  eventId?: string;
}

interface XConversation {
  dmConversation?: {
    conversationId?: string;
    messages?: {
      messageCreate?: XMessage & { id?: string };
      joinConversation?: { participantsSnapshot?: string[] };
      participantsJoin?: { userIds?: string[] };
      participantsLeave?: { userIds?: string[] };
      conversationNameUpdate?: { name?: string; createdAt?: string };
      reactionCreate?: XReaction;
    }[];
  };
}

/** window.YTD.xxx.part0 = [ ... ] の形から中身を取り出す */
function parseYtd(text: string): unknown[] {
  // 大きなファイル（数十MB）でも、文字列のコピーは1回だけにする
  const i = text.indexOf("=");
  if (i < 0) return [];
  let end = text.length;
  while (end > i && text.charCodeAt(end - 1) <= 32) end--;
  if (text.charCodeAt(end - 1) === 59) end--; // 最後の「;」
  try {
    const j = JSON.parse(text.slice(i + 1, end));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}

const REACTION: Record<string, string> = {
  like: "❤️",
  heart: "❤️",
  funny: "😂",
  laugh: "😂",
  surprised: "😮",
  wow: "😮",
  sad: "😢",
  agree: "👍",
  thumbs_up: "👍",
  disagree: "👎",
  thumbs_down: "👎",
  excited: "🔥",
  fire: "🔥",
  hot: "🔥",
};

function unescapeHtml(s: string): string {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

/** 本文の t.co のリンクを元の URL に戻す。写真・動画のリンクは本文から外す */
function cleanText(m: XMessage): string {
  let text = unescapeHtml(m.text || "");
  const expanded = new Map<string, string>();
  for (const u of arr<{ url?: string; expanded?: string }>(m.urls)) if (u && typeof u.url === "string" && typeof u.expanded === "string") expanded.set(u.url, u.expanded);
  if (text.indexOf("t.co/") >= 0) text = text.replace(/https:\/\/t\.co\/[A-Za-z0-9]+/g, (u) => expanded.get(u) ?? (m.mediaUrls?.length ? "" : u));
  if (/[\r\n\t]| {2}/.test(text)) text = text.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ");
  return text.trim();
}

function mediaMarker(url: string): string {
  if (/dm_gif/i.test(url)) return "[スタンプ]";
  return markerFor(url.split("?")[0]);
}

interface XChannel extends ArchiveChannel {
  messages: XMessage[];
  groupTitle: string;
}

export interface XArchive extends ChatArchive {
  selfId: string;
}

const shortId = (id: string) => `…${id.slice(-4)}`;

/** zip の中の X の DM の一覧を読む */
export async function readXArchive(file: Blob, entries: ZipEntry[]): Promise<ChatArchive> {
  let selfId = "";
  let selfName = "あなた";
  const accountEntry = entries.find((e) => X_ACCOUNT_RE.test(e.name));
  if (accountEntry) {
    const acc = parseYtd(await readZipText(file, accountEntry))[0] as
      | { account?: { accountId?: string; username?: string; accountDisplayName?: string } }
      | undefined;
    selfId = acc?.account?.accountId || "";
    selfName = acc?.account?.accountDisplayName || (acc?.account?.username ? `@${acc.account.username}` : "あなた");
  }

  const byConv = new Map<string, { group: boolean; messages: (XMessage & { id?: string })[]; people: Set<string>; title: string; titleAt: string; reacts: XReaction[] }>();
  for (const e of entries.filter((x) => X_DM_RE.test(x.name))) {
    const group = /group/i.test(e.name);
    for (const item of parseYtd(await readZipText(file, e)) as XConversation[]) {
      try {
        const conv = item.dmConversation;
        if (!conv?.conversationId) continue;
        const slot = byConv.get(conv.conversationId) || { group, messages: [], people: new Set<string>(), title: "", titleAt: "", reacts: [] };
        // 1対1の会話 ID は「小さいID-大きいID」
        for (const id of conv.conversationId.split("-")) if (/^\d+$/.test(id) && !group) slot.people.add(id);
        for (const m of arr<NonNullable<NonNullable<XConversation["dmConversation"]>["messages"]>[number]>(conv.messages)) {
          try {
            if (m.messageCreate) {
              slot.messages.push(m.messageCreate);
              if (m.messageCreate.senderId) slot.people.add(m.messageCreate.senderId);
              // グループでは recipientId が "0" か空
              const to = m.messageCreate.recipientId;
              if (to && to !== "0") slot.people.add(to);
            }
            for (const p of m.joinConversation?.participantsSnapshot || []) slot.people.add(p);
            for (const p of m.participantsJoin?.userIds || []) slot.people.add(p);
            for (const p of m.participantsLeave?.userIds || []) slot.people.add(p);
            // グループ名は、いちばん新しい名前を使う
            const nu = m.conversationNameUpdate;
            if (nu?.name && (nu.createdAt || "") >= slot.titleAt) {
              slot.title = nu.name;
              slot.titleAt = nu.createdAt || "";
            }
            // リアクションが、メッセージとは別の出来事として書かれていることもある
            if (m.reactionCreate) slot.reacts.push(m.reactionCreate);
          } catch {
            /* 形が想定と違う1件は飛ばして、残りを読み続ける */
          }
        }
        byConv.set(conv.conversationId, slot);
      } catch {
        /* 形が想定と違う1件は飛ばして、残りを読み続ける */
      }
    }
  }
  // 自分の ID が分からないときは、すべての会話に出てくる ID を自分とみなす
  if (!selfId && byConv.size > 1) {
    const seen = new Map<string, number>();
    for (const c of byConv.values()) for (const p of c.people) seen.set(p, (seen.get(p) || 0) + 1);
    selfId = [...seen.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  }

  const saved = loadXNames();
  const nameOf = (id: string, names: Record<string, string>) =>
    id === selfId ? selfName : names[id]?.trim() || saved[id]?.trim() || `相手${shortId(id)}`;

  const channels: XChannel[] = [];
  for (const [id, c] of byConv) {
    // 別に書かれたリアクションを、元のメッセージにつける
    if (c.reacts.length) {
      const byId = new Map(c.messages.filter((m) => m.id).map((m) => [m.id!, m]));
      for (const r of c.reacts) {
        const target = r.eventId ? byId.get(r.eventId) : undefined;
        if (target) (target.reactions ||= []).push(r);
      }
    }
    // 日時は1回だけ数にして、それで並べる（X は新しい順なので、逆にするだけで済むことが多い）
    const msgs: XMessage[] = [];
    for (const m of c.messages) {
      try {
        const ts = m.createdAt ? Date.parse(m.createdAt) : NaN;
        if (Number.isNaN(ts)) continue;
        m.ts = ts;
        msgs.push(m);
      } catch {
        /* 形が想定と違う1件は飛ばして、残りを読み続ける */
      }
    }
    if (!msgs.length) continue;
    let ascending = true;
    for (let i = 1; i < msgs.length && ascending; i++) if (msgs[i].ts! < msgs[i - 1].ts!) ascending = false;
    if (!ascending) {
      let descending = true;
      for (let i = 1; i < msgs.length && descending; i++) if (msgs[i].ts! > msgs[i - 1].ts!) descending = false;
      if (descending) msgs.reverse();
      else msgs.sort((a, b) => a.ts! - b.ts!);
    }
    const others = [...c.people].filter((p) => p !== selfId);
    const counts = new Map<string, number>();
    for (const m of msgs) counts.set(m.senderId || "", (counts.get(m.senderId || "") || 0) + 1);
    // 名前を付けるときの手がかり：相手ごとの、いちばん新しいメッセージ（後ろから探して、見つかったら終わり）
    const sample = new Map<string, string>();
    for (let i = msgs.length - 1; i >= 0 && sample.size < others.length; i--) {
      const s = msgs[i].senderId || "";
      if (s === selfId || sample.has(s)) continue;
      const t = cleanText(msgs[i]);
      if (t) sample.set(s, t);
    }
    const first = new Date(msgs[0].ts!);
    const last = new Date(msgs[msgs.length - 1].ts!);
    const fmt = (d: Date) => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
    channels.push({
      id,
      name: c.title || others.map((o) => nameOf(o, {})).join("、") || "DM",
      groupTitle: c.title,
      kind: c.group || others.length > 1 ? "group" : "dm",
      count: msgs.length,
      first: fmt(first),
      last: fmt(last),
      participants: others.map((o) => ({
        id: o,
        name: saved[o] || "",
        placeholder: `相手${shortId(o)}`,
        count: counts.get(o) || 0,
        sample: (sample.get(o) || "").slice(0, 60),
      })),
      messages: msgs,
    });
  }
  if (!channels.length) throw new ChatFormatError("この X のデータには、DM が入っていませんでした。");
  channels.sort((a, b) => b.count - a.count);

  return {
    source: "x",
    userName: selfName,
    ownOnly: false,
    needsNames: true,
    channels,
    toText: (picked, names = {}) => {
      const ch = picked[0] as XChannel;
      if (Object.keys(names).length) saveXNames(names);
      names = { ...loadXNames(), ...names };
      const rows: Row[] = [];
      const reacts: ReactionItem[] = [];
      for (const m of ch.messages) {
        try {
          const when = fromDate(new Date(m.ts ?? Date.parse(m.createdAt!)));
          if (!when) continue;
          const author = nameOf(m.senderId || "", names);
          const text = cleanText(m);
          if (text) rows.push({ ...when, author, text });
          for (const u of m.mediaUrls || []) rows.push({ ...when, author, text: mediaMarker(u) });
          if (m.reactions?.length) {
            const list = m.reactions.map((r) => ({
              emoji: r.emoji || REACTION[(r.reactionKey || "").toLowerCase()] || "👍",
              actor: r.senderId ? nameOf(r.senderId, names) : undefined,
            }));
            reacts.push({ when, sender: author, content: text || (m.mediaUrls?.length ? "（写真・動画）" : "（メッセージ）"), list });
          }
        } catch {
          /* 形が想定と違う1件は飛ばして、残りを読み続ける */
        }
      }
      if (!rows.length) throw new ChatFormatError("この会話には、読み込めるメッセージがありませんでした。");
      const title = ch.groupTitle || ch.participants!.map((p) => names[p.id]?.trim() || p.placeholder).join("、");
      const reactions = reactionStat(reacts);
      return toLineText(rows, title, "X", "※XのDMから読み込み", reactions ? { reactions } : undefined);
    },
  };
}
