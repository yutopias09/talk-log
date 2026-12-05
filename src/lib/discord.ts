import { listZip, readZipText, type ZipEntry } from "./zip";
import { arr, callText, ChatFormatError, cleanName, convStat, fromDate, literal, markerFor, reactionStat, toLineText as toLine, type ReactionItem, type Row, type When } from "./convert";
import type { ChatExtra } from "./types";

// Discord の会話ファイルを読み込むための変換。
// どの形式も、いったん LINE の「トーク履歴」と同じ形の文章に直してから、いつもの読み込みに渡す。
// （LINE の読み込みには手を入れずに済み、保存・前回のトークを開く・比較などもそのまま動く）
//
// 対応している形式
//  ・書き出しツール（DiscordChatExporter など）の JSON / CSV / TXT … 相手の発言も入っている
//  ・Discord 公式の「データをリクエスト」で届く zip（package.zip）… 自分が送ったメッセージだけ

/** 変換した文章の見出しに入れる目印（parse.ts がこれを見て「自分の発言だけ」と判断する） */
export const OWN_ONLY_MARK = "※Discordの公式データ（自分が送ったメッセージだけ）";

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * 日時の文字を読む。時差つき（+09:00 など）はその時刻のまま、
 * 世界標準時（Z / +00:00、または naiveIsUtc のとき時差なし）は、この端末の時刻に直す
 */
function parseIso(s: string, naiveIsUtc = false): When | null {
  const m = ISO_RE.exec(s.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, , tz] = m;
  const utc = tz === "Z" || tz === "+00:00" || tz === "+0000" || (!tz && naiveIsUtc);
  if (utc) return fromDate(new Date(`${y}-${mo}-${d}T${h}:${mi}:00Z`));
  return literal(+y, +mo, +d, +h, +mi);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function to24(h: number, ampm: string | undefined): number {
  if (!ampm) return h;
  const pm = /pm|午後/i.test(ampm);
  if (pm && h < 12) return h + 12;
  if (!pm && h === 12) return 0;
  return h;
}

/** 書き出しツールの TXT / 古い CSV の日時（端末の言語でいろいろな書き方がある） */
function parseLooseDate(raw: string): When | null {
  const s = raw.trim();
  const iso = parseIso(s);
  if (iso) return iso;
  let m = /^(\d{4})[/.\-年](\d{1,2})[/.\-月](\d{1,2})日?\s+(?:(午前|午後|AM|PM)\s*)?(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|午前|午後)?$/i.exec(s);
  if (m) return literal(+m[1], +m[2], +m[3], to24(+m[5], m[4] || m[7]), +m[6]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(s);
  if (m) {
    let a = +m[1];
    let b = +m[2];
    // ふつうは 月/日/年。最初が12より大きければ 日/月/年
    if (a > 12) [a, b] = [b, a];
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return literal(y, a, b, to24(+m[4], m[6]), +m[5]);
  }
  m = /^(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s,]+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(s);
  if (m) {
    const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return literal(y, mo, +m[1], to24(+m[4], m[6]), +m[5]);
  }
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})/.exec(s);
  if (m) return literal(+m[3], +m[2], +m[1], +m[4], +m[5]);
  return null;
}

