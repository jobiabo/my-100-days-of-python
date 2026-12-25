import { useState } from 'react';
import { useServices } from '../../app/ServicesContext';
import { Button } from '../../components/Buttons';
import { GlassCard } from '../../components/Glass';
import { useToast } from '../../components/Toast';
import { downloadBlob } from '../../services/download';
import { useLibrary } from '../library/LibraryContext';
import { BackupError, createBackup, restoreBackup, type RestoreSummary } from './backup';

export function BackupSettings() {
  const { database, files } = useServices();
  const { reload } = useLibrary();
  const toast = useToast();
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  const [summary, setSummary] = useState<RestoreSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function backup() {
    setBusy('backup');
    setError(null);
    try {
      const result = await createBackup({ database, files });
      downloadBlob(result.blob, `pdl-backup-${new Date().toISOString().slice(0, 10)}.zip`);
      toast.success(`Backup created: ${result.documents} document${result.documents === 1 ? '' : 's'}.`);
      if (result.missingFiles > 0) toast.info(`${result.missingFiles} document file(s) were missing on this device and are not in the backup.`);
    } catch (e) {
      console.error('Backup failed:', e);
      setError(e instanceof Error ? e.message : 'The backup failed.');
    } finally {
      setBusy(null);
    }
  }

  function pickRestore() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void restore(file);
    };
    input.click();
  }

  async function restore(file: File) {
    setBusy('restore');
    setError(null);
    setSummary(null);
    try {
      const result = await restoreBackup(file, { database, files });
      setSummary(result);
      await reload();
      toast.success('Backup restored. Nothing on this device was overwritten.');
    } catch (e) {
      console.error('Restore failed:', e);
      setError(e instanceof BackupError ? e.message : 'The restore failed and nothing was changed.');
    } finally {
      setBusy(null);
    }
  }

  const added = summary ? (summary.added['documents'] ?? 0) : 0;
  return (
    <GlassCard className="settings-card">
      <h2>Backup &amp; restore</h2>
      <p className="muted">
        A backup is one ZIP file containing your library records, notes, highlights, bookmarks, reading history and personal document files. Catalogue PDF files are not exported; download them again using your account. Keep the backup
        somewhere safe — browser storage can be cleared by the browser or the device.
      </p>
      <div className="details__row">
        <Button icon="download" loading={busy === 'backup'} onClick={() => void backup()}>
          Create backup
        </Button>
        <Button icon="upload" loading={busy === 'restore'} onClick={pickRestore}>
          Restore from backup
        </Button>
      </div>
      <div role="status" aria-live="polite">
        {error && <p className="text-danger">{error}</p>}
        {summary && (
          <div>
            <p className="text-success">
              Restored {added} document{added === 1 ? '' : 's'} ({summary.filesRestored} files). Skipped {summary.skippedExisting} that already exist
              {summary.skippedInvalid > 0 ? ` and ${summary.skippedInvalid} that were invalid` : ''}.
            </p>
            {summary.warnings.slice(0, 5).map((w) => (
              <p key={w} className="muted">
                {w}
              </p>
            ))}
          </div>
        )}
      </div>
    </GlassCard>
  );
}
