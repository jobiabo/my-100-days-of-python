import { EmptyState } from '../components/States';
import { DocumentCollection } from '../features/library/DocumentCollection';
import { useLibrary } from '../features/library/LibraryContext';
import { favouriteDocuments } from '../features/library/views';

export function FavouritesPage() {
  const { documents, states, status } = useLibrary();
  const favourites = favouriteDocuments(documents, states);
  return (
    <div className="page">
      <header className="page__header">
        <h1>Favourites</h1>
      </header>
      {status === 'ready' && favourites.length === 0 && (
        <EmptyState icon="heart" title="No favourites yet">
          Select a document in your library and choose “Favourite” to keep it here.
        </EmptyState>
      )}
      {favourites.length > 0 && <DocumentCollection documents={favourites} layout="grid" label="Favourite documents" />}
    </div>
  );
}
