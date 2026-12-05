import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { DragEvent as ReactDragEvent } from "react";
import { Icon } from "../components/Icon";
import { buildGroupSampleChat, buildSampleChat } from "../lib/sample";
import { shouldSuggestHomeScreen } from "../lib/pwa";
import { MAX_SAVED, type SavedChatMeta } from "../lib/storage";

interface UploadViewProps {
  onFile: (file: File) => void;
  onSample: (text: string) => void;
  error: string | null;
  loading: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  saved: SavedChatMeta[];
  onOpenSaved: (id: string) => void;
  onDeleteSaved: (id: string) => void;
  onClearSaved: () => void;
  remember: boolean;
  onRememberChange: (v: boolean) => void;
}

function fmtSavedAt(ms: number): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime()) || ms <= 0) return "以前";
  const y = d.getFullYear() === new Date().getFullYear() ? "" : `${d.getFullYear()}年`;
  return `${y}${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** 「2023/1/2〜2024/5/6」のような、保存したトークの期間 */
function fmtSpan(from?: string, to?: string): string {
  const f = (d: string) => `${+d.slice(0, 4)}/${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  if (!from || !to) return "";
  return from === to ? f(from) : `${f(from)}〜${f(to)}`;
}

/** 件数・期間・保存した日時を1行に */
function savedDetail(e: SavedChatMeta): string {
  const parts: string[] = [];
  if (e.count != null) parts.push(`${e.count.toLocaleString("ja-JP")}件`);
  const span = fmtSpan(e.from, e.to);
  if (span) parts.push(span);
  return parts.join("・");
}

/** 押すと「本当に消す？」に変わり、もう一度押すと消えるボタン（うっかり消さないように） */
function ConfirmDelete({
  onConfirm,
  disabled,
  label,
  confirmLabel = "消す",
  className = "btn btn-ghost",
  iconOnly = false,
  idleLabel = "削除",
}: {
  onConfirm: () => void;
  disabled?: boolean;
  label: string;
  confirmLabel?: string;
  className?: string;
  iconOnly?: boolean;
  idleLabel?: string;
}) {
  const [armed, setArmed] = useState(false);
  // しばらく押さなければ元に戻す
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3500);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      className={`${className}${armed ? " is-armed" : ""}`}
      disabled={disabled}
      aria-label={armed ? `${label}（もう一度押すと消えます）` : label}
      title={label}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
      onBlur={() => setArmed(false)}
    >
      <Icon name="trash" size={15} />
      {armed ? confirmLabel : iconOnly ? null : idleLabel}
    </button>
  );
}

type HowTo = "line" | "discord" | "instagram" | "x" | "messenger" | "telegram" | "whatsapp";

const HOWTO_TABS: [HowTo, string][] = [
  ["line", "LINE"],
  ["discord", "Discord"],
  ["instagram", "Instagram"],
  ["x", "X"],
  ["messenger", "Messenger"],
  ["telegram", "Telegram"],
  ["whatsapp", "WhatsApp"],
];

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <div className="steps">
      {items.map((item, i) => (
        <div className="step" key={i}>
          <span className="step-num">{i + 1}</span>
          <span>{item}</span>
        </div>
      ))}
    </div>
  );
}

