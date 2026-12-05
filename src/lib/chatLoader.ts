import OpenChatWorker from "./openChat.worker?worker&inline";
import { ChatFormatError } from "./convert";
import type { ArchiveChannel } from "./archive";
import type { ArchiveMeta, OpenReply } from "./openChat";
import { loadXNames } from "./xdm";

// 画面から使う入り口。変換は Web Worker（画面とは別のスレッド）で行い、使えないときだけ画面のスレッドで行う。

export type { ArchiveMeta };

export interface OpenedArchive {
  meta: ArchiveMeta;
  /** 選んだ会話を、LINE の形の文章にする */
  toText: (channels: ArchiveChannel[], names?: Record<string, string>) => Promise<string>;
  /** 使い終わったら呼ぶ */
  close: () => void;
}

export type Opened = { kind: "text"; text: string } | { kind: "archive"; archive: OpenedArchive };

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, (r: OpenReply) => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new OpenChatWorker();
    worker.onmessage = (e: MessageEvent<{ id: number; reply: OpenReply }>) => {
      const done = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      done?.(e.data.reply);
    };
    worker.onerror = () => {
      // Worker が動かない環境では、画面のスレッドで続ける
      worker?.terminate();
      worker = null;
      for (const [, done] of waiting) done({ kind: "error", message: "__retry__", format: false });
      waiting.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

function ask(msg: Record<string, unknown>): Promise<OpenReply> | null {
  const w = getWorker();
  if (!w) return null;
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    w.postMessage({ ...msg, id });
  });
}

function unwrap(r: OpenReply): string {
  if (r.kind === "error") throw r.format ? new ChatFormatError(r.message) : new Error(r.message);
  if (r.kind !== "text") throw new Error("unexpected reply");
  return r.text;
}

/** ファイルを開く（zip・JSON・テキスト。LINE はそのままの文章を返す） */
export async function openChatFile(file: File): Promise<Opened> {
  const xNames = loadXNames();
  let reply = await ask({ type: "open", file, xNames });
  let local = false;
  if (!reply || (reply.kind === "error" && reply.message === "__retry__")) {
    // 画面のスレッドで変換する（Worker が使えない環境）
    const m = await import("./openChat");
    reply = await m.openLocal(file, xNames);
    local = true;
  }
  if (reply.kind === "error") throw reply.format ? new ChatFormatError(reply.message) : new Error(reply.message);
  if (reply.kind === "text") return { kind: "text", text: reply.text };
  const archiveId = reply.id;
  const meta = reply.meta;
  return {
    kind: "archive",
    archive: {
      meta,
      toText: async (channels, names) => {
        const msg = { type: "pick", archive: archiveId, channels: channels.map((c) => c.id), names, xNames: loadXNames() };
        if (local) {
          const m = await import("./openChat");
          return unwrap(m.pickLocal(archiveId, msg.channels, names, msg.xNames));
        }
        const r = await ask(msg);
        return unwrap(r ?? { kind: "error", message: "もう一度ファイルを選んでください。", format: true });
      },
      close: () => {
        if (local) import("./openChat").then((m) => m.dropLocal(archiveId));
        else worker?.postMessage({ type: "drop", archive: archiveId, id: 0 });
      },
    },
  };
}
