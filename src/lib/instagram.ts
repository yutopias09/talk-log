import { readZipText, type ZipEntry } from "./zip";
import { arr, callText, ChatFormatError, fromDate, reactionStat, toLineText, type ReactionItem, type Row } from "./convert";
import type { ArchiveChannel, ChatArchive } from "./archive";
import type { ChatExtra } from "./types";

// Instagram の DM を読み込むための変換。
// 「個人情報をダウンロード」で JSON 形式を選ぶと、zip の中の
//   messages/inbox/<相手>_<番号>/message_1.json（長い会話は message_2.json …）
// に、会話ごとのメッセージが入っている。どれも LINE と同じ形の文章に直してから、いつもの読み込みに渡す。

/**
 * zip の中の会話ファイル（inbox＝ふつうのDM、message_requests＝メッセージリクエスト）。
 * フォルダ名が言語で変わっても読めるように、ファイル名 message_1.json だけで見分ける
 */
export const IG_THREAD_RE = /(?:^|\/)([^/]+)\/([^/]+)\/message_(\d+)\.json$/i;
/** HTML 形式でダウンロードしたときの会話ファイル（読めないので、JSON で取り直してもらう） */
export const IG_HTML_RE = /(?:^|\/)[^/]+\/[^/]+\/message_\d+\.html$/i;

export const IG_HTML_MESSAGE =
  "Instagramのデータが「HTML」形式でした。ダウンロードするときに形式を「JSON」にして、もう一度リクエストしてください。";

const IG_NOTE = "※InstagramのDMから読み込み";

interface IgMessage {
  sender_name?: string;
  timestamp_ms?: number;
  content?: string;
  photos?: unknown[];
  videos?: unknown[];
  audio_files?: unknown[];
  files?: unknown[];
  gifs?: unknown[];
  sticker?: unknown;
  share?: { link?: string; share_text?: string };
  call_duration?: number;
  is_unsent?: boolean;
  reactions?: { reaction?: string; actor?: string }[];
}

interface IgThread {
  participants?: { name?: string }[];
  messages?: IgMessage[];
  title?: string;
  thread_path?: string;
}

/** Instagram の会話ファイル（message_1.json）の形かどうか */
export function isInstagramThread(j: unknown): j is IgThread {
  const t = j as IgThread;
  if (!t || typeof t !== "object" || !Array.isArray(t.messages)) return false;
  const m = t.messages[0];
  // participants が無い（一部だけ取り出した）ファイルもあるので、メッセージの形で見分ける
  if (!m) return Array.isArray(t.participants);
  return typeof m === "object" && "timestamp_ms" in m && "sender_name" in m;
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

/**
 * Instagram の JSON は、日本語や絵文字の UTF-8 を 1 バイトずつ別の文字として書いている（文字化け）。
 * 0〜255 の文字だけでできていて、UTF-8 として読み直せるときは、読み直した文字にする
 */
export function fixText(s: unknown): string {
  if (typeof s !== "string") return "";
  if (!/[\u0080-ÿ]/.test(s) || /[^\u0000-ÿ]/.test(s)) return s;
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  try {
    return utf8.decode(bytes);
  } catch {
    return s;
  }
}

function oneLine(s: string): string {
  return s.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
}

// 「いいね」「リアクション」「添付ファイルを送信しました」「グループ名を変更しました」などのお知らせ。
// メッセージとしては数えない（送った人の名前・「You」「あなたが」を外してから見る）
const NOTICE_RES: RegExp[] = [
  /^liked a message\.?$/i,
  /^reacted .{1,20} to (?:your|a|their|his|her|my) message\.?$/i,
  /^(?:sent|shared) (?:an? )?(?:attachment|story|post|reel)\.?$/i,
  /^(?:started|ended|missed|joined|left) (?:an? |the )?(?:video chat|audio call|video call|call)\.?$/i,
  /^(?:video chat|audio call|video call|call) ended\.?$/i,
  /^(?:changed the group (?:name|photo)|named the group|added .{1,60} to the group|removed .{1,60} from the group|left the group|changed the (?:chat )?theme|(?:set|changed) (?:the|your|their|his|her|my) nickname|created the group)\b/i,
  /^unsent a message\.?$/i,
  /^this message (?:was unsent|has been removed)\.?$/i,
  /^メッセージに「?いいね！?」?しました。?$/,
  /^.{0,20}(?:で|に)リアクションしました。?$/,
  /^添付ファイルを送信しました。?$/,
  /^(?:ストーリーズ?|投稿|リール)を(?:シェア|送信)しました。?$/,
  /^(?:ビデオチャット|ビデオ通話|音声通話|通話)(?:を(?:開始|終了)しました|が終了しました|に応答しませんでした|を逃しました)。?$/,
  /^(?:グループ(?:名|の名前|の写真)を.{0,60}(?:変更|設定)しました|.{1,60}をグループに追加しました|.{1,60}をグループから削除しました|グループから退出しました|(?:チャットの)?テーマを変更しました|.{0,60}ニックネームを.{0,60}(?:変更|設定)しました)。?$/,
  /^(?:メッセージの)?送信を取り消しました。?$/,
];

function isNotice(text: string, sender: string): boolean {
  let t = text;
  for (const p of [`${sender} `, "You ", `${sender}さんが`, `${sender}が`, "あなたが"]) {
    if (p.trim() && t.startsWith(p)) {
      t = t.slice(p.length).trim();
      break;
    }
  }
  return NOTICE_RES.some((re) => re.test(t));
}

const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);

