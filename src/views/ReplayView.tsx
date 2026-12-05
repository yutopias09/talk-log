import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Card, CardHead, Segmented } from "../components/ui";
import { playPop } from "../lib/feedback";
import { fmtDateJP, fmtInt } from "../lib/format";
import { addDays } from "../lib/parse";
import { useStoredState } from "../lib/useStats";
import type { BaseViewProps } from "./types";
import { whoClass } from "../lib/group";
import type { Message, Names } from "../lib/types";

type PeriodKey = "day" | "w1" | "w2" | "m1" | "all";
type SpeedKey = "s1" | "s2" | "s3" | "s4";

const PERIODS: { key: PeriodKey; label: string; days: number }[] = [
  { key: "day", label: "1日", days: 1 },
  { key: "w1", label: "1週間", days: 7 },
  { key: "w2", label: "2週間", days: 14 },
  { key: "m1", label: "1ヶ月", days: 30 },
  { key: "all", label: "全期間", days: Infinity },
];

// ms = 1件あたりの間隔。期間に関係なく、どの期間でも同じ速さで再生する
const SPEEDS: { key: SpeedKey; label: string; ms: number }[] = [
  { key: "s1", label: "ゆっくり", ms: 1200 },
  { key: "s2", label: "ふつう", ms: 700 },
  { key: "s3", label: "はやい", ms: 400 },
  { key: "s4", label: "超はやい", ms: 100 },
];

/** 画面に並べるのは直近のこの件数まで（全期間でも重くならないように） */
const WINDOW = 150;
/** 「超はやい」のように1件の間隔がこれ以下なら、1つずつの動きの演出を省く（1秒に何件も流れるので見えない） */
const RUSH_MS = 150;
/**
 * 吹き出しは20件ずつの「かたまり」に入れて並べる。新しい1件を足したときに計算し直すのが、
 * いちばん下のかたまり（20件まで）だけで済むので、何件並んでいても足す速さが変わらない。
 * 古いものも、かたまりごと上から消す（1件ずつ消すと、残り全部が上にずれて毎回描き直しになるため）
 */
const CHUNK = 20;
/** これより短い間隔は「はやい」扱い（吹き出しの出かたを短くする） */
const FAST_MS = 400;

/**
 * 吹き出し1つぶんの部品を作る。
 * 再生中は、React で画面全体を作り直さずに、新しく出す吹き出しだけをこうして足していく
 * （1秒に10件出す「超はやい」でも、毎回150個の吹き出しを作り直さないので軽い）。
 * 文字は textContent で入れるので、メッセージの中身が HTML として解釈されることはない。
 */
function bubbleEl(m: Message, names: Names, animate: boolean): HTMLDivElement {
  const b = document.createElement("div");
  b.className = `bubble ${whoClass(m.sender, names)}${animate ? " replay-in" : ""}`;
  const meta = document.createElement("div");
  meta.className = "bubble-meta";
  const who = document.createElement("span");
  who.textContent = m.sender;
  const time = document.createElement("span");
  time.textContent = m.time;
  meta.append(who, time);
  const body = document.createElement("span");
  if (m.type !== "text") body.className = "msg-type";
  body.textContent = m.content;
  b.append(meta, body);
  return b;
}

function dayLabelEl(text: string): HTMLDivElement {
  const d = document.createElement("div");
  d.className = "replay-day-label";
  d.textContent = text;
  return d;
}

function lowerBound(arr: { date: string }[], date: string): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].date < date) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** トークがある日のうち、v と同じ日か、その前でいちばん近い日（なければ次の日） */
function nearestDay(days: string[], v: string): string {
  let lo = 0;
  let hi = days.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (days[mid] <= v) lo = mid + 1;
    else hi = mid;
  }
  return days[lo - 1] ?? days[0] ?? v;
}

