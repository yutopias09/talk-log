import { useMemo, useState, type CSSProperties } from "react";
import { Icon } from "../components/Icon";
import { CountUp } from "../components/CountUp";
import { Card, CardHead, EmptyState } from "../components/ui";
import { fmtDateJP, fmtInt, fmtNum } from "../lib/format";
import { MEMBER_COLORS, memberColor, memberMonths, memberSignatureWords, memberStats, replyPairs, type MemberStat } from "../lib/group";
import { useWordsReady } from "../lib/wordIndex";
import type { ParsedChat } from "../lib/types";

// グループのトーク用：メンバーごとのランキング、よく話す組み合わせ、月ごとの活躍、口ぐせ

type MetricKey = "messages" | "chars" | "avgChars" | "stamps" | "photos" | "starts" | "replyMedian" | "night" | "morning";

const METRICS: { key: MetricKey; label: string; unit: string; hint: string; asc?: boolean }[] = [
  { key: "messages", label: "メッセージ", unit: "件", hint: "送ったメッセージの数" },
  { key: "chars", label: "文字数", unit: "字", hint: "打った文字の合計" },
  { key: "avgChars", label: "1通の長さ", unit: "字", hint: "1通あたりの平均文字数" },
  { key: "stamps", label: "スタンプ", unit: "回", hint: "スタンプを送った回数" },
  { key: "photos", label: "写真・動画", unit: "枚", hint: "写真と動画を送った数" },
  { key: "starts", label: "話しかけ役", unit: "回", hint: "3時間以上あいたあとに、最初に話しかけた回数" },
  { key: "replyMedian", label: "返信の速さ", unit: "", hint: "ほかの人のメッセージに返すまでの時間（真ん中の値・速い順）", asc: true },
  { key: "night", label: "夜ふかし", unit: "件", hint: "0〜4時に送ったメッセージ" },
  { key: "morning", label: "朝型", unit: "件", hint: "5〜8時に送ったメッセージ" },
];

