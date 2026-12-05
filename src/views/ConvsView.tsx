import { useMemo, useState } from "react";
import { AreaTrend } from "../components/charts";
import { Icon, type IconName } from "../components/Icon";
import { BarList, Card, CardHead, EmptyState, StatRow } from "../components/ui";
import { RANGE_OPTIONS } from "../lib/analytics";
import { fmtDateJP, fmtInt, fmtNum } from "../lib/format";
import type { ConvStat } from "../lib/types";
import type { ViewProps } from "./types";

// Discord の公式データを「すべての会話をまとめて分析」したときだけ出す画面。
// 自分の発言しか入っていないので人どうしは比べられない代わりに、どの会話でよく話しているかを比べる。

const KIND: Record<string, { label: string; icon: IconName; color: string }> = {
  dm: { label: "DM", icon: "message", color: "var(--a)" },
  group: { label: "グループDM", icon: "users", color: "var(--m3)" },
  server: { label: "サーバー", icon: "hash", color: "var(--b)" },
  other: { label: "その他", icon: "info", color: "var(--muted)" },
};
const kindOf = (k: string) => KIND[k] || KIND.other;

const ymJP = (ym: string) => `${ym.slice(0, 4)}年${parseInt(ym.slice(5), 10)}月`;

/** 2つの "YYYY-MM" のあいだの月を全部 */
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = +from.slice(0, 4);
  let m = +from.slice(5, 7);
  const ey = +to.slice(0, 4);
  const em = +to.slice(5, 7);
  while ((y < ey || (y === ey && m <= em)) && out.length < 600) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

function inRange(c: ConvStat, from: string, to: string): number {
  let n = 0;
  for (const d in c.days) if (d >= from && d <= to) n += c.days[d];
  return n;
}

function byMonth(c: ConvStat): Map<string, number> {
  const m = new Map<string, number>();
  for (const d in c.days) m.set(d.slice(0, 7), (m.get(d.slice(0, 7)) || 0) + c.days[d]);
  return m;
}

