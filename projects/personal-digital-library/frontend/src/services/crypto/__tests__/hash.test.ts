import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../hash';

describe('sha256Hex', () => {
  it('matches the known SHA-256 of "abc"', async () => {
    const bytes = new TextEncoder().encode('abc');
    expect(await sha256Hex(bytes)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('hashes a Blob and an ArrayBuffer identically', async () => {
    const bytes = new TextEncoder().encode('hello pdl');
    expect(await sha256Hex(new Blob([bytes]))).toBe(await sha256Hex(bytes.buffer as ArrayBuffer));
  });

  it('hashes only the visible window of a Uint8Array view', async () => {
    const whole = new TextEncoder().encode('xxabcxx');
    const view = whole.subarray(2, 5); // "abc"
    expect(await sha256Hex(view)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
