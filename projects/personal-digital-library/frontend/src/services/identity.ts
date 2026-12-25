/**
 * Which local library is open on this device.
 *
 * - Guest mode keeps using the original database (`pdl`) and OPFS folder, so nobody loses data.
 * - A signed-in account gets its own database and folder, so two people sharing one browser
 *   profile never see each other's documents.
 * The choice is made synchronously at start-up from `localStorage`, so the app opens (and works
 * offline) without waiting for the server.
 */
import { DB_NAME } from './local-db/schema';
import { DEFAULT_DIRECTORY_NAME } from './file-storage/opfsFileStorage';

const ACTIVE_USER_KEY = 'pdl-active-user';
const PROFILE_KEY = 'pdl-profile';
const PENDING_WIPE_KEY = 'pdl-pending-wipe';
const ATTACH_DECIDED_PREFIX = 'pdl-attach-decided-';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CachedProfile {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  role: 'USER' | 'ADMIN';
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage can be blocked; behave as a guest
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // ignore: nothing useful can be done
  }
}

/** Identities are server-issued UUIDs; anything else is treated as "no user" so names can never be crafted. */
export function isValidUserId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export const databaseNameFor = (userId: string | null): string => (userId && isValidUserId(userId) ? `pdl-u-${userId}` : DB_NAME);
export const fileDirectoryFor = (userId: string | null): string =>
  userId && isValidUserId(userId) ? `${DEFAULT_DIRECTORY_NAME}-${userId}` : DEFAULT_DIRECTORY_NAME;

export function getActiveUserId(): string | null {
  const value = read(ACTIVE_USER_KEY);
  return isValidUserId(value) ? value : null;
}
export function setActiveUserId(userId: string | null): void {
  write(ACTIVE_USER_KEY, userId);
}

export function getCachedProfile(): CachedProfile | null {
  const raw = read(PROFILE_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<CachedProfile>;
    if (!isValidUserId(p.id) || typeof p.fullName !== 'string' || typeof p.email !== 'string') return null;
    return { id: p.id, fullName: p.fullName, email: p.email, avatarUrl: typeof p.avatarUrl === 'string' ? p.avatarUrl : null, role: p.role === 'ADMIN' ? 'ADMIN' : 'USER' };
  } catch {
    return null;
  }
}
/** Display-only cache so the name shows offline. It grants nothing: the server decides every permission. */
export function setCachedProfile(profile: CachedProfile | null): void {
  write(PROFILE_KEY, profile ? JSON.stringify(profile) : null);
}

export const wasAttachDecided = (userId: string): boolean => read(ATTACH_DECIDED_PREFIX + userId) === '1';
export const markAttachDecided = (userId: string): void => write(ATTACH_DECIDED_PREFIX + userId, '1');

/** Local-data removal is performed at the next start-up, before any connection to the data is opened. */
export const requestLocalDataWipe = (userId: string): void => write(PENDING_WIPE_KEY, userId);

export async function runPendingWipe(): Promise<void> {
  const userId = read(PENDING_WIPE_KEY);
  if (!isValidUserId(userId)) {
    write(PENDING_WIPE_KEY, null);
    return;
  }
  try {
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase(databaseNameFor(userId));
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve(); // another tab still has it open; it will be removed when that tab closes
    });
    if (typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function') {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(fileDirectoryFor(userId), { recursive: true }).catch(() => undefined);
    }
    write(ATTACH_DECIDED_PREFIX + userId, null);
  } finally {
    write(PENDING_WIPE_KEY, null);
  }
}

const PENDING_LOGOUT_KEY = 'pdl-pending-logout';
export const pendingServerLogout = (): boolean => read(PENDING_LOGOUT_KEY) === '1';
export const setPendingServerLogout = (pending:boolean): void => write(PENDING_LOGOUT_KEY, pending ? '1' : null);
