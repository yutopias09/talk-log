import { fmtInt } from "./format";

export interface ShareData {
  title: string;
  names: { a: string; b: string };
  rangeLabel: string;
  total: number;
  days: number;
  avg: number;
  chars: number;
  peakHour: number;
  topWord?: string;
  topEmoji?: string;
  a: number;
  b: number;
  streak: number;
  longestStreak: number;
  /** グループのとき：メンバーごとのメッセージ数（多い順） */
  members?: { name: string; count: number }[];
  stamps?: number;
  photos?: number;
  calls?: number;
  callSec?: number;
  /** ポジティブ度（%） */
  mood?: number;
  /** 自分の発言だけのトーク（Discord の公式データ）：2人の割合は描かない */
  solo?: boolean;
}

/** カードのデザイン */
export type CardLayout = "standard" | "receipt" | "pop";

export const CARD_LAYOUTS: { key: CardLayout; label: string }[] = [
  { key: "standard", label: "スタンダード" },
  { key: "receipt", label: "レシート" },
  { key: "pop", label: "ポップ" },
];

/** グループのメンバーの色（カード用。上位5人＋その他） */
const MEMBER_CARD_COLORS = ["#5B9DFF", "#FF7AA8", "#3ED5A0", "#FFB547", "#B08CFF"];
const MEMBER_OTHER_COLOR = "#8A93A6";

export type CardFormat = "portrait" | "square" | "story";
export type CardThemeKey = "midnight" | "sunset" | "paper";

export const CARD_FORMATS: { key: CardFormat; label: string; w: number; h: number }[] = [
  { key: "portrait", label: "4:5", w: 1080, h: 1350 },
  { key: "square", label: "1:1", w: 1080, h: 1080 },
  { key: "story", label: "9:16", w: 1080, h: 1920 },
];

interface Palette {
  bg: [string, string];
  glowA: string;
  glowB: string;
  text: string;
  sub: string;
  line: string;
  accentA: string;
  accentB: string;
  panel: string;
  panelBorder: string;
}

export const CARD_THEMES: { key: CardThemeKey; label: string; swatch: string }[] = [
  { key: "midnight", label: "ミッドナイト", swatch: "#1b2440" },
  { key: "sunset", label: "サンセット", swatch: "#ff8a5b" },
  { key: "paper", label: "ペーパー", swatch: "#f6efe4" },
];

const PALETTES: Record<CardThemeKey, Palette> = {
  midnight: {
    bg: ["#0A0F1F", "#141A30"],
    glowA: "rgba(91,157,255,0.30)",
    glowB: "rgba(255,168,92,0.22)",
    text: "#F5F7FF",
    sub: "#A7B0C9",
    line: "rgba(255,255,255,0.10)",
    accentA: "#5B9DFF",
    accentB: "#FFA85C",
    panel: "rgba(255,255,255,0.05)",
    panelBorder: "rgba(255,255,255,0.09)",
  },
  sunset: {
    bg: ["#1B0F14", "#2C1418"],
    glowA: "rgba(255,122,156,0.32)",
    glowB: "rgba(255,183,77,0.28)",
    text: "#FFF7F2",
    sub: "#D6B8B0",
    line: "rgba(255,255,255,0.10)",
    accentA: "#FF7A9C",
    accentB: "#FFB74D",
    panel: "rgba(255,255,255,0.06)",
    panelBorder: "rgba(255,255,255,0.10)",
  },
  paper: {
    bg: ["#FAF6EF", "#F1E8DA"],
    glowA: "rgba(47,111,235,0.14)",
    glowB: "rgba(217,119,6,0.14)",
    text: "#201A14",
    sub: "#7A6E5F",
    line: "rgba(32,26,20,0.10)",
    accentA: "#1F5FD6",
    accentB: "#A85A08",
    panel: "rgba(255,255,255,0.55)",
    panelBorder: "rgba(32,26,20,0.08)",
  },
};

