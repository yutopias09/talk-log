import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { playTick, vibrate } from "../lib/feedback";

/**
 * 選択中のボタンの下に「クリアガラスの枠」を敷き、
 * タップで移動・指でなぞって移動できるようにするフック。
 *
 * - 枠は React の再描画を通さず、DOM を直接動かす（なぞっても重くならない）
 * - なぞっている間は枠だけが指に付いてきて、指を離したときに1回だけ選択を反映する
 * - タップしたときだけ「ミ」の音と短い振動
 *
 * 使い方: バーの要素に barRef と onPointerDown を付け、中に <span ref={pillRef} className="glass-pill" /> を置く。
 * 選べるボタンには data-glass-key={key} を付け、onClick で onTap(key) を呼ぶ。
 */
export function useGlassSlider<T extends string>({
  value,
  onSelect,
}: {
  value: T | null;
  onSelect: (key: T) => void;
}) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const draggingRef = useRef(false);
  const justDraggedRef = useRef(false);

  const buttons = () =>
    barRef.current ? Array.from(barRef.current.querySelectorAll<HTMLElement>("[data-glass-key]")) : [];

  // ボタンの位置と幅を覚えておく。画面の切り替えのたびに測り直すと、
  // 新しい画面ぜんぶの配置計算をその場でやり直すことになって重くなるため。
  // 測り直すのは、バーの大きさやフォントが変わったときだけ。
  const geoRef = useRef<Map<string, { left: number; width: number }> | null>(null);
  const measure = () => {
    const m = new Map<string, { left: number; width: number }>();
    for (const b of buttons()) m.set(b.dataset.glassKey || "", { left: b.offsetLeft, width: b.offsetWidth });
    geoRef.current = m;
    return m;
  };

  const placeAt = (key: T | null, animate: boolean) => {
    const pill = pillRef.current;
    const geo = geoRef.current;
    if (!pill || !geo) return;
    const g = key === null ? undefined : geo.get(key);
    if (!g || g.width === 0) {
      pill.style.opacity = "0";
      return;
    }
    pill.style.transition = animate ? "transform 0.16s ease-out, width 0.16s ease-out, opacity 0.2s" : "none";
    pill.style.opacity = "1";
    pill.style.width = `${g.width}px`;
    pill.style.transform = `translate3d(${g.left}px, 0, 0)`;
    // 横にスクロールするバーなら、選んだボタンが見えるところまで動かす
    const bar = barRef.current;
    if (bar && bar.classList.contains("is-scroll")) {
      const pad = 12;
      let to = bar.scrollLeft;
      if (g.left - pad < to) to = Math.max(0, g.left - pad);
      else if (g.left + g.width + pad > to + bar.clientWidth) to = g.left + g.width + pad - bar.clientWidth;
      if (to !== bar.scrollLeft) {
        try {
          bar.scrollTo({ left: to, behavior: animate ? "smooth" : "auto" });
        } catch {
          bar.scrollLeft = to;
        }
      }
    }
  };

  /** 選択肢がバーに入りきらないかどうかを調べて、横スクロールの切り替えをする */
  const checkOverflow = () => {
    const bar = barRef.current;
    if (!bar || !bar.classList.contains("segmented")) return;
    const over = bar.scrollWidth > bar.clientWidth + 1;
    if (over !== bar.classList.contains("is-scroll")) bar.classList.toggle("is-scroll", over);
  };

  const valueRef = useRef(value);
  valueRef.current = value;

  // 選択が変わったら枠を合わせる（位置は覚えているので、測り直さない）
  const firstRef = useRef(true);
  useLayoutEffect(() => {
    if (draggingRef.current || !geoRef.current) return;
    placeAt(value, !firstRef.current);
    firstRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // 最初の配置と、画面の幅・フォントが変わったときの置き直し。
  // ResizeObserver は配置計算が終わったあと・描画の前に呼ばれるので、ここで測っても余計な計算にならない
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const again = () => {
      checkOverflow();
      measure();
      if (!draggingRef.current) placeAt(valueRef.current, false);
      firstRef.current = false;
    };
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(again);
      ro.observe(bar);
      for (const b of buttons()) ro.observe(b);
    } else {
      again();
    }
    window.addEventListener("resize", again);
    // フォントが変わってボタンの幅が変わったときも、上の ResizeObserver が知らせてくれる
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const bar = barRef.current;
    const pill = pillRef.current;
    if (!bar || !pill) return;
    // 横にスクロールするバーでは、指でなぞるとスクロールになる（枠を付いてこさせない。選ぶのはタップで）
    if (bar.classList.contains("is-scroll")) return;
    const x0 = e.clientX;
    let active = false;
    let barLeft = 0;
    let list: { key: string; left: number; width: number }[] = [];
    let current: string | undefined;
    let lastWidth = -1;

    const under = (x: number) => {
      const lx = x - barLeft;
      let best = list[0];
      for (const b of list) if (lx >= b.left) best = b;
      return best;
    };
    const follow = (x: number) => {
      if (!list.length) return;
      const target = under(x);
      current = target.key;
      const w = target.width;
      const first = list[0];
      const last = list[list.length - 1];
      const minL = first.left;
      const maxL = last.left + last.width - w;
      const left = Math.min(maxL, Math.max(minL, x - barLeft - w / 2));
      // 指に付いてくる間は、位置（transform）だけを変える。幅は変わったときだけ
      if (w !== lastWidth) {
        pill.style.transition = "width 0.12s ease-out";
        pill.style.width = `${w}px`;
        lastWidth = w;
      }
      pill.style.opacity = "1";
      pill.style.transform = `translate3d(${left}px, 0, 0)`;
    };

    const onMove = (ev: PointerEvent) => {
      // 長押しを待たず、指が少しでも横に動いたらすぐに枠を付いてこさせる
      if (!active && Math.abs(ev.clientX - x0) > 4) {
        active = true;
        draggingRef.current = true;
        // 位置は、なぞり始めに1回だけ調べる（動かしている間は測らない）
        barLeft = bar.getBoundingClientRect().left - bar.scrollLeft;
        const geo = geoRef.current || measure();
        list = [...geo.entries()]
          .filter(([, g]) => g.width > 0)
          .map(([key, g]) => ({ key, left: g.left, width: g.width }))
          .sort((a, b) => a.left - b.left);
        lastWidth = -1;
      }
      if (active) follow(ev.clientX);
    };
    const end = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (!active) return;
      draggingRef.current = false;
      justDraggedRef.current = true;
      setTimeout(() => (justDraggedRef.current = false), 80);
      // 吸い込みアニメーションなしで、その場で選択肢に止める。中身の描画は枠が出てから
      const key = current as T | undefined;
      placeAt(key ?? null, false);
      if (key && key !== value) requestAnimationFrame(() => requestAnimationFrame(() => onSelect(key)));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  /** ボタンの onClick から呼ぶ（なぞった直後のクリックは無視） */
  const onTap = (key: T) => {
    if (justDraggedRef.current) return;
    onSelect(key);
    playTick(659.25, 0.05); // ミ(E5)
    vibrate(7);
  };

  return { barRef, pillRef, onPointerDown, onTap };
}