function fmtEta(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}分${s % 60 ? `${s % 60}秒` : ""}`;
  return `${Math.floor(m / 60)}時間${m % 60}分`;
}

export function ReplayView({ chat }: BaseViewProps) {
  const { messages, names } = chat;
  const days = useMemo(() => {
    const out: string[] = [];
    for (const m of messages) if (out[out.length - 1] !== m.date) out.push(m.date);
    return out;
  }, [messages]);
  const [day, setDay] = useState(() => days[days.length - 1] || "");
  const [period, setPeriod] = useStoredState<PeriodKey>("talklog-replay-period", "day", (v) =>
    PERIODS.some((p) => p.key === v) ? (v as PeriodKey) : undefined,
  );
  const [speed, setSpeed] = useStoredState<SpeedKey>("talklog-replay-speed", "s2", (v) =>
    SPEEDS.some((s) => s.key === v) ? (v as SpeedKey) : undefined,
  );
  const [sound, setSound] = useStoredState<boolean>("talklog-replay-sound", true);
  // 止まっているときの位置（ボタンの文字などに使う）。再生中は indexRef だけを進め、画面は直接書き換える
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef(0);

  const periodDef = PERIODS.find((p) => p.key === period) || PERIODS[0];
  const speedDef = SPEEDS.find((s) => s.key === speed) || SPEEDS[1];

  // 選んだ日を「最後の日」として、期間ぶんさかのぼったメッセージを再生する
  const startDate = periodDef.days === Infinity ? days[0] || "" : addDays(day, -(periodDef.days - 1));
  const list = useMemo(() => {
    if (!day) return [];
    const from = lowerBound(messages, startDate);
    const to = lowerBound(messages, addDays(day, 1));
    return messages.slice(from, to);
  }, [messages, startDate, day]);
  const single = periodDef.key === "day";

  /* ---------- 吹き出しの舞台（React を通さずに、足す・消すだけをする） ---------- */
  const chunks = useRef<{ el: HTMLDivElement; count: number }[]>([]); // 並んでいるかたまり（上から順）
  const shownCount = useRef(0); // 並んでいる件数
  const drawn = useRef(0); // 画面に出し終えた件数
  const omitRef = useRef<HTMLDivElement | null>(null); // 「これより前の◯件は省略」
  const stickRef = useRef(true); // いちばん下を見ているか（上へ戻って読んでいるときは、勝手に下へ動かさない）
  const listRef = useRef(list);
  listRef.current = list;
  const namesRef = useRef(names);
  namesRef.current = names;

  const toBottom = (el: HTMLElement) => {
    el.scrollTop = el.scrollHeight;
  };

  const setOmitted = (el: HTMLElement, n: number) => {
    if (n > 0) {
      if (!omitRef.current) {
        omitRef.current = dayLabelEl("");
        el.prepend(omitRef.current);
      }
      omitRef.current.textContent = `これより前の ${fmtInt(n)} 件は省略しています`;
    } else if (omitRef.current) {
      omitRef.current.remove();
      omitRef.current = null;
    }
  };

  /** list[i] を1件足す（日付が変わったら日付の札も）。いちばん下のかたまりがいっぱいなら、新しいかたまりを作る */
  const addOne = (el: HTMLElement, i: number, animate: boolean) => {
    const l = listRef.current;
    const m = l[i];
    const prev = i > 0 ? l[i - 1] : null;
    let last = chunks.current[chunks.current.length - 1];
    if (!last || last.count >= CHUNK) {
      last = { el: document.createElement("div"), count: 0 };
      last.el.className = "replay-chunk";
      el.append(last.el);
      chunks.current.push(last);
    }
    if (!prev || prev.date !== m.date) last.el.append(dayLabelEl(fmtDateJP(m.date)));
    last.el.append(bubbleEl(m, namesRef.current, animate));
    last.count++;
    shownCount.current++;
  };

  /** 位置 upto までの状態に、舞台をまるごと作り直す（止めたとき・最初からのとき・期間を変えたとき） */
  const rebuild = useCallback((upto: number) => {
    const el = stageRef.current;
    if (!el) return;
    el.textContent = "";
    omitRef.current = null;
    chunks.current = [];
    shownCount.current = 0;
    const l = listRef.current;
    if (upto <= 0) {
      const empty = document.createElement("div");
      empty.className = "chart-empty";
      empty.textContent = l.length ? "「再生」を押すと、会話が1通ずつ流れます。" : "この期間にはメッセージがありません。";
      el.append(empty);
      drawn.current = 0;
      return;
    }
    const from = Math.max(0, upto - WINDOW);
    setOmitted(el, from);
    for (let i = from; i < upto; i++) addOne(el, i, false);
    drawn.current = upto;
    stickRef.current = true;
    toBottom(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 再生中：まだ出していない分だけを足し、古いものを消す（scroll=false なら、下へ送るのは呼ぶ側がまとめて行う） */
  const advance = (upto: number, scroll = true) => {
    const el = stageRef.current;
    if (!el) return;
    if (drawn.current === 0 && el.firstElementChild?.classList.contains("chart-empty")) el.textContent = "";
    // 一度にたくさん進んだとき（画面が裏に回っていた間など）は、最後の WINDOW 件だけを足す
    let start = drawn.current;
    if (upto - start > WINDOW) {
      rebuild(upto);
      return;
    }
    for (let i = start; i < upto; i++) addOne(el, i, upto - i <= 3);
    drawn.current = upto;
    // 多すぎる分を、いちばん上のかたまりごと消す
    let trimmed = false;
    while (chunks.current.length > 1 && shownCount.current - chunks.current[0].count >= WINDOW) {
      const g = chunks.current.shift()!;
      g.el.remove();
      shownCount.current -= g.count;
      trimmed = true;
    }
    if (trimmed) {
      start = upto - shownCount.current;
      setOmitted(el, start);
    }
    if (scroll && stickRef.current) toBottom(el);
  };

  /* ---------- 再生中に毎回変わる数字（これも React を通さずに書き換える） ---------- */
  const countRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const nowRef = useRef<HTMLSpanElement>(null);
  const etaRef = useRef<HTMLSpanElement>(null);
  const speedMsRef = useRef(speedDef.ms);
  speedMsRef.current = speedDef.ms;
  const singleRef = useRef(single);
  singleRef.current = single;
  const readouts = useCallback((i: number, text = true) => {
    const l = listRef.current;
    const n = l.length;
    if (barRef.current) barRef.current.style.transform = `scaleX(${n ? Math.min(1, i / n) : 0})`;
    if (!text) return;
    if (countRef.current) countRef.current.textContent = `${fmtInt(Math.min(i, n))} / ${fmtInt(n)}`;
    const cur = i > 0 ? l[i - 1] : null;
    if (nowRef.current) nowRef.current.textContent = cur ? `${singleRef.current ? "" : `${fmtDateJP(cur.date)} `}${cur.time}` : "—";
    if (etaRef.current) etaRef.current.textContent = i >= n ? "—" : fmtEta((n - i) * speedMsRef.current);
  }, []);

  // 期間・日付が変わったら、最初の状態に戻す（再生中に変えたときも、止めて最初から）
  const justReset = useRef(false);
  useLayoutEffect(() => {
    justReset.current = true;
    indexRef.current = 0;
    setIndex(0);
    setPlaying(false);
    rebuild(0);
  }, [list, names, rebuild]);

  // 画面を作り直したあと（スピードを変えたときなど）も、数字はいまの位置に合わせる
  useLayoutEffect(() => {
    readouts(indexRef.current);
  });

  // 再生ループ：1件ずつ同じ間隔で出し、出すたびに「しゅぽっ」
  const soundRef = useRef(sound);
  soundRef.current = sound;
  useEffect(() => {
    // 期間を変えた直後は、止める指示が届く前の古い「再生中」で1件進んでしまわないようにする
    const reset = justReset.current;
    justReset.current = false;
    if (!playing || reset) return;
    const ms = speedDef.ms;
    const fast = ms <= FAST_MS;
    const rush = ms <= RUSH_MS;
    stageRef.current?.classList.toggle("fast", fast);
    stageRef.current?.classList.toggle("rush", rush);
    barRef.current?.parentElement?.classList.toggle("rush", rush);
    // 次の1件を出す時刻まで眠って待つ（毎コマ起きて確かめると、何もない間も画面の更新が走り続けて重い）。
    // 時刻は「始めた時刻＋間隔×件数」で決めるので、待ち時間の誤差がたまってずれていくことはない
    const t0 = performance.now();
    const first = indexRef.current;
    let timer = 0;
    // 画面の書き換え（下へ送る・数字）は、次のコマでまとめて1回だけ行う（位置の計算が1コマ1回で済む）。
    // 数字の文字は、速いときは0.25秒ごと。進み具合の棒は毎回（伸び縮みだけなので計算がいらない）
    let raf = 0;
    let lastText = 0;
    const flush = () => {
      raf = 0;
      const now = performance.now();
      const text = !rush || now - lastText >= 250 || indexRef.current >= listRef.current.length;
      if (text) lastText = now;
      readouts(indexRef.current, text);
      const el = stageRef.current;
      if (el && stickRef.current) toBottom(el);
    };
    const tick = () => {
      const l = listRef.current;
      // 裏に回っていた間などで時間が大きく空いたら、そのぶんをまとめて進める（画面に出すのは最後の分だけ）
      const due = Math.min(l.length, first + 1 + Math.floor((performance.now() - t0) / ms));
      if (due > indexRef.current) {
        indexRef.current = due;
        advance(due, false);
        if (!raf) raf = requestAnimationFrame(flush);
        const m = l[due - 1];
        if (soundRef.current && m) playPop(m.sender !== namesRef.current.a, fast);
      }
      if (indexRef.current >= l.length) {
        setIndex(indexRef.current);
        setPlaying(false);
        return;
      }
      const next = t0 + (indexRef.current - first) * ms;
      timer = window.setTimeout(tick, Math.max(0, next - performance.now()));
    };
    tick(); // 押した直後に1件目を出す
    return () => {
      clearTimeout(timer);
      // まだ画面に反映していない分があれば、いま反映する
      if (raf) {
        cancelAnimationFrame(raf);
        flush();
      }
      // 止めたら、ボタンの文字などのためにいまの位置を React に知らせる
      setIndex(indexRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speedDef.ms, list]);

  const rangeLabel = single ? fmtDateJP(day) : `${fmtDateJP(list[0]?.date || startDate)} 〜 ${fmtDateJP(day)}`;

  const restart = () => {
    setPlaying(false);
    indexRef.current = 0;
    setIndex(0);
    rebuild(0);
    readouts(0);
  };
  return (
    <div className="stack">
      <div className="grid grid-main">
        <Card>
          <CardHead
            title="トーク再生"
            sub={day ? `${rangeLabel}・${fmtInt(list.length)}件` : "日付を選んでください"}
            icon="play"
            right={
              <label className="row" style={{ gap: 6 }}>
                <span className="small muted">{single ? "日付" : "この日まで"}</span>
                {/* 日付は、選ぶとカレンダーが出る入力にする（日数ぶんの選択肢を毎回作らないので軽い）。
                    トークがない日を選んだときは、その前のトークがある日に合わせる */}
                <input
                  className="input"
                  type="date"
                  style={{ width: "auto", minWidth: 150 }}
                  min={days[0]}
                  max={days[days.length - 1]}
                  value={day}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v) setDay(nearestDay(days, v));
                  }}
                  aria-label={single ? "再生する日を選ぶ" : "再生を終える日を選ぶ"}
                />
              </label>
            }
          />

          <div className="replay-options">
            <Segmented
              options={PERIODS.map((p) => ({ key: p.key, label: p.label }))}
              value={period}
              onChange={setPeriod}
              ariaLabel="再生する期間"
              small
            />
            <Segmented
              options={SPEEDS.map((s) => ({ key: s.key, label: s.label }))}
              value={speed}
              onChange={setSpeed}
              ariaLabel="再生スピード"
              small
            />
          </div>

          {/* 中身（吹き出し）は React ではなく、上の rebuild / advance が直接並べる */}
          <div
            className="replay-stage"
            ref={stageRef}
            aria-live={playing && speedDef.ms <= FAST_MS ? "off" : "polite"}
            onScroll={(e) => {
              const el = e.currentTarget;
              stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            }}
          />

          <div className="replay-controls">
            <button
              type="button"
              className="btn btn-accent"
              disabled={list.length === 0}
              onClick={() => {
                if (!playing && indexRef.current >= list.length) {
                  indexRef.current = 0;
                  setIndex(0);
                  rebuild(0);
                }
                setPlaying((p) => !p);
              }}
              aria-label={playing ? "一時停止" : "再生"}
            >
              <Icon name={playing ? "pause" : "play"} size={14} />
              {playing ? "一時停止" : index >= list.length && list.length > 0 ? "もう一度" : index > 0 ? "つづきから" : "再生"}
            </button>
            <button type="button" className="btn" onClick={restart}>
              <Icon name="refresh" size={14} />
              最初から
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              aria-pressed={sound}
              onClick={() => setSound(!sound)}
              title="再生中の効果音"
            >
              {sound ? "🔔 音あり" : "🔕 音なし"}
            </button>
            <div className="progress-track replay-bar" aria-hidden="true">
              <i ref={barRef} />
            </div>
            <span className="small muted tnum" ref={countRef} />
          </div>
        </Card>

        <div className="stack">
          <Card>
            <CardHead title={single ? "この日について" : "この期間について"} icon="info" />
            {list.length > 0 ? (
              <div className="stat-list">
                <div className="stat-row">
                  <span className="stat-key">メッセージ</span>
                  <span className="stat-val">{fmtInt(list.length)} 件</span>
                </div>
                <div className="stat-row">
                  <span className="stat-key">最初のメッセージ</span>
                  <span className="stat-val">
                    {single ? "" : `${fmtDateJP(list[0].date)} `}
                    {list[0].time}
                  </span>
                </div>
                <div className="stat-row">
                  <span className="stat-key">最後のメッセージ</span>
                  <span className="stat-val">
                    {single ? "" : `${fmtDateJP(list[list.length - 1].date)} `}
                    {list[list.length - 1].time}
                  </span>
                </div>
                <div className="stat-row">
                  <span className="stat-key">いま表示中</span>
                  <span className="stat-val" ref={nowRef} />
                </div>
                <div className="stat-row">
                  <span className="stat-key">残り時間のめやす</span>
                  <span className="stat-val" ref={etaRef} />
                </div>
              </div>
            ) : (
              <div className="chart-empty">この期間のメッセージはありません</div>
            )}
          </Card>
          <Card>
            <CardHead title="ヒント" icon="zap" />
            <p className="small muted" style={{ lineHeight: 1.9 }}>
              期間を「1週間」以上にすると、選んだ日までの会話をまとめて再生できます。スピードはどの期間でも同じなので、長い期間は「超はやい」がおすすめです。
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