function fmtMinutes(min: number): string {
  if (min < 1) return "1分未満";
  if (min < 60) return `${Math.round(min)}分`;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h}時間${m}分` : `${h}時間`;
}

function metricValue(s: MemberStat, key: MetricKey): number | null {
  return key === "replyMedian" ? s.replyMedian : s[key];
}

function metricText(s: MemberStat, key: MetricKey): string {
  const v = metricValue(s, key);
  if (v === null) return "—";
  if (key === "replyMedian") return fmtMinutes(v);
  if (key === "avgChars") return `${fmtNum(v, 1)}字`;
  const unit = METRICS.find((m) => m.key === key)?.unit || "";
  return `${fmtInt(v)}${unit}`;
}

export interface MembersViewProps {
  chat: ParsedChat;
  pair: [string, string];
  onPairChange: (pair: [string, string]) => void;
}

export function MembersView({ chat, pair, onPairChange }: MembersViewProps) {
  const stats = useMemo(() => memberStats(chat), [chat]);
  const pairs = useMemo(() => replyPairs(chat, 8), [chat]);
  const monthly = useMemo(() => memberMonths(chat, 5), [chat]);
  const wordsReady = useWordsReady(chat.messages);
  const sigs = useMemo(() => (wordsReady ? memberSignatureWords(chat, 3, 8) : null), [wordsReady, chat]);

  const [metric, setMetric] = useState<MetricKey>("messages");
  const [showAll, setShowAll] = useState(false);

  const def = METRICS.find((m) => m.key === metric)!;
  const ranked = useMemo(() => {
    const list = stats.filter((s) => metricValue(s, metric) !== null);
    return list.sort((x, y) => {
      const a = metricValue(x, metric)!;
      const b = metricValue(y, metric)!;
      return def.asc ? a - b : b - a;
    });
  }, [stats, metric, def.asc]);
  const max = useMemo(() => Math.max(1, ...ranked.map((s) => metricValue(s, metric)!)), [ranked, metric]);
  const shown = showAll ? ranked : ranked.slice(0, 10);

  const top = stats[0];
  const colorOf = (name: string) => memberColor(chat, name);

  // 月ごとの活躍は、直近18か月まで
  const months = monthly.months.slice(-18);
  const monthMax = Math.max(1, ...months.map((m) => m.total));
  const pairMax = Math.max(1, ...pairs.map((p) => p.count));

  if (stats.length < 3) {
    return (
      <Card>
        <EmptyState icon="users" title="3人以上のグループトークで使える画面です" />
      </Card>
    );
  }

  return (
    <div className="stack">
      <Card className="member-hero">
        <div className="member-hero-top">
          <div>
            <div className="kpi-label">
              <Icon name="users" size={14} />
              メンバー
            </div>
            <div className="kpi-value">
              <CountUp value={stats.length} duration={500} />
              <span className="kpi-unit">人</span>
            </div>
          </div>
          {top && (
            <div className="member-king">
              <span className="member-king-icon" aria-hidden="true">
                <Icon name="crown" size={18} />
              </span>
              <div>
                <div className="small muted">いちばん話している人</div>
                <strong>{top.name}</strong>
                <span className="small muted">　{fmtNum(top.share, 1)}%</span>
              </div>
            </div>
          )}
        </div>
        <div className="member-pair">
          <div className="member-pair-label">
            <strong>比べる2人</strong>
            <span className="small muted">ほかの画面の「人ごとの数字」は、この2人で出します</span>
          </div>
          <div className="member-pair-selects">
            <select
              className="select"
              value={pair[0]}
              aria-label="比べる1人目"
              onChange={(e) => {
                const a = e.target.value;
                onPairChange([a, a === pair[1] ? pair[0] : pair[1]]);
              }}
            >
              {stats.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
            <span className="member-pair-x" aria-hidden="true">
              ⇄
            </span>
            <select
              className="select"
              value={pair[1]}
              aria-label="比べる2人目"
              onChange={(e) => {
                const b = e.target.value;
                onPairChange([b === pair[0] ? pair[1] : pair[0], b]);
              }}
            >
              {stats.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      <Card>
        <CardHead title="メンバーランキング" sub={def.hint} icon="crown" />
        <div className="chip-scroll" role="group" aria-label="ランキングの種類">
          {METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              className="chip"
              aria-pressed={metric === m.key}
              onClick={() => setMetric(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>
        {ranked.length === 0 ? (
          <EmptyState icon="info" title="この数字を出せるメンバーがいません" />
        ) : (
          <ol className="member-rank">
            {shown.map((s, i) => {
              const v = metricValue(s, metric)!;
              // 返信の速さは「速いほど長いバー」にする
              const width = def.asc ? (1 - v / (max * 1.15)) * 100 : (v / max) * 100;
              return (
                <li key={s.name} className="member-rank-row">
                  <span className={`member-rank-no${i < 3 ? ` top${i + 1}` : ""}`}>{i + 1}</span>
                  <div className="member-rank-main">
                    <div className="member-rank-line">
                      <span className="member-rank-name">
                        <i className="member-dot" style={{ background: colorOf(s.name) }} aria-hidden="true" />
                        {s.name}
                      </span>
                      <strong className="member-rank-value tnum">{metricText(s, metric)}</strong>
                    </div>
                    <div className="member-rank-track">
                      <i style={{ width: `${Math.max(3, width)}%`, background: colorOf(s.name) } as CSSProperties} />
                    </div>
                    {metric === "messages" && (
                      <div className="small muted">
                        全体の{fmtNum(s.share, 1)}%・最後に話した日 {s.lastDate.slice(0, 4)}年{fmtDateJP(s.lastDate)}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {ranked.length > 10 && (
          <button type="button" className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => setShowAll((v) => !v)}>
            {showAll ? "上位10人だけにする" : `全員（${ranked.length}人）を見る`}
          </button>
        )}
      </Card>

      <div className="grid grid-2">
        <Card>
          <CardHead title="よく話す組み合わせ" sub="だれかのメッセージに、30分以内に別の人が続けた回数" icon="message" />
          {pairs.length === 0 ? (
            <EmptyState icon="message" title="まだやりとりが少ないようです" />
          ) : (
            <div className="pair-list">
              {pairs.map((p, i) => (
                <div key={`${p.a}-${p.b}`} className="pair-row">
                  <span className="rank-index">{i + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="pair-names">
                      <span>{p.a}</span>
                      <span className="pair-arrow" aria-label="と">
                        ⇄
                      </span>
                      <span>{p.b}</span>
                      <strong className="tnum">{fmtInt(p.count)}回</strong>
                    </div>
                    <div className="member-rank-track">
                      <i style={{ width: `${(p.count / pairMax) * 100}%`, background: "var(--accent)" }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHead title="メンバーの口ぐせ" sub="ほかのメンバーより、その人が特によく使う言葉" icon="quote" />
          {!sigs ? (
            <p className="small muted" role="status">
              言葉を集計しています…
            </p>
          ) : (
            <div className="member-sig">
              {sigs.map((s) => (
                <div key={s.name} className="member-sig-row">
                  <span className="member-sig-name">
                    <i className="member-dot" style={{ background: colorOf(s.name) }} aria-hidden="true" />
                    {s.name}
                  </span>
                  <span className="member-sig-words">
                    {s.words.length ? (
                      s.words.map((w) => (
                        <span key={w} className="chip">
                          {w}
                        </span>
                      ))
                    ) : (
                      <span className="small faint">まだ見つかりません</span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardHead
          title="月ごとの活躍"
          sub={`月ごとのメッセージ数と、だれが話していたか（上位${monthly.members.length}人${stats.length > monthly.members.length ? "＋その他" : ""}）`}
          icon="monthly"
        />
        <div className="member-legend">
          {monthly.members.map((n, i) => (
            <span key={n}>
              <i className="member-dot" style={{ background: MEMBER_COLORS[i] }} aria-hidden="true" />
              {n}
            </span>
          ))}
          {stats.length > monthly.members.length && (
            <span>
              <i className="member-dot" style={{ background: "var(--m-other)" }} aria-hidden="true" />
              その他
            </span>
          )}
        </div>
        <div className="stack-bars" role="img" aria-label="月ごとのメンバー別メッセージ数">
          {months.map((m) => (
            <div key={m.ym} className="stack-col" title={`${m.label}：${fmtInt(m.total)}件`}>
              <div className="stack-col-bar" style={{ height: `${(m.total / monthMax) * 100}%` }}>
                {m.other > 0 && <i style={{ flexGrow: m.other, background: "var(--m-other)" }} />}
                {[...m.counts]
                  .map((c, i) => ({ c, i }))
                  .reverse()
                  .map(({ c, i }) => (c > 0 ? <i key={i} style={{ flexGrow: c, background: MEMBER_COLORS[i] }} /> : null))}
              </div>
              <span className="stack-col-label">{m.label}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
