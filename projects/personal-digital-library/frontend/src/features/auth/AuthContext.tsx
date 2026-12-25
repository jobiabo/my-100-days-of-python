import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useServices } from '../../app/ServicesContext';
import {
  getActiveUserId,
  pendingServerLogout,
  setPendingServerLogout,
  getCachedProfile,
  requestLocalDataWipe,
  setActiveUserId,
  setCachedProfile,
  type CachedProfile,
} from '../../services/identity';

/**
 * - checking:     asking the server who is signed in (the app is already usable from the cache)
 * - guest:        no account; the original local library
 * - signedIn:     a valid server session (or, offline, the last known one)
 * - sessionEnded: the server says the session is over (expired, signed out elsewhere, suspended).
 *                 The local library stays readable; platform features need a new sign-in.
 */
export type AuthStatus = 'checking' | 'guest' | 'signedIn' | 'sessionEnded';

interface AuthContextValue {
  status: AuthStatus;
  user: CachedProfile | null;
  googleEnabled: boolean | null;
  /** True when the identity shown comes from the device cache because the server could not be reached. */
  offline: boolean;
  refresh(): Promise<void>;
  signOut(options?: { removeLocalData?: boolean }): Promise<{ serverConfirmed: boolean }>;
  googleStartUrl(returnTo: string): string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { auth, identity } = useServices();
  const [state, setState] = useState<{ status: AuthStatus; user: CachedProfile | null; googleEnabled: boolean | null; offline: boolean }>(() => {
    const cached = identity ? getCachedProfile() : null;
    return cached && cached.id === identity
      ? { status: 'signedIn', user: cached, googleEnabled: null, offline: false }
      : { status: identity ? 'sessionEnded' : 'checking', user: cached && cached.id === identity ? cached : null, googleEnabled: null, offline: false };
  });
  const csrf = useRef<string | null>(null);

  const check = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const info = await auth.getSession(signal);
        if (pendingServerLogout()) {
          // Never adopt a previously signed-out account until the server cookie is revoked.
          if (info.authenticated) await auth.logout(info.csrfToken);
          setPendingServerLogout(false);
          if (!signal?.aborted) setState({ status: 'guest', user: null, googleEnabled: info.googleEnabled, offline: false });
          return;
        }
        if (signal?.aborted) return;
        if (info.authenticated) {
          csrf.current = info.csrfToken;
          const profile: CachedProfile = {
            id: info.user.id,
            fullName: info.user.fullName,
            email: info.user.email,
            avatarUrl: info.user.avatarUrl,
            role: info.user.role,
          };
          if (identity !== profile.id) {
            // First sign-in on this device, or a different account: open that account's own library.
            setActiveUserId(profile.id);
            setCachedProfile(profile);
            if (getActiveUserId() === profile.id) {
              window.location.reload();
              return;
            }
          }
          setCachedProfile(profile);
          setState({ status: 'signedIn', user: profile, googleEnabled: info.googleEnabled, offline: false });
        } else {
          csrf.current = null;
          if (identity) {
            // The local library stays available; only server features need signing in again.
            setState((s) => ({ status: 'sessionEnded', user: s.user ?? getCachedProfile(), googleEnabled: info.googleEnabled, offline: false }));
          } else {
            setCachedProfile(null);
            setState({ status: 'guest', user: null, googleEnabled: info.googleEnabled, offline: false });
          }
        }
      } catch (error) {
        if (signal?.aborted) return;
        // Offline or server down: never sign anyone out because of a network problem.
        console.warn('Session check skipped:', error instanceof Error ? error.message : error);
        setState((s) => ({ ...s, status: s.status === 'checking' ? 'guest' : s.status, offline: s.status !== 'checking' && s.status !== 'guest' }));
      }
    },
    [auth, identity],
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => check(controller.signal));
    const onOnline = () => void check();
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void check(); }, 60_000);
    window.addEventListener('online', onOnline);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
    };
  }, [check]);

  const signOut = useCallback<AuthContextValue['signOut']>(
    async (options) => {
      let serverConfirmed = true;
      try {
        if (!csrf.current) {
          const info = await auth.getSession();
          if (info.authenticated) csrf.current = info.csrfToken;
        }
        await auth.logout(csrf.current);
      } catch {
        serverConfirmed = false; // revoke the still-live server session at the next connection
      }
      setPendingServerLogout(!serverConfirmed);
      const id = identity ?? state.user?.id ?? null;
      if (options?.removeLocalData && id) requestLocalDataWipe(id);
      setActiveUserId(null);
      setCachedProfile(null);
      return { serverConfirmed };
    },
    [auth, identity, state.user?.id],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      refresh: () => check(),
      signOut,
      googleStartUrl: (returnTo) => auth.googleStartUrl(returnTo),
    }),
    [state, check, signOut, auth],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
