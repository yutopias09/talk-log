// 読み込んだトークを、この端末（ブラウザのIndexedDB）にだけ保存して、次回すぐ開けるようにする。
// いくつかのトークを保存でき、一覧から選んで開ける。サーバーには送らない。いつでも1件ずつ・まとめて消せる。
//
// 保存のしかた（DB "talklog" の "chats" ストア。キーと値の組で入れる）
//   "index"        … 保存したトークの一覧（SavedChatMeta の配列）
//   "text:<id>"    … トークの中身（読み込んだときのテキスト）
//   "last" / "last-meta" … 1件だけ保存していた前のバージョンの形（最初に一覧を読んだときに、新しい形へ移す）

const DB_NAME = "talklog";
const STORE = "chats";
const KEY_INDEX = "index";
const LEGACY_TEXT = "last";
const LEGACY_META = "last-meta";
const textKey = (id: string) => `text:${id}`;

/** 保存しておけるトークの数（これを超えたら、いちばん長く開いていないものから消す） */
export const MAX_SAVED = 10;

export interface SavedChatMeta {
  id: string;
  name: string;
  /** 保存した（または保存し直した）日時 */
  savedAt: number;
  /** 最後に開いた日時（一覧の並び順と、いっぱいのときに消す順に使う） */
  usedAt: number;
  /** テキストの長さ（文字数） */
  size: number;
  /** メッセージの数 */
  count?: number;
  /** 最初と最後のメッセージの日付（YYYY-MM-DD） */
  from?: string;
  to?: string;
  /** 同じトークかどうかを見分ける印（名前と参加している人）。同じトークを保存し直すと新しいほうに置きかえる */
  key: string;
}

/** 保存するときに添える、トークの情報 */
export interface SaveInfo {
  count?: number;
  from?: string;
  to?: string;
  /** 参加している人の名前 */
  members?: string[];
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("no indexedDB"));
      return;
    }
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, 1);
    } catch (e) {
      reject(e);
      return;
    }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => {
      const db = req.result;
      // ほかのタブで新しいバージョンが開かれたら、こちらは閉じて邪魔をしない
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("blocked"));
  });
}

/** 1つのトランザクションの中で store を使う。fn の戻り値（同期で決まる値）を、書き込みが終わってから返す */
function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore, done: (v: T) => void) => void): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        let result: T | undefined;
        let t: IDBTransaction;
        try {
          t = db.transaction(STORE, mode);
        } catch (e) {
          db.close();
          reject(e);
          return;
        }
        t.oncomplete = () => {
          db.close();
          resolve(result as T);
        };
        const fail = () => {
          db.close();
          reject(t.error || new Error("transaction failed"));
        };
        t.onerror = fail;
        t.onabort = fail;
        try {
          fn(t.objectStore(STORE), (v) => {
            result = v;
          });
        } catch (e) {
          try {
            t.abort();
          } catch {
            /* もう終わっている */
          }
          db.close();
          reject(e);
        }
      }),
  );
}

const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 壊れていたり、知らない形だったりする一覧を、使える形にそろえる */
function normalizeIndex(raw: unknown): SavedChatMeta[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SavedChatMeta[] = [];
  for (const e of raw) {
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    if (!isStr(o.id) || !o.id || o.id.length > 64 || seen.has(o.id)) continue;
    if (!isStr(o.name)) continue;
    seen.add(o.id);
    const savedAt = isNum(o.savedAt) ? o.savedAt : 0;
    out.push({
      id: o.id,
      name: o.name.slice(0, 200) || "トーク履歴",
      savedAt,
      usedAt: isNum(o.usedAt) ? o.usedAt : savedAt,
      size: isNum(o.size) ? o.size : 0,
      count: isNum(o.count) ? o.count : undefined,
      from: isStr(o.from) && DATE_RE.test(o.from) ? o.from : undefined,
      to: isStr(o.to) && DATE_RE.test(o.to) ? o.to : undefined,
      key: isStr(o.key) ? o.key : `${o.name}\u0000?`,
    });
  }
  return sortIndex(out);
}

/** 最後に開いた（保存した）ものから順に並べる */
function sortIndex(list: SavedChatMeta[]): SavedChatMeta[] {
  return list.sort((x, y) => Math.max(y.usedAt, y.savedAt) - Math.max(x.usedAt, x.savedAt));
}

function chatKey(name: string, members?: string[]): string {
  const m = members && members.length ? [...new Set(members)].sort().join("\u0001") : "?";
  return `${name}\u0000${m}`;
}

/** 前のバージョンで保存した印（参加している人がわからない）なら、名前だけで同じトークか判断する */
function sameChat(entry: SavedChatMeta, key: string, name: string): boolean {
  if (entry.key === key) return true;
  return entry.key.endsWith("\u0000?") && entry.name === name;
}

function newId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    /* 使えない環境 */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

let migrated = false;