export function ConvsView({ chat, stats, rangeKey }: ViewProps) {
  const convs = chat.extra?.convs || [];
  const { sliced } = stats;
  const from = sliced[0]?.date || "";
  const to = sliced[sliced.length - 1]?.date || "";
  const rangeLabel = RANGE_OPTIONS.find((r) => r.key === rangeKey)?.label || "";
  const [showAll, setShowAll] = useState(false);

  const ranked = useMemo(
    () =>
      convs
        .map((c) => ({ ...c, n: inRange(c, from, to) }))
        .filter((c) => c.n > 0)
        .sort((a, b) => b.n - a.n),
    [convs, from, to],
  );
  const total = ranked.reduce((s, c) => s + c.n, 0);
  const max = ranked[0]?.n || 1;

  const kinds = useMemo(() => {
    const m = new Map<string, { n: number; convs: number }>();
    for (const c of ranked) {
      const v = m.get(c.kind) || { n: 0, convs: 0 };
      v.n += c.n;
      v.convs++;
      m.set(c.kind, v);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [ranked]);

  // 移り変わりを見る会話（最初はいちばん話している会話）
  const [picked, setPicked] = useState<string | null>(null);
  const sel = ranked.find((c) => c.name === picked) || ranked[0];
  const allMonths = useMemo(() => {
    let lo = "9999-99";
    let hi = "0000-00";
    for (const c of convs)
      for (const d in c.days) {
        const ym = d.slice(0, 7);
        if (ym < lo) lo = ym;
        if (ym > hi) hi = ym;
      }
    return lo <= hi ? monthsBetween(lo, hi) : [];
  }, [convs]);
  const selMonths = useMemo(() => (sel ? byMonth(sel) : new Map<string, number>()), [sel]);
  // グラフは、選んだ会話で話していた期間だけ（前後に1か月ずつ余白）
  const selSpan = useMemo(() => {
    const keys = [...selMonths.keys()].sort();
    if (!keys.length) return [];
    const i0 = Math.max(0, allMonths.indexOf(keys[0]) - 1);
    const i1 = Math.min(allMonths.length - 1, allMonths.indexOf(keys[keys.length - 1]) + 1);
    return allMonths.slice(i0, i1 + 1);
  }, [selMonths, allMonths]);
  const selDays = sel ? Object.keys(sel.days).sort() : [];
  const selPeakHour = sel ? sel.hours.indexOf(Math.max(...sel.hours)) : 0;

  // 月ごとに、いちばん話した会話
  const monthTop = useMemo(() => {
    const perConv = convs.map((c) => ({ c, m: byMonth(c) }));
    return allMonths
      .slice()
      .reverse()
      .slice(0, 12)
      .map((ym) => {
        let best: { name: string; kind: string; n: number } | null = null;
        let sum = 0;
        for (const { c, m } of perConv) {
          const n = m.get(ym) || 0;
          sum += n;
          if (n && (!best || n > best.n)) best = { name: c.name, kind: c.kind, n };
        }
        return { ym, best, sum };
      })
      .filter((x) => x.best);
  }, [convs, allMonths]);

  if (!ranked.length) {
    return (
      <Card>
        <EmptyState icon="message" title="この期間には、メッセージを送った会話がありません" />
      </Card>
    );
  }

  const shown = showAll ? ranked : ranked.slice(0, 10);

  return (
    <div className="stack">
      <Card>
        <CardHead title="会話ランキング" sub={`${rangeLabel}に、あなたがメッセージを送った会話（${fmtInt(ranked.length)}件）`} icon="crown" />
        <ol className="member-rank">
          {shown.map((c, i) => (
            <li key={c.name + i} className="member-rank-row">
              <span className={`member-rank-no${i < 3 ? ` top${i + 1}` : ""}`}>{i + 1}</span>
              <div className="member-rank-main">
                <div className="member-rank-line">
                  <span className="member-rank-name">
                    <Icon name={kindOf(c.kind).icon} size={14} />
                    {c.name}
                  </span>
                  <strong className="member-rank-value tnum">{fmtInt(c.n)}件</strong>
                </div>
                <div className="member-rank-track">
                  <i style={{ width: `${Math.max(3, (c.n / max) * 100)}%`, background: kindOf(c.kind).color }} />
                </div>
                <div className="small muted">
                  {kindOf(c.kind).label}・全体の{fmtNum((c.n / Math.max(1, total)) * 100, 1)}%
                </div>
              </div>
            </li>
          ))}
        </ol>
        {ranked.length > 10 && (
          <button type="button" className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => setShowAll((v) => !v)}>
            {showAll ? "上位10件だけにする" : `すべて（${ranked.length}件）を見る`}
          </button>
        )}
      </Card>

      <div className="grid grid-2">
        <Card>
          <CardHead title="どこで話している？" sub="DM・グループDM・サーバーの割合" icon="pie" />
          <BarList
            items={kinds.map(([k, v]) => ({
              label: kindOf(k).label,
              value: v.n,
              hint: `${fmtInt(v.convs)}件の会話・${fmtNum((v.n / Math.max(1, total)) * 100, 1)}%`,
            }))}
            formatValue={(v) => `${fmtInt(v)}件`}
          />
        </Card>

        <Card>
          <CardHead title="月ごとのいちばん" sub="その月にいちばんメッセージを送った会話（最近12か月）" icon="calendar" />
          <div className="stat-list">
            {monthTop.map((x) => (
              <StatRow
                key={x.ym}
                label={ymJP(x.ym)}
                value={
                  <span>
                    {x.best!.name}
                    <span className="faint small">（{fmtInt(x.best!.n)}件）</span>
                  </span>
                }
              />
            ))}
          </div>
        </Card>
      </div>

      {sel && (
        <Card>
          <CardHead title="会話ごとの移り変わり" sub="選んだ会話に、月ごとに送ったメッセージ" icon="trend" />
          <div className="chip-scroll" role="group" aria-label="会話を選ぶ" style={{ marginBottom: 12 }}>
            {ranked.slice(0, 12).map((c) => (
              <button key={c.name} type="button" className="chip" aria-pressed={c.name === sel.name} onClick={() => setPicked(c.name)}>
                {c.name}
              </button>
            ))}
          </div>
          <AreaTrend
            data={selSpan.map((ym) => ({
              label: `${ym.slice(2, 4)}/${parseInt(ym.slice(5), 10)}`,
              value: selMonths.get(ym) || 0,
              title: ymJP(ym),
            }))}
            color={kindOf(sel.kind).color}
            height={190}
            unit="件"
            ariaLabel={`${sel.name}に月ごとに送ったメッセージ`}
          />
          <div className="stat-list" style={{ marginTop: 12 }}>
            <StatRow label="これまでに送ったメッセージ" value={`${fmtInt(sel.count)}件`} />
            <StatRow label="打った文字数" value={`${fmtInt(sel.chars)}字`} />
            <StatRow label="よく話す時間帯" value={`${selPeakHour}時台`} />
            {selDays.length > 0 && (
              <StatRow
                label="はじめて・さいごに話した日"
                value={`${selDays[0].slice(0, 4)}年${fmtDateJP(selDays[0])} 〜 ${selDays[selDays.length - 1].slice(0, 4)}年${fmtDateJP(selDays[selDays.length - 1])}`}
              />
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
