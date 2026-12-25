// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshDatabase } from '../../test/helpers';
import { IdbFileStorage } from '../../services/file-storage/idbFileStorage';
import { fileKeyForDocument } from '../../services/file-storage/types';
import type { NewDocumentInput } from '../../types/document';
import { App } from '../App';
import { assembleServices, type Services } from '../services';

function makeServices(): Services {
  const { provider } = freshDatabase();
  return assembleServices({
    database: provider,
    files: new IdbFileStorage(provider),
    fileStorageFallbackReason: 'test',
    api: { checkHealth: async () => ({ status: 'ok', service: 'pdl-api', version: '0.2.0', time: '' }) },
    auth: {
      getSession: async () => ({ authenticated: false, googleEnabled: true }),
      logout: async () => undefined,
      googleStartUrl: (returnTo) => `/api/v1/auth/google/start?return_to=${encodeURIComponent(returnTo)}`,
    },
  });
}

/** Creates a document record directly (the import pipeline has its own tests). */
async function seed(services: Services, input: Partial<NewDocumentInput> & { title: string }, withFile = false) {
  const doc = await services.documents.create({ format: 'txt', ...input, ...(withFile ? { localAvailability: 'available' as const } : {}) });
  if (withFile) await services.files.put(fileKeyForDocument(doc.id), new Blob(['hello']));
  return doc;
}

function stubViewport(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query.includes('min-width: 1200px'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  window.history.pushState({}, '', '/');
  stubViewport(true);
});
afterEach(() => vi.unstubAllGlobals());

describe('App shell', () => {
  it('lets a guest reach the sign-in screen from the top bar', async () => {
    render(<App services={makeServices()} />);
    expect(await screen.findByRole('link', { name: /sign in/i })).toHaveAttribute('href', '/login');
  });

  it('shows the agreed navigation destinations and the PDL identity', async () => {
    render(<App services={makeServices()} />);
    const nav = await screen.findByRole('navigation', { name: /primary/i });
    for (const name of [/home/i, /^my library$/i, /^personal files$/i, /discover/i, /downloads/i, /history/i, /collections/i, /favourites/i, /notes/i, /settings/i]) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(screen.getByText('Personal Digital Library')).toBeInTheDocument();
    expect(screen.getByRole('search')).toBeInTheDocument();
  });

  it('offers a working Import button', async () => {
    render(<App services={makeServices()} />);
    const importButton = await screen.findByRole('button', { name: /import document/i });
    expect(importButton).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('shows friendly empty states for a new library', async () => {
    render(<App services={makeServices()} />);
    expect(await screen.findByText(/your library is empty/i)).toBeInTheDocument();
    expect(screen.getByText(/nothing to continue yet/i)).toBeInTheDocument();
    expect(screen.getByText(/no document selected/i)).toBeInTheDocument();
  });

  it('shows empty Favourites and Collections screens', async () => {
    window.history.pushState({}, '', '/favourites');
    const first = render(<App services={makeServices()} />);
    expect(await screen.findByText(/no favourites yet/i)).toBeInTheDocument();
    first.unmount();
    window.history.pushState({}, '', '/collections');
    render(<App services={makeServices()} />);
    expect(await screen.findByText(/no collections yet/i)).toBeInTheDocument();
  });
});

describe('Library (list / details / edit / delete)', () => {
  it('lists stored documents after a simulated page refresh', async () => {
    const services = makeServices();
    await seed(services, { title: 'The Go Programming Language', author: 'Alan Donovan' });
    const first = render(<App services={services} />);
    expect(await screen.findByRole('button', { name: /the go programming language/i })).toBeInTheDocument();
    first.unmount();
    render(<App services={services} />); // all React state is gone; IndexedDB remains
    expect(await screen.findByRole('button', { name: /the go programming language/i })).toBeInTheDocument();
  });

  it('selecting a document fills the details panel; Read now needs a stored file', async () => {
    const services = makeServices();
    await seed(services, { title: 'Record Only' });
    const user = userEvent.setup();
    render(<App services={services} />);
    await user.click(await screen.findByRole('button', { name: /record only/i }));

    const panel = screen.getByRole('complementary', { name: /selected document/i });
    expect(within(panel).getByRole('heading', { name: 'Record Only' })).toBeInTheDocument();
    expect(within(panel).getByText('Unknown author')).toBeInTheDocument();
    expect(within(panel).getByText(/record only \(no file\)/i)).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /read now/i })).toHaveAttribute('aria-disabled', 'true');
  });

  it('enables Read now when the file is stored', async () => {
    const services = makeServices();
    await seed(services, { title: 'Has File' }, true);
    const user = userEvent.setup();
    render(<App services={services} />);
    await user.click(await screen.findByRole('button', { name: /has file/i }));
    const panel = screen.getByRole('complementary', { name: /selected document/i });
    expect(within(panel).getByRole('button', { name: /read now/i })).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('edits details and persists the change', async () => {
    const services = makeServices();
    await seed(services, { title: 'Old title' });
    const user = userEvent.setup();
    render(<App services={services} />);
    await user.click(await screen.findByRole('button', { name: /old title/i }));
    await user.click(screen.getByRole('button', { name: /edit details/i }));

    const dialog = await screen.findByRole('dialog');
    const title = within(dialog).getByLabelText(/^title/i);
    await user.clear(title);
    await user.type(title, 'New title');
    await user.click(within(dialog).getByRole('button', { name: /save changes/i }));

    expect(await screen.findByRole('button', { name: /new title/i })).toBeInTheDocument();
    const [stored] = await services.documents.list();
    expect(stored).toMatchObject({ title: 'New title', version: 2 });
  });

  it('rejects an empty title with a visible error and saves nothing', async () => {
    const services = makeServices();
    await seed(services, { title: 'Keep me' });
    const user = userEvent.setup();
    render(<App services={services} />);
    await user.click(await screen.findByRole('button', { name: /keep me/i }));
    await user.click(screen.getByRole('button', { name: /edit details/i }));
    const dialog = await screen.findByRole('dialog');
    await user.clear(within(dialog).getByLabelText(/^title/i));
    await user.click(within(dialog).getByRole('button', { name: /save changes/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/title is required/i);
    expect((await services.documents.list())[0]?.title).toBe('Keep me');
  });

  it('deletes after confirmation, removing the file and annotations', async () => {
    const services = makeServices();
    const doc = await seed(services, { title: 'Delete me' }, true);
    await services.stores.notes.create({ documentId: doc.id, highlightId: null, page: null, title: 'n', body: 'b' });
    const user = userEvent.setup();
    render(<App services={services} />);
    await user.click(await screen.findByRole('button', { name: /delete me/i }));
    await user.click(screen.getByRole('button', { name: /^delete$/i }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/delete delete me from your library/i);
    await user.click(within(dialog).getByRole('button', { name: /^delete$/i }));

    expect(await screen.findByText(/your library is empty/i)).toBeInTheDocument();
    expect(await services.documents.list()).toEqual([]);
    expect(await services.files.has(fileKeyForDocument(doc.id))).toBe(false);
    expect(await services.stores.notes.all()).toEqual([]);
  });
});

describe('Favourites and collections', () => {
  it('favourites a document and lists it under Favourites (persisted)', async () => {
    const services = makeServices();
    const doc = await seed(services, { title: 'Loved Book' });
    const user = userEvent.setup();
    render(<App services={services} />);
    await user.click(await screen.findByRole('button', { name: /loved book/i }));
    await user.click(screen.getByRole('button', { name: /^favourite$/i }));
    expect(await screen.findByRole('button', { name: /unfavourite/i })).toBeInTheDocument();
    expect((await services.stores.readingState.get(doc.id))?.favorite).toBe(true);

    await user.click(within(screen.getByRole('navigation', { name: /primary/i })).getByRole('link', { name: /favourites/i }));
    expect(await screen.findByRole('heading', { name: /favourites/i, level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /loved book/i })).toBeInTheDocument();
  });

  it('creates a collection from the dialog and files a document under it', async () => {
    const services = makeServices();
    const doc = await seed(services, { title: 'Shelf Book' });
    const user = userEvent.setup();
    render(<App services={services} />);
    await user.click(await screen.findByRole('button', { name: /shelf book/i }));
    await user.click(screen.getByRole('button', { name: /^collections$/i }));

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/new collection/i), 'Go Programming');
    await user.click(within(dialog).getByRole('button', { name: /^create$/i }));
    expect(await within(dialog).findByRole('checkbox', { name: /go programming/i })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }));

    const [collection] = await services.stores.collections.all();
    expect(collection?.name).toBe('Go Programming');
    await waitFor(async () => { const links = await services.stores.collectionDocuments.byIndex('by_document', doc.id); expect(links.map((l) => l.collectionId)).toEqual([collection?.id]); });
  });
});