/** 1件だけ保存していた前のバージョンの形を、一覧の形へ移す */
async function migrateLegacy(): Promise<void> {
  if (migrated) return;
  await tx<void>("readwrite", (s) => {
    const metaReq = s.get(LEGACY_META);
    metaReq.onsuccess = () => {
      const meta = metaReq.result as Record<string, unknown> | undefined;
      if (meta === undefined) return;
      const textReq = s.get(LEGACY_TEXT);
      textReq.onsuccess = () => {
        const text = textReq.result;
        const idxReq = s.get(KEY_INDEX);
        idxReq.onsuccess = () => {
          const list = normalizeIndex(idxReq.result);
          if (typeof text === "string" && meta && typeof meta === "object" && isStr(meta.name)) {
            const id = newId();
            const savedAt = isNum(meta.savedAt) ? meta.savedAt : Date.now();
            list.push({ id, name: meta.name || "トーク履歴", savedAt, usedAt: savedAt, size: text.length, key: `${meta.name}\u0000?` });
            s.put(text, textKey(id));
            s.put(sortIndex(list).slice(0, MAX_SAVED), KEY_INDEX);
          }
          s.delete(LEGACY_TEXT);
          s.delete(LEGACY_META);
        };
      };
    };
    // 一覧から外れてしまった中身（途中で止まった保存など）を片づける
    if (typeof s.getAllKeys === "function") {
      const keysReq = s.getAllKeys();
      keysReq.onsuccess = () => {
        const idxReq = s.get(KEY_INDEX);
        idxReq.onsuccess = () => {
          const ids = new Set(normalizeIndex(idxReq.result).map((e) => textKey(e.id)));
          for (const k of keysReq.result) {
            if (typeof k === "string" && k.startsWith("text:") && !ids.has(k)) s.delete(k);
          }
        };
      };
    }
  });
  migrated = true;
}

/** 保存したトークの一覧（最後に開いたものから順）。保存できない環境では空 */
export async function listSavedChats(): Promise<SavedChatMeta[]> {
  try {
    await migrateLegacy();
  } catch {
    /* 移せなくても一覧は読む */
  }
  try {
    return await tx<SavedChatMeta[]>("readonly", (s, done) => {
      const req = s.get(KEY_INDEX);
      req.onsuccess = () => done(normalizeIndex(req.result));
    });
  } catch {
    return [];
  }
}

function isQuotaError(e: unknown): boolean {
  const name = e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "";
  // Safari は容量いっぱいのとき UnknownError になることがある
  return name === "QuotaExceededError" || name === "UnknownError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}

export interface SaveResult {
  ok: boolean;
  /** 容量や件数がいっぱいで消した、古いトークの名前 */
  removed: string[];
}

/**
 * トークを保存する。同じトーク（名前と参加している人が同じ）がすでにあれば、新しいほうに置きかえる。
 * 件数が MAX_SAVED を超えたら、いちばん長く開いていないものから消す。
 * 容量が足りないときは、古いものから1件ずつ消して保存し直す（それでも入らなければ保存しない）。
 */
export async function saveChat(text: string, name: string, info: SaveInfo = {}): Promise<SaveResult> {
  const key = chatKey(name, info.members);
  try {
    await migrateLegacy();
  } catch {
    /* 移せなくても保存は試す */
  }
  // 容量が足りないときに、あと何件古いものを消すか
  let restLen = MAX_SAVED;
  for (let evict = 0; evict <= MAX_SAVED; evict++) {
    try {
      const removed = await tx<string[]>("readwrite", (s, done) => {
        const req = s.get(KEY_INDEX);
        req.onsuccess = () => {
          const list = normalizeIndex(req.result);
          const now = Date.now();
          const same = list.filter((e) => sameChat(e, key, name));
          let rest = list.filter((e) => !sameChat(e, key, name));
          restLen = rest.length;
          const id = newId();
          const entry: SavedChatMeta = {
            id,
            name,
            savedAt: now,
            usedAt: now,
            size: text.length,
            count: info.count,
            from: info.from,
            to: info.to,
            key,
          };
          // 件数の上限と、容量のために消す分（最後に開いたのが古いものから）
          const keep = Math.max(0, Math.min(MAX_SAVED - 1, rest.length - evict));
          const dropped = rest.slice(keep);
          rest = rest.slice(0, keep);
          for (const e of [...same, ...dropped]) s.delete(textKey(e.id));
          s.put(text, textKey(id));
          s.put([entry, ...rest], KEY_INDEX);
          done(dropped.map((e) => e.name));
        };
      });
      return { ok: true, removed };
    } catch (e) {
      // 容量が足りないとき以外（プライベートブラウズなど）は、あきらめる
      // 消せる古いトークがもうないときも、あきらめる
      if (!isQuotaError(e) || evict >= restLen) break;
    }
  }
  return { ok: false, removed: [] };
}

/** 保存したトークの中身。見つからなければ null（そのときは一覧からも外す）。touch=false なら開いた日時を記録しない */
export async function loadSavedChatText(id: string, touch = true): Promise<string | null> {
  try {
    const text = await tx<unknown>("readonly", (s, done) => {
      const req = s.get(textKey(id));
      req.onsuccess = () => done(req.result);
    });
    if (typeof text === "string") {
      if (touch) await touchSavedChat(id);
      return text;
    }
    await deleteSavedChat(id);
    return null;
  } catch {
    return null;
  }
}

/** 開いた日時を記録する（一覧の並び順に使う） */
async function touchSavedChat(id: string): Promise<void> {
  try {
    await tx<void>("readwrite", (s) => {
      const req = s.get(KEY_INDEX);
      req.onsuccess = () => {
        const list = normalizeIndex(req.result);
        const e = list.find((x) => x.id === id);
        if (!e) return;
        e.usedAt = Date.now();
        s.put(sortIndex(list), KEY_INDEX);
      };
    });
  } catch {
    /* 記録できなくても開くのには困らない */
  }
}

/** 1件だけ消す */
export async function deleteSavedChat(id: string): Promise<void> {
  try {
    await tx<void>("readwrite", (s) => {
      const req = s.get(KEY_INDEX);
      req.onsuccess = () => {
        const list = normalizeIndex(req.result).filter((e) => e.id !== id);
        s.delete(textKey(id));
        s.put(list, KEY_INDEX);
      };
    });
  } catch {
    /* ignore */
  }
}

/** 保存したトークをすべて消す */
export async function clearSavedChats(): Promise<void> {
  try {
    await tx<void>("readwrite", (s) => {
      s.clear();
    });
    migrated = true;
  } catch {
    /* ignore */
  }
}
