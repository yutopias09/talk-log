import { callText, literal, markerFor, toLineText, type Row, type When } from "./convert";

// WhatsApp の「チャットをエクスポート」で書き出した .txt（iPhone は zip の中の _chat.txt）を読む。
// 日付の書き方は端末と言語で変わる：
//   iPhone   [2023/01/05 12:34:56] 名前: 本文   [1/5/23, 12:34:56 PM] Name: text
//   Android  2023/01/05 12:34 - 名前: 本文      1/5/23, 12:34 - Name: text      05.01.23, 12:34 - Name: text

const LRM = /[‎‏‪-‮]/g;
const HAS_LRM_LINE = /[\u200e\u200f\u202a-\u202e]/;
const IOS_RE = /^\[([^\]]{6,40})\]\s(.*)$/;
const ANDROID_RE = /^(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}),?\s+([^-–]{3,20}?)\s[-–]\s(.*)$/;
const DATE_RE = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})$/;
const TIME_RE = /^(午前|午後)?\s*(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*([AaPp]\.?\s?[Mm]\.?|午前|午後)?$/;

interface Raw {
  date: [string, string, string];
  time: string;
  rest: string;
  /** 本文が見えない記号（LRM）で始まる：iPhone の書き出しのお知らせ・添付の行 */
  marked: boolean;
}

/** 1行を「日付・時刻・残り」に分ける（WhatsApp の行でなければ null） */
function splitLine(line: string): Raw | null {
  const l = HAS_LRM_LINE.test(line) ? line.replace(LRM, "") : line;
  let date = "";
  let time = "";
  let rest = "";
  const ios = IOS_RE.exec(l);
  if (ios) {
    const m = /^(\d{1,4}[./-]\d{1,2}[./-]\d{1,4}),?\s+(.+)$/.exec(ios[1].trim());
    if (!m) return null;
    [date, time, rest] = [m[1], m[2], ios[2]];
  } else {
    const a = ANDROID_RE.exec(l);
    if (!a) return null;
    [date, time, rest] = [a[1], a[2], a[3]];
  }
  const d = DATE_RE.exec(date);
  if (!d || !TIME_RE.test(time.trim())) return null;
  // 「名前: 」のすぐあとが見えない記号なら、お知らせや添付の行
  const body = line.slice(line.indexOf(": ") + 2);
  return { date: [d[1], d[2], d[3]], time: time.trim(), rest, marked: line.includes(": ") && /^[\u200e\u200f]/.test(body) };
}

/** 文章が WhatsApp の書き出しかどうか（最初のほうの行の多くが WhatsApp の形なら） */
export function looksLikeWhatsApp(text: string): boolean {
  const lines = text.slice(0, 6000).split(/\r?\n/).filter((l) => l.trim()).slice(0, 30);
  if (lines.length < 2) return false;
  let hit = 0;
  let named = 0;
  for (const l of lines) {
    const r = splitLine(l);
    if (!r) continue;
    hit++;
    if (/^[^:]{1,60}: /.test(r.rest.replace(LRM, ""))) named++;
  }
  return named >= 1 && hit >= Math.min(3, lines.length) && hit >= lines.length * 0.4;
}

const DELETED_RE = /^(?:this message was deleted|you deleted this message|このメッセージは削除されました|メッセージを削除しました)\.?$/i;
/** 名前つきで書かれることがある、暗号化などのお知らせ */
const NOTICE_RE =
  /^(?:messages (?:and calls )?(?:to this (?:group|chat) )?are (?:now )?(?:secured with )?end-to-end encrypt|messages you send to this (?:group|chat) are now secured|メッセージと通話はエンドツーエンドで暗号化|このグループに送信されるメッセージはエンドツーエンドで暗号化)/i;
/** 編集されたメッセージの最後につく印 */
const EDITED_RE = /\s*<(?:this message was edited|このメッセージは編集されました|編集済み)>\s*$/i;
const OMITTED_RE = /omitted|省略|含まれていません|メディアなし|<media omitted>/i;
const ATTACHED_RE = /<(?:attached|添付ファイル)[:：]\s*([^>]+)>/i;

function omittedMarker(text: string): string {
  if (/sticker|スタンプ|gif/i.test(text)) return "[スタンプ]";
  if (/image|photo|画像|写真/i.test(text)) return "[写真]";
  if (/video|動画/i.test(text)) return "[動画]";
  if (/audio|voice|音声|ボイス/i.test(text)) return "[音声メッセージ]";
  return "[ファイル]";
}

function attachedMarker(file: string): string {
  if (/STICKER|\.webp$/i.test(file)) return "[スタンプ]";
  if (/GIF/i.test(file)) return "[スタンプ]";
  if (/AUDIO|PTT|\.opus$/i.test(file)) return "[音声メッセージ]";
  return markerFor(file);
}

/** 通話の行（不在着信・通話時間） */
function callRow(text: string): string | null {
  if (/missed (?:voice|video|group) call|不在着信/i.test(text)) return callText(null);
  const m = /^(?:voice|video) call\.?\s*(?:(\d+)\s*(hr|hour|min|sec))?/i.exec(text) || /^(?:音声|ビデオ)通話[、,\s]*(?:(\d+)\s*(時間|分|秒))?/.exec(text);
  if (!m) return null;
  const n = +(m[1] || 0);
  const unit = m[2] || "";
  const sec = /hr|hour|時間/i.test(unit) ? n * 3600 : /min|分/i.test(unit) ? n * 60 : n;
  return callText(sec || null);
}

/** ファイル名から相手の名前（「WhatsApp Chat with 〇〇.txt」「WhatsApp Chat - 〇〇.zip」など） */
function titleFromFile(name: string): string {
  const base = name.replace(/\.(txt|zip)$/i, "").trim();
  const m =
    /WhatsApp\s*Chat\s*(?:with|-|–)\s*(.+)$/i.exec(base) ||
    /^(.+?)\s*との\s*WhatsApp/i.exec(base) ||
    /WhatsApp\s*(?:の)?\s*(?:トーク|チャット)\s*[-–]?\s*(.+)$/i.exec(base);
  return m ? m[1].trim() : "";
}

/** 本文に、お知らせ・通話・添付・削除などの言葉がふくまれるか（ふくまれなければ普通のメッセージとしてすぐ数える） */
const SPECIAL_RE = /call|通話|着信|delet|削除|encrypt|暗号化|secured|edited|編集|attached|添付|omitted|省略|含まれていません|メディア|<|>/i;
const HAS_LRM = /[\u200e\u200f\u202a-\u202e]/;

/** WhatsApp の書き出しなら、LINE の形に直して返す（違えば null） */
export function convertWhatsAppText(text: string, fileName = ""): string | null {
  if (!looksLikeWhatsApp(text)) return null;
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  // 速さのため、1通ずつの値はオブジェクトにせず配列に入れる（大きなトークでもメモリの片付けが少なくて済む）
  const P1: number[] = [];
  const P2: number[] = [];
  const P3: number[] = [];
  const H: number[] = [];
  const MI: number[] = [];
  const REST: string[] = [];
  const MARK: boolean[] = [];
  let year4 = false;
  let p1Over12 = false;
  let p2Over12 = false;
  let sep = "";
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (!line) continue;
    const r = splitLine(line);
    if (r) {
      const t = TIME_RE.exec(r.time)!;
      let h = +t[2];
      const ampm = (t[1] || t[4] || "").replace(/[.\s]/g, "").toLowerCase();
      if ((ampm === "pm" || ampm === "午後") && h < 12) h += 12;
      if ((ampm === "am" || ampm === "午前") && h === 12) h = 0;
      const [a, b, c] = r.date;
      if (a.length === 4) year4 = true;
      if (+a > 12) p1Over12 = true;
      if (+b > 12) p2Over12 = true;
      if (!sep) sep = /\d([./-])\d/.exec(line.replace(LRM, ""))?.[1] || "/";
      P1.push(+a);
      P2.push(+b);
      P3.push(+c);
      H.push(h);
      MI.push(+t[3]);
      REST.push(r.rest);
      MARK.push(r.marked);
    } else if (REST.length && line.trim()) {
      // 複数行のメッセージの続き
      REST[REST.length - 1] += " " + (HAS_LRM.test(line) ? line.replace(LRM, "") : line).trim();
    }
  }
  const order: "ymd" | "dmy" | "mdy" = year4 ? "ymd" : p1Over12 ? "dmy" : p2Over12 ? "mdy" : sep === "/" ? "mdy" : "dmy";
  const dateOf = (i: number, o: "ymd" | "dmy" | "mdy"): When | null => {
    let y: number, mo: number, d: number;
    if (o === "ymd") [y, mo, d] = [P1[i], P2[i], P3[i]];
    else if (o === "dmy") [y, mo, d] = [P3[i], P2[i], P1[i]];
    else [y, mo, d] = [P3[i], P1[i], P2[i]];
    if (y < 100) y += 2000;
    return literal(y, mo, d, H[i], MI[i]);
  };
  const rows: Row[] = [];
  const people = new Set<string>();
  for (let i = 0; i < REST.length; i++) {
    // 決めた並びで日付にならない行は、ほかの並びも試す（形式がまざったファイル）
    const when = dateOf(i, order) || dateOf(i, "ymd") || dateOf(i, "dmy") || dateOf(i, "mdy");
    if (!when) continue;
    let rest = REST[i];
    if (HAS_LRM.test(rest)) rest = rest.replace(LRM, "");
    const colon = rest.indexOf(":");
    if (colon < 1 || colon > 60) continue; // 名前のない行はお知らせ（暗号化の説明・グループの作成など）
    // 連絡先に入っていない人は「~ 名前」と書かれる
    const author = rest.slice(0, colon).replace(/^~[\s\u202f]*/, "").trim();
    let body = rest.slice(colon + 1).trim();
    if (body.indexOf("  ") >= 0 || body.indexOf("\t") >= 0) body = body.replace(/[\t ]+/g, " ");
    // ふつうのメッセージ（ほとんどの行）は、ここですぐ数える
    if (!SPECIAL_RE.test(body)) {
      // iPhone の書き出しでは、お知らせの行の本文が見えない記号（LRM）で始まる
      if (MARK[i]) continue;
      if (body) {
        rows.push({ key: when.key, y: when.y, mo: when.mo, d: when.d, h: when.h, mi: when.mi, author, text: body });
        people.add(author);
      }
      continue;
    }
    const call = callRow(body);
    if (call) {
      rows.push({ ...when, author, text: call });
      people.add(author);
      continue;
    }
    body = body.replace(EDITED_RE, "");
    if (DELETED_RE.test(body) || NOTICE_RE.test(body)) continue;
    const att = ATTACHED_RE.exec(body);
    if (att) {
      rows.push({ ...when, author, text: attachedMarker(att[1].trim()) });
      body = body.replace(ATTACHED_RE, "").trim();
    } else if (OMITTED_RE.test(body) && body.length < 60) {
      rows.push({ ...when, author, text: omittedMarker(body) });
      body = "";
    } else if (MARK[i]) {
      continue;
    }
    if (body) rows.push({ ...when, author, text: body });
    people.add(author);
  }
  if (!rows.length) return null;
  const title = titleFromFile(fileName) || [...people].slice(0, 3).join("、") || "WhatsApp";
  return toLineText(rows, title, "WhatsApp", "※WhatsAppから読み込み");
}