/** 1つの会話（分かれたファイルをまとめたもの）を、LINE の形の行にする（リアクションも集める） */
function threadRows(messages: IgMessage[], reacts?: ReactionItem[]): Row[] {
  // ファイルの中は新しい順。古い順に並べ直してから行にする
  const sorted = messages
    .filter((m) => !!m && typeof m.timestamp_ms === "number" && Number.isFinite(m.timestamp_ms))
    .sort((a, b) => (a.timestamp_ms as number) - (b.timestamp_ms as number));
  const rows: Row[] = [];
  for (const m of sorted) {
    try {
      if (m.is_unsent) continue;
      const when = fromDate(new Date(m.timestamp_ms as number));
      if (!when) continue;
      const author = oneLine(fixText(m.sender_name)) || "Instagram User";
      const base = { ...when, author };
      if (reacts && m.reactions?.length) {
        const list = m.reactions
          .map((r) => ({ emoji: oneLine(fixText(r.reaction)), actor: oneLine(fixText(r.actor)) || undefined }))
          .filter((r) => r.emoji);
        if (list.length) {
          const media = len(m.photos) ? "（写真）" : len(m.videos) ? "（動画）" : len(m.audio_files) ? "（ボイスメッセージ）" : m.sticker || len(m.gifs) ? "（スタンプ）" : m.share ? "（シェアした投稿）" : "";
          reacts.push({ when, sender: author, content: oneLine(fixText(m.content)) || media || "（メッセージ）", list });
        }
      }
      if (typeof m.call_duration === "number") {
        rows.push({ ...base, text: callText(m.call_duration) });
        continue;
      }
      // 写真・動画などは本文といっしょに送れないので、ついていれば本文（「添付ファイルを送信しました」など）は見ない
      const media =
        len(m.photos) + len(m.videos) + len(m.audio_files) + len(m.files) + len(m.gifs) + (m.sticker ? 1 : 0);
      if (media) {
        for (let i = 0; i < len(m.photos); i++) rows.push({ ...base, text: "[写真]" });
        for (let i = 0; i < len(m.videos); i++) rows.push({ ...base, text: "[動画]" });
        for (let i = 0; i < len(m.audio_files); i++) rows.push({ ...base, text: "[音声メッセージ]" });
        for (let i = 0; i < len(m.files); i++) rows.push({ ...base, text: "[ファイル]" });
        for (let i = 0; i < len(m.gifs) + (m.sticker ? 1 : 0); i++) rows.push({ ...base, text: "[スタンプ]" });
        continue;
      }
      const text = oneLine(fixText(m.content));
      if (text && !isNotice(text, author)) {
        rows.push({ ...base, text });
      } else if (m.share) {
        // 投稿やリールのシェアは、リンクを送ったのと同じに数える
        const link = oneLine(fixText(m.share.link)) || oneLine(fixText(m.share.share_text));
        rows.push({ ...base, text: link || "[ファイル]" });
      }
    } catch {
      /* 形が想定と違う1件は飛ばして、残りを読み続ける */
    }
  }
  return rows;
}