const DISPLAY_FONT = '"Zen Maru Gothic", "Hiragino Maru Gothic ProN", sans-serif';
const BODY_FONT = '"Zen Kaku Gothic New", "Hiragino Kaku Gothic ProN", sans-serif';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
  font: string,
): string[] {
  ctx.font = font;
  const chars = Array.from(text);
  const lines: string[] = [];
  let current = "";
  for (const ch of chars) {
    if (ctx.measureText(current + ch).width > maxWidth && current) {
      lines.push(current);
      current = ch;
      if (lines.length === maxLines) break;
    } else {
      current += ch;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines) {
    const last = Array.from(lines[maxLines - 1]);
    while (last.length && ctx.measureText(last.join("") + "…").width > maxWidth) last.pop();
    if (lines.join("") !== chars.join("")) lines[maxLines - 1] = last.join("") + "…";
  }
  return lines;
}

function formatNumber(n: number): string {
  return fmtInt(n);
}

export async function drawShareCard(
  canvas: HTMLCanvasElement,
  format: CardFormat,
  themeKey: CardThemeKey,
  data: ShareData,
  layout: CardLayout = "standard",
): Promise<void> {
  const preset = CARD_FORMATS.find((f) => f.key === format) || CARD_FORMATS[0];
  const { w, h } = preset;
  const dpr = 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  const p = PALETTES[themeKey];
  if (layout === "receipt") return drawReceipt(ctx, w, h, format, p, data);
  if (layout === "pop") return drawPop(ctx, w, h, format, p, data);

  // Background
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, p.bg[0]);
  bg.addColorStop(1, p.bg[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const glow1 = ctx.createRadialGradient(w * 0.12, h * 0.05, 0, w * 0.12, h * 0.05, w * 0.9);
  glow1.addColorStop(0, p.glowA);
  glow1.addColorStop(1, "transparent");
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, w, h);

  const glow2 = ctx.createRadialGradient(w * 0.95, h * 0.95, 0, w * 0.95, h * 0.95, w * 0.85);
  glow2.addColorStop(0, p.glowB);
  glow2.addColorStop(1, "transparent");
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, w, h);

  // Inner card
  const pad = Math.round(w * 0.055);
  const cardX = pad;
  const cardY = pad;
  const cardW = w - pad * 2;
  const cardH = h - pad * 2;
  roundRect(ctx, cardX, cardY, cardW, cardH, Math.round(w * 0.045));
  ctx.fillStyle = p.panel;
  ctx.fill();
  ctx.strokeStyle = p.panelBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  const left = cardX + Math.round(w * 0.06);
  const right = cardX + cardW - Math.round(w * 0.06);
  const contentW = right - left;
  let y = cardY + Math.round(h * (format === "story" ? 0.075 : 0.06));

  // Header
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${Math.round(w * 0.022)}px ${BODY_FONT}`;
  ctx.fillStyle = p.sub;
  ctx.letterSpacing = "6px";
  ctx.fillText("TALK LOG", left, y);
  ctx.letterSpacing = "0px";
  y += Math.round(h * 0.055);

  const titleSize = Math.round(w * (format === "story" ? 0.056 : 0.05));
  ctx.font = `700 ${titleSize}px ${DISPLAY_FONT}`;
  ctx.fillStyle = p.text;
  const titleLines = fitText(ctx, data.title || "ふたりのトーク", contentW, 2, ctx.font);
  for (const line of titleLines) {
    ctx.fillText(line, left, y);
    y += Math.round(titleSize * 1.25);
  }
  y += Math.round(h * 0.005);

  ctx.font = `500 ${Math.round(w * 0.021)}px ${BODY_FONT}`;
  ctx.fillStyle = p.sub;
  ctx.fillText(data.rangeLabel, left, y);
  y += Math.round(h * (format === "story" ? 0.062 : 0.075));

  // Big total
  const bigSize = Math.round(w * (format === "story" ? 0.185 : 0.155));
  ctx.font = `700 ${bigSize}px ${DISPLAY_FONT}`;
  ctx.fillStyle = p.text;
  const totalText = formatNumber(data.total);
  ctx.fillText(totalText, left, y + bigSize * 0.72);
  const totalWidth = ctx.measureText(totalText).width;
  ctx.font = `700 ${Math.round(w * 0.045)}px ${BODY_FONT}`;
  ctx.fillStyle = p.accentA;
  ctx.fillText("件", left + totalWidth + 12, y + bigSize * 0.72);
  ctx.font = `500 ${Math.round(w * 0.028)}px ${BODY_FONT}`;
  ctx.fillStyle = p.sub;
  ctx.fillText("のやりとり", left, y + bigSize * 0.72 + Math.round(w * 0.05));
  y += bigSize + Math.round(h * (format === "story" ? 0.05 : 0.06));

  // Stat row
  const statH = Math.round(h * (format === "story" ? 0.115 : 0.11));
  const gap = Math.round(w * 0.02);
  const statW = (contentW - gap * 2) / 3;
  const stats = [
    { label: "やりとりした日", value: `${formatNumber(data.days)}日` },
    { label: "1日平均", value: `${data.avg.toFixed(1)}件` },
    { label: "よく話す時間", value: `${data.peakHour}時台` },
  ];
  stats.forEach((s, i) => {
    const x = left + i * (statW + gap);
    roundRect(ctx, x, y, statW, statH, Math.round(w * 0.022));
    ctx.fillStyle = p.panel;
    ctx.fill();
    ctx.strokeStyle = p.panelBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = `500 ${Math.round(w * 0.019)}px ${BODY_FONT}`;
    ctx.fillStyle = p.sub;
    ctx.fillText(s.label, x + statW * 0.09, y + statH * 0.36);
    ctx.font = `700 ${Math.round(w * 0.042)}px ${DISPLAY_FONT}`;
    ctx.fillStyle = p.text;
    ctx.fillText(s.value, x + statW * 0.09, y + statH * 0.72);
  });
  y += statH + Math.round(h * (format === "story" ? 0.035 : 0.05));

  if (data.members && data.members.length >= 3) {
    y = drawMemberShare(ctx, data.members, left, y, contentW, w, h, p.sub, p.text);
    y += Math.round(h * (format === "story" ? 0.035 : 0.045));
  } else if (data.solo) {
    ctx.font = `700 ${Math.round(w * 0.024)}px ${BODY_FONT}`;
    ctx.fillStyle = p.accentA;
    ctx.textAlign = "left";
    ctx.fillText(`${data.names.a}が送ったメッセージ ${formatNumber(data.a)}件`, left, y);
    y += Math.round(w * 0.03);
    ctx.font = `500 ${Math.round(w * 0.019)}px ${BODY_FONT}`;
    ctx.fillStyle = p.sub;
    ctx.fillText("Discordの公式データ（自分の発言だけ）から", left, y);
    y += Math.round(h * (format === "story" ? 0.035 : 0.05));
  } else {
  // Split bar
  ctx.font = `700 ${Math.round(w * 0.024)}px ${BODY_FONT}`;
  ctx.fillStyle = p.accentA;
  ctx.textAlign = "left";
  ctx.fillText(data.names.a, left, y);
  ctx.fillStyle = p.accentB;
  ctx.textAlign = "right";
  ctx.fillText(data.names.b, right, y);
  ctx.textAlign = "left";
  y += Math.round(w * 0.018);

  const barH = Math.round(h * 0.018);
  const total = Math.max(1, data.a + data.b);
  const aW = (data.a / total) * contentW;
  roundRect(ctx, left, y, contentW, barH, barH / 2);
  ctx.fillStyle = p.accentB;
  ctx.fill();
  ctx.save();
  roundRect(ctx, left, y, contentW, barH, barH / 2);
  ctx.clip();
  ctx.fillStyle = p.accentA;
  ctx.fillRect(left, y, aW, barH);
  ctx.restore();
  y += barH + Math.round(h * 0.014);

  ctx.font = `700 ${Math.round(w * 0.022)}px ${BODY_FONT}`;
  ctx.fillStyle = p.accentA;
  ctx.textAlign = "left";
  ctx.fillText(`${Math.round((data.a / total) * 100)}%`, left, y);
  ctx.textAlign = "right";
  ctx.fillStyle = p.accentB;
  ctx.fillText(`${100 - Math.round((data.a / total) * 100)}%`, right, y);
  ctx.textAlign = "left";
  y += Math.round(h * (format === "story" ? 0.035 : 0.05));
  }

  // Highlights
  if (format !== "square") {
    const hlH = Math.round(h * (format === "story" ? 0.15 : 0.13));
    const hlGap = Math.round(w * 0.02);
    const hlW = (contentW - hlGap) / 2;
    const items = [
      { label: "よく使った言葉", value: data.topWord ? `「${data.topWord}」` : "—" },
      { label: "よく使った絵文字", value: data.topEmoji || "—" },
    ];
    items.forEach((it, i) => {
      const x = left + i * (hlW + hlGap);
      roundRect(ctx, x, y, hlW, hlH, Math.round(w * 0.022));
      ctx.fillStyle = p.panel;
      ctx.fill();
      ctx.strokeStyle = p.panelBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.font = `500 ${Math.round(w * 0.019)}px ${BODY_FONT}`;
      ctx.fillStyle = p.sub;
      ctx.fillText(it.label, x + hlW * 0.08, y + hlH * 0.3);
      ctx.font = `700 ${Math.round(w * (i === 1 ? 0.06 : 0.036))}px ${DISPLAY_FONT}`;
      ctx.fillStyle = p.text;
      const valLines = fitText(ctx, it.value, hlW * 0.84, 1, ctx.font);
      ctx.fillText(valLines[0] || "", x + hlW * 0.08, y + hlH * 0.72);
    });
    y += hlH + Math.round(h * (format === "story" ? 0.03 : 0.045));
  }

  // Streak / extra for story
  if (format === "story") {
    const extraH = Math.round(h * 0.095);
    const extraGap = Math.round(w * 0.02);
    const halfW = (contentW - extraGap) / 2;
    const panels = [
      { label: "連続記録 / 最長記録", value: `${data.streak}日 / ${data.longestStreak}日` },
      { label: "打った文字数", value: `${formatNumber(data.chars)}字` },
    ];
    panels.forEach((panel, i) => {
      const x = left + i * (halfW + extraGap);
      roundRect(ctx, x, y, halfW, extraH, Math.round(w * 0.022));
      ctx.fillStyle = p.panel;
      ctx.fill();
      ctx.strokeStyle = p.panelBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.font = `500 ${Math.round(w * 0.019)}px ${BODY_FONT}`;
      ctx.fillStyle = p.sub;
      ctx.fillText(panel.label, x + halfW * 0.08, y + extraH * 0.38);
      ctx.font = `700 ${Math.round(w * 0.036)}px ${DISPLAY_FONT}`;
      ctx.fillStyle = p.text;
      ctx.fillText(panel.value, x + halfW * 0.08, y + extraH * 0.75);
    });
    y += extraH + Math.round(h * (format === "story" ? 0.018 : 0.03));
  }

  // Footer
  const footY = cardY + cardH - Math.round(h * 0.035);
  ctx.font = `500 ${Math.round(w * 0.017)}px ${BODY_FONT}`;
  ctx.fillStyle = p.sub;
  ctx.textAlign = "left";
  ctx.fillText("トーク分析 ・ この端末で作成", left, footY);
  ctx.textAlign = "right";
  ctx.fillText(new Date().toLocaleDateString("ja-JP"), right, footY);
  ctx.textAlign = "left";
}

/** グループのメンバーの割合（帯グラフと、上位3人の名前） */
function drawMemberShare(
  ctx: CanvasRenderingContext2D,
  members: { name: string; count: number }[],
  left: number,
  y: number,
  width: number,
  w: number,
  h: number,
  sub: string,
  text: string,
): number {
  const total = Math.max(1, members.reduce((n, m) => n + m.count, 0));
  const top = members.slice(0, 5);
  const other = members.slice(5).reduce((n, m) => n + m.count, 0);
  ctx.textAlign = "left";
  ctx.font = `700 ${Math.round(w * 0.022)}px ${BODY_FONT}`;
  ctx.fillStyle = sub;
  ctx.fillText(`メンバー ${members.length}人`, left, y);
  y += Math.round(w * 0.02);
  const barH = Math.round(h * 0.018);
  ctx.save();
  roundRect(ctx, left, y, width, barH, barH / 2);
  ctx.clip();
  let x = left;
  top.forEach((m, i) => {
    const bw = (m.count / total) * width;
    ctx.fillStyle = MEMBER_CARD_COLORS[i];
    ctx.fillRect(x, y, bw + 1, barH);
    x += bw;
  });
  if (other) {
    ctx.fillStyle = MEMBER_OTHER_COLOR;
    ctx.fillRect(x, y, left + width - x, barH);
  }
  ctx.restore();
  y += barH + Math.round(h * 0.032);
  const colW = width / 3;
  ctx.font = `700 ${Math.round(w * 0.024)}px ${BODY_FONT}`;
  top.slice(0, 3).forEach((m, i) => {
    const cx = left + i * colW;
    ctx.fillStyle = MEMBER_CARD_COLORS[i];
    ctx.beginPath();
    ctx.arc(cx + w * 0.011, y - w * 0.008, w * 0.009, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = text;
    const label = fitText(ctx, `${m.name} ${Math.round((m.count / total) * 100)}%`, colW - w * 0.035, 1, ctx.font)[0] || "";
    ctx.fillText(label, cx + w * 0.028, y);
  });
  return y;
}

/** 下にちりばめる、バーコード風の飾り（タイトルから決まるので毎回同じ） */
function drawBarcode(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, seedText: string, color: string) {
  let seed = 0;
  for (const ch of seedText) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.fillStyle = color;
  let cx = x;
  while (cx < x + width) {
    const bw = 1 + Math.floor(rand() * 4);
    if (rand() > 0.35) ctx.fillRect(cx, y, bw, height);
    cx += bw + 1 + Math.floor(rand() * 3);
  }
}

function hoursText(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h ? `${h}時間${m ? `${m}分` : ""}` : `${m}分`;
}

/** レシート風のカード */
function drawReceipt(ctx: CanvasRenderingContext2D, w: number, h: number, format: CardFormat, p: Palette, data: ShareData) {
  // 背景（テーマの色）
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, p.bg[0]);
  bg.addColorStop(1, p.bg[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const paperW = Math.round(w * 0.8);
  const px = Math.round((w - paperW) / 2);
  const py = Math.round(h * 0.05);
  const paperH = Math.round(h * 0.9);
  const tooth = Math.round(w * 0.018);
  const ink = "#2a2622";
  const faint = "#8b8378";

  // 紙（下の端をギザギザに）
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 14;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + paperW, py);
  ctx.lineTo(px + paperW, py + paperH);
  for (let x = px + paperW; x > px; x -= tooth * 2) {
    ctx.lineTo(x - tooth, py + paperH - tooth);
    ctx.lineTo(Math.max(px, x - tooth * 2), py + paperH);
  }
  ctx.closePath();
  ctx.fillStyle = "#fffdf8";
  ctx.fill();
  ctx.restore();

  const left = px + Math.round(paperW * 0.08);
  const right = px + paperW - Math.round(paperW * 0.08);
  const cw = right - left;
  const cx = px + paperW / 2;
  let y = py + Math.round(h * 0.055);

  ctx.textAlign = "center";
  ctx.fillStyle = faint;
  ctx.font = `700 ${Math.round(w * 0.02)}px ${BODY_FONT}`;
  ctx.letterSpacing = "8px";
  ctx.fillText("TALK LOG", cx, y);
  ctx.letterSpacing = "0px";
  y += Math.round(Math.max(h * 0.045, w * 0.068));
  ctx.fillStyle = ink;
  ctx.font = `700 ${Math.round(w * 0.05)}px ${DISPLAY_FONT}`;
  ctx.fillText(data.members && data.members.length >= 3 ? "みんなの会話レシート" : data.solo ? "あなたの発言レシート" : "ふたりの会話レシート", cx, y);
  y += Math.round(Math.max(h * 0.035, w * 0.045));
  ctx.font = `500 ${Math.round(w * 0.022)}px ${BODY_FONT}`;
  ctx.fillStyle = faint;
  const t = fitText(ctx, `${data.title}・${data.rangeLabel}`, cw, 1, ctx.font)[0] || "";
  ctx.fillText(t, cx, y);
  y += Math.round(h * 0.025);

  const dashed = () => {
    ctx.save();
    ctx.strokeStyle = "rgba(42,38,34,0.35)";
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.restore();
  };
  dashed();

  const items: [string, string][] = [
    ["メッセージ", `${formatNumber(data.total)}件`],
    ["やりとりした日", `${formatNumber(data.days)}日`],
    ["1日平均", `${data.avg.toFixed(1)}件`],
    ["打った文字数", `${formatNumber(data.chars)}字`],
  ];
  if (data.stamps !== undefined) items.push(["スタンプ", `${formatNumber(data.stamps)}回`]);
  if (data.photos !== undefined) items.push(["写真・動画", `${formatNumber(data.photos)}枚`]);
  if (data.calls) items.push(["通話", `${formatNumber(data.calls)}回${data.callSec ? `（${hoursText(data.callSec)}）` : ""}`]);
  items.push(["よく話す時間", `${data.peakHour}時台`]);
  items.push(["最長の連続記録", `${data.longestStreak}日`]);
  if (data.mood !== undefined) items.push(["ポジティブ度", `${Math.round(data.mood)}%`]);
  const extra: [string, string][] = [];
  if (data.topWord) extra.push(["よく使った言葉", `「${data.topWord}」`]);
  if (data.topEmoji) extra.push(["よく使った絵文字", data.topEmoji]);

  // 入る行数に合わせて文字の大きさを決める
  const footerSpace = Math.round(h * (format === "square" ? 0.2 : 0.24));
  const avail = py + paperH - footerSpace - y - Math.round(h * 0.02);
  const rows = items.length + extra.length + (format === "square" ? 0 : 2);
  const rowH = Math.min(Math.round(h * 0.042), Math.floor(avail / Math.max(1, rows)));
  const fs = Math.min(Math.round(w * 0.027), Math.round(rowH * 0.62));
  y += Math.round(rowH * 0.9);

  const row = (label: string, value: string) => {
    ctx.font = `500 ${fs}px ${BODY_FONT}`;
    ctx.textAlign = "left";
    ctx.fillStyle = ink;
    ctx.fillText(label, left, y);
    const lw = ctx.measureText(label).width;
    ctx.font = `700 ${fs}px ${BODY_FONT}`;
    ctx.textAlign = "right";
    ctx.fillText(value, right, y);
    const vw = ctx.measureText(value).width;
    // 点線のつなぎ
    ctx.fillStyle = "rgba(42,38,34,0.3)";
    for (let x = left + lw + fs * 0.6; x < right - vw - fs * 0.5; x += fs * 0.55) ctx.fillRect(x, y - fs * 0.25, 2, 2);
    y += rowH;
  };
  for (const [l, v] of items) row(l, v);
  if (extra.length && format !== "square") {
    y -= rowH * 0.4;
    dashed();
    y += rowH * 0.9;
  }
  for (const [l, v] of format === "square" ? extra.slice(0, 1) : extra) row(l, v);

  // 合計
  y += rowH * 0.1;
  dashed();
  y += Math.round(h * 0.055);
  ctx.textAlign = "left";
  ctx.fillStyle = ink;
  ctx.font = `700 ${Math.round(w * 0.03)}px ${BODY_FONT}`;
  ctx.fillText("TOTAL", left, y);
  ctx.textAlign = "right";
  ctx.font = `700 ${Math.round(w * 0.06)}px ${DISPLAY_FONT}`;
  ctx.fillText(`${formatNumber(data.total)}件`, right, y + Math.round(w * 0.006));

  // バーコードと、ひとこと
  const by = py + paperH - Math.round(h * (format === "square" ? 0.13 : 0.12));
  drawBarcode(ctx, left + cw * 0.15, by, cw * 0.7, Math.round(h * 0.045), data.title + data.total, ink);
  ctx.textAlign = "center";
  ctx.fillStyle = faint;
  ctx.font = `500 ${Math.round(w * 0.018)}px ${BODY_FONT}`;
  ctx.fillText(`ご利用ありがとうございました ・ ${new Date().toLocaleDateString("ja-JP")}`, cx, by + Math.round(h * 0.075));
  ctx.textAlign = "left";
}

/** ポップなカード（大きな数字と、色とりどりのタイル） */
function drawPop(ctx: CanvasRenderingContext2D, w: number, h: number, format: CardFormat, p: Palette, data: ShareData) {
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, p.accentA);
  bg.addColorStop(1, p.accentB);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  // 丸い飾り
  const blobs: [number, number, number, number][] = [
    [0.85, 0.12, 0.28, 0.18],
    [0.1, 0.88, 0.32, 0.16],
    [0.95, 0.7, 0.16, 0.12],
    [0.05, 0.3, 0.1, 0.12],
  ];
  for (const [bx, byy, r, a] of blobs) {
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath();
    ctx.arc(w * bx, h * byy, w * r, 0, Math.PI * 2);
    ctx.fill();
  }

  const pad = Math.round(w * 0.075);
  const left = pad;
  const right = w - pad;
  const cw = right - left;
  let y = pad + Math.round(h * 0.035);
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `700 ${Math.round(w * 0.024)}px ${BODY_FONT}`;
  ctx.letterSpacing = "6px";
  ctx.fillText("TALK LOG", left, y);
  ctx.letterSpacing = "0px";
  y += Math.round(h * 0.06);
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${Math.round(w * 0.062)}px ${DISPLAY_FONT}`;
  for (const line of fitText(ctx, data.title, cw, 2, ctx.font)) {
    ctx.fillText(line, left, y);
    y += Math.round(w * 0.075);
  }
  ctx.font = `500 ${Math.round(w * 0.024)}px ${BODY_FONT}`;
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.fillText(data.rangeLabel, left, y - Math.round(w * 0.02));
  y += Math.round(h * 0.02);

  // 大きな数字のブロック
  const bigH = Math.round(h * (format === "square" ? 0.25 : format === "story" ? 0.2 : 0.22));
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.18)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, left, y, cw, bigH, Math.round(w * 0.05));
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#6b7280";
  ctx.font = `700 ${Math.round(w * 0.024)}px ${BODY_FONT}`;
  ctx.fillText("やりとりしたメッセージ 💬", left + cw * 0.06, y + bigH * 0.26);
  ctx.fillStyle = p.accentA;
  const big = formatNumber(data.total);
  let bigSize = Math.round(w * 0.15);
  ctx.font = `700 ${bigSize}px ${DISPLAY_FONT}`;
  while (ctx.measureText(big).width > cw * 0.72 && bigSize > 40) {
    bigSize -= 4;
    ctx.font = `700 ${bigSize}px ${DISPLAY_FONT}`;
  }
  ctx.fillText(big, left + cw * 0.06, y + bigH * 0.8);
  const bw = ctx.measureText(big).width;
  ctx.fillStyle = p.accentB;
  ctx.font = `700 ${Math.round(w * 0.05)}px ${BODY_FONT}`;
  ctx.fillText("件", left + cw * 0.06 + bw + 10, y + bigH * 0.8);
  y += bigH + Math.round(h * 0.03);

  // タイル（2列）
  const tiles: [string, string, string][] = [
    ["📅", "やりとりした日", `${formatNumber(data.days)}日`],
    ["⏰", "よく話す時間", `${data.peakHour}時台`],
    ["🔥", "最長の連続記録", `${data.longestStreak}日`],
    ["✍️", "1日平均", `${data.avg.toFixed(1)}件`],
  ];
  if (format === "story") {
    tiles.push(["📚", "打った文字数", `${formatNumber(data.chars)}字`]);
    tiles.push(["🥰", "ポジティブ度", data.mood !== undefined ? `${Math.round(data.mood)}%` : "—"]);
  }
  const shown = format === "square" ? tiles.slice(0, 2) : tiles;
  const gap = Math.round(w * 0.025);
  const tw = (cw - gap) / 2;
  const th = Math.round(h * (format === "story" ? 0.095 : 0.105));
  shown.forEach(([emo, label, value], i) => {
    const tx = left + (i % 2) * (tw + gap);
    const ty = y + Math.floor(i / 2) * (th + gap);
    roundRect(ctx, tx, ty, tw, th, Math.round(w * 0.035));
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fill();
    ctx.font = `${Math.round(w * 0.045)}px sans-serif`;
    ctx.fillText(emo, tx + tw * 0.07, ty + th * 0.64);
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.font = `700 ${Math.round(w * 0.019)}px ${BODY_FONT}`;
    ctx.fillText(label, tx + tw * 0.3, ty + th * 0.38);
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(w * 0.04)}px ${DISPLAY_FONT}`;
    ctx.fillText(fitText(ctx, value, tw * 0.66, 1, ctx.font)[0] || "", tx + tw * 0.3, ty + th * 0.78);
  });
  y += Math.ceil(shown.length / 2) * (th + gap) + Math.round(h * 0.01);

  // ことば・絵文字の吹き出し
  if (format !== "square" && (data.topWord || data.topEmoji)) {
    const text = `${data.topWord ? `いちばん使った言葉「${data.topWord}」` : ""}${data.topWord && data.topEmoji ? "  " : ""}${data.topEmoji || ""}`;
    const bh = Math.round(h * 0.07);
    roundRect(ctx, left, y, cw, bh, bh / 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.fillStyle = "#1f2937";
    ctx.font = `700 ${Math.round(w * 0.03)}px ${DISPLAY_FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(fitText(ctx, text, cw * 0.9, 1, ctx.font)[0] || "", w / 2, y + bh * 0.64);
    ctx.textAlign = "left";
    y += bh + Math.round(h * (data.members && data.members.length >= 3 ? 0.02 : 0.03));
  }

  // 割合（2人なら2人、グループならメンバー。自分の発言だけのときは件数）
  if (data.members && data.members.length >= 3) {
    drawMemberShare(ctx, data.members, left, y + Math.round(h * 0.01), cw, w, h, "rgba(255,255,255,0.9)", "#ffffff");
  } else if (data.solo) {
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(w * 0.026)}px ${BODY_FONT}`;
    ctx.textAlign = "left";
    ctx.fillText(`${data.names.a}が送ったメッセージ ${formatNumber(data.a)}件`, left, y + Math.round(h * 0.03));
  } else {
    const total = Math.max(1, data.a + data.b);
    const pa = Math.round((data.a / total) * 100);
    const barH = Math.round(h * 0.022);
    const by = y + Math.round(h * 0.03);
    roundRect(ctx, left, by, cw, barH, barH / 2);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fill();
    ctx.save();
    roundRect(ctx, left, by, cw, barH, barH / 2);
    ctx.clip();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(left, by, (cw * pa) / 100, barH);
    ctx.restore();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(w * 0.024)}px ${BODY_FONT}`;
    ctx.fillText(`${data.names.a} ${pa}%`, left, by - Math.round(w * 0.015));
    ctx.textAlign = "right";
    ctx.fillText(`${100 - pa}% ${data.names.b}`, right, by - Math.round(w * 0.015));
    ctx.textAlign = "left";
  }

  ctx.fillStyle = "rgba(255,255,255,0.8)";
  ctx.font = `500 ${Math.round(w * 0.017)}px ${BODY_FONT}`;
  ctx.fillText("トーク分析 ・ この端末で作成", left, h - pad * 0.4);
  ctx.textAlign = "right";
  ctx.fillText(new Date().toLocaleDateString("ja-JP"), right, h - pad * 0.4);
  ctx.textAlign = "left";
}

export async function ensureFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load(`700 64px "Zen Maru Gothic"`),
      document.fonts.load(`500 32px "Zen Kaku Gothic New"`),
      document.fonts.load(`700 32px "Zen Kaku Gothic New"`),
    ]);
  } catch {
    /* fonts may be unavailable offline */
  }
}

export async function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
