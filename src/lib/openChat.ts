import { ChatFormatError, convertChatInput, isZipFile, readChatArchive, type ArchiveChannel, type ChatArchive } from "./archive";
import { readTextFile } from "./readText";
import { setXNameStore } from "./xdm";

// ファイルを開いて、LINE と同じ形の文章（または会話の一覧）にするところ。
// 画面とは別のスレッド（Web Worker）でも、画面と同じスレッドでも同じように動く。

/** 会話の一覧の、画面に渡す部分（中身は持たない） */
export type ArchiveMeta = Omit<ChatArchive, "toText">;

export type OpenReply =
  | { kind: "text"; text: string }
  | { kind: "archive"; id: number; meta: ArchiveMeta }
  | { kind: "error"; message: string; format: boolean };

const archives = new Map<number, ChatArchive>();
let nextId = 1;

function metaOf(a: ChatArchive): ArchiveMeta {
  return {
    source: a.source,
    userName: a.userName,
    ownOnly: a.ownOnly,
    needsNames: a.needsNames,
    channels: a.channels.map(({ id, name, kind, count, first, last, participants }) => ({ id, name, kind, count, first, last, participants })),
  };
}

function errorReply(e: unknown): OpenReply {
  return { kind: "error", message: e instanceof Error ? e.message : String(e), format: e instanceof ChatFormatError };
}

/** ファイルを開く。zip でも文章でも */
export async function openLocal(file: File, xNames: Record<string, string>): Promise<OpenReply> {
  setXNameStore(xNames);
  try {
    if (await isZipFile(file)) {
      const a = await readChatArchive(file, file.name);
      const id = nextId++;
      archives.set(id, a);
      return { kind: "archive", id, meta: metaOf(a) };
    }
    const text = await readTextFile(file);
    const out = convertChatInput(text, file.name);
    if (out === null) return { kind: "text", text };
    if (typeof out === "string") return { kind: "text", text: out };
    const id = nextId++;
    archives.set(id, out);
    return { kind: "archive", id, meta: metaOf(out) };
  } catch (e) {
    return errorReply(e);
  }
}

/** 一覧から選んだ会話を、文章にする */
export function pickLocal(id: number, channelIds: string[], names: Record<string, string> | undefined, xNames: Record<string, string>): OpenReply {
  setXNameStore(xNames);
  const a = archives.get(id);
  if (!a) return { kind: "error", message: "もう一度ファイルを選んでください。", format: true };
  try {
    const set = new Set(channelIds);
    const picked: ArchiveChannel[] = a.channels.filter((c) => set.has(c.id));
    return { kind: "text", text: a.toText(picked, names) };
  } catch (e) {
    return errorReply(e);
  }
}

/** 一覧を使い終わったら、メモリを空ける */
export function dropLocal(id: number): void {
  archives.delete(id);
}