function threadTitle(t: IgThread, folder = ""): string {
  const title = oneLine(fixText(t.title));
  if (title) return title;
  const names = arr<{ name?: string }>(t.participants).map((p) => oneLine(fixText(p?.name))).filter(Boolean);
  if (names.length) return names.join("、");
  return folder.replace(/_\d+$/, "") || "Instagram";
}

type MetaTag = "Instagram" | "Messenger";
const noteFor = (tag: MetaTag) => (tag === "Messenger" ? "※MessengerのDMから読み込み" : IG_NOTE);

/** 行とリアクションを作る */
function build(messages: IgMessage[]) {
  const reacts: ReactionItem[] = [];
  const rows = threadRows(messages, reacts);
  const reactions = reactionStat(reacts);
  return { rows, extra: reactions ? { reactions } : undefined };
}

function threadText(parts: IgThread[], folder = "", tag: MetaTag = "Instagram"): string | null {
  const { rows, extra } = build(parts.flatMap((p) => p.messages || []));
  if (!rows.length) return null;
  return toLineText(rows, threadTitle(parts[0], folder), tag, noteFor(tag), extra);
}

/** 1つだけの message_1.json が Instagram か Messenger か（シェアしたリンクから推測。分からなければ Instagram） */
function guessTag(t: IgThread): MetaTag {
  for (const m of arr<IgMessage>(t.messages)) {
    try {
      const link = m.share?.link || "";
      if (/instagram\.com/i.test(link)) return "Instagram";
      if (/facebook\.com|messenger\.com|fb\.watch/i.test(link)) return "Messenger";
    } catch {
      /* 形が想定と違う1件は飛ばして、残りを読み続ける */
    }
  }
  return "Instagram";
}

/** 読み込み済みの JSON が Instagram・Messenger の会話ファイルなら、LINE の形に直して返す（違えば null） */
export function convertInstagramJson(j: unknown): string | null {
  const t = isInstagramThread(j) ? j : fromE2ee(j);
  if (!t) return null;
  const tag = isInstagramThread(j) ? guessTag(t) : "Messenger";
  const out = threadText([t], "", tag);
  if (!out) throw new ChatFormatError(`${tag} のファイルから、メッセージを読み取れませんでした。`);
  return out;
}

/* ---- Messenger のエンドツーエンド暗号化チャット（アプリの「安全なストレージ」から書き出した JSON） ---- */

interface E2eeThread {
  participants?: string[];
  threadName?: string;
  messages?: {
    senderName?: string;
    timestamp?: number;
    text?: string;
    isUnsent?: boolean;
    media?: { uri?: string }[];
    reactions?: { actor?: string; reaction?: string }[];
  }[];
}

export function isE2eeThread(j: unknown): j is E2eeThread {
  const t = j as E2eeThread;
  if (!t || typeof t !== "object" || !Array.isArray(t.messages)) return false;
  const m = t.messages[0];
  return !!m && "senderName" in m && "timestamp" in m;
}

/** 新しい形を、Instagram と同じ形に直す */
function fromE2ee(j: unknown): IgThread | null {
  if (!isE2eeThread(j)) return null;
  return {
    title: j.threadName,
    participants: (Array.isArray(j.participants) ? j.participants : []).map((name) => ({ name })),
    messages: (Array.isArray(j.messages) ? j.messages : []).filter((m) => !!m && typeof m === "object").map((m) => {
      const out: IgMessage = {
        sender_name: m.senderName,
        timestamp_ms: m.timestamp,
        content: m.text,
        is_unsent: m.isUnsent,
        reactions: m.reactions,
      };
      for (const media of Array.isArray(m.media) ? m.media : []) {
        if (!media || typeof media.uri !== "string") continue;
        const uri = media.uri.toLowerCase();
        const key = /\.(mp4|mov|webm)$/.test(uri) ? "videos" : /\.(m4a|aac|ogg|opus|mp3|wav)$/.test(uri) ? "audio_files" : /\.(jpe?g|png|heic|webp|gif)$/.test(uri) ? "photos" : "files";
        ((out[key] ||= []) as unknown[]).push(media);
      }
      return out;
    }),
  };
}

interface IgChannel extends ArchiveChannel {
  rows: Row[];
  extra?: ChatExtra;
}

