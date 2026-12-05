import { useCallback, useEffect, useMemo, useState } from "react";
import {
  bestWeekday,
  busiestHour,
  hourlyTotals,
  rangeStartDate,
  rangeSummary,
  sliceByRange,
  sliceMessages,
  streakSegments,
  weekdayTotals,
  weeklyReport,
  withDeltas,
} from "./analytics";
import type { Message, ParsedChat, RangeKey } from "./types";

export type ThemeMode = "light" | "dark";
/** 明るさの設定：ライト・ダーク・端末に合わせる */
export type ThemePref = ThemeMode | "auto";

const THEME_KEY = "talklog-theme";

function systemTheme(): ThemeMode {
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function useTheme(): [ThemeMode, () => void, ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark" || saved === "auto") return saved;
    } catch {
      /* ignore */
    }
    return "auto";
  });
  const [system, setSystem] = useState<ThemeMode>(systemTheme);
  const theme: ThemeMode = pref === "auto" ? system : pref;

  // 「端末に合わせる」のときは、端末の設定が変わったらすぐ切り替える
  useEffect(() => {
    if (pref !== "auto") return;
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    if (!mq) return;
    const onChange = () => setSystem(mq.matches ? "light" : "dark");
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [pref]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#090b11" : "#f5f6fa");
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, pref);
    } catch {
      /* ignore */
    }
  }, [pref]);

  const toggle = useCallback(() => setPref(theme === "dark" ? "light" : "dark"), [theme]);
  return [theme, toggle, pref, setPref];
}

export function useChatStats(chat: ParsedChat, rangeKey: RangeKey) {
  const rawWithDelta = useMemo(() => withDeltas(chat.RAW), [chat.RAW]);
  const sliced = useMemo(() => sliceByRange(rawWithDelta, rangeKey), [rawWithDelta, rangeKey]);
  const summary = useMemo(() => rangeSummary(sliced), [sliced]);
  const hourly = useMemo(() => hourlyTotals(sliced, chat.HOURLY_BY_DAY), [sliced, chat.HOURLY_BY_DAY]);
  const weekday = useMemo(() => weekdayTotals(sliced), [sliced]);
  const streaks = useMemo(() => streakSegments(chat.RAW), [chat.RAW]);
  const weekly = useMemo(() => weeklyReport(rawWithDelta), [rawWithDelta]);
  const startDate = useMemo(() => rangeStartDate(chat.RAW, rangeKey), [chat.RAW, rangeKey]);

  const currentStreak = streaks.length ? streaks[streaks.length - 1] : null;
  const longestStreak = streaks.reduce(
    (best, s) => (s.length > best.length ? s : best),
    streaks[0] || { start: "", end: "", length: 0 },
  );
  const topStreaks = useMemo(
    () => [...streaks].sort((x, y) => y.length - x.length).slice(0, 5),
    [streaks],
  );

  const messagesInRange = useMemo(() => {
    let lo = 0;
    let hi = chat.messages.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (chat.messages[mid].date < startDate) lo = mid + 1;
      else hi = mid;
    }
    // 全期間なら配列をそのまま使う（コピーしない・トーク全体の集計結果もそのまま使い回せる）。
    // 期間でしぼるときも、同じ範囲なら同じ配列になる（ストーリーなど、ほかで同じ期間を使ったときに計算し直さない）
    return sliceMessages(chat.messages, lo, chat.messages.length);
  }, [chat.messages, startDate]);

  const trend = useMemo(
    () =>
      sliced.map((d) => ({
        label: `${parseInt(d.date.slice(5, 7), 10)}/${parseInt(d.date.slice(8, 10), 10)}`,
        value: d.total,
        title: `${parseInt(d.date.slice(5, 7), 10)}月${parseInt(d.date.slice(8, 10), 10)}日（${"日月火水木金土"[new Date(`${d.date}T00:00:00`).getDay()]}）`,
        detail: `前日比 ${d.dayDelta >= 0 ? "+" : ""}${d.dayDelta}`,
        rows: [
          { label: chat.names.a, value: `${d.a}`, color: "var(--a)" },
          { label: chat.names.b, value: `${d.b}`, color: "var(--b)" },
        ],
      })),
    [sliced, chat.names],
  );

  return {
    rawWithDelta,
    sliced,
    summary,
    hourly,
    weekday,
    streaks,
    currentStreak,
    longestStreak,
    topStreaks,
    weekly,
    startDate,
    messagesInRange,
    trend,
    peakHour: busiestHour(hourly),
    topWeekday: bestWeekday(weekday),
  };
}

/**
 * 保存した値の形を確かめる。壊れていたり、前の版の別の形だったりしたら最初の値に戻す
 * （normalize を渡すと、それで形を整える。渡さなければ、最初の値と同じ種類かだけ確かめる）
 */
function sameKind<T>(v: unknown, initial: T): v is T {
  if (typeof initial === "number") return typeof v === "number" && Number.isFinite(v);
  if (Array.isArray(initial)) return Array.isArray(v);
  if (initial && typeof initial === "object") return !!v && typeof v === "object" && !Array.isArray(v);
  return typeof v === typeof initial;
}

/** 「言葉の推移」で調べる言葉（長すぎるものは切る） */
export const TREND_WORD_MAX = 30;
export function normalizeTrendWord(v: unknown): string | undefined {
  return typeof v === "string" ? v.slice(0, TREND_WORD_MAX) : undefined;
}

export function readStored<T>(key: string, initial: T, normalize?: (v: unknown) => T | undefined): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return initial;
    const v: unknown = JSON.parse(raw);
    if (normalize) return normalize(v) ?? initial;
    return sameKind(v, initial) ? v : initial;
  } catch {
    return initial;
  }
}

export function useStoredState<T>(key: string, initial: T, normalize?: (v: unknown) => T | undefined): [T, (v: T) => void] {
  const [state, setState] = useState(() => ({ key, value: readStored(key, initial, normalize) }));
  let current = state;
  // 保存の名前が変わったら（別のトークになったときなど）、その名前で保存した値を読み直す
  if (state.key !== key) {
    current = { key, value: readStored(key, initial, normalize) };
    setState(current);
  }
  const value = current.value;
  const set = useCallback(
    (v: T) => {
      setState({ key, value: v });
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* ignore */
      }
    },
    [key],
  );
  return [value, set];
}

export function filterMessages(
  messages: Message[],
  opts: { query?: string; sender?: string | "all"; type?: string | "all" },
): Message[] {
  const q = (opts.query || "").trim().toLowerCase();
  return messages.filter((m) => {
    if (opts.sender && opts.sender !== "all" && m.sender !== opts.sender) return false;
    if (opts.type && opts.type !== "all" && m.type !== opts.type) return false;
    if (q && !m.content.toLowerCase().includes(q)) return false;
    return true;
  });
}
