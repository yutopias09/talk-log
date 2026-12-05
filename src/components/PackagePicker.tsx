import { useMemo, useState } from "react";
import { Icon, type IconName } from "./Icon";
import { useEscape } from "./ui";
import { fmtInt } from "../lib/format";
import type { ArchiveChannel, ChannelKind, ChatArchive } from "../lib/archive";

type ArchiveMeta = Omit<ChatArchive, "toText">;
import { SOURCE_LABEL } from "../lib/types";
import { loadXNames } from "../lib/xdm";

const KIND: Record<ChannelKind, { label: string; icon: IconName }> = {
  dm: { label: "DM", icon: "message" },
  group: { label: "グループ", icon: "users" },
  server: { label: "サーバー", icon: "hash" },
  request: { label: "リクエスト", icon: "info" },
  other: { label: "その他", icon: "info" },
};

const kindLabel = (data: ArchiveMeta, k: ChannelKind) => (k === "group" && data.source === "discord" ? "グループDM" : KIND[k].label);

/** Discord の公式データ・Instagram のデータ（zip）から、分析する会話を選ぶ画面 */
export function PackagePicker({
  data,
  onPick,
  onCancel,
}: {
  data: ArchiveMeta;
  onPick: (channels: ArchiveChannel[], names?: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const [q, setQ] = useState("");
  // X は相手が数字の ID でしか分からないので、会話を選んだあと名前を付けてもらう
  const [naming, setNaming] = useState<ArchiveChannel | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  // Esc：名前を付ける画面なら一覧へ戻る。一覧なら閉じる
  useEscape(() => (naming ? setNaming(null) : onCancel()));
  const choose = (c: ArchiveChannel) => {
    if (data.needsNames && c.participants?.length) {
      const saved = loadXNames();
      setNames(Object.fromEntries(c.participants.map((p) => [p.id, saved[p.id] || ""])));
      setNaming(c);
    } else onPick([c]);
  };
  const label = SOURCE_LABEL[data.source];
  const [kind, setKind] = useState<ChannelKind | "all">("all");
  const kinds = useMemo(() => [...new Set(data.channels.map((c) => c.kind))], [data.channels]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.channels.filter((c) => (kind === "all" || c.kind === kind) && (!s || c.name.toLowerCase().includes(s)));
  }, [data.channels, q, kind]);
  const total = data.channels.reduce((n, c) => n + c.count, 0);

  if (naming) {
    return (
      <div className="sheet-backdrop sheet-anywhere" onClick={onCancel}>
        <form
          className="sheet pkg-sheet"
          role="dialog"
          aria-label="相手に名前を付ける"
          onClick={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault();
            onPick([naming], names);
          }}
        >
          <div className="spread" style={{ marginBottom: 6 }}>
            <strong style={{ fontFamily: "var(--font-display)", fontSize: 16 }}>相手に名前を付ける</strong>
            <button type="button" className="btn btn-icon" onClick={onCancel} aria-label="閉じる">
              <Icon name="close" size={16} />
            </button>
          </div>
          <p className="small muted" style={{ margin: "0 0 12px", lineHeight: 1.7 }}>
            {label}のデータには相手の名前が入っていない（数字のIDだけ）ので、分かる名前を付けてください。空欄のままでも分析できます。付けた名前はこの端末に覚えておきます。
          </p>
          <div className="stack" style={{ gap: 12 }}>
            {naming.participants!.map((p) => (
              <label key={p.id} className="name-field">
                <span className="small">
                  <strong>{p.placeholder}</strong>
                  <span className="muted">（{fmtInt(p.count)}件）</span>
                </span>
                {p.sample && <span className="small muted name-sample">最近のメッセージ：「{p.sample}」</span>}
                <input
                  className="input"
                  type="text"
                  placeholder={p.placeholder}
                  value={names[p.id] || ""}
                  maxLength={30}
                  onChange={(e) => setNames((n) => ({ ...n, [p.id]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          <div className="row" style={{ gap: 8, marginTop: 16 }}>
            <button type="button" className="btn" onClick={() => setNaming(null)}>
              戻る
            </button>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
              <Icon name="sparkles" size={15} />
              この名前で分析する
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="sheet-backdrop sheet-anywhere" onClick={onCancel}>
      <div className="sheet pkg-sheet" role="dialog" aria-label="分析する会話を選ぶ" onClick={(e) => e.stopPropagation()}>
        <div className="spread" style={{ marginBottom: 6 }}>
          <strong style={{ fontFamily: "var(--font-display)", fontSize: 16 }}>どの会話を分析する？</strong>
          <button type="button" className="btn btn-icon" onClick={onCancel} aria-label="閉じる">
            <Icon name="close" size={16} />
          </button>
        </div>
        {data.ownOnly ? (
          <>
            <p className="small muted" style={{ margin: "0 0 12px", lineHeight: 1.7 }}>
              Discordの公式データには、
              {data.userName && data.userName !== "あなた" ? (
                <>
                  <strong>{data.userName}</strong>さん（あなた）
                </>
              ) : (
                "あなた"
              )}
              が送ったメッセージだけが入っています。相手のメッセージは入っていないので、あなたの発言の分析になります。
            </p>
            <button type="button" className="btn btn-primary" style={{ width: "100%", marginBottom: 12 }} onClick={() => onPick(data.channels)}>
              <Icon name="sparkles" size={15} />
              すべての会話をまとめて分析（{fmtInt(total)}件）
            </button>
          </>
        ) : (
          <p className="small muted" style={{ margin: "0 0 12px", lineHeight: 1.7 }}>
            {label}のデータに入っていた会話です（{fmtInt(data.channels.length)}件）。分析したい会話を選んでください。
          </p>
        )}
        <input
          className="input"
          type="search"
          placeholder="会話の名前でさがす"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="会話の名前でさがす"
        />
        {kinds.length > 1 && (
          <div className="chip-scroll" role="group" aria-label="会話の種類" style={{ marginTop: 10 }}>
            <button type="button" className="chip" aria-pressed={kind === "all"} onClick={() => setKind("all")}>
              すべて
            </button>
            {kinds.map((k) => (
              <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>
                {kindLabel(data, k)}
              </button>
            ))}
          </div>
        )}
        <ul className="pkg-list">
          {shown.slice(0, 200).map((c) => (
            <li key={c.id}>
              <button type="button" className="pkg-item" onClick={() => choose(c)}>
                <span className="pkg-icon" aria-hidden="true">
                  <Icon name={KIND[c.kind].icon} size={16} />
                </span>
                <span className="pkg-main">
                  <strong>{c.name}</strong>
                  <span className="small muted">
                    {kindLabel(data, c.kind)}・{c.first}〜{c.last}
                  </span>
                </span>
                <span className="pkg-count tnum">{fmtInt(c.count)}件</span>
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className="small muted" style={{ padding: 12 }}>見つかりませんでした</li>}
        </ul>
      </div>
    </div>
  );
}