/** 1行に収める（改行・タブは空白に）。Discord 独自の書き方（絵文字・メンション）を読みやすく */
function cleanContent(s: string | null | undefined): string {
  if (typeof s !== "string" || !s) return "";
  return s
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/<@!?\d+>/g, "@メンション")
    .replace(/<@&\d+>/g, "@ロール")
    .replace(/<#\d+>/g, "#チャンネル")
    .replace(/<t:\d+(?::\w)?>/g, "（日時）")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

// 書き出しツールが英語で書く、システムのお知らせ（メッセージとしては数えない）
const SYSTEM_TEXT_RE =
  /^(Pinned a message\.?|Joined the server\.?|Added .+ to the (group|thread)\.?|Removed .+ from the (group|thread)\.?|Left the (group|thread)\.?|Changed the (channel|group) (name|icon).*|Started a thread.*|This message was deleted\.?)$/i;
const CALL_TEXT_RE = /^Started a call(?: that lasted (?:([\d,]+) hours?(?:,? (?:and )?)?)?(?:([\d,]+) minutes?)?)?\.?$/i;

/** 1つのメッセージ（本文・添付・スタンプ）を、LINE の形の行にする */
function pushMessage(rows: Row[], when: When, author: string, content: string, attachments: string[], stickers: number) {
  const base = { ...when, author: cleanName(author) };
  const text = cleanContent(content);
  const call = CALL_TEXT_RE.exec(text);
  if (call) {
    const num = (v: string | undefined) => +(v || "0").replace(/,/g, "");
    const sec = (num(call[1]) * 60 + num(call[2])) * 60;
    rows.push({ ...base, text: callText(call[1] || call[2] ? sec : null) });
    return;
  }
  if (SYSTEM_TEXT_RE.test(text)) return;
  if (text) rows.push({ ...base, text });
  for (let i = 0; i < stickers; i++) rows.push({ ...base, text: "[スタンプ]" });
  for (const a of attachments) rows.push({ ...base, text: markerFor(a) });
}

function toLineText(rows: Row[], title: string, ownOnly: boolean, extra?: ChatExtra): string {
  return toLine(rows, title, "Discord", ownOnly ? OWN_ONLY_MARK : "※Discordの会話から読み込み", extra);
}

/* ------------------------------------------------------------------ */
/* 書き出しツールの JSON */

interface DceJson {
  guild?: { name?: string };
  channel?: { name?: string; type?: string; category?: string };
  messages?: {
    type?: string;
    timestamp?: string;
    callEndedTimestamp?: string | null;
    content?: string;
    author?: { name?: string; nickname?: string; isBot?: boolean };
    attachments?: { fileName?: string; url?: string }[];
    stickers?: unknown[];
    reactions?: {
      emoji?: { name?: string; id?: string | null };
      count?: number;
      users?: { name?: string; nickname?: string }[];
    }[];
  }[];
}

/** 書き出しツールのリアクション（絵文字・付けた人） */
function dceReactions(m: NonNullable<DceJson["messages"]>[number]): { emoji: string; actor?: string }[] {
  const out: { emoji: string; actor?: string }[] = [];
  for (const r of arr<NonNullable<NonNullable<DceJson["messages"]>[number]["reactions"]>[number]>(m.reactions)) {
    if (!r) continue;
    const name = r.emoji?.name || "";
    if (!name) continue;
    // サーバー独自の絵文字は :名前: で
    const emoji = r.emoji?.id ? `:${name}:` : name;
    const users = arr<{ nickname?: string; name?: string }>(r.users).map((u) => cleanName((u && (u.nickname || u.name)) || "")).filter(Boolean);
    const n = Math.max(r.count || 0, users.length);
    for (let i = 0; i < n; i++) out.push({ emoji, actor: users[i] });
  }
  return out;
}

function fromDceJson(j: DceJson): string | null {
  if (!j || !Array.isArray(j.messages) || !j.channel) return null;
  const rows: Row[] = [];
  const reacts: ReactionItem[] = [];
  for (const m of j.messages) {
    try {
      const type = m.type || "Default";
      if (m.author?.isBot) continue;
      const when = m.timestamp ? parseIso(m.timestamp) : null;
      if (!when) continue;
      const author = m.author?.nickname || m.author?.name || "";
      if (type === "Call") {
        let sec: number | null = null;
        if (m.callEndedTimestamp && m.timestamp) {
          const ms = new Date(m.callEndedTimestamp).getTime() - new Date(m.timestamp).getTime();
          if (Number.isFinite(ms)) sec = Math.round(ms / 1000);
        }
        rows.push({ ...when, author: cleanName(author), text: callText(sec) });
        continue;
      }
      if (type !== "Default" && type !== "Reply") continue;
      if (m.reactions?.length) {
        const list = dceReactions(m);
        if (list.length) reacts.push({ when, sender: cleanName(author), content: cleanContent(m.content || "") || "（写真・スタンプなど）", list });
      }
      pushMessage(
        rows,
        when,
        author,
        typeof m.content === "string" ? m.content : "",
        (Array.isArray(m.attachments) ? m.attachments : []).map((a) => (a && (a.fileName || a.url)) || "").filter((s): s is string => typeof s === "string"),
        Array.isArray(m.stickers) ? m.stickers.length : 0,
      );
    } catch {
      /* 形が想定と違う1件は飛ばして、残りを読み続ける */
    }
  }
  const isDm = /direct/i.test(j.channel.type || "") || j.guild?.name === "Direct Messages";
  const title = isDm ? j.channel.name || "Discord" : `${j.guild?.name || "Discord"} #${j.channel.name || ""}`;
  const reactions = reactionStat(reacts);
  return rows.length ? toLineText(rows, title, false, reactions ? { reactions } : undefined) : null;
}

/* ------------------------------------------------------------------ */
/* CSV（書き出しツール・公式データの両方） */

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function fromDceCsv(text: string, fileName: string): string | null {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  const head = rows.shift()?.map((h) => h.trim().toLowerCase()) || [];
  const iAuthor = head.indexOf("author");
  const iDate = head.indexOf("date");
  const iContent = head.indexOf("content");
  const iAtt = head.indexOf("attachments");
  if (iAuthor < 0 || iDate < 0 || iContent < 0) return null;
  const out: Row[] = [];
  for (const r of rows) {
    const when = r[iDate] ? parseLooseDate(r[iDate]) : null;
    if (!when) continue;
    const atts = iAtt >= 0 && r[iAtt] ? r[iAtt].split(/[,\s]+/).filter(Boolean) : [];
    pushMessage(out, when, r[iAuthor], r[iContent] || "", atts, 0);
  }
  return out.length ? toLineText(out, titleFromFileName(fileName), false) : null;
}

/* ------------------------------------------------------------------ */
/* 書き出しツールの TXT */

function fromDceTxt(text: string, fileName: string): string | null {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  let guild = "";
  let channel = "";
  const out: Row[] = [];
  let cur: { when: When; author: string; body: string[]; atts: string[]; stickers: number } | null = null;
  let section: "body" | "att" | "sticker" | "skip" = "body";
  const flush = () => {
    if (cur) pushMessage(out, cur.when, cur.author, cur.body.join(" "), cur.atts, cur.stickers);
    cur = null;
  };
  for (const line of lines) {
    if (/^={10,}$/.test(line.trim())) {
      section = "skip";
      continue;
    }
    const g = /^Guild:\s*(.*)$/.exec(line);
    if (g && !cur) {
      guild = g[1].trim();
      continue;
    }
    const ch = /^Channel:\s*(.*)$/.exec(line);
    if (ch && !cur) {
      channel = ch[1].trim();
      continue;
    }
    const head = /^\[([^\]]{6,40})\]\s+(.+)$/.exec(line);
    const when = head ? parseLooseDate(head[1]) : null;
    if (head && when) {
      flush();
      cur = { when, author: head[2].replace(/\s+\(pinned\)$/i, ""), body: [], atts: [], stickers: 0 };
      section = "body";
      continue;
    }
    if (!cur) continue;
    const t = line.trim();
    if (/^\{Attachments\}$/i.test(t)) section = "att";
    else if (/^\{Stickers\}$/i.test(t)) section = "sticker";
    else if (/^\{(Embed|Reactions|Components)\}$/i.test(t)) section = "skip";
    else if (!t) {
      if (section !== "body") section = "skip";
    } else if (section === "body") cur.body.push(t);
    else if (section === "att") cur.atts.push(t);
    else if (section === "sticker") cur.stickers++;
  }
  flush();
  // 「Direct Messages / Private / 相手」 → 相手の名前、サーバーなら「サーバー名 #チャンネル」
  const dm = /direct messages/i.test(guild);
  const chName = channel.split(" / ").pop() || channel;
  const title = guild || channel ? (dm ? chName : `${guild} #${chName}`) : titleFromFileName(fileName);
  return out.length ? toLineText(out, title, false) : null;
}

