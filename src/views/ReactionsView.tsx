import { useMemo } from "react";
import { AreaTrend } from "../components/charts";
import { BarList, Card, CardHead, EmptyState, Kpi, SplitBar, StatRow } from "../components/ui";
import { fmtDateJP, fmtInt, fmtNum } from "../lib/format";
import { isGroup } from "../lib/group";
import type { BaseViewProps } from "./types";

// メッセージについたリアクション（❤️・😂 など）の分析。
// Instagram・Messenger・X・Telegram・Discord（書き出しツール）から読み込んだときだけ出す。全期間で数える。

const ymJP = (ym: string) => `${ym.slice(0, 4)}年${parseInt(ym.slice(5), 10)}月`;

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = +from.slice(0, 4);
  let m = +from.slice(5, 7);
  while ((y < +to.slice(0, 4) || (y === +to.slice(0, 4) && m <= +to.slice(5, 7))) && out.length < 600) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export function ReactionsView({ chat }: BaseViewProps) {
  const r = chat.extra?.reactions;
  const { names } = chat;
  const group = isGroup(chat);

  const months = useMemo(() => {
    const keys = Object.keys(r?.months || {}).sort();
    return keys.length ? monthsBetween(keys[0], keys[keys.length - 1]) : [];
  }, [r]);

  if (!r || !r.total) {
    return (
      <Card>
        <EmptyState icon="heart" title="このトークには、リアクションが見つかりませんでした" />
      </Card>
    );
  }

  const pairOf = (a: string, b: string) => r.pairs.find(([x, y]) => x === a && y === b)?.[2] || 0;
  const aToB = pairOf(names.a, names.b);
  const bToA = pairOf(names.b, names.a);
  const knownActors = r.given.reduce((s, [, n]) => s + n, 0);
  const topEmoji = r.emojis[0];

  return (
    <div className="stack">
      <div className="grid grid-4">
        <Kpi label="リアクションの数" icon="heart" value={fmtInt(r.total)} unit="回" foot={<span>全期間</span>} />
        <Kpi label="いちばん多い" icon="smile" value={topEmoji ? topEmoji[0] : "—"} foot={<span>{topEmoji ? `${fmtInt(topEmoji[1])}回` : ""}</span>} />
        <Kpi label="種類" icon="sparkles" value={fmtInt(r.emojis.length)} unit="種類" foot={<span>使われたリアクション</span>} />
        <Kpi
          label="100通あたり"
          icon="message"
          value={fmtNum((r.total / Math.max(1, chat.messages.length)) * 100, 1)}
          unit="回"
          foot={<span>メッセージ100通につくリアクション</span>}
        />
      </div>

      <div className="grid grid-main">
        <Card>
          <CardHead title="よく使われたリアクション" sub="全期間・多い順" icon="smile" />
          <BarList
            items={r.emojis.slice(0, 10).map(([e, n]) => ({
              label: <span style={{ fontSize: 18 }}>{e}</span>,
              value: n,
              hint: `${fmtNum((n / r.total) * 100, 1)}%`,
            }))}
            formatValue={(v) => `${fmtInt(v)}回`}
          />
        </Card>

        <Card>
          <CardHead title={group ? "よく反応する人・される人" : "リアクションのやりとり"} sub="だれが、だれのメッセージに付けたか" icon="users" />
          {!group && aToB + bToA > 0 ? (
            <>
              <SplitBar a={aToB} b={bToA} aLabel={names.a} bLabel={names.b} />
              <div className="stat-list" style={{ marginTop: 12 }}>
                <StatRow label={`${names.a} → ${names.b}`} value={`${fmtInt(aToB)}回`} />
                <StatRow label={`${names.b} → ${names.a}`} value={`${fmtInt(bToA)}回`} />
              </div>
              <p className="small muted" style={{ marginTop: 8 }}>
                {aToB === bToA ? "ちょうど同じくらい反応し合っています" : `${aToB > bToA ? names.a : names.b}のほうが、よく反応しています`}
              </p>
            </>
          ) : (
            <>
              {knownActors > 0 && (
                <>
                  <div className="small muted" style={{ marginBottom: 6 }}>よく付ける人</div>
                  <BarList items={r.given.slice(0, 6).map(([name, n]) => ({ label: name, value: n }))} formatValue={(v) => `${fmtInt(v)}回`} />
                  <div className="divider" />
                </>
              )}
              <div className="small muted" style={{ marginBottom: 6 }}>よくもらう人</div>
              <BarList items={r.received.slice(0, 6).map(([name, n]) => ({ label: name, value: n }))} formatValue={(v) => `${fmtInt(v)}回`} color="var(--b)" />
            </>
          )}
        </Card>
      </div>

      {months.length > 1 && (
        <Card>
          <CardHead title="月ごとのリアクション" sub="メッセージについたリアクションの数" icon="trend" />
          <AreaTrend
            data={months.map((ym) => ({ label: `${ym.slice(2, 4)}/${parseInt(ym.slice(5), 10)}`, value: r.months[ym] || 0, title: ymJP(ym) }))}
            color="var(--accent)"
            height={180}
            unit="回"
            ariaLabel="月ごとのリアクションの数"
          />
        </Card>
      )}

      <Card>
        <CardHead title="いちばん反応されたメッセージ" sub="リアクションがたくさん付いたメッセージ" icon="sparkles" />
        <ol className="hotday-list">
          {r.top.map((t, i) => (
            <li key={`${t.date}${t.time}${i}`} className="hotday">
              <span className={`member-rank-no${i < 3 ? ` top${i + 1}` : ""}`}>{i + 1}</span>
              <div className="hotday-main">
                <div className="hotday-line">
                  <strong>{t.sender}</strong>
                  <span className="small muted tnum">
                    {t.date.slice(0, 4)}年{fmtDateJP(t.date)} {t.time}
                  </span>
                </div>
                <p className="hotday-sample">「{t.content}」</p>
                <div className="reaction-chips">
                  {Object.entries(
                    t.reactions.reduce<Record<string, number>>((m, x) => ((m[x.emoji] = (m[x.emoji] || 0) + 1), m), {}),
                  ).map(([e, n]) => (
                    <span key={e} className="chip">
                      {e} {n > 1 && <span className="faint">{n}</span>}
                    </span>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
