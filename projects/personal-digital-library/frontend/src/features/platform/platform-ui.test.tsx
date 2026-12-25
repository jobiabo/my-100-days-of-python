// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider } from '../../app/ServicesContext';
import { AppRoutes } from '../../app/App';
import { assembleServices, type Services } from '../../app/services';
import { ToastProvider } from '../../components/Toast';
import { freshDatabase } from '../../test/helpers';
import { IdbFileStorage } from '../../services/file-storage/idbFileStorage';
import { AuthProvider } from '../auth/AuthContext';
import { LibraryProvider } from '../library/LibraryContext';
import { setActiveUserId, setCachedProfile } from '../../services/identity';
import { ApiError } from '../../services/api/client';
import type { SessionInfo } from '../../services/auth/authClient';
import { cacheBooks, installDownload } from '../../services/platform/local';
import type { Book } from '../../services/platform/client';

const id = 'f0000000-0000-4000-8000-000000000001';
const user = {
  id,
  fullName: 'Test Admin',
  email: 'admin@example.invalid',
  role: 'ADMIN' as const,
  status: 'ACTIVE' as const,
  avatarUrl: null,
};
function setup(info: SessionInfo | Error, identity: string | null) {
  const { provider } = freshDatabase();
  if (identity) {
    setActiveUserId(identity);
    setCachedProfile(user);
  }
  return assembleServices({
    identity,
    database: provider,
    files: new IdbFileStorage(provider),
    fileStorageFallbackReason: null,
    auth: {
      getSession: async () => {
        if (info instanceof Error) throw info;
        return info;
      },
      logout: async () => undefined,
      googleStartUrl: () => '/login',
    },
    api: { checkHealth: async () => ({ status: 'ok', service: 'pdl', version: '1', time: '' }) },
  });
}
function at(path: string, services: Services) {
  return render(
    <ToastProvider>
      <ServicesProvider services={services}>
        <AuthProvider>
          <LibraryProvider>
            <MemoryRouter initialEntries={[path]}>
              <AppRoutes />
            </MemoryRouter>
          </LibraryProvider>
        </AuthProvider>
      </ServicesProvider>
    </ToastProvider>,
  );
}
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('platform UI', () => {
  it('refuses the admin console for a signed-out visitor', async () => {
    at('/admin', setup({ authenticated: false, googleEnabled: true }, null));
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Overview' })).not.toBeInTheDocument();
  });
  it('uses real API totals and explicit empty chart states for an authorised admin', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          totals: {
            users: 1,
            online: 1,
            today: 0,
            week: 0,
            month: 0,
            published: 0,
            readingActivity: 0,
          },
          registrations: [],
          activeUsers: [],
          engagement: [],
          recentUsers: [],
          recentBooks: [],
        }),
      ),
    );
    at('/admin', setup({ authenticated: true, googleEnabled: true, csrfToken: 't', user }, id));
    expect(await screen.findByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
    expect(await screen.findAllByText('No activity recorded in this period.')).toHaveLength(3);
    expect(screen.getByText('No books added yet.')).toBeVisible();
  });
  it('distinguishes a cached saved book and its offline bytes when the API is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    const services = setup(new ApiError('Offline'), id);
    const book: Book = {
      id: 'f0000000-0000-4000-8000-000000000002',
      title: 'Offline book',
      author: 'Test author',
      description: '',
      language: 'English',
      categoryId: 'category',
      category: 'Science',
      status: 'PUBLISHED',
      featured: false,
      rightsBasis: 'Test only',
      coverUrl: '/test-cover',
      contentHash: 'a'.repeat(64),
      fileSize: 4,
      fileVersion: 1,
      pageCount: 1,
      publishedAt: null,
      readers: 0,
    };
    await installDownload(services, book, new Blob(['%PDF']));
    await cacheBooks(services, [book], true);
    at('/books/' + book.id, services);
    expect(await screen.findByRole('heading', { name: 'Offline book' })).toBeVisible();
    expect(await screen.findByText('Saved to My Library')).toBeVisible();
    expect(await screen.findByText('Available offline')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Read now' })).toHaveAttribute(
      'href',
      '/read/' + book.id,
    );
  });
});
