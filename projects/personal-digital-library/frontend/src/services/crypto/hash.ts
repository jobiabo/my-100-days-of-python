export class HashUnavailableError extends Error {
  constructor() {
    super(
      'SHA-256 is unavailable in this context. Web Crypto requires a secure origin (https or localhost).',
    );
    this.name = 'HashUnavailableError';
  }
}

export function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 of the given bytes as 64 lowercase hex characters (FR-03, sync rule 6). */
export async function sha256Hex(data: Blob | ArrayBuffer | Uint8Array): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) throw new HashUnavailableError();
  const bytes =
    data instanceof Blob
      ? await data.arrayBuffer()
      : data instanceof Uint8Array
        ? (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer)
        : data;
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
}
