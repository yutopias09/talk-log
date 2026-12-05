import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./components/Icon";
import { PersonChip, RangePicker, useEscape } from "./components/ui";
import { useGlassSlider } from "./components/GlassSlider";
import { parseLineChatAsync } from "./lib/parse";
import type { ParsedChat, RangeKey } from "./lib/types";
import { normalizeTrendWord, readStored, useChatStats, useStoredState, useTheme, type ThemePref } from "./lib/useStats";
import { SettingsSheet } from "./components/SettingsSheet";
import { PackagePicker } from "./components/PackagePicker";
import type { ArchiveChannel } from "./lib/archive";
import { ChatFormatError } from "./lib/convert";
import { openChatFile, type ArchiveMeta, type OpenedArchive } from "./lib/chatLoader";
import { saveXNames } from "./lib/xdm";
import { SOURCE_LABEL } from "./lib/types";
import { fmtInt } from "./lib/format";
import { MOBILE_VIEWS, MOBILE_VIEWS_CONVS, MOBILE_VIEWS_GROUP, VIEWS, VIEW_MAP, viewAvailable, type ViewKey } from "./nav";
import { UploadView } from "./views/UploadView";
import { OverviewView } from "./views/OverviewView";
import { DetailView } from "./views/DetailView";
import { HistoryView } from "./views/HistoryView";
import { StreakView } from "./views/StreakView";
import { HourlyView } from "./views/HourlyView";
import { BreakdownView } from "./views/BreakdownView";
import { CalendarView } from "./views/CalendarView";
import { SearchView } from "./views/SearchView";
import { MonthlyView } from "./views/MonthlyView";
import { CompareView } from "./views/CompareView";
import { ShareView } from "./views/ShareView";
import { ReplayView } from "./views/ReplayView";
import { MemoriesView } from "./views/MemoriesView";
import { WordsView } from "./views/WordsView";
import { CallsView } from "./views/CallsView";
import { MembersView } from "./views/MembersView";
import { ConvsView } from "./views/ConvsView";
import { ReactionsView } from "./views/ReactionsView";
import { TrendsView } from "./views/TrendsView";
import { hotDays, moodTrend, relationTrend } from "./lib/trends";
import { isGroup, memberMonths, memberSignatureWords, memberStats, replyPairs, swapFutari, withPair, isSolo } from "./lib/group";
import { clearSavedChats, deleteSavedChat, listSavedChats, loadSavedChatText, saveChat, type SavedChatMeta } from "./lib/storage";
import { isWordsReady, SMALL_ENOUGH, warmWords } from "./lib/wordIndex";
import {
  calendarDays,
  emojiRanking,
  emojiTrend,
  hotConversation,
  lifestyle,
  monthlyStats,
  replyStats,
  topicCounts,
  typeCounts,
  RANGE_OPTIONS,
  weekdayHourMatrix,
  wordRanking,
} from "./lib/analytics";
import { prefetch } from "./lib/idle";
import { callStats, chatForRange, conversationHabits, longestGaps, sharedLinks, signatureWords, wordTrend, yearsOf, yearSummary, yearWords } from "./lib/insights";
import { buildStorySlides } from "./lib/story";

const RANGE_VIEWS: ViewKey[] = ["overview", "detail", "hourly", "breakdown", "history", "search", "convs"];

