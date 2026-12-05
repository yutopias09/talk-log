import { listZip } from "./zip";
import type { ChatSource } from "./types";
import { ChatFormatError } from "./convert";
import { convertDiscordJson, convertDiscordText, DISCORD_PACKAGE_RE, packageToLineText, readDiscordPackage, type PackageChannel } from "./discord";
import { convertInstagramJson, IG_HTML_MESSAGE, IG_HTML_RE, IG_THREAD_RE, readE2eeArchive, readInstagramArchive } from "./instagram";
import { convertTelegramJson, isTelegramExport, telegramArchive } from "./telegram";
import { convertWhatsAppText } from "./whatsapp";
import { readXArchive, X_DM_RE } from "./xdm";
import { readZipText } from "./zip";

// LINE 以外の会話ファイルの入り口。どのアプリのファイルかを見分けて、LINE と同じ形の文章に直す。

export type ArchiveSource = Exclude<ChatSource, "line">;
export type ChannelKind = "dm" | "group" | "server" | "request" | "other";

/** zip の中の、1つの会話 */
export interface ArchiveChannel {
  id: string;
  name: string;
  kind: ChannelKind;
  count: number;
  first: string;
  last: string;
  /** 名前を付けてもらう相手（X の DM は相手が数字の ID でしか分からない） */
  participants?: { id: string; name: string; placeholder: string; count: number; sample: string }[];
}

/** zip（Discord の公式データ・Instagram のデータ）から読んだ、会話の一覧 */
export interface ChatArchive {
  source: ArchiveSource;
  /** Discord の公式データの持ち主の名前（Instagram では空） */
  userName: string;
  /** 自分が送ったメッセージしか入っていない（Discord の公式データ） */
  ownOnly: boolean;
  channels: ArchiveChannel[];
  /** 会話を選んだあと、相手に名前を付けてもらう（X） */
  needsNames?: boolean;
  /** 選んだ会話を、LINE の形の文章にする（names は相手の ID → 付けてもらった名前） */
  toText: (channels: ArchiveChannel[], names?: Record<string, string>) => string;
}

export { ChatFormatError };

/** 1つの会話だけの文章を、一覧の形にする（選ぶ画面は出さずにそのまま開く） */
function single(source: ArchiveSource, text: string): ChatArchive {
  return {
    source,
    userName: "",
    ownOnly: false,
    channels: [{ id: "1", name: "", kind: "dm", count: 0, first: "", last: "" }],
    toText: () => text,
  };
}

/** zip を開いて、どのアプリのデータかを見分けて会話の一覧を読む */
export async function readChatArchive(file: Blob, fileName = ""): Promise<ChatArchive> {
  // 古いブラウザ（iOS 16.3 以前の Safari など）は zip を展開できない。途中で失敗して分かりにくくならないよう、先に知らせる
  if (typeof DecompressionStream === "undefined") {
    throw new ChatFormatError(
      "このブラウザは zip の展開に対応していません。iPhone なら iOS を新しくするか、「ファイル」アプリで zip を開いて、中の .json や .txt を選んでください。",
    );
  }
  const entries = await listZip(file);
  // Instagram・Facebook（Messenger）：messages/inbox/〇〇/message_1.json
  if (entries.some((e) => IG_THREAD_RE.test(e.name))) return readInstagramArchive(file, entries);
  if (entries.some((e) => IG_HTML_RE.test(e.name))) throw new ChatFormatError(IG_HTML_MESSAGE);
  // X：data/direct-messages.js
  if (entries.some((e) => X_DM_RE.test(e.name))) return readXArchive(file, entries);
  // Telegram：result.json
  const tg = entries.find((e) => /(?:^|\/)result\.json$/i.test(e.name));
  if (tg) {
    const a = telegramArchive(JSON.parse(await readZipText(file, tg)));
    if (a) return a;
  }
  // WhatsApp：_chat.txt（iPhone）や「WhatsApp Chat with 〇〇.txt」
  const wa = entries.find((e) => /(?:^|\/)_chat\.txt$/i.test(e.name)) || entries.find((e) => /whatsapp.*\.txt$/i.test(e.name));
  if (wa) {
    const text = convertWhatsAppText(await readZipText(file, wa), fileName || wa.name);
    if (text) return single("whatsapp", text);
  }
  // Discord の公式データ
  if (entries.some((e) => DISCORD_PACKAGE_RE.test(e.name))) {
    const pkg = await readDiscordPackage(file, entries);
    return {
      source: "discord",
      userName: pkg.userName,
      ownOnly: true,
      channels: pkg.channels,
      toText: (picked) => packageToLineText(pkg, picked as PackageChannel[]),
    };
  }
  // Messenger の暗号化チャット（会話ごとの JSON）
  const e2ee = await readE2eeArchive(file, entries);
  if (e2ee) return e2ee;
  throw new ChatFormatError(
    "この zip には、読み込めるメッセージが見つかりませんでした。データが複数の zip に分かれているときは、メッセージ（messages）が入っている zip を選んでください。",
  );
}

/**
 * 文章（zip ではないファイル）を読む。
 * LINE ならそのまま null、ほかのアプリの1つの会話なら LINE の形に直した文章、
 * 会話がたくさん入ったファイル（Telegram の全部の書き出し）なら会話の一覧を返す。
 * 読めない形式と分かったときは ChatFormatError
 */
export function convertChatInput(text: string, fileName = ""): string | ChatArchive | null {
  const head = text.slice(0, 600).replace(/^\uFEFF/, "").trimStart();
  if (head.startsWith("[LINE]")) return null;
  if (head.startsWith("{")) {
    let j: unknown;
    try {
      j = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      return null;
    }
    if (isTelegramExport(j)) return telegramArchive(j);
    return convertInstagramJson(j) ?? convertTelegramJson(j) ?? convertDiscordJson(j);
  }
  if (/^<(?:!DOCTYPE html|html)/i.test(head) && /instagram|_a6-g|_3-95/i.test(text.slice(0, 30000))) {
    throw new ChatFormatError(IG_HTML_MESSAGE);
  }
  const wa = convertWhatsAppText(text, fileName);
  if (wa) return wa;
  return convertDiscordText(text, fileName);
}

/** 文章だけがほしいとき（比べる画面）。会話の一覧なら、いちばん長い会話にする */
export function convertChatText(text: string, fileName = ""): string | null {
  const out = convertChatInput(text, fileName);
  if (out === null || typeof out === "string") return out;
  return out.toText(out.ownOnly ? out.channels : out.channels.slice(0, 1));
}

/** zip かどうか（先頭の4バイト） */
export async function isZipFile(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}