describe('Search and library filters', () => {
  it('filters the library by search text and shows an empty-results state with a way out', async () => {
    const services = makeServices();
    await seed(services, { title: 'Clean Architecture', author: 'Robert Martin' });
    await seed(services, { title: 'Go Programming', author: 'Alan Donovan' });
    const user = userEvent.setup();
    render(<App services={services} />);
    await screen.findByRole('button', { name: /clean architecture/i });

    await user.type(screen.getByRole('searchbox', { name: /search your library/i }), 'donovan');
    expect(await screen.findByRole('button', { name: /go programming/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /clean architecture/i })).not.toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox', { name: /search your library/i }));
    await user.type(screen.getByRole('searchbox', { name: /search your library/i }), 'zzz');
    expect(await screen.findByText(/no matching documents/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /clear search and filters/i }));
    expect(await screen.findByRole('button', { name: /clean architecture/i })).toBeInTheDocument();
  });

  it('finds text inside documents (offline full-text search)', async () => {
    const services = makeServices();
    const doc = await seed(services, { title: 'Untitled scan', format: 'pdf' });
    await services.stores.text.put(doc.id, ['Chapter one', 'Goroutines and channels explained']);
    const user = userEvent.setup();
    render(<App services={services} />);
    await screen.findByRole('button', { name: /untitled scan/i });
    await user.type(screen.getByRole('searchbox', { name: /search your library/i }), 'goroutines');
    expect(await screen.findByRole('heading', { name: /matches inside documents/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /page 2/i })).toHaveAttribute('href', `/read/${doc.id}?page=2`);
  });
});

describe('Responsive details', () => {
  it('uses a drawer instead of an inline panel on narrow screens', async () => {
    stubViewport(false);
    const services = makeServices();
    await seed(services, { title: 'Mobile Doc' });
    const user = userEvent.setup();
    render(<App services={services} />);
    await screen.findByRole('button', { name: /mobile doc/i });
    expect(screen.queryByRole('complementary', { name: /selected document/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /mobile doc/i }));
    const drawer = await screen.findByRole('dialog', { name: /document details/i });
    expect(within(drawer).getByRole('heading', { name: 'Mobile Doc' })).toBeInTheDocument();
  });
});

describe('Settings', () => {
  it('offers backup and restore and explains which data syncs and which remains private', async () => {
    window.history.pushState({}, '', '/settings');
    render(<App services={makeServices()} />);
    expect(await screen.findByRole('button', { name: /create backup/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /restore from backup/i })).toBeInTheDocument();
    expect(screen.getByText(/personal documents and their reading records stay on this device/i)).toBeInTheDocument();
  });
});