/** 書き出しツールのファイル名「サーバー - カテゴリ - チャンネル [ID].csv」から見出しを作る */
function titleFromFileName(name: string): string {
  const stem = name.replace(/\.[a-z0-9]+$/i, "");
  const base = stem.replace(/\s*\[\d+\]\s*$/, "").trim();
  const parts = base.split(" - ");
  if (base !== stem.trim() && parts.length >= 2) {
    const ch = parts[parts.length - 1];
    return /^direct messages$/i.test(parts[0]) ? ch : `${parts[0]} #${ch}`;
  }
  return base || "Discord";
}

/* ------------------------------------------------------------------ */
/* 公式データ（package.zip）の中身 */

interface PackageMessage {
  when: When;
  content: string;
  attachments: string[];
}

function packageMessagesFromJson(text: string): PackageMessage[] {
  const arr = JSON.parse(text) as { Timestamp?: string; Contents?: string; Attachments?: string }[];
  if (!Array.isArray(arr)) return [];
  const out: PackageMessage[] = [];
  for (const m of arr) {
    try {
      const when = m.Timestamp ? parseIso(m.Timestamp.replace(/(\.\d{3})\d+/, "$1"), true) : null;
      if (!when) continue;
      out.push({
        when,
        content: typeof m.Contents === "string" ? m.Contents : "",
        attachments: typeof m.Attachments === "string" ? m.Attachments.split(/\s+/).filter(Boolean) : [],
      });
    } catch {
      /* 形が想定と違う1件は飛ばして、残りを読み続ける */
    }
  }
  return out;
}

