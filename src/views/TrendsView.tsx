import { useMemo } from "react";
import { AreaTrend } from "../components/charts";
import { Icon, type IconName } from "../components/Icon";
import { CountUp } from "../components/CountUp";
import { Card, CardHead, EmptyState, StatRow } from "../components/ui";
import { fmtDateJP, fmtInt, fmtNum } from "../lib/format";
import { isGroup, isSolo } from "../lib/group";
import { fillGaps, hotDays, moodTrend, recentChange, relationTrend } from "../lib/trends";
import type { BaseViewProps } from "./types";

function fmtMinutes(min: number): string {
  if (min < 1) return "1分未満";
  if (min < 60) return `${Math.round(min)}分`;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h}時間${m}分` : `${h}時間`;
}

function ymJP(ym: string): string {
  return `${ym.slice(0, 4)}年${parseInt(ym.slice(5, 7), 10)}月`;
}

interface Highlight {
  icon: IconName;
  text: string;
  tone: "pos" | "neg" | "flat";
}

export function TrendsView({ chat }: BaseViewProps) {
  const { names } = chat;
  const group = isGroup(chat);
  const solo = isSolo(chat);
  const mood = useMemo(() => moodTrend(chat), [chat]);
  const rel = useMemo(() => relationTrend(chat), [chat]);
  const days = useMemo(() => hotDays(chat, 10), [chat]);
  const pairText = group ? `${names.a}と${names.b}` : "ふたり";

  const moodData = useMemo(() => {
    const filled = fillGaps(mood.months.map((m) => m.score));
    return mood.months.map((m, i) => ({
      label: m.label,
      value: Math.round(filled[i]),
      title: ymJP(m.ym),
      rows: [
        { label: "ポジティブ", value: `${fmtInt(m.pos)}通`, color: "var(--pos)" },
        { label: "ネガティブ", value: `${fmtInt(m.neg)}通`, color: "var(--neg)" },
      ],
    }));
  }, [mood]);

  const replyData = useMemo(() => {
    const fa = fillGaps(rel.map((m) => m.replyA));
    const fb = fillGaps(rel.map((m) => m.replyB));
    return {
      data: rel.map((m, i) => ({
        label: m.label,
        value: Math.round(fa[i]),
        title: ymJP(m.ym),
        rows: [
          { label: names.a, value: m.replyA === null ? "—" : fmtMinutes(m.replyA), color: "var(--a)" },
          { label: names.b, value: m.replyB === null ? "—" : fmtMinutes(m.replyB), color: "var(--b)" },
        ],
      })),
      compare: fb.map((v) => Math.round(v)),
    };
  }, [rel, names]);

  const balanceData = useMemo(() => {
    const fs = fillGaps(rel.map((m) => m.shareA));
    const ft = fillGaps(rel.map((m) => m.startA));
    return {
      data: rel.map((m, i) => ({
        label: m.label,
        value: Math.round(fs[i]),
        title: ymJP(m.ym),
        rows: [
          { label: `${names.a}が話した割合`, value: m.shareA === null ? "—" : `${Math.round(m.shareA)}%`, color: "var(--a)" },
          { label: `${names.a}から話しかけた割合`, value: m.startA === null ? "—" : `${Math.round(m.startA)}%`, color: "var(--m3)" },
        ],
      })),
      compare: ft.map((v) => Math.round(v)),
    };
  }, [rel, names]);

  // いちばん上に出す「最近の変化」
  const highlights = useMemo(() => {
    const out: Highlight[] = [];
    const moodChange = recentChange(mood.months.map((m) => m.score));
    if (moodChange) {
      const d = Math.round(moodChange.recent - moodChange.before);
      out.push({
        icon: "smile",
        tone: d > 2 ? "pos" : d < -2 ? "neg" : "flat",
        text:
          Math.abs(d) <= 2
            ? `最近の気持ちは、前とほぼ同じ（ポジティブ度 ${Math.round(moodChange.recent)}%）`
            : `最近はポジティブな言葉が${d > 0 ? "増えています" : "少し減っています"}（${Math.round(moodChange.before)}% → ${Math.round(moodChange.recent)}%）`,
      });
    }
    for (const who of solo ? [] : (["a", "b"] as const)) {
      const c = recentChange(rel.map((m) => (who === "a" ? m.replyA : m.replyB)));
      if (!c || c.before <= 0) continue;
      const pct = Math.round(((c.before - c.recent) / c.before) * 100);
      if (Math.abs(pct) < 10) continue;
      out.push({
        icon: "zap",
        tone: pct > 0 ? "pos" : "neg",
        text: `最近、${names[who]}の返信は前より${Math.abs(pct)}%${pct > 0 ? "速く" : "ゆっくりに"}なっています（${fmtMinutes(c.before)} → ${fmtMinutes(c.recent)}）`,
      });
    }
    const st = solo ? null : recentChange(rel.map((m) => m.startA));
    if (st) {
      const d = Math.round(st.recent - st.before);
      if (Math.abs(d) >= 8) {
        const more = d > 0 ? names.a : names.b;
        out.push({ icon: "message", tone: "flat", text: `最近は${more}から話しかけることが増えています` });
      }
    }
    if (mood.best && out.length < 4) {
      out.push({ icon: "sparkles", tone: "pos", text: `いちばんポジティブだった月は ${ymJP(mood.best.ym)}（${Math.round(mood.best.score!)}%）` });
    }
    return out;
  }, [mood, rel, names, solo]);

  const peakMax = Math.max(1, ...days.map((d) => d.total));

  if (chat.RAW.length < 2) {
    return (
      <Card>
        <EmptyState icon="trend" title="変化を出すには、もう少し長い期間のトークが必要です" />
      </Card>
    );
  }

  return (
    <div className="stack">
      {highlights.length > 0 && (
        <Card className="trend-highlights">
          <CardHead title="最近の変化" sub="直近3か月を、その前の半年とくらべています" icon="trend" />
          <ul className="trend-hl-list">
            {highlights.map((h, i) => (
              <li key={i} className={`trend-hl ${h.tone}`}>
                <span className="trend-hl-icon" aria-hidden="true">
                  <Icon name={h.icon} size={16} />
                </span>
                <span>{h.text}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHead
          title="気持ちの移り変わり"
          sub="ポジティブな言葉・絵文字と、ネガティブな言葉・絵文字の割合（言葉からざっくり判定しています）"
          icon="smile"
        />
        {mood.totalPos + mood.totalNeg < 10 ? (
          <EmptyState icon="smile" title="気持ちが分かるメッセージがまだ少ないようです" />
        ) : (
          <>
            <div className="mood-head">
              <div>
                <div className="kpi-label">全期間のポジティブ度</div>
                <div className="kpi-value">
                  <CountUp value={Math.round(mood.score)} />
                  <span className="kpi-unit">%</span>
                </div>
              </div>
              <div className="mood-meter" aria-label={`ポジティブ ${Math.round(mood.score)}%`}>
                <i style={{ width: `${mood.score}%` }} />
              </div>
            </div>
            <AreaTrend
              data={moodData}
              color="var(--pos)"
              height={200}
              domain={[0, 100]}
              avg={50}
              avgNote={false}
              unit="%"
              ariaLabel="月ごとのポジティブ度"
            />
            <div className="stat-list" style={{ marginTop: 10 }}>
              {mood.best && <StatRow label="いちばんポジティブだった月" value={`${ymJP(mood.best.ym)}・${Math.round(mood.best.score!)}%`} />}
              {mood.worst && mood.worst !== mood.best && (
                <StatRow label="ポジティブ度がいちばん低かった月" value={`${ymJP(mood.worst.ym)}・${Math.round(mood.worst.score!)}%`} />
              )}
              <StatRow label="ポジティブなメッセージ" value={`${fmtInt(mood.totalPos)}通`} />
              <StatRow label="ネガティブなメッセージ" value={`${fmtInt(mood.totalNeg)}通`} />
            </div>
            {mood.samples.length > 0 && (
              <div className="mood-samples">
                <span className="small muted">最近のポジティブなひとこと</span>
                {mood.samples.map((m, i) => (
                  <p key={i}>
                    「{m.content}」<span className="small faint">{m.sender}・{fmtDateJP(m.date)}</span>
                  </p>
                ))}
              </div>
            )}
          </>
        )}
      </Card>

      {!solo && (
      <div className="grid grid-2">
        <Card>
          <CardHead title="返信の速さの変化" sub={`${pairText}が、相手のメッセージに返すまでの時間（月ごとの真ん中の値）`} icon="zap" />
          <div className="trend-legend">
            <span>
              <i style={{ background: "var(--a)" }} />
              {names.a}
            </span>
            <span>
              <i style={{ background: "var(--b)" }} />
              {names.b}
            </span>
          </div>
          <AreaTrend
            data={replyData.data}
            compare={{ values: replyData.compare, color: "var(--b)" }}
            color="var(--a)"
            height={190}
            unit="分"
            formatValue={(v) => fmtNum(v, 0)}
            ariaLabel="月ごとの返信の速さ"
          />
          <p className="small muted" style={{ marginTop: 6 }}>
            線が下にあるほど、返信が速い月です。
          </p>
        </Card>

        <Card>
          <CardHead title="バランスの変化" sub={`${names.a}が話した割合と、${names.a}から話しかけた割合（50%で半分ずつ）`} icon="users" />
          <div className="trend-legend">
            <span>
              <i style={{ background: "var(--a)" }} />
              {names.a}が話した割合
            </span>
            <span>
              <i style={{ background: "var(--m3)" }} />
              {names.a}から話しかけた割合
            </span>
          </div>
          <AreaTrend
            data={balanceData.data}
            compare={{ values: balanceData.compare, color: "var(--m3)" }}
            color="var(--a)"
            height={190}
            domain={[0, 100]}
            avg={50}
            avgNote={false}
            unit="%"
            ariaLabel="月ごとのバランス"
          />
        </Card>
      </div>
      )}

      <Card>
        <CardHead title="盛り上がった日ランキング" sub="1日のメッセージがいちばん多かった日" icon="flame" />
        <ol className="hotday-list">
          {days.map((d, i) => (
            <li key={d.date} className="hotday">
              <span className={`member-rank-no${i < 3 ? ` top${i + 1}` : ""}`}>{i + 1}</span>
              <div className="hotday-main">
                <div className="hotday-line">
                  <strong>
                    {d.date.slice(0, 4)}年{fmtDateJP(d.date)}（{d.weekday}）
                  </strong>
                  <strong className="tnum">{fmtInt(d.total)}件</strong>
                </div>
                <div className="member-rank-track">
                  <i style={{ width: `${(d.total / peakMax) * 100}%`, background: "var(--accent)" }} />
                </div>
                <div className="small muted">
                  いちばん盛り上がったのは {d.peakHour}時台
                  {!group && !solo && `・${names.a} ${fmtInt(d.a)}・${names.b} ${fmtInt(d.b)}`}
                </div>
                {d.sample && (
                  <p className="hotday-sample">
                    「{d.sample.content}」<span className="small faint">{d.sample.sender}</span>
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
