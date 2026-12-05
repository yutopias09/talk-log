// 画面を触っている（スクロール・タップ・なぞる・キー入力）あいだは、裏の計算を後回しにするための目印。

let lastInput = -Infinity;

if (typeof window !== "undefined") {
  const mark = () => {
    lastInput = performance.now();
  };
  const opts = { passive: true, capture: true } as const;
  for (const ev of ["pointerdown", "touchstart", "touchmove", "wheel", "scroll", "keydown"]) window.addEventListener(ev, mark, opts);
  // マウスを動かすだけでは数えず、押しながらなぞっているときだけ
  window.addEventListener("pointermove", (e) => e.buttons && mark(), opts);
}

/** 直前（0.35秒以内）に画面が操作されたか */
export function userBusy(): boolean {
  return performance.now() - lastInput < 350;
}