function packageMessagesFromCsv(text: string): PackageMessage[] {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  const head = rows.shift()?.map((h) => h.trim().toLowerCase()) || [];
  const iTime = head.indexOf("timestamp");
  const iContent = head.indexOf("contents");
  const iAtt = head.indexOf("attachments");
  if (iTime < 0) return [];
  const out: PackageMessage[] = [];
  for (const r of rows) {
    try {
      const when = r[iTime] ? parseIso(r[iTime].replace(/(\.\d{3})\d+/, "$1"), true) : null;
      if (!when) continue;
      out.push({
        when,
        content: iContent >= 0 ? r[iContent] || "" : "",
        attachments: iAtt >= 0 && r[iAtt] ? r[iAtt].split(/\s+/).filter(Boolean) : [],
      });
    } catch {
      /* 形が想定と違う1件は飛ばして、残りを読み続ける */
    }
  }
  return out;
}

function packageRows(messages: PackageMessage[], userName: string): Row[] {
  const rows: Row[] = [];
  for (const m of messages) pushMessage(rows, m.when, userName, m.content, m.attachments, 0);
  return rows;
}

/**
 * zip の中のこの名前のファイルがあれば、Discord の公式データ。
 * フォルダ名は Discord の言語で変わる（英語は messages/、日本語は メッセージ/）ので、名前は問わない
 */
export const DISCORD_PACKAGE_RE = /(?:^|\/)[^/]+\/c?(\d+)\/(channel\.json|messages\.json|messages\.csv)$/i;

/** channel.json の type（昔は数字、今は "DM" などの文字） */
type ChannelType = number | string | undefined;
const isDmType = (t: ChannelType) => t === 1 || t === "DM";
const isGroupType = (t: ChannelType) => t === 3 || t === "GROUP_DM";
const isGuildType = (t: ChannelType) =>
  typeof t === "number"
    ? [0, 2, 4, 5, 10, 11, 12, 13, 15, 16].includes(t)
    : typeof t === "string" && /^(GUILD_|PUBLIC_THREAD|PRIVATE_THREAD|ANNOUNCEMENT_THREAD|NEWS)/.test(t);

/** messages/index.json の DM の書き方（英語「Direct Message with 名前」、日本語「名前とのダイレクトメッセージ」） */
function dmNameFromLabel(label: string): string | null {
  const m = /^Direct Message with (.+)$/i.exec(label) || /^(.+)とのダイレクトメッセージ$/.exec(label);
  return m ? m[1] : null;
}