function ymd(r: Row): string {
  return `${r.y}/${r.mo}/${r.d}`;
}

function toChannel(id: string, parts: IgThread[], folder: string, box: string): IgChannel | null {
  // 一覧の件数を分析と同じにするため、ここで行にしておく（選んだときはこの行をそのまま使う）
  const { rows, extra } = build(parts.flatMap((p) => p.messages || []));
  if (!rows.length) return null;
  const people = arr(parts[0].participants).length;
  return {
    id,
    name: threadTitle(parts[0], folder),
    kind: /request|リクエスト/i.test(box) ? "request" : people > 2 ? "group" : "dm",
    count: rows.length,
    first: ymd(rows[0]),
    last: ymd(rows[rows.length - 1]),
    rows,
    extra,
  };
}

function archiveOf(tag: MetaTag, channels: IgChannel[]): ChatArchive {
  channels.sort((a, b) => b.count - a.count);
  return {
    source: tag === "Messenger" ? "messenger" : "instagram",
    userName: "",
    ownOnly: false,
    channels,
    toText: (picked) => {
      const ch = picked[0] as IgChannel;
      return toLineText(ch.rows, ch.name, tag, noteFor(tag), ch.extra);
    },
  };
}

/** zip の中の Instagram（または Facebook の Messenger）の会話の一覧を読む */
export async function readInstagramArchive(file: Blob, entries: ZipEntry[]): Promise<ChatArchive> {
  const tag: MetaTag = entries.some((e) => /facebook|messenger/i.test(e.name)) && !entries.some((e) => /instagram/i.test(e.name)) ? "Messenger" : "Instagram";
  const byThread = new Map<string, { folder: string; box: string; files: ZipEntry[] }>();
  for (const e of entries) {
    const m = IG_THREAD_RE.exec(e.name);
    if (!m) continue;
    // 同じ会話が inbox・archived_threads・e2ee_cutover に分かれて入っていることがあるので、会話のフォルダ名でまとめる
    const key = m[2];
    const slot = byThread.get(key) || { folder: m[2], box: m[1].toLowerCase(), files: [] };
    if (!/request|リクエスト/i.test(m[1])) slot.box = m[1].toLowerCase();
    slot.files.push(e);
    byThread.set(key, slot);
  }
  const channels: IgChannel[] = [];
  for (const [key, slot] of byThread) {
    const parts: IgThread[] = [];
    for (const e of slot.files) {
      try {
        const j = JSON.parse(await readZipText(file, e));
        if (isInstagramThread(j)) parts.push(j);
      } catch {
        /* 読めないファイルは飛ばす */
      }
    }
    if (!parts.length) continue;
    const ch = toChannel(key, parts, slot.folder, slot.box);
    if (ch) channels.push(ch);
  }
  if (!channels.length) throw new ChatFormatError(`この zip の ${tag} のデータには、読み込めるメッセージがありませんでした。`);
  return archiveOf(tag, channels);
}

/** zip の中の、Messenger の暗号化チャットの JSON（「名前_番号.json」）を読む。なければ null */
export async function readE2eeArchive(file: Blob, entries: ZipEntry[]): Promise<ChatArchive | null> {
  // 同じ会話が複数のファイルに分かれていることがあるので、会話の名前と参加者でまとめる
  const groups = new Map<string, { name: string; threads: IgThread[] }>();
  const jsons = entries.filter((e) => /\.json$/i.test(e.name) && e.size < 200 * 1024 * 1024).slice(0, 1000);
  for (const e of jsons) {
    try {
      const raw = JSON.parse(await readZipText(file, e));
      const t = fromE2ee(raw);
      if (!t) continue;
      const key = `${(raw as E2eeThread).threadName || ""}|${[...((raw as E2eeThread).participants || [])].sort().join(",")}`;
      const g = groups.get(key) || { name: e.name.split("/").pop()!.replace(/(?:_\d+)?\.json$/i, ""), threads: [] };
      g.threads.push(t);
      groups.set(key, g);
    } catch {
      /* 読めないファイルは飛ばす */
    }
  }
  const channels: IgChannel[] = [];
  for (const [key, g] of groups) {
    const ch = toChannel(key, g.threads, g.name, "");
    if (ch) channels.push(ch);
  }
  return channels.length ? archiveOf("Messenger", channels) : null;
}
