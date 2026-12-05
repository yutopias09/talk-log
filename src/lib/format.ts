import { WEEKDAY_LABELS } from "./analytics";
import { weekdayOf } from "./parse";

// 数字の書式は作るのに時間がかかるので、1回作ったものを使い回す（toLocaleString は毎回作り直してしまう）。
// 起動を軽くするため、はじめて使うときに作る
let intFmt: Intl.NumberFormat | null = null;
const numFmts = new Map<number, Intl.NumberFormat>();

/** 整数の3桁区切り（いちばんよく使うので、Intl を通さずに速く作る） */
function groupInt(n: number): string {
  const neg = n < 0;
  let s = String(neg ? -n : n);
  if (s.length > 3) {
    let out = "";
    let i = s.length % 3 || 3;
    out = s.slice(0, i);
    for (; i < s.length; i += 3) out += "," + s.slice(i, i + 3);
    s = out;
  }
  return neg ? "-" + s : s;
}

/** 数字をそのまま3桁区切りに（小数は3桁まで。toLocaleString("ja-JP") と同じ結果） */
export function fmtPlain(n: number): string {
  if (Number.isSafeInteger(n) && !Object.is(n, -0)) return groupInt(n);
  return (intFmt ||= new Intl.NumberFormat("ja-JP")).format(n);
}

export function fmtInt(n: number): string {
  return fmtPlain(Math.round(n));
}

/**
 * 小数を digits 桁までに丸めた文字列（Intl と同じく、数のいちばん短い書き方を四捨五入する）。
 * 指数表記になる数は null
 */
function roundShortest(abs: number, digits: number): string | null {
  const s = String(abs);
  if (s.indexOf("e") >= 0) return null;
  const dot = s.indexOf(".");
  if (dot < 0) return s;
  if (s.length - dot - 1 <= digits) return s;
  const cut = dot + 1 + digits;
  const keep = (s.slice(0, dot) + s.slice(dot + 1, cut)).split("");
  if (s.charCodeAt(cut) >= 53) {
    // 5 以上なら切り上げ（くり上がりも）
    let i = keep.length - 1;
    while (i >= 0) {
      if (keep[i] === "9") {
        keep[i] = "0";
        i--;
      } else {
        keep[i] = String(+keep[i] + 1);
        break;
      }
    }
    if (i < 0) keep.unshift("1");
  }
  const intLen = keep.length - digits;
  const intPart = keep.slice(0, intLen).join("") || "0";
  const frac = keep.slice(intLen).join("").replace(/0+$/, "");
  return frac ? `${intPart}.${frac}` : intPart;
}

export function fmtNum(n: number, digits = 1): string {
  // ふつうの数は Intl を使わずに作る（Intl は最初に作るのが重い）
  if (Number.isFinite(n) && !Object.is(n, -0) && digits >= 0 && digits <= 20 && Math.abs(n) < 1e15) {
    const t = roundShortest(Math.abs(n), digits);
    if (t !== null) {
      const dot = t.indexOf(".");
      const out = groupInt(+(dot < 0 ? t : t.slice(0, dot))) + (dot < 0 ? "" : t.slice(dot));
      return n < 0 && out !== "0" ? "-" + out : n < 0 ? "-0" : out;
    }
  }
  let f = numFmts.get(digits);
  if (!f) {
    f = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
    numFmts.set(digits, f);
  }
  return f.format(n);
}

export function fmtDateShort(date: string): string {
  const [, m, d] = date.split("-");
  return `${parseInt(m, 10)}/${parseInt(d, 10)}`;
}

export function fmtDateJP(date: string): string {
  const [, m, d] = date.split("-");
  return `${parseInt(m, 10)}月${parseInt(d, 10)}日`;
}

export function fmtDateFull(date: string): string {
  const [y, m, d] = date.split("-");
  return `${y}年${parseInt(m, 10)}月${parseInt(d, 10)}日（${WEEKDAY_LABELS[weekdayOf(date)]}）`;
}

export function fmtMonth(ym: string): string {
  const [y, m] = ym.split("-");
  return `${y}年${parseInt(m, 10)}月`;
}

export function fmtWeekday(date: string): string {
  return WEEKDAY_LABELS[weekdayOf(date)];
}

export function fmtDuration(minutes: number): string {
  if (!isFinite(minutes)) return "—";
  if (minutes < 1) return "1分未満";
  if (minutes < 60) return `${Math.round(minutes)}分`;
  if (minutes < 1440) return `${(minutes / 60).toFixed(1)}時間`;
  return `${(minutes / 1440).toFixed(1)}日`;
}

export function fmtRange(start: string, end: string): string {
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  if (startYear !== endYear) {
    return `${startYear}年${fmtDateJP(start)} 〜 ${endYear}年${fmtDateJP(end)}`;
  }
  return `${fmtDateJP(start)} 〜 ${fmtDateJP(end)}`;
}

export function fmtPct(part: number, total: number): string {
  if (total === 0) return "0%";
  return `${Math.round((part / total) * 100)}%`;
}

/** Text length in the same way LINE users think of it: emoji count as one character. */
export function textLength(s: string): number {
  return Array.from(s).length;
}
