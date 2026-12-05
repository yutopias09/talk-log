import { dropLocal, openLocal, pickLocal } from "./openChat";

// 大きなファイルの変換（zip の展開・JSON の読み込み・LINE の形への書き換え）を、画面とは別のスレッドで行う。
// 変換のあいだも画面が固まらず、スクロールやボタンがそのまま動く。

type Req =
  | { id: number; type: "open"; file: File; xNames: Record<string, string> }
  | { id: number; type: "pick"; archive: number; channels: string[]; names?: Record<string, string>; xNames: Record<string, string> }
  | { id: number; type: "drop"; archive: number };

const ctx = self as unknown as { onmessage: ((e: MessageEvent<Req>) => void) | null; postMessage: (m: unknown) => void };

ctx.onmessage = async (e) => {
  const r = e.data;
  if (r.type === "open") ctx.postMessage({ id: r.id, reply: await openLocal(r.file, r.xNames) });
  else if (r.type === "pick") ctx.postMessage({ id: r.id, reply: pickLocal(r.archive, r.channels, r.names, r.xNames) });
  else dropLocal(r.archive);
};
