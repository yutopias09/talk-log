import { isSoundOn } from "./prefs";
import { userBusy } from "./busy";
// 効果音と振動（ガラスのバー、トーク再生、お祝いで使う）

type AudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
  __tlAudio?: { ctx: AudioContext; out: AudioNode };
  __tlSilent?: HTMLAudioElement;
};

const IS_IOS =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1));

/** 音の出口を作る（まだ鳴らさない）。作るのに少し時間がかかるので、起動後に手が空いたときに先に作っておく */
function createAudio(): { ctx: AudioContext; out: AudioNode } | null {
  const w = window as AudioWindow;
  const Ctor = window.AudioContext || w.webkitAudioContext;
  if (!Ctor) return null;
  if (!w.__tlAudio) {
    const ctx = new Ctor();
    // スマホの小さいスピーカーでも聞こえるよう少し持ち上げ、割れないようにコンプレッサーを通す
    const gain = ctx.createGain();
    gain.gain.value = 2.4;
    try {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 8;
      comp.attack.value = 0.002;
      comp.release.value = 0.08;
      gain.connect(comp);
      comp.connect(ctx.destination);
    } catch {
      gain.connect(ctx.destination);
    }
    w.__tlAudio = { ctx, out: gain };
  }
  return w.__tlAudio;
}

function getAudio(): { ctx: AudioContext; out: AudioNode } | null {
  const a = createAudio();
  if (a && a.ctx.state !== "running") a.ctx.resume().catch(() => {});
  return a;
}

/* ---- 効果音は1回だけ波形を作って、あとは再生するだけ（タップのたびに音の部品を組み立てない） ---- */

const tickCache = new Map<string, AudioBuffer>();

/** 「ポン」の波形（三角波の基音＋サインの2倍音が、なめらかに小さくなる） */
function tickBuffer(ctx: BaseAudioContext, freq: number, duration: number): AudioBuffer {
  const key = `${freq}|${duration}|${ctx.sampleRate}`;
  let buf = tickCache.get(key);
  if (buf) return buf;
  const rate = ctx.sampleRate;
  const len = Math.ceil(rate * (duration + 0.01));
  buf = ctx.createBuffer(1, len, rate);
  const data = buf.getChannelData(0);
  const layers: [number, number, boolean][] = [
    [freq, 0.2, true],
    [freq * 2, 0.08, false],
  ];
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    let v = 0;
    for (const [f, vol, tri] of layers) {
      // exponentialRampToValueAtTime(0.001) と同じ小さくなり方
      const g = t < duration ? vol * Math.pow(0.001 / vol, t / duration) : 0.001;
      const x = (f * t) % 1;
      v += g * (tri ? 1 - 4 * Math.abs(x - 0.5) : Math.sin(2 * Math.PI * f * t));
    }
    data[i] = v;
  }
  tickCache.set(key, buf);
  return buf;
}

/** 「しゅぽっ」の波形（作るのに時間がかかるので、手が空いたときに作っておく） */
const popCache = new Map<string, AudioBuffer>();

function renderPop(high: boolean, fast: boolean, rate: number): Promise<AudioBuffer> | null {
  const Offline = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Offline) return null;
  const dur = fast ? 0.09 : 0.15;
  const ctx = new Offline(1, Math.ceil(rate * (dur + 0.08)), rate);
  synthPop(ctx, ctx.destination, 0, high, fast);
  return ctx.startRendering();
}

/** 起動後、手が空いたときに音の準備をしておく（最初のタップが重くならないように） */
export function prewarmAudio(): void {
  const run = () => {
    if (!isSoundOn()) return;
    try {
      const a = createAudio();
      if (!a) return;
      tickBuffer(a.ctx, 659.25, 0.05);
      for (const high of [false, true])
        for (const fast of [false, true]) {
          const key = `${high}|${fast}`;
          if (popCache.has(key)) continue;
          renderPop(high, fast, a.ctx.sampleRate)?.then((b) => popCache.set(key, b)).catch(() => {});
        }
    } catch {
      /* 準備できなくても、鳴らすときに作る */
    }
  };
  // 起動直後や、読み込み・操作の最中には作らない（手が空いて、しばらく触られていないときだけ）
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  const attempt = () => {
    if (userBusy()) setTimeout(attempt, 1000);
    else if (ric) ric(run, { timeout: 4000 });
    else run();
  };
  setTimeout(attempt, 4000);
}

function playBuffer(a: { ctx: AudioContext; out: AudioNode }, buf: AudioBuffer): void {
  const src = a.ctx.createBufferSource();
  src.buffer = buf;
  src.connect(a.out);
  src.start(a.ctx.currentTime);
}

