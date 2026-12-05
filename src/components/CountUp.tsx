import { useEffect, useRef } from "react";
import { fmtInt } from "../lib/format";

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * 数字を、前の値から新しい値までカウントアップ（ダウン）して見せる。
 * 動いている間は文字だけを直接書き換えるので、画面の組み立て直しは起きず軽い。
 * 動きを減らす設定の端末では、すぐに新しい値を出す。
 */
export function CountUp({ value, duration = 700, format = fmtInt }: { value: number; duration?: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fromRef = useRef<number | null>(null);
  const formatRef = useRef(format);
  formatRef.current = format;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fmt = formatRef.current;
    const from = fromRef.current ?? 0;
    if (reduceMotion() || from === value) {
      el.textContent = fmt(value);
      fromRef.current = value;
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    let last = "";
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const v = from + (value - from) * (1 - Math.pow(1 - t, 3));
      fromRef.current = v;
      const text = fmt(t < 1 ? v : value);
      if (text !== last) {
        el.textContent = text;
        last = text;
      }
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  // 最初の表示は、動きを減らす設定なら最終の値、そうでなければ 0 から
  return (
    <span className="tnum" ref={ref}>
      {reduceMotion() ? format(value) : format(0)}
    </span>
  );
}
