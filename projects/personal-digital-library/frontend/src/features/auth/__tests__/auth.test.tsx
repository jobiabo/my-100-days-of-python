// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServicesProvider } from '../../../app/ServicesContext';
import { assembleServices, type Services } from '../../../app/services';
import { ToastProvider } from '../../../components/Toast';
import { IdbFileStorage } from '../../../services/file-storage/idbFileStorage';
import { ApiError } from '../../../services/api/client';
import type { AuthClient, SessionInfo } from '../../../services/auth/authClient';
import { getActiveUserId, setActiveUserId, setCachedProfile } from '../../../services/identity';
import { freshDatabase } from '../../../test/helpers';
import { AccountMenu } from '../AccountMenu';
import { AuthProvider, useAuth } from '../AuthContext';
import { describeAuthError } from '../authErrors';
import { LoginPage } from '../LoginPage';

const ID = '3f2b8c1e-5a47-4d0e-9b61-0c8e4f7a2d11';
const user = { id: ID, fullName: 'Ada Lovelace', email: 'ada@example.com', avatarUrl: null, role: 'USER' as const, status: 'ACTIVE' as const };

function setup(session: SessionInfo | Error, identity: string | null = null) {
  const { provider } = freshDatabase();
  const logout = vi.fn(async () => undefined);
  const auth: AuthClient = {
    getSession: async () => {
      if (session instanceof Error) throw session;
      return session;
    },
    logout,
    googleStartUrl: (returnTo) => `/api/v1/auth/google/start?return_to=${encodeURIComponent(returnTo)}`,
  };
  const services: Services = assembleServices({
    database: provider,
    files: new IdbFileStorage(provider),
    fileStorageFallbackReason: 'test',
    api: { checkHealth: async () => ({ status: 'ok', service: 'x', version: '0', time: '' }) },
    auth,
    identity,
  });
  return { services, logout };
}

function Status() {
  const { status, user: u, offline } = useAuth();
  return <p data-testid="status">{`${status}|${u?.fullName ?? '-'}|${offline ? 'offline' : 'online'}`}</p>;
}

function renderAt(path: string, services: Services, children = <Status />) {
  return render(
    <ToastProvider>
      <ServicesProvider services={services}>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/" element={<><AccountMenu />{children}</>} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </ServicesProvider>
    </ToastProvider>,
  );
}

beforeEach(() => localStorage.clear());

describe('auth state', () => {
  it('a visitor with no account is a guest', async () => {
    const { services } = setup({ authenticated: false, googleEnabled: true });
    renderAt('/', services);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('guest|-|online'));
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute('href', '/login');
  });

  it('shows the signed-in account when the library open belongs to it', async () => {
    setActiveUserId(ID);
    setCachedProfile({ id: ID, fullName: 'Ada Lovelace', email: 'ada@example.com', avatarUrl: null, role: 'USER' });
    const { services } = setup({ authenticated: true, googleEnabled: true, csrfToken: 't', user }, ID);
    renderAt('/', services);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signedIn|Ada Lovelace|online'));
    expect(screen.getByRole('button', { name: /account: ada lovelace/i })).toBeInTheDocument();
  });

  it('never signs anyone out because the server cannot be reached', async () => {
    setActiveUserId(ID);
    setCachedProfile({ id: ID, fullName: 'Ada Lovelace', email: 'ada@example.com', avatarUrl: null, role: 'USER' });
    const { services } = setup(new ApiError('Could not reach the server.', null), ID);
    renderAt('/', services);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signedIn|Ada Lovelace|offline'));
  });

  it('keeps the local library readable when the server says the session ended', async () => {
    setActiveUserId(ID);
    setCachedProfile({ id: ID, fullName: 'Ada Lovelace', email: 'ada@example.com', avatarUrl: null, role: 'USER' });
    const { services } = setup({ authenticated: false, googleEnabled: true }, ID);
    renderAt('/', services);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('sessionEnded|Ada Lovelace'));
    expect(getActiveUserId()).toBe(ID); // the account's library is still the one that is open
  });

  it('a cached role is only for display: the account menu shows what the server last said', async () => {
    setActiveUserId(ID);
    setCachedProfile({ id: ID, fullName: 'Ada Lovelace', email: 'ada@example.com', avatarUrl: null, role: 'ADMIN' });
    const { services } = setup({ authenticated: true, googleEnabled: true, csrfToken: 't', user: { ...user, role: 'USER' } }, ID);
    renderAt('/', services);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signedIn'));
    await userEvent.setup().click(screen.getByRole('button', { name: /account:/i }));
    expect(screen.queryByText(/administrator/i)).not.toBeInTheDocument();
  });
});

describe('login page', () => {
  it('offers a clickable Continue with Google that starts the server flow', async () => {
    const { services } = setup({ authenticated: false, googleEnabled: true });
    renderAt('/login?return_to=%2Flibrary', services);
    const link = await screen.findByRole('link', { name: /continue with google/i });
    expect(link).toHaveAttribute('href', '/api/v1/auth/google/start?return_to=%2Flibrary');
    expect(link).not.toHaveAttribute('aria-disabled');
    expect(screen.getByRole('link', { name: /continue as guest/i })).toHaveAttribute('href', '/');
  });

  it('refuses to forward to another website', async () => {
    const { services } = setup({ authenticated: false, googleEnabled: true });
    renderAt('/login?return_to=https%3A%2F%2Fevil.example.com', services);
    expect(await screen.findByRole('link', { name: /continue with google/i })).toHaveAttribute('href', '/api/v1/auth/google/start?return_to=%2F');
  });

  it('explains clearly when Google sign-in is not configured instead of silently doing nothing', async () => {
    const { services } = setup({ authenticated: false, googleEnabled: false });
    renderAt('/login', services);
    expect(await screen.findByText(/has not been set up on this server yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue with google/i })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('link', { name: /continue as guest/i })).toBeInTheDocument();
  });

  it('shows an understandable message for a failed sign-in', async () => {
    const { services } = setup({ authenticated: false, googleEnabled: true });
    renderAt('/login?error=account_suspended', services);
    expect(await screen.findByRole('alert')).toHaveTextContent(/suspended/i);
  });
});

describe('error messages', () => {
  it('has a human message for every code the server can send, and a safe default', () => {
    for (const code of ['access_denied', 'invalid_state', 'provider_unreachable', 'token_exchange_failed', 'invalid_token', 'email_not_verified', 'email_missing', 'account_suspended', 'not_configured', 'service_unavailable']) {
      expect(describeAuthError(code)?.length).toBeGreaterThan(20);
    }
    expect(describeAuthError('???')).toMatch(/something went wrong/i);
    expect(describeAuthError(null)).toBeNull();
  });
});
