import { describe, expect, it } from 'vitest';
import { createZip, crc32, readZip, ZipError } from '../zip';

describe('zip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('round-trips entries, including unicode names and binary data', async () => {
    const zip = await createZip([
      { name: 'a/é.txt', data: new TextEncoder().encode('héllo') },
      { name: 'b.bin', data: new Blob([new Uint8Array([0, 255, 7])]) },
    ]);
    const entries = await readZip(zip);
    expect(entries.map((e) => e.name)).toEqual(['a/é.txt', 'b.bin']);
    expect(new TextDecoder().decode(await entries[0]!.read())).toBe('héllo');
    expect([...(await entries[1]!.read())]).toEqual([0, 255, 7]);
  });

  it('rejects data that is not a ZIP', async () => {
    await expect(readZip(new Blob([new Uint8Array(200)]))).rejects.toBeInstanceOf(ZipError);
    await expect(readZip(new Blob(['tiny']))).rejects.toBeInstanceOf(ZipError);
  });
});