/** サーバーのチャンネルの書き方（英語「チャンネル in サーバー」、日本語「チャンネル, サーバー」） */
function guildFromLabel(label: string): { channel: string; guild: string } | null {
  const m = /^(.*) in (.*)$/.exec(label);
  if (m) return { channel: m[1], guild: m[2] };
  const i = label.lastIndexOf(", ");
  if (i > 0) return { channel: label.slice(0, i), guild: label.slice(i + 2) };
  return null;
}

export interface PackageChannel {
  id: string;
  name: string;
  kind: "dm" | "group" | "server" | "other";
  count: number;
  first: string;
  last: string;
  messages: PackageMessage[];
}

export interface DiscordPackage {
  userName: string;
  channels: PackageChannel[];
}

/** 公式データの zip から、自分の会話の一覧を読み出す */
export async function readDiscordPackage(file: Blob, listed?: ZipEntry[]): Promise<DiscordPackage> {
  const entries = listed || (await listZip(file));
  // チャンネルごとに、channel.json と messages.json（古いものは messages.csv）をまとめる
  const byChannel = new Map<string, { channel?: ZipEntry; json?: ZipEntry; csv?: ZipEntry }>();
  let messagesDir = "";
  for (const e of entries) {
    const m = DISCORD_PACKAGE_RE.exec(e.name);
    if (!m) continue;
    // チャンネルのフォルダが入っているフォルダ（messages/ や メッセージ/）。index.json もここにある
    if (!messagesDir) messagesDir = e.name.split("/").slice(0, -2).join("/");
    const slot = byChannel.get(m[1]) || {};
    const f = m[2].toLowerCase();
    if (f === "channel.json") slot.channel = e;
    else if (f === "messages.json") slot.json = e;
    else slot.csv = e;
    byChannel.set(m[1], slot);
  }
  if (!byChannel.size) throw new ChatFormatError("この zip には Discord のメッセージが入っていません");

  let userName = "あなた";
  const userEntry =
    entries.find((e) => /(?:^|\/)(?:account|アカウント)\/user\.json$/i.test(e.name)) ||
    entries.find((e) => /^[^/]+\/user\.json$/i.test(e.name));
  if (userEntry) {
    try {
      const u = JSON.parse(await readZipText(file, userEntry)) as { username?: string; global_name?: string };
      userName = cleanName(u.global_name || u.username || "あなた");
    } catch {
      /* 名前が読めなくても続ける */
    }
  }
  let index: Record<string, string | null> = {};
  const indexEntry = entries.find((e) => e.name === `${messagesDir}/index.json`);
  if (indexEntry) {
    try {
      index = JSON.parse(await readZipText(file, indexEntry));
    } catch {
      /* 一覧が読めなくても続ける */
    }
  }

  const channels: PackageChannel[] = [];
  for (const [id, slot] of byChannel) {
    if (!slot.json && !slot.csv) continue;
    let messages: PackageMessage[] = [];
    try {
      messages = slot.json ? packageMessagesFromJson(await readZipText(file, slot.json)) : packageMessagesFromCsv(await readZipText(file, slot.csv!));
    } catch {
      continue;
    }
    if (!messages.length) continue;
    let info: { type?: ChannelType; name?: string; guild?: { name?: string }; recipients?: unknown[] } = {};
    if (slot.channel) {
      try {
        info = JSON.parse(await readZipText(file, slot.channel));
      } catch {
        /* ignore */
      }
    }
    const raw = index[id];
    const label = typeof raw === "string" && raw !== "None" ? raw : "";
    const dmName = dmNameFromLabel(label);
    const fromLabel = guildFromLabel(label);
    let kind: PackageChannel["kind"] = "other";
    let name = label;
    if (isDmType(info.type) || (info.type === undefined && dmName)) {
      kind = "dm";
      name = cleanName(dmName ?? label) || "DM";
    } else if (isGroupType(info.type)) {
      kind = "group";
      const people = Array.isArray(info.recipients) ? info.recipients.length : 0;
      name = info.name || label || (people ? `名前のないグループDM（${people}人）` : "名前のないグループDM");
    } else if (isGuildType(info.type) || info.guild?.name || fromLabel) {
      kind = "server";
      const guild = info.guild?.name || fromLabel?.guild || "";
      const channel = info.name || fromLabel?.channel || "";
      name = guild && channel ? `${guild} #${channel}` : guild || channel || label;
    }
    if (!name || name === "None") name = `チャンネル ${id.slice(-4)}`;
    // いちばん古い日・新しい日（件数が多くても大丈夫なように、1回なめて探す）
    let lo = messages[0].when;
    let hi = messages[0].when;
    for (const m of messages) {
      if (m.when.key < lo.key) lo = m.when;
      if (m.when.key > hi.key) hi = m.when;
    }
    const fmt = (w: When) => `${w.y}/${w.mo}/${w.d}`;
    channels.push({ id, name, kind, count: messages.length, first: fmt(lo), last: fmt(hi), messages });
  }
  channels.sort((a, b) => b.count - a.count);
  return { userName, channels };
}

