import { useEffect, useState } from 'react';
import { createServices, type Services } from '../../app/services';
import { useServices } from '../../app/ServicesContext';
import { Button, PrimaryButton } from '../../components/Buttons';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { createBackup, restoreBackup } from '../backup/backup';
import { useLibrary } from '../library/LibraryContext';
import { markAttachDecided, wasAttachDecided } from '../../services/identity';
import { useAuth } from './AuthContext';

/**
 * First sign-in on a device that already holds a guest library: offer to bring it into the account.
 * The guest copy is never deleted; the transfer is a merge that cannot overwrite anything
 * (it reuses the backup/restore code, so file hashes are verified on the way).
 */
export function AttachLibraryOffer() {
  const { status, user } = useAuth();
  const services = useServices();
  const { reload } = useLibrary();
  const toast = useToast();
  const [offer, setOffer] = useState<{ count: number; guest: Services } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const userId = user?.id ?? null;
  const eligible = status === 'signedIn' && userId !== null && services.identity === userId && !wasAttachDecided(userId);

  useEffect(() => {
    if (!eligible || !userId) return;
    let cancelled = false;
    let guestDb: IDBDatabase | null = null;
    (async () => {
      const guest = await createServices(null);
      guestDb = await guest.database();
      const count = (await guest.documents.list()).length;
      if (cancelled) return;
      if (count > 0) setOffer({ count, guest });
      else markAttachDecided(userId);
    })().catch((e: unknown) => console.warn('Could not check the guest library:', e));
    return () => {
      cancelled = true;
      guestDb?.close();
    };
  }, [eligible, userId]);

  if (!offer || !userId || dismissed) return null;

  async function attach() {
    if (!offer || !userId) return;
    setBusy(true);
    try {
      const { blob } = await createBackup({ database: offer.guest.database, files: offer.guest.files });
      const result = await restoreBackup(blob, { database: services.database, files: services.files });
      markAttachDecided(userId);
      await reload();
      toast.success(`Added ${result.added['documents'] ?? 0} document(s) to your account. Your guest copy was kept.`);
      setOffer(null);
    } catch (e) {
      console.error('Attaching the guest library failed:', e);
      toast.error('Could not add your guest library. Nothing was changed; you can try again later.');
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={() => setDismissed(true)} title="Add this device’s library to your account?">
      <p>
        This device already holds <strong>{offer.count}</strong> document{offer.count === 1 ? '' : 's'} from guest mode. You can copy them, with their notes, highlights,
        bookmarks and reading history, into your account.
      </p>
      <p className="muted">Nothing is deleted or overwritten. A copy stays available in guest mode.</p>
      <div className="dialog__actions" style={{ flexWrap: 'wrap' }}>
        <Button onClick={() => { markAttachDecided(userId); setDismissed(true); }}>Don’t ask again</Button>
        <Button onClick={() => setDismissed(true)}>Not now</Button>
        <PrimaryButton loading={busy} onClick={() => void attach()}>
          Add my library
        </PrimaryButton>
      </div>
    </Dialog>
  );
}
