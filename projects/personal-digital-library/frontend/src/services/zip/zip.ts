/**
 * Minimal ZIP reader/writer with no dependencies. Used for DOCX text extraction and for
 * backups. Writer stores entries uncompressed (PDFs/DOCX are already compressed); reader
 * handles stored and deflated entries. ZIP64 (>4 GB) is not supported.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}

export interface ZipEntry {
  name: string;
  /** Uncompressed size according to the archive. */
  size: number;
  read(): Promise<Uint8Array>;
}

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new ZipError('This browser cannot decompress ZIP data (DecompressionStream is missing).');
  }
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZip(blob: Blob): Promise<ZipEntry[]> {
  if (blob.size < 22) throw new ZipError('Not a ZIP file (too small).');
  const tailStart = Math.max(0, blob.size - (22 + 0xffff));
  const tail = new Uint8Array(await blob.slice(tailStart).arrayBuffer());
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('Not a ZIP file (end record not found).');
  const count = tv.getUint16(eocd + 10, true);
  const cdSize = tv.getUint32(eocd + 12, true);
  const cdOffset = tv.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipError('ZIP64 archives are not supported.');
  }
  if (cdOffset + cdSize > blob.size) throw new ZipError('Corrupt ZIP directory.');

  const cd = new Uint8Array(await blob.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const cv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || cv.getUint32(p, true) !== CD_SIG) throw new ZipError('Corrupt ZIP directory.');
    const flags = cv.getUint16(p + 8, true);
    const method = cv.getUint16(p + 10, true);
    const compressedSize = cv.getUint32(p + 20, true);
    const size = cv.getUint32(p + 24, true);
    const nameLen = cv.getUint16(p + 28, true);
    const extraLen = cv.getUint16(p + 30, true);
    const commentLen = cv.getUint16(p + 32, true);
    const localOffset = cv.getUint32(p + 42, true);
    const name = decoder.decode(cd.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    entries.push({
      name,
      size,
      async read() {
        if (flags & 1) throw new ZipError(`"${name}" is encrypted.`);
        const header = new DataView(await blob.slice(localOffset, localOffset + 30).arrayBuffer());
        if (header.getUint32(0, true) !== LOCAL_SIG) throw new ZipError(`Corrupt entry "${name}".`);
        const start = localOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
        const raw = new Uint8Array(await blob.slice(start, start + compressedSize).arrayBuffer());
        let out: Uint8Array;
        if (method === 0) out = raw;
        else if (method === 8) out = await inflateRaw(raw);
        else throw new ZipError(`Unsupported compression method ${method} in "${name}".`);
        if (out.length !== size) throw new ZipError(`Entry "${name}" has the wrong size.`);
        return out;
      },
    });
  }
  return entries;
}

export interface ZipInput {
  name: string;
  data: Blob | Uint8Array;
}

/** Builds an uncompressed ZIP. Entries are read one at a time to bound memory use. */
export async function createZip(inputs: ZipInput[]): Promise<Blob> {
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const input of inputs) {
    const bytes = input.data instanceof Blob ? new Uint8Array(await input.data.arrayBuffer()) : input.data;
    if (bytes.length >= 0xffffffff || offset >= 0xffffffff) throw new ZipError('Backup too large for the ZIP format used (4 GB limit).');
    const name = encoder.encode(input.name);
    const crc = crc32(bytes);

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, LOCAL_SIG, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x21, true); // 1980-01-01
    lv.setUint32(14, crc, true);
    lv.setUint32(18, bytes.length, true);
    lv.setUint32(22, bytes.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);

    const cdEntry = new Uint8Array(46 + name.length);
    const cv = new DataView(cdEntry.buffer);
    cv.setUint32(0, CD_SIG, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, bytes.length, true);
    cv.setUint32(24, bytes.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cdEntry.set(name, 46);
    central.push(cdEntry);

    parts.push(local as BlobPart, bytes as BlobPart);
    offset += local.length + bytes.length;
  }

  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, EOCD_SIG, true);
  ev.setUint16(8, central.length, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...parts, ...(central as BlobPart[]), end as BlobPart], { type: 'application/zip' });
}