/** 選んだチャンネル（複数可）の自分のメッセージを、LINE の形の文章にする */
export function packageToLineText(pkg: DiscordPackage, channels: PackageChannel[]): string {
  const rows: Row[] = [];
  // まとめて分析するときは、会話ごとの件数も持っておく（「会話ランキング」の画面で使う）
  const convs = channels.length > 1 ? [] as ReturnType<typeof convStat>[] : null;
  for (const ch of channels) {
    const r = packageRows(ch.messages, pkg.userName);
    rows.push(...r);
    if (convs && r.length) convs.push(convStat(ch.name, ch.kind, r));
  }
  const title = channels.length === 1 ? channels[0].name : "Discordのすべての会話";
  return toLineText(rows, title, true, convs?.length ? { convs } : undefined);
}

/* ------------------------------------------------------------------ */

export class DiscordFormatError extends ChatFormatError {}

/** 読み込み済みの JSON が書き出しツールの形なら、LINE の形に直して返す（違えば null） */
export function convertDiscordJson(j: unknown): string | null {
  const d = j as DceJson;
  if (!d || typeof d !== "object" || !Array.isArray(d.messages) || !d.channel) return null;
  const out = fromDceJson(d);
  if (!out) throw new DiscordFormatError("Discord のファイルから、メッセージを読み取れませんでした。");
  return out;
}

/**
 * 文章が Discord の会話ファイルなら、LINE の形に直して返す。Discord でなければ null（LINE としてそのまま読む）
 */
export function convertDiscordText(text: string, fileName = ""): string | null {
  const head = text.slice(0, 600).replace(/^\uFEFF/, "").trimStart();
  if (head.startsWith("[LINE]")) return null;
  if (/^<!DOCTYPE html>/i.test(head) && /discord|chatlog/i.test(text.slice(0, 20000))) {
    throw new DiscordFormatError("Discord の HTML には対応していません。書き出しツールで「JSON」を選んで書き出したファイルを読み込んでください。");
  }
  if (head.startsWith("{")) {
    let j: unknown;
    try {
      j = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      return null;
    }
    return convertDiscordJson(j);
  }
  if (head.startsWith("[") && /"(Timestamp|Contents)"/.test(head)) {
    const messages = packageMessagesFromJson(text);
    if (!messages.length) return null;
    return toLineText(packageRows(messages, "あなた"), titleFromFileName(fileName), true);
  }
  const firstLine = head.split(/\r\n|\r|\n/, 1)[0].toLowerCase();
  if (/^"?authorid"?,"?author"?,"?date"?,"?content"?/.test(firstLine)) return fromDceCsv(text, fileName);
  if (/^"?id"?,"?timestamp"?,"?contents"?/.test(firstLine)) {
    const messages = packageMessagesFromCsv(text);
    if (!messages.length) return null;
    return toLineText(packageRows(messages, "あなた"), titleFromFileName(fileName), true);
  }
  if (/^={10,}/.test(head) && /Guild:|Channel:/.test(head)) return fromDceTxt(text, fileName);
  return null;
}
