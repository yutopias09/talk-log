// zip ファイルの中から、必要なファイルだけを取り出す小さな読み取り機。
// ファイル全体を読み込まずに、目次（セントラルディレクトリ）と必要な部分だけを読むので、
// 大きな zip（Discord の公式データなど）でも軽い。展開はブラウザの DecompressionStream を使う。

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
}

const u16 = (v: DataView, o: number) => v.getUint16(o, true);
const u32 = (v: DataView, o: number) => v.getUint32(o, true);
const u64 = (v: DataView, o: number) => u32(v, o) + u32(v, o + 4) * 2 ** 32;

async function readRange(file: Blob, start: number, end: number): Promise<DataView> {
  const buf = await file.slice(start, end).arrayBuffer();
  return new DataView(buf);
}

/** zip の目次を読んで、入っているファイルの一覧を返す */
export async function listZip(file: Blob): Promise<ZipEntry[]> {
  const tailSize = Math.min(file.size, 65557);
  const tail = await readRange(file, file.size - tailSize, file.size);
  // 末尾の「目次の終わり」を探す
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (u32(tail, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("zip ではないファイルです");
  let count = u16(tail, eocd + 10);
  let cdSize = u32(tail, eocd + 12);
  let cdOffset = u32(tail, eocd + 16);
  // 大きな zip（ZIP64）
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff || count === 0xffff) {
    const loc = eocd - 20;
    if (loc >= 0 && u32(tail, loc) === 0x07064b50) {
      const recOffset = u64(tail, loc + 8);
      const rec = await readRange(file, recOffset, recOffset + 56);
      if (u32(rec, 0) === 0x06064b50) {
        count = u64(rec, 32);
        cdSize = u64(rec, 40);
        cdOffset = u64(rec, 48);
      }
    }
  }
  const cd = await readRange(file, cdOffset, cdOffset + cdSize);
  const decoder = new TextDecoder("utf-8");
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (u32(cd, p) !== 0x02014b50) break;
    const method = u16(cd, p + 10);
    let compressedSize = u32(cd, p + 20);
    let size = u32(cd, p + 24);
    const nameLen = u16(cd, p + 28);
    const extraLen = u16(cd, p + 30);
    const commentLen = u16(cd, p + 32);
    let offset = u32(cd, p + 42);
    const name = decoder.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    // ZIP64 の追加情報（大きさ・位置が 0xFFFFFFFF のとき）
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = u16(cd, e);
      const len = u16(cd, e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) {
          size = u64(cd, q);
          q += 8;
        }
        if (compressedSize === 0xffffffff) {
          compressedSize = u64(cd, q);
          q += 8;
        }
        if (offset === 0xffffffff) offset = u64(cd, q);
      }
      e += 4 + len;
    }
    entries.push({ name, method, compressedSize, size, offset });
    p = extraEnd + commentLen;
  }
  return entries;
}

/** zip の中の1つのファイルを、文字として取り出す */
export async function readZipText(file: Blob, entry: ZipEntry): Promise<string> {
  const head = await readRange(file, entry.offset, entry.offset + 30);
  if (u32(head, 0) !== 0x04034b50) throw new Error("zip の中身が読めません");
  const start = entry.offset + 30 + u16(head, 26) + u16(head, 28);
  const data = file.slice(start, start + entry.compressedSize);
  if (entry.method === 0) return new TextDecoder("utf-8").decode(await data.arrayBuffer());
  if (entry.method !== 8) throw new Error("この圧縮形式の zip には対応していません");
  if (typeof DecompressionStream === "undefined") throw new Error("このブラウザでは zip を開けません");
  const stream = data.stream().pipeThrough(new DecompressionStream("deflate-raw" as CompressionFormat));
  return new Response(stream).text();
}