export function UploadView({
  onFile,
  onSample,
  error,
  loading,
  theme,
  onToggleTheme,
  saved,
  onOpenSaved,
  onDeleteSaved,
  onClearSaved,
  remember,
  onRememberChange,
}: UploadViewProps) {
  // 保存をやめたときに、保存してあるトークも消すか聞く
  const [askClear, setAskClear] = useState(false);
  const latest = saved[0];
  const others = saved.slice(1);
  // 一覧が長いと読み込むボタンが下に押しやられるので、最初は少しだけ見せる
  const [showAll, setShowAll] = useState(false);
  const SHOW_FIRST = 3;
  const shown = showAll ? others : others.slice(0, SHOW_FIRST);
  const [suggestHome] = useState(() => shouldSuggestHomeScreen());
  const [howto, setHowto] = useState<HowTo>("line");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDrop = useCallback(
    (e: ReactDragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files?.[0];
      if (file) onFile(file);
    },
    [onFile],
  );

  return (
    <div
      className="upload-page"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      <header className="upload-top">
        <a className="brand" href="./" aria-label="トーク分析 ホーム">
          <span className="brand-mark">
            <Icon name="message" size={21} />
          </span>
          <span>
            <span className="brand-name">トーク分析</span>
            <span className="brand-sub" style={{ display: "block" }}>
              TALK LOG ANALYZER
            </span>
          </span>
        </a>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "ライトテーマに切り替える" : "ダークテーマに切り替える"}
          title={theme === "dark" ? "ライトテーマ" : "ダークテーマ"}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
        </button>
      </header>

      {latest && (
        <section className="saved-wrap resume-top" aria-label="この端末に保存したトーク">
          <div className="resume-card">
            <div className="resume-text">
              <span className="resume-kicker">前回のトーク</span>
              <strong>{latest.name}</strong>
              <span className="small muted">
                {savedDetail(latest) && <>{savedDetail(latest)}<br /></>}
                {fmtSavedAt(latest.savedAt)} にこの端末へ保存
              </span>
            </div>
            <div className="resume-actions">
              <button type="button" className="btn btn-accent btn-lg" onClick={() => onOpenSaved(latest.id)} disabled={loading}>
                <Icon name="play" size={14} />
                すぐに開く
              </button>
              <ConfirmDelete label={`「${latest.name}」をこの端末から削除`} onConfirm={() => onDeleteSaved(latest.id)} disabled={loading} />
            </div>
          </div>

          {others.length > 0 && (
            <div className="saved-list">
              <div className="saved-head">
                <span className="resume-kicker">ほかに保存したトーク</span>
                <span className="small muted">
                  {saved.length}/{MAX_SAVED}件
                </span>
              </div>
              <ul>
                {shown.map((e) => (
                  <li key={e.id} className="saved-item">
                    <button type="button" className="saved-open" onClick={() => onOpenSaved(e.id)} disabled={loading}>
                      <span className="saved-icon">
                        <Icon name="message" size={16} />
                      </span>
                      <span className="saved-text">
                        <strong>{e.name}</strong>
                        <span className="small muted">{savedDetail(e) || `${fmtSavedAt(e.savedAt)} に保存`}</span>
                      </span>
                      <Icon name="play" size={13} className="saved-go" />
                    </button>
                    <ConfirmDelete
                      label={`「${e.name}」をこの端末から削除`}
                      onConfirm={() => onDeleteSaved(e.id)}
                      disabled={loading}
                      className="btn btn-ghost btn-icon saved-del"
                      iconOnly
                    />
                  </li>
                ))}
              </ul>
              {others.length > SHOW_FIRST && (
                <button type="button" className="saved-more" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                  {showAll ? "たたむ" : `ほか${others.length - SHOW_FIRST}件を表示`}
                </button>
              )}
              <div className="saved-foot">
                <span className="small muted">同じトークを読み込み直すと、新しいほうに置きかわります。{MAX_SAVED}件を超えると、しばらく開いていないものから消えます。</span>
                <ConfirmDelete
                  label="保存したトークをすべて削除"
                  confirmLabel="すべて消す"
                  idleLabel="すべて削除"
                  onConfirm={onClearSaved}
                  disabled={loading}
                  className="btn btn-ghost btn-sm"
                />
              </div>
            </div>
          )}
        </section>
      )}

      <main className="upload-main">
        <section>
          <span className="hero-kicker">
            <Icon name="sparkles" size={13} />
            LINE・Discord・InstagramなどのDMを、ふたりの記録に
          </span>
          <h1 className="hero-title">
            会話のなかに、
            <br />
            <span className="grad">ふたりの時間</span>が
            <br />
            見える。
          </h1>
          <p className="hero-lead">
            書き出したトーク履歴ファイルを読み込むだけ。メッセージ数や時間帯、よく使う言葉、返信の速さまで、
            ふたりの会話をやさしく可視化します。グループのトークなら、メンバーごとのランキングも。Discord・Instagram・X・Messenger・Telegram・WhatsAppにも対応しています。
          </p>

          <div className="hero-points">
            {[
              "読み込むだけで、主要な分析がすぐにそろう",
              "データは端末の中だけで処理。どこにも送信しません",
              "スマホでも、デスクトップでも見やすいレイアウト",
            ].map((t) => (
              <div className="hero-point" key={t}>
                <Icon name="check" size={15} strokeWidth={2.4} />
                <span>{t}</span>
              </div>
            ))}
          </div>

          <div
            className={`dropzone${dragging ? " dragging" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDrop={handleDrop}
          >
            <div className="dropzone-icon">
              <Icon name={loading ? "refresh" : "upload"} size={26} />
            </div>
            <div className="dropzone-title">
              {loading ? "読み込んでいます…" : dragging ? "ここにドロップ" : "トーク履歴ファイルを読み込む"}
            </div>
            <div className="dropzone-sub">LINEの .txt ／ ほかのアプリの zip・JSON・.txt ／この端末内だけで処理されます</div>
            <div className="dropzone-actions">
              <button
                type="button"
                className="btn btn-accent btn-lg"
                onClick={() => inputRef.current?.click()}
                disabled={loading}
              >
                <Icon name="file" size={16} />
                ファイルを選ぶ
              </button>
              <button
                type="button"
                className="btn btn-lg"
                onClick={() => onSample(buildSampleChat())}
                disabled={loading}
              >
                <Icon name="play" size={14} />
                サンプルで試す
              </button>
              <button
                type="button"
                className="btn btn-lg"
                onClick={() => onSample(buildGroupSampleChat())}
                disabled={loading}
              >
                <Icon name="users" size={15} />
                グループのサンプル
              </button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".txt,.json,.csv,.zip,text/plain,application/json,text/csv,application/zip"
              className="visually-hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onFile(file);
                e.target.value = "";
              }}
            />

            <label className="remember-toggle">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => {
                  const v = e.target.checked;
                  onRememberChange(v);
                  setAskClear(!v && saved.length > 0);
                }}
              />
              <span>この端末に保存して、次回はファイルを選ばずにすぐ開く</span>
            </label>
            {askClear && saved.length > 0 && (
              <div className="remember-ask" role="group" aria-label="保存してあるトークの扱い">
                <span>これから読み込むトークは保存しません。保存してある{saved.length}件のトークも消しますか？</span>
                <div className="remember-ask-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => {
                      onClearSaved();
                      setAskClear(false);
                    }}
                  >
                    <Icon name="trash" size={14} />
                    すべて消す
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAskClear(false)}>
                    残しておく
                  </button>
                </div>
              </div>
            )}

            <div className="privacy-note">
              <Icon name="check" size={14} strokeWidth={2.6} style={{ flex: "none", marginTop: 1 }} />
              <span>
                ファイルはブラウザの中だけで解析されます。サーバーへの送信は一切ありません。保存する場合も、この端末の中だけです。
              </span>
            </div>

            {error && <div className="upload-error">{error}</div>}
          </div>

          {suggestHome && (
            <div className="home-tip">
              <Icon name="info" size={15} style={{ flex: "none", marginTop: 1 }} />
              <span>
                Safariの共有ボタン →「ホーム画面に追加」で、アプリのように開けます。
              </span>
            </div>
          )}

          <div className="howto-tabs chip-scroll" role="group" aria-label="読み込み方">
            {HOWTO_TABS.map(([key, label]) => (
              <button key={key} type="button" className="chip" aria-pressed={howto === key} onClick={() => setHowto(key)}>
                {label}
              </button>
            ))}
          </div>
          {howto === "line" ? (
            <div className="steps">
              <div className="step">
                <span className="step-num">1</span>
                <span>LINEのトーク画面右上の設定を開く</span>
              </div>
              <div className="step">
                <span className="step-num">2</span>
                <span>「トーク履歴を送信」→「テキストファイル」を選ぶ</span>
              </div>
              <div className="step">
                <span className="step-num">3</span>
                <span>保存した .txt ファイルを、ここに読み込む</span>
              </div>
            </div>
          ) : howto === "instagram" ? (
            <div className="steps">
              <div className="step">
                <span className="step-num">1</span>
                <span>Instagramのプロフィール →「≡」→「アカウントセンター」→「あなたの情報とアクセス許可」→「個人情報をダウンロード」を開く</span>
              </div>
              <div className="step">
                <span className="step-num">2</span>
                <span>
                  情報の種類は「メッセージ」、<strong>形式は「JSON」</strong>、期間は「全期間」を選んでファイルを作成
                  <span className="small muted">HTML形式だと読み込めません。メディアの画質を「低」にすると、zip が小さくなります。</span>
                </span>
              </div>
              <div className="step">
                <span className="step-num">3</span>
                <span>
                  準備ができたら zip をダウンロードして、そのまま読み込む（会話の一覧から選べます）
                  <span className="small muted">相手の発言も入っているので、LINEと同じように2人やグループで分析できます。</span>
                </span>
              </div>
            </div>
          ) : howto === "x" ? (
            <Steps
              items={[
                <>Xの「設定とプライバシー」→「アカウント」→「データのアーカイブをダウンロード」でリクエスト（パスワードの確認があります）</>,
                <>
                  準備ができると通知が届くので（1日〜数日）、zip をダウンロード
                </>,
                <>
                  zip をそのまま読み込み、会話を選ぶ
                  <span className="small muted">XのデータにはIDしか入っていないので、選んだあとに相手の名前を付けられます（付けた名前はこの端末に覚えておきます）。</span>
                </>,
              ]}
            />
          ) : howto === "messenger" ? (
            <Steps
              items={[
                <>Facebookの「設定とプライバシー」→「アカウントセンター」→「あなたの情報とアクセス許可」→「個人情報をダウンロード」を開く</>,
                <>
                  情報の種類は「メッセージ」、<strong>形式は「JSON」</strong>を選んでファイルを作成
                  <span className="small muted">Instagramと同じ流れです。HTML形式だと読み込めません。</span>
                </>,
                <>
                  届いた zip をそのまま読み込み、会話を選ぶ
                  <span className="small muted">エンドツーエンド暗号化されたチャットは、Messengerアプリの設定から別にダウンロードした JSON も読み込めます。</span>
                </>,
              ]}
            />
          ) : howto === "telegram" ? (
            <Steps
              items={[
                <>
                  パソコン版の「Telegram Desktop」で会話を開き、右上の「︙」→「チャット履歴をエクスポート」
                  <span className="small muted">スマホのアプリからは書き出せません。全部の会話なら「設定」→「詳細設定」→「Telegramのデータをエクスポート」。</span>
                </>,
                <>
                  <strong>形式は「Machine-readable JSON」</strong>を選ぶ（写真などのチェックは外してOK）
                </>,
                <>できた result.json を読み込む（フォルダごと zip にしてもOK）</>,
              ]}
            />
          ) : howto === "whatsapp" ? (
            <Steps
              items={[
                <>
                  会話を開いて、相手の名前（グループ名）→「チャットをエクスポート」
                  <span className="small muted">Androidは右上の「︙」→「その他」→「チャットをエクスポート」。</span>
                </>,
                <>「メディアなし」を選ぶ</>,
                <>できた .txt（iPhone は zip）を、そのまま読み込む</>,
              ]}
            />
          ) : (
            <div className="steps">
              <div className="step">
                <span className="step-num">A</span>
                <span>
                  <strong>公式データ（安全）</strong>：Discordのユーザー設定 →「データとプライバシー」→「データをリクエスト」で「メッセージ」を選んで申請。メールで届く zip（package.zip）を、そのまま読み込みます。届くまで数日〜30日ほどかかることがあります。
                  <span className="small muted">自分が送ったメッセージだけが入っているので、あなたの発言の分析になります。</span>
                </span>
              </div>
              <div className="step">
                <span className="step-num">B</span>
                <span>
                  <strong>書き出しツール</strong>：DiscordChatExporter などで JSON・CSV・TXT に書き出したファイルを読み込みます。相手の発言も入るので、LINEと同じように2人やグループで分析できます。
                  <span className="small muted">
                    自分のアカウントでツールを使うのはDiscordの利用規約違反で、アカウントが止められることがあります。使う場合は自己責任でお願いします。
                  </span>
                </span>
              </div>
            </div>
          )}
        </section>

        <aside className="hero-preview" aria-hidden="true">
          <span className="hero-badge">解析イメージ</span>
          <div className="hero-preview-inner">
            <div className="mini-chat">
              <div className="mini-bubble a">おはよう！今日もいい天気だね☀️</div>
              <div className="mini-bubble b">おはよう〜！ほんと気持ちいいね</div>
              <div className="mini-bubble a">お昼どこ行く？</div>
              <div className="mini-bubble b">駅前の新しいカフェ行ってみたい！</div>
              <div className="mini-bubble a">いいね、12時半に現地集合？</div>
              <div className="mini-bubble b">了解🫡</div>
            </div>
            <div className="mini-stats">
              <div className="mini-stat">
                <strong>2,418</strong>
                <span>メッセージ</span>
              </div>
              <div className="mini-stat">
                <strong>142日</strong>
                <span>やりとり</span>
              </div>
              <div className="mini-stat">
                <strong>21:00</strong>
                <span>いちばん話す時間</span>
              </div>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "10px 12px",
                borderRadius: 12,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                fontSize: 11.5,
                color: "var(--muted)",
              }}
            >
              <Icon name="flame" size={15} style={{ color: "var(--b)" }} />
              連続記録 <strong style={{ color: "var(--text)" }}>18日</strong> 更新中
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
