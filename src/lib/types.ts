export type MsgType = "text" | "stamp" | "photo" | "video" | "file" | "other";

export interface Message {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  sender: string;
  content: string;
  type: MsgType;
  /** minutes since 1970-01-01 UTC, used for interval math */
  t: number;
}

export interface DayStat {
  date: string;
  total: number;
  a: number;
  b: number;
  chars: number;
}

export interface HourlyDay {
  date: string;
  hours: number[];
}

export interface Names {
  a: string;
  b: string;
}

/** トークに参加している人（メッセージが多い順） */
export interface Member {
  name: string;
  count: number;
}

/** どこから読み込んだトークか */
export type ChatSource = "line" | "discord" | "instagram" | "messenger" | "x" | "telegram" | "whatsapp";

/** 画面に出す名前 */
export const SOURCE_LABEL: Record<ChatSource, string> = {
  line: "LINE",
  discord: "Discord",
  instagram: "Instagram",
  messenger: "Messenger",
  x: "X",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
};

/** 1つの会話（Discord の「すべての会話をまとめて分析」のとき、会話ごとに数える） */
export interface ConvStat {
  name: string;
  /** dm / group / server / other */
  kind: string;
  count: number;
  chars: number;
  /** "YYYY-MM-DD" → 件数 */
  days: Record<string, number>;
  /** 0〜23時の件数 */
  hours: number[];
}

/** リアクションのついたメッセージ */
export interface ReactionTop {
  date: string;
  time: string;
  sender: string;
  content: string;
  reactions: { emoji: string; actor?: string }[];
}

/** リアクション（いいね・絵文字の反応）の集計。全期間 */
export interface ReactionStat {
  total: number;
  /** [絵文字, 回数]（多い順） */
  emojis: [string, number][];
  /** [付けた人, 付けられた人, 回数]（付けた人が分かるものだけ） */
  pairs: [string, string, number][];
  /** [メッセージを送った人, もらったリアクションの数] */
  received: [string, number][];
  /** [付けた人, 付けた数]（付けた人が分かるものだけ） */
  given: [string, number][];
  /** "YYYY-MM" → 回数 */
  months: Record<string, number>;
  /** いちばんリアクションが多かったメッセージ */
  top: ReactionTop[];
}

/** LINE 以外から読み込んだときだけある、追加の集計 */
export interface ChatExtra {
  convs?: ConvStat[];
  reactions?: ReactionStat;
}

export interface ParsedChat {
  RAW: DayStat[];
  HOURLY_BY_DAY: HourlyDay[];
  /** 人ごとの数字を出す2人（2人のトークならその2人、グループなら選んだ2人。最初は多い順の上位2人） */
  names: Names;
  /** 参加している全員（メッセージが多い順）。3人以上ならグループのトーク */
  members: Member[];
  /** どこのトークか（LINE / Discord / Instagram など） */
  source?: ChatSource;
  /** LINE 以外から読み込んだときの追加の集計（会話ごとの件数・リアクション） */
  extra?: ChatExtra;
  /** Discord の公式データのように、自分が送ったメッセージしか入っていないとき true */
  ownOnly?: boolean;
  chatTitle: string | null;
  messageCount: number;
  messages: Message[];
}

export type RangeKey = "1W" | "2W" | "1M" | "ALL";

export interface RangeOption {
  key: RangeKey;
  label: string;
  days: number;
}

export interface DayStatDelta extends DayStat {
  dayDelta: number;
  dayPct: number;
}

export interface StreakSegment {
  start: string;
  end: string;
  length: number;
}
