// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  databaseNameFor,
  fileDirectoryFor,
  getActiveUserId,
  getCachedProfile,
  isValidUserId,
  markAttachDecided,
  setActiveUserId,
  setCachedProfile,
  wasAttachDecided,
} from '../identity';

const ID = '3f2b8c1e-5a47-4d0e-9b61-0c8e4f7a2d11';

beforeEach(() => localStorage.clear());

describe('identity', () => {
  it('guest mode keeps the original database and folder (nobody loses existing data)', () => {
    expect(databaseNameFor(null)).toBe('pdl');
    expect(fileDirectoryFor(null)).toBe('pdl-files');
  });

  it('each account gets its own database and folder', () => {
    expect(databaseNameFor(ID)).toBe(`pdl-u-${ID}`);
    expect(fileDirectoryFor(ID)).toBe(`pdl-files-${ID}`);
    expect(databaseNameFor(ID)).not.toBe(databaseNameFor('11111111-1111-4111-8111-111111111111'));
  });

  it('only server-style ids are accepted, so storage names cannot be crafted', () => {
    expect(isValidUserId(ID)).toBe(true);
    for (const bad of ['', '../evil', 'pdl', `${ID}/x`, 42, null, undefined]) expect(isValidUserId(bad)).toBe(false);
    expect(databaseNameFor('../evil')).toBe('pdl');
    localStorage.setItem('pdl-active-user', '../evil');
    expect(getActiveUserId()).toBeNull();
  });

  it('remembers the active account across restarts and forgets it on sign-out', () => {
    setActiveUserId(ID);
    expect(getActiveUserId()).toBe(ID);
    setActiveUserId(null);
    expect(getActiveUserId()).toBeNull();
  });

  it('caches a display profile and rejects corrupted cache entries', () => {
    setCachedProfile({ id: ID, fullName: 'Ada', email: 'ada@example.com', avatarUrl: null, role: 'ADMIN' });
    expect(getCachedProfile()).toEqual({ id: ID, fullName: 'Ada', email: 'ada@example.com', avatarUrl: null, role: 'ADMIN' });
    localStorage.setItem('pdl-profile', '{not json');
    expect(getCachedProfile()).toBeNull();
    localStorage.setItem('pdl-profile', JSON.stringify({ id: 'x', fullName: 'A', email: 'a@b.c' }));
    expect(getCachedProfile()).toBeNull();
  });

  it('remembers whether the attach-library offer was decided, per account', () => {
    expect(wasAttachDecided(ID)).toBe(false);
    markAttachDecided(ID);
    expect(wasAttachDecided(ID)).toBe(true);
    expect(wasAttachDecided('11111111-1111-4111-8111-111111111111')).toBe(false);
  });
});
