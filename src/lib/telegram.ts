import { arr, callText, ChatFormatError, fromDate, literal, markerFor, reactionStat, toLineText, type ReactionItem, type Row, type When } from "./convert";
import type { ArchiveChannel, ChannelKind, ChatArchive } from "./archive";

// Telegram Desktop の「チャット履歴をエクスポート」（形式：JSON）で書き出した result.json を読む。
// 1つの会話だけを書き出したときはその会話、「Telegramのデータをエクスポート」で全部を書き出したときは会話の一覧になる。

type TgText = string | (string | { type?: string; text?: string })[];

interface TgMessage {
  type?: string;
  date?: string;
  date_unixtime?: string;
  from?: string | null;
  actor?: string | null;
  action?: string;
  duration_seconds?: number;
  discard_reason?: string;
  text?: TgText;
  photo?: string;
  file?: string;
  media_type?: string;
  poll?: { question?: string };
  location_information?: unknown;
  reactions?: { type?: string; count?: number; emoji?: string; recent?: { from?: string }[] }[];
}

interface TgChat {
  name?: string;
  type?: string;
  id?: number;
  messages?: TgMessage[];
}

interface TgExport {
  personal_information?: { first_name?: string; last_name?: string };
  chats?: { list?: TgChat[] };
}

export function isTelegramChat(j: unknown): j is TgChat {
  const c = j as TgChat;
  if (!c || typeof c !== "object" || !Array.isArray(c.messages)) return false;
  // 書き出したときの形：日付（date か date_unixtime）と、送った人（from）か種類（type）がある
  const m = c.messages[0];
  if (!m) return typeof c.type === "string";
  return typeof m === "object" && ("date" in m || "date_unixtime" in m) && ("from" in m || "type" in m) && !("sender_name" in m);
}

export function isTelegramExport(j: unknown): j is TgExport {
  const e = j as TgExport;
  return !!e && typeof e === "object" && !!e.chats && Array.isArray(e.chats.list);
}

function flatText(t: TgText | undefined): string {
  if (!t) return "";
  if (typeof t === "string") return t;
  if (!Array.isArray(t)) return "";
  return t.map((p) => (typeof p === "string" ? p : p && typeof p.text === "string" ? p.text : "")).join("");
}

function oneLine(s: string): string {
  return s.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
}

/** "2023-08-23T19:13:20"（書き出した人の時刻）をそのまま使う。なければ date_unixtime（この端末の時刻） */
function parseDate(m: TgMessage): When | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(m.date || "");
  if (d) return literal(+d[1], +d[2], +d[3], +d[4], +d[5]);
  const unix = Number(m.date_unixtime);
  return unix > 0 ? fromDate(new Date(unix * 1000)) : null;
}

function mediaMarker(m: TgMessage): string | null {
  if (m.photo) return "[写真]";
  switch (m.media_type) {
    case "sticker":
    case "animation":
      return "[スタンプ]";
    case "voice_message":
      return "[音声メッセージ]";
    case "video_message":
    case "video_file":
      return "[動画]";
    case "audio_file":
      return "[ファイル]";
  }
  if (m.file) return markerFor(m.file);
  return null;
}

const KIND: Record<string, ChannelKind> = {
  personal_chat: "dm",
  bot_chat: "other",
  saved_messages: "other",
  private_group: "group",
  private_supergroup: "group",
  public_supergroup: "group",
  private_channel: "other",
  public_channel: "other",
};

function chatName(c: TgChat): string {
  if (c.type === "saved_messages") return "保存したメッセージ";
  const name = oneLine(c.name || "");
  if (name) return name;
  // 名前がないときは、話している人の名前
  const people = [...new Set(arr<TgMessage>(c.messages).map((m) => oneLine((m && typeof m.from === "string" && m.from) || "")).filter(Boolean))];
  return people.slice(0, 3).join("、") || "Telegram";
}

