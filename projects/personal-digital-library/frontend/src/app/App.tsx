import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { LoadingState } from '../components/States';
import { ToastProvider } from '../components/Toast';
import { AuthProvider } from '../features/auth/AuthContext';
import { AdminPage } from '../features/platform/AdminPage';
import { BookPage, DiscoverPage, MyLibraryPage, OfflineDownloadsPage } from '../features/platform/Catalogue';
import { PlatformSync } from '../features/platform/PlatformSync';
import { LoginPage } from '../features/auth/LoginPage';
import { LibraryProvider } from '../features/library/LibraryContext';
import { CollectionsPage } from '../pages/CollectionsPage';
import { FavouritesPage } from '../pages/FavouritesPage';
import { HistoryPage } from '../pages/HistoryPage';
import { HomePage } from '../pages/HomePage';
import { PrivacyPage, TermsPage } from '../pages/LegalPages';
import { LibraryPage } from '../pages/LibraryPage';
import { NotesPage } from '../pages/NotesPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { SettingsPage } from '../pages/SettingsPage';
import { AppShell } from './AppShell';
import { ServicesProvider } from './ServicesContext';
import type { Services } from './services';

const ReaderPage = lazy(() => import('../features/reader/ReaderPage').then((m) => ({ default: m.ReaderPage })));

/** Route table, separated from the router so tests can mount it in a MemoryRouter. */
export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="read/:id"
        element={
          <Suspense fallback={<LoadingState label="Opening reader…" />}>
            <ReaderPage />
          </Suspense>
        }
      />
      <Route path="admin/*" element={<AdminPage />} />
      <Route path="login" element={<LoginPage />} />
      <Route path="privacy" element={<PrivacyPage />} />
      <Route path="terms" element={<TermsPage />} />
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="discover" element={<DiscoverPage />} />
        <Route path="books/:id" element={<BookPage />} />
        <Route path="my-library" element={<MyLibraryPage />} />
        <Route path="offline-downloads" element={<OfflineDownloadsPage />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="collections" element={<CollectionsPage />} />
        <Route path="collections/:collectionId" element={<CollectionsPage />} />
        <Route path="favourites" element={<FavouritesPage />} />
        <Route path="notes" element={<NotesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export function App({ services }: { services?: Services }) {
  return (
    <ToastProvider>
      <ServicesProvider services={services}>
        <AuthProvider>
          <LibraryProvider>
            <BrowserRouter>
              <PlatformSync />
              <AppRoutes />
            </BrowserRouter>
          </LibraryProvider>
        </AuthProvider>
      </ServicesProvider>
    </ToastProvider>
  );
}