/** 無音のWAV（iPhoneでマナースイッチONでも効果音が鳴るように、再生中の扱いにするため） */
function silentWavUrl(): string {
  const n = 800;
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, "data");
  v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

/** 最初のタップで音を使える状態にする（ブラウザは操作の前に音を鳴らせないため） */
export function installAudioUnlock(): void {
  try {
    const unlock = () => {
      // 効果音を切っているときは、音の準備（重い）をしない。あとで入れたときに、最初の音で準備する
      if (!isSoundOn()) return;
      try {
        const w = window as AudioWindow;
        if (IS_IOS) {
          try {
            const nav = navigator as Navigator & { audioSession?: { type: string } };
            if (nav.audioSession) nav.audioSession.type = "playback";
          } catch {
            /* ignore */
          }
          if (!w.__tlSilent) {
            const el = new Audio(silentWavUrl());
            el.loop = true;
            el.setAttribute("playsinline", "");
            w.__tlSilent = el;
          }
          w.__tlSilent.play().catch(() => {});
        }
        const a = getAudio();
        if (a) {
          // 無音を一瞬だけ鳴らして、音の出口を開けておく
          const src = a.ctx.createBufferSource();
          src.buffer = a.ctx.createBuffer(1, 1, 22050);
          src.connect(a.ctx.destination);
          src.start(0);
        }
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("pointerdown", unlock, { capture: true, passive: true });
    window.addEventListener("keydown", unlock, { capture: true });
  } catch {
    /* ignore */
  }
}

/** 短い「ポン」という音。既定はミ(E5)。 */
export function playTick(freq = 659.25, duration = 0.05): void {
  if (!isSoundOn()) return;
  try {
    const a = getAudio();
    if (!a) return;
    playBuffer(a, tickBuffer(a.ctx, freq, duration));
  } catch {
    /* 音が出せない環境では何もしない */
  }
}

/**
 * 「しゅぽっ」: LINEの送信音のような、丸くて落ち着いたポップ音。
 * high=true で少し高め（右側の人）、fast=true で短め（速い再生向け）。
 */
export function playPop(high: boolean, fast: boolean): void {
  if (!isSoundOn()) return;
  try {
    const a = getAudio();
    if (!a) return;
    const cached = popCache.get(`${high}|${fast}`);
    if (cached) playBuffer(a, cached);
    else synthPop(a.ctx, a.out, a.ctx.currentTime, high, fast);
  } catch {
    /* ignore */
  }
}

/** 「しゅぽっ」を組み立てる（ふだんは作っておいた波形を鳴らすので、まだ無いときだけ使う） */
function synthPop(ctx: BaseAudioContext, out: AudioNode, t0: number, high: boolean, fast: boolean): void {
  const dur = fast ? 0.09 : 0.15;
  // しゅ… : ふわっとした息のようなノイズ
  const len = Math.max(64, Math.floor(ctx.sampleRate * 0.04));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const x = i / len;
    data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * Math.min(1, x * 1.2)) * (1 - x);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = high ? 2600 : 2200;
  bp.Q.value = 0.7;
  const gn = ctx.createGain();
  gn.gain.value = fast ? 0.12 : 0.18;
  src.connect(bp);
  bp.connect(gn);
  gn.connect(out);
  src.start(t0);
  // ぽっ : 下からやさしく持ち上がる丸い音
  const f0 = high ? 400 : 320;
  const f1 = high ? 640 : 510;
  const t1 = t0 + 0.03;
  const tone = (mul: number, peak: number, att: number, len2: number) => {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f0 * mul, t1);
    osc.frequency.exponentialRampToValueAtTime(f1 * mul, t1 + dur * 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t1);
    g.gain.linearRampToValueAtTime(peak, t1 + att);
    g.gain.exponentialRampToValueAtTime(0.001, t1 + len2);
    osc.connect(g);
    g.connect(out);
    osc.start(t1);
    osc.stop(t1 + len2 + 0.02);
  };
  tone(1, 0.34, 0.02, dur);
  tone(2, 0.045, 0.015, dur * 0.7);
}

/** お祝いの「ド・ミ・ソ」 */
export function playCelebration(): void {
  playTick(660, 0.1);
  setTimeout(() => playTick(880, 0.12), 110);
  setTimeout(() => playTick(1100, 0.16), 230);
  vibrate([40, 30, 40, 30, 80]);
}

export function vibrate(pattern: number | number[] = 7): void {
  if (!isSoundOn()) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* 対応していない端末では何もしない */
  }
}