/** 1つの会話を、行とリアクションにする */
function chatRows(c: TgChat): { rows: Row[]; reacts: ReactionItem[] } {
  const rows: Row[] = [];
  const reacts: ReactionItem[] = [];
  for (const m of arr<TgMessage>(c.messages)) {
    try {
      const when = parseDate(m);
      if (!when) continue;
      if (m.type === "service") {
        // 通話だけ数える（参加・退出などのお知らせは数えない）
        if (m.action === "phone_call") {
          const missed = m.discard_reason === "missed" || m.discard_reason === "busy" || !m.duration_seconds;
          rows.push({ ...when, author: oneLine(m.actor || "") || "Telegram", text: callText(missed ? null : m.duration_seconds!) });
        }
        continue;
      }
      if (m.type && m.type !== "message") continue;
      const author = oneLine(m.from || "") || "削除されたアカウント";
      const text = oneLine(flatText(m.text));
      const marker = mediaMarker(m);
      if (marker) rows.push({ ...when, author, text: marker });
      if (m.poll?.question) rows.push({ ...when, author, text: `📊 ${oneLine(m.poll.question)}` });
      else if (m.location_information && !text) rows.push({ ...when, author, text: "[位置情報]" });
      if (text) rows.push({ ...when, author, text });
      if (m.reactions?.length) {
        const list: { emoji: string; actor?: string }[] = [];
        for (const r of m.reactions) {
          const emoji = r.type === "emoji" ? r.emoji || "" : r.type === "paid" ? "⭐" : "（カスタム絵文字）";
          const actors = arr<{ from?: string }>(r.recent).map((x) => oneLine((x && typeof x.from === "string" && x.from) || "")).filter(Boolean);
          const n = Math.max(r.count || 0, actors.length);
          for (let i = 0; i < n; i++) list.push({ emoji, actor: actors[i] });
        }
        if (list.length) reacts.push({ when, sender: author, content: text || (marker ? `（${marker.slice(1, -1)}）` : "（メッセージ）"), list });
      }
    } catch {
      /* 形が想定と違う1件は飛ばして、残りを読み続ける */
    }
  }
  return { rows, reacts };
}

function chatText(c: TgChat): string | null {
  const { rows, reacts } = chatRows(c);
  if (!rows.length) return null;
  const reactions = reactionStat(reacts);
  return toLineText(rows, chatName(c), "Telegram", "※Telegramから読み込み", reactions ? { reactions } : undefined);
}

/** 1つの会話を書き出した result.json を、LINE の形に直す（違えば null） */
export function convertTelegramJson(j: unknown): string | null {
  if (!isTelegramChat(j)) return null;
  const out = chatText(j);
  if (!out) throw new ChatFormatError("Telegram のファイルから、メッセージを読み取れませんでした。");
  return out;
}

interface TgChannel extends ArchiveChannel {
  chat: TgChat;
}

/** 全部を書き出した result.json（または 1つの会話）から、会話の一覧を作る */
export function telegramArchive(j: unknown): ChatArchive | null {
  const list = isTelegramExport(j) ? j.chats!.list! : isTelegramChat(j) ? [j] : null;
  if (!list) return null;
  const channels: TgChannel[] = [];
  list.forEach((c, i) => {
    const { rows } = chatRows(c);
    if (!rows.length) return;
    const fmt = (r: Row) => `${r.y}/${r.mo}/${r.d}`;
    const sorted = rows.slice().sort((a, b) => a.key - b.key);
    channels.push({
      id: String(c.id ?? i),
      name: chatName(c),
      kind: KIND[c.type || ""] || "other",
      count: rows.length,
      first: fmt(sorted[0]),
      last: fmt(sorted[sorted.length - 1]),
      chat: c,
    });
  });
  if (!channels.length) throw new ChatFormatError("この Telegram のデータには、読み込めるメッセージがありませんでした。");
  channels.sort((a, b) => b.count - a.count);
  const me = isTelegramExport(j) ? [j.personal_information?.first_name, j.personal_information?.last_name].filter(Boolean).join(" ") : "";
  return {
    source: "telegram",
    userName: me,
    ownOnly: false,
    channels,
    toText: (picked) => {
      const out = chatText((picked[0] as TgChannel).chat);
      if (!out) throw new ChatFormatError("この会話には、読み込めるメッセージがありませんでした。");
      return out;
    },
  };
}