export default function App() {
  const [chat, setChat] = useState<ParsedChat | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [theme, toggleTheme, themePref, setThemePref] = useTheme();
  // 前回のトークをこの端末に保存して、次回すぐ開けるようにする
  const [remember, setRemember] = useStoredState<boolean>("talklog-remember", true);
  const [saved, setSaved] = useState<SavedChatMeta[]>([]);
  // 一覧の読み直しが重なったら、最後に頼んだ結果だけを使う
  const savedSeq = useRef(0);
  const refreshSaved = useCallback(() => {
    const seq = ++savedSeq.current;
    return listSavedChats().then((list) => {
      if (seq === savedSeq.current) setSaved(list);
    });
  }, []);
  useEffect(() => {
    refreshSaved();
  }, [refreshSaved]);

  // 読み込みの番号（読み込み中に別のファイルを選んだら、古いほうの結果は使わない）
  const loadSeq = useRef(0);
  const loadText = useCallback(
    async (text: string, name?: string, persist = true, seq = ++loadSeq.current) => {
      setError(null);
      try {
        // 少しずつ読むので、大きなトークでも読み込み中に画面が固まらない
        const parsed = await parseLineChatAsync(text);
        if (seq !== loadSeq.current) return;
        if (!parsed) {
          setError(
            "メッセージが見つかりませんでした。LINEの「トーク履歴を送信」で書き出した .txt か、Discord・Instagram・X・Messenger・Telegram・WhatsAppから書き出したファイルを選んでください。",
          );
          return;
        }
        setChat(parsed);
        setFileName(name ?? null);
        if (persist && remember && name !== "サンプルデータ") {
          const msgs = parsed.messages;
          const members = parsed.members?.length ? parsed.members.map((m) => m.name) : [parsed.names.a, parsed.names.b];
          saveChat(text, name || parsed.chatTitle || "トーク履歴", {
            count: parsed.messageCount,
            from: msgs[0]?.date,
            to: msgs[msgs.length - 1]?.date,
            members,
          }).then(refreshSaved);
        }
      } catch {
        if (seq === loadSeq.current) setError("ファイルの読み込みに失敗しました。もう一度お試しください。");
      }
    },
    [remember, refreshSaved],
  );

  const openSaved = useCallback(
    async (id: string) => {
      const entry = saved.find((e) => e.id === id);
      if (!entry) return;
      // 開いている途中で別のファイルを選んだら、あとから選んだほうだけを使う
      const seq = ++loadSeq.current;
      setLoading(true);
      setError(null);
      try {
        const text = await loadSavedChatText(id);
        if (seq !== loadSeq.current) return;
        if (text) await loadText(text, entry.name, false, seq);
        else {
          setError("保存したトークが見つかりませんでした。もう一度ファイルを選んでください。");
          refreshSaved();
        }
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [loadText, saved, refreshSaved],
  );

  const deleteSaved = useCallback(
    (id: string) => {
      // 押したらすぐ一覧から消して、裏で端末から消す（読み直し中の古い一覧は使わない）
      savedSeq.current++;
      setSaved((list) => list.filter((e) => e.id !== id));
      deleteSavedChat(id).then(refreshSaved);
    },
    [refreshSaved],
  );

  const clearSaved = useCallback(() => {
    savedSeq.current++;
    setSaved([]);
    clearSavedChats().then(refreshSaved);
  }, [refreshSaved]);

  // Discord の公式データ・Instagram のデータ（zip）を開いたときの、会話を選ぶ画面
  const [pkg, setPkg] = useState<{ data: ArchiveMeta; archive: OpenedArchive; fileName: string } | null>(null);

  const loadFile = useCallback(
    async (file: File) => {
      // 読み込み中に別のファイルを選んだら、あとから選んだほうだけを使う
      const seq = ++loadSeq.current;
      const stale = () => seq !== loadSeq.current;
      setLoading(true);
      setError(null);
      try {
        // 変換は画面とは別のスレッドで行うので、大きなファイルでも画面は固まらない
        const opened = await openChatFile(file);
        if (stale()) {
          if (opened.kind === "archive") opened.archive.close();
          return;
        }
        if (opened.kind === "text") {
          await loadText(opened.text, file.name, true, seq);
          return;
        }
        const a = opened.archive;
        if (!a.meta.channels.length) {
          a.close();
          setError("読み込めるメッセージがありませんでした。");
        } else if (a.meta.channels.length === 1 && !a.meta.needsNames && !a.meta.ownOnly) {
          // 会話が1つだけなら、選ぶ画面を出さずにそのまま開く
          const text = await a.toText(a.meta.channels);
          a.close();
          if (stale()) return;
          await loadText(text, file.name, true, seq);
        } else {
          setPkg({ data: a.meta, archive: a, fileName: file.name });
        }
      } catch (e) {
        if (stale()) return;
        setError(
          e instanceof ChatFormatError
            ? e.message
            : /\.zip$/i.test(file.name)
              ? "zip を開けませんでした。各アプリの「データのダウンロード」で届いた zip を、そのまま選んでください（ダウンロードが途中で止まって壊れていることもあるので、開けないときはもう一度ダウンロードしてみてください）。"
              : "ファイルの読み込みに失敗しました。もう一度お試しください。",
        );
      } finally {
        if (!stale()) setLoading(false);
      }
    },
    [loadText],
  );

  const pickPackage = useCallback(
    async (channels: ArchiveChannel[], names?: Record<string, string>) => {
      if (!pkg) return;
      const label = SOURCE_LABEL[pkg.data.source];
      // X の相手の名前は、この端末に覚えておく
      if (names && pkg.data.needsNames) saveXNames(names);
      setPkg(null);
      setLoading(true);
      let text: string;
      try {
        text = await pkg.archive.toText(channels, names);
      } catch (e) {
        setError(e instanceof ChatFormatError ? e.message : "この会話を読み込めませんでした。");
        return;
      } finally {
        pkg.archive.close();
        setLoading(false);
      }
      const one = channels.length === 1 ? (names && channels[0].participants?.map((p) => names[p.id]?.trim() || p.placeholder).join("、")) || channels[0].name : "";
      const name = channels.length === 1 ? `${one}（${label}）` : `${label}のすべての会話`;
      setLoading(true);
      try {
        await loadText(text, name);
      } finally {
        setLoading(false);
      }
    },
    [pkg, loadText],
  );

  const picker = pkg && (
    <PackagePicker
      data={pkg.data}
      onPick={pickPackage}
      onCancel={() => {
        pkg.archive.close();
        setPkg(null);
      }}
    />
  );

  const chatKey = useMemo(() => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, [chat]);

  const closeChat = useCallback(() => {
    setChat(null);
    setFileName(null);
    setError(null);
    refreshSaved();
  }, [refreshSaved]);

  // 戻る操作（iPhone の画面の左端からのスワイプ・ブラウザの戻るボタン）をしても、
  // サイトから出てしまわずに最初の画面へ戻れるよう、トークを開いたら履歴を1つ足しておく
  useEffect(() => {
    if (!chat) return;
    const ours = (s: unknown) => !!s && typeof s === "object" && (s as { talklog?: string }).talklog === "chat";
    try {
      if (!ours(history.state)) history.pushState({ talklog: "chat" }, "");
    } catch {
      /* 履歴を使えない環境では何もしない */
    }
    const onPop = (e: PopStateEvent) => {
      if (!ours(e.state)) closeChat();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [chat, closeChat]);

  if (!chat) {
    return (
      <>
      {picker}
      <UploadView
        onFile={loadFile}
        onSample={(text) => loadText(text, "サンプルデータ")}
        error={error}
        loading={loading}
        theme={theme}
        onToggleTheme={toggleTheme}
        saved={saved}
        onOpenSaved={openSaved}
        onDeleteSaved={deleteSaved}
        onClearSaved={clearSaved}
        remember={remember}
        onRememberChange={setRemember}
      />
      </>
    );
  }

  return (
    <>
    {picker}
    <Analyzer
      // 別のトークを読み込んだら、画面の状態（選んでいる画面・比べる2人など）を最初からにする
      key={chatKey}
      chat={chat}
      fileName={fileName}
      theme={theme}
      onToggleTheme={toggleTheme}
      themePref={themePref}
      onThemePref={setThemePref}
      onNewFile={loadFile}
      saved={saved}
      onReset={() => {
        closeChat();
        // 足しておいた履歴も戻しておく（次の「戻る」でサイトから出られるように）
        try {
          const s = history.state as { talklog?: string } | null;
          if (s && s.talklog === "chat") history.back();
        } catch {
          /* ignore */
        }
      }}
    />
    </>
  );
}

interface AnalyzerProps {
  chat: ParsedChat;
  fileName: string | null;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  themePref: ThemePref;
  onThemePref: (p: ThemePref) => void;
  onNewFile: (file: File) => void;
  /** この端末に保存したトーク（「比べる」で選べるように） */
  saved: SavedChatMeta[];
  onReset: () => void;
}

function Analyzer({ chat: baseChat, fileName, theme, onToggleTheme, themePref, onThemePref, onNewFile, saved, onReset }: AnalyzerProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  // トークを開いたら、いちばん上から見せる（読み込み画面でスクロールした位置を引き継がない）
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  const [view, setView] = useState<ViewKey>("overview");
  // グループ（3人以上）のトークでは、人ごとの数字を「比べる2人」で出す（最初は多い順の上位2人）
  const group = isGroup(baseChat);
  const [pairChoice, setPairChoice] = useState<[string, string] | null>(null);
  const pair = useMemo<[string, string]>(() => {
    const names = new Set((baseChat.members || []).map((m) => m.name));
    if (pairChoice && pairChoice[0] !== pairChoice[1] && names.has(pairChoice[0]) && names.has(pairChoice[1])) return pairChoice;
    return [baseChat.names.a, baseChat.names.b];
  }, [baseChat, pairChoice]);
  const chat = useMemo(() => (group ? withPair(baseChat, pair[0], pair[1]) : baseChat), [group, baseChat, pair]);
  const [rangeKey, setRangeKey] = useStoredState<RangeKey>("talklog-range", "1M", (v) =>
    RANGE_OPTIONS.some((r) => r.key === v) ? (v as RangeKey) : undefined,
  );
  const [compareChat, setCompareChat] = useState<ParsedChat | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useEscape(() => setMenuOpen(false), menuOpen);
  const stats = useChatStats(chat, rangeKey);
  const meta = VIEW_MAP[view];

  // 最初の画面が出たあとで、言葉の集計の下ごしらえを裏で少しずつ始めておく。
  // 終わったら「ことば」「思い出」「通話」で使う重めの集計も先に計算しておく（開いたときにすぐ出せるように）
  useEffect(() => {
    warmWords(chat.messages, 800, [
      () => wordRanking(chat.messages, 8),
      () => signatureWords(chat.messages, chat.names, 8),
      () => sharedLinks(chat.messages),
      () => {
        const saved = readStored("talklog-word-trend", "", normalizeTrendWord);
        const w = (saved || wordRanking(chat.messages, 8)[0]?.word || "").trim();
        if (w) wordTrend(chat, w);
      },
      () => callStats(chat.messages, chat.names),
      () => longestGaps(chat, 5),
      // グループ：メンバー画面の集計も先に
      ...(group
        ? [() => memberStats(chat), () => replyPairs(chat, 8), () => memberMonths(chat, 5), () => memberSignatureWords(chat, 3, 8)]
        : []),
      () => {
        const ys = yearsOf(chat);
        const y = ys[ys.length - 1];
        if (y) {
          yearSummary(chat, y);
          yearWords(chat, y);
        }
      },
      // 「ストーリーで振り返る」（全期間）で使う絵文字と盛り上がった話も先に（押したときにすぐ開けるように）
      () => emojiRanking(chat.messages, 12),
      () => hotConversation(chat.messages, chat.RAW[0]?.date || ""),
      // 「今年のストーリー」の中身も先に数えておく（期間でしぼった配列は同じものを使い回すので、押したときは組み立てるだけ）
      () => {
        const last = chat.RAW[chat.RAW.length - 1]?.date;
        if (last) buildStorySlides(chatForRange(chat, `${last.slice(0, 4)}-01-01`, last, ""), { longest: null, current: null }, "year");
      },
      // 「思い出」で前の年を選んだときのまとめも、近い年から1年ずつ
      ...yearsOf(chat)
        .slice(-3, -1)
        .reverse()
        .flatMap((y) => [() => yearSummary(chat, y), () => yearWords(chat, y)]),
    ]);
  }, [chat, group]);

  // 選んでいる期間の集計（内訳・時間帯・詳細・検索・シェアで使うもの）も、手が空いたときに先に計算しておく。
  // 期間を変えたら、新しい期間の分に入れ替える
  const { messagesInRange, startDate } = stats;
  useEffect(() => {
    const r = messagesInRange;
    const names = chat.names;
    prefetch(
      "range",
      [
        () => calendarDays(chat.RAW),
        () => monthlyStats(chat.RAW),
        () => moodTrend(chat),
        () => relationTrend(chat),
        () => hotDays(chat, 10),
        () => weekdayHourMatrix(r),
        () => lifestyle(r, names),
        () => replyStats(r, names),
        () => typeCounts(r, names),
        () => hotConversation(r, startDate),
        () => conversationHabits(r, names),
        () => emojiRanking(r, 12),
        () => topicCounts(r),
        () => emojiTrend(r),
        // 言葉は、件数が少ないか、全体の下ごしらえが済んでいるときだけ（長い期間でいきなり数えると固まるため）
        () => (r.length <= SMALL_ENOUGH || isWordsReady(chat.messages)) && wordRanking(r, 12),
        () => (r.length <= SMALL_ENOUGH || isWordsReady(chat.messages)) && wordRanking(r, 10),
        () => (r.length <= SMALL_ENOUGH || isWordsReady(chat.messages)) && wordRanking(r, 1),
        () => emojiRanking(r, 1),
      ],
      1500,
    );
  }, [messagesInRange, startDate, chat]);

  const compareSeq = useRef(0);
  const [compareLoading, setCompareLoading] = useState(false);
  // 比べるトークを読み込む（ファイルからでも、保存したトークからでも）
  const loadCompareFrom = useCallback(async (getText: () => Promise<string | null>, title?: string) => {
    setCompareError(null);
    // 続けて別のファイルを選んだら、あとから選んだほうだけを使う
    const seq = ++compareSeq.current;
    setCompareLoading(true);
    try {
      const text = await getText();
      if (seq !== compareSeq.current) return;
      if (text == null) {
        setCompareError("保存したトークが見つかりませんでした。");
        return;
      }
      const parsed = await parseLineChatAsync(text);
      if (seq !== compareSeq.current) return;
      if (!parsed) {
        setCompareError("比較用ファイルからメッセージを読み取れませんでした。");
        return;
      }
      setCompareChat(title && !parsed.chatTitle ? { ...parsed, chatTitle: title } : parsed);
    } catch (e) {
      if (seq === compareSeq.current) setCompareError(e instanceof ChatFormatError ? e.message : "比較用ファイルの読み込みに失敗しました。");
    } finally {
      if (seq === compareSeq.current) setCompareLoading(false);
    }
  }, []);
  const loadCompare = useCallback(
    (file: File) =>
      loadCompareFrom(async () => {
        // 比べるファイルも、変換は別のスレッドで行う
        const opened = await openChatFile(file);
        if (opened.kind === "text") return opened.text;
        // 会話の一覧なら、Discord の公式データはすべての会話をまとめて、ほかはいちばん長い会話を使う
        const a = opened.archive;
        try {
          return await a.toText(a.meta.ownOnly ? a.meta.channels : a.meta.channels.slice(0, 1));
        } finally {
          a.close();
        }
      }),
    [loadCompareFrom],
  );
  const loadCompareSaved = useCallback(
    (id: string) => {
      const entry = saved.find((e) => e.id === id);
      // 比べるために開くだけなので、「最後に開いた日時」は変えない
      return loadCompareFrom(() => loadSavedChatText(id, false), entry?.name);
    },
    [saved, loadCompareFrom],
  );
  // 今開いているトークは、比べる候補から外す
  const compareCandidates = useMemo(
    () => saved.filter((e) => !(e.name === fileName && e.count === baseChat.messageCount)),
    [saved, fileName, baseChat.messageCount],
  );

  const go = useCallback((v: ViewKey) => {
    setView(v);
    setMenuOpen(false);
    // 新しい画面は一番上から（なめらかスクロールは新しい画面の描画と重なって重くなるので、すぐ移動）
    window.scrollTo(0, 0);
  }, []);

  // 下のタブバー：選択中のタブにクリアガラスの枠を敷き、なぞって切り替えられるようにする
  const mobileViews = group ? MOBILE_VIEWS_GROUP : chat.extra?.convs?.length ? MOBILE_VIEWS_CONVS : MOBILE_VIEWS;
  const navGlass = useGlassSlider<ViewKey>({
    value: mobileViews.includes(view) ? view : null,
    onSelect: go,
  });

  const totalDays = chat.RAW.length;
  const grouped = useMemo(
    () =>
      (["分析", "ふり返り", "ツール"] as const).map((g) => ({
        group: g,
        items: VIEWS.filter((v) => v.group === g && viewAvailable(v.key, chat, group)),
      })),
    [group, chat],
  );

  return (
    <div className="app">
      <aside className="sidebar">
        <a className="brand" href="./" onClick={(e) => { e.preventDefault(); onReset(); }}>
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

        <div className="chat-card">
          <div className="chat-card-title">
            <Icon name="message" size={14} style={{ color: "var(--a)", flex: "none" }} />
            <span>{chat.chatTitle || fileName || (group ? "グループのトーク" : "ふたりのトーク")}</span>
          </div>
          <div className="chat-card-meta">
            <span>{fmtInt(chat.messageCount)} 件</span>
            <span>{fmtInt(totalDays)} 日分</span>
            {group && <span>{fmtInt(chat.members.length)} 人</span>}
            {chat.source && chat.source !== "line" && <span className="source-badge">{SOURCE_LABEL[chat.source]}</span>}
          </div>
          {group && <div className="small muted" style={{ marginTop: 8 }}>比べる2人</div>}
          <div className="chat-people">
            <PersonChip name={chat.names.a} who="a" />
            {!isSolo(chat) && <PersonChip name={chat.names.b} who="b" />}
          </div>
        </div>

        <nav className="nav" aria-label="メインナビゲーション">
          {grouped.map((g) => (
            <div key={g.group}>
              <div className="nav-label">{g.group}</div>
              {g.items.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  className="nav-item"
                  aria-current={view === v.key ? "page" : undefined}
                  onClick={() => go(v.key)}
                >
                  <span className="nav-icon">
                    <Icon name={v.icon} size={17} />
                  </span>
                  {v.label}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-actions">
            <label className="btn" style={{ flex: 1, cursor: "pointer" }}>
              <Icon name="refresh" size={15} />
              別のファイル
              <input
                type="file"
                accept=".txt,.json,.csv,.zip,text/plain,application/json,text/csv,application/zip"
                className="visually-hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onNewFile(file);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-icon"
              onClick={onToggleTheme}
              aria-label={theme === "dark" ? "ライトテーマに切り替える" : "ダークテーマに切り替える"}
              title={theme === "dark" ? "ライトテーマ" : "ダークテーマ"}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
            </button>
            <button type="button" className="btn btn-icon" onClick={() => setSettingsOpen(true)} aria-label="表示の設定" title="表示の設定">
              <Icon name="settings" size={17} />
            </button>
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="main-inner">
          <div className="topbar">
            <div className="page-heading">
              <div className="eyebrow">
                <Icon name={meta.icon} size={13} />
                {meta.group}
              </div>
              <h1 className="page-title">{swapFutari(meta.title, chat)}</h1>
              <p className="page-desc">{swapFutari(meta.description, chat)}</p>
            </div>
            <div className="topbar-tools">
              {view === "overview" && (
                <button type="button" className="btn btn-accent topbar-share" onClick={() => go("share")}>
                  <Icon name="share" size={15} />
                  シェアカード
                </button>
              )}
              {RANGE_VIEWS.includes(view) && <RangePicker value={rangeKey} onChange={setRangeKey} />}
              <button
                type="button"
                className="btn btn-icon"
                onClick={onToggleTheme}
                aria-label={theme === "dark" ? "ライトテーマに切り替える" : "ダークテーマに切り替える"}
                title={theme === "dark" ? "ライトテーマ" : "ダークテーマ"}
              >
                <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
              </button>
              <button type="button" className="btn btn-icon" onClick={() => setSettingsOpen(true)} aria-label="表示の設定" title="表示の設定">
                <Icon name="settings" size={17} />
              </button>
            </div>
          </div>

          <div key={view} className="fade-in">
            {view === "overview" && (
              <OverviewView chat={chat} stats={stats} rangeKey={rangeKey} setRangeKey={setRangeKey} onGo={go} />
            )}
            {view === "detail" && <DetailView chat={chat} stats={stats} rangeKey={rangeKey} setRangeKey={setRangeKey} />}
            {view === "history" && <HistoryView chat={chat} stats={stats} rangeKey={rangeKey} setRangeKey={setRangeKey} />}
            {view === "streak" && <StreakView chat={chat} stats={stats} />}
            {view === "hourly" && <HourlyView chat={chat} stats={stats} rangeKey={rangeKey} setRangeKey={setRangeKey} />}
            {view === "breakdown" && <BreakdownView chat={chat} stats={stats} rangeKey={rangeKey} setRangeKey={setRangeKey} />}
            {view === "calendarmap" && <CalendarView chat={chat} stats={stats} />}
            {view === "search" && <SearchView chat={chat} stats={stats} rangeKey={rangeKey} setRangeKey={setRangeKey} />}
            {view === "monthly" && <MonthlyView chat={chat} stats={stats} />}
            {view === "compare" && (
              <CompareView
                chat={chat}
                stats={stats}
                compareChat={compareChat}
                compareError={compareError}
                compareLoading={compareLoading}
                onLoadCompare={loadCompare}
                savedChats={compareCandidates}
                onLoadSaved={loadCompareSaved}
                onClearCompare={() => {
                  compareSeq.current++;
                  setCompareChat(null);
                  setCompareError(null);
                  setCompareLoading(false);
                }}
              />
            )}
            {view === "share" && <ShareView chat={chat} stats={stats} />}
            {view === "replay" && <ReplayView chat={chat} stats={stats} />}
            {view === "memories" && <MemoriesView chat={chat} stats={stats} />}
            {view === "words" && <WordsView chat={chat} stats={stats} />}
            {view === "calls" && <CallsView chat={chat} stats={stats} />}
            {view === "members" && group && <MembersView chat={chat} pair={pair} onPairChange={setPairChoice} />}
            {view === "trends" && <TrendsView chat={chat} stats={stats} />}
            {view === "convs" && <ConvsView chat={chat} stats={stats} rangeKey={rangeKey} setRangeKey={setRangeKey} />}
            {view === "reactions" && <ReactionsView chat={chat} stats={stats} />}
          </div>
        </div>
      </main>

      <nav
        ref={navGlass.barRef}
        onPointerDown={navGlass.onPointerDown}
        className="bottom-nav glass-bar"
        aria-label="モバイルナビゲーション"
      >
        <span ref={navGlass.pillRef} className="glass-pill" aria-hidden="true" />
        {mobileViews.map((key) => {
          const v = VIEW_MAP[key];
          return (
            <button
              key={key}
              type="button"
              data-glass-key={key}
              aria-current={view === key ? "page" : undefined}
              onClick={() => navGlass.onTap(key)}
            >
              <Icon name={v.icon} size={19} />
              {v.label}
            </button>
          );
        })}
        <button type="button" onClick={() => setMenuOpen(true)} aria-haspopup="dialog">
          <Icon name="detail" size={19} />
          メニュー
        </button>
      </nav>

      {settingsOpen && <SettingsSheet themePref={themePref} onThemePref={onThemePref} onClose={() => setSettingsOpen(false)} />}

      {menuOpen && (
        <div className="sheet-backdrop" onClick={() => setMenuOpen(false)}>
          <div className="sheet" role="dialog" aria-label="メニュー" onClick={(e) => e.stopPropagation()}>
            <div className="spread" style={{ marginBottom: 14 }}>
              <strong style={{ fontFamily: "var(--font-display)", fontSize: 16 }}>メニュー</strong>
              <button type="button" className="btn btn-icon" onClick={() => setMenuOpen(false)} aria-label="閉じる">
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="sheet-actions">
              <label className="btn" style={{ cursor: "pointer" }}>
                <Icon name="refresh" size={15} />
                別のファイル
                <input
                  type="file"
                  accept=".txt,.json,.csv,.zip,text/plain,application/json,text/csv,application/zip"
                  className="visually-hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onNewFile(file);
                    e.target.value = "";
                    setMenuOpen(false);
                  }}
                />
              </label>
              <button type="button" className="btn" onClick={onReset}>
                <Icon name="upload" size={15} />
                最初の画面へ
              </button>
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => {
                  setMenuOpen(false);
                  setSettingsOpen(true);
                }}
                aria-label="表示の設定"
                title="表示の設定"
              >
                <Icon name="settings" size={16} />
              </button>
            </div>
            <div className="sheet-grid">
              {grouped.flatMap((g) => g.items).map((v) => (
                <button
                  key={v.key}
                  type="button"
                  className="sheet-item"
                  aria-current={view === v.key ? "page" : undefined}
                  onClick={() => go(v.key)}
                >
                  <Icon name={v.icon} size={19} />
                  <span>{v.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
