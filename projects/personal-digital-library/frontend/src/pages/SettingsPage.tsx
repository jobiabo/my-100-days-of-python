import { BackupSettings } from '../features/backup/BackupSettings';
import { GlassCard } from '../components/Glass';
import { StorageSettings } from '../features/settings/StorageSettings';

export function SettingsPage() {
  return (
    <div className="page">
      <header className="page__header">
        <h1>Settings</h1>
      </header>
      <BackupSettings />
      <StorageSettings />
      <GlassCard className="settings-card">
        <h2>Account &amp; synchronisation</h2>
        <p className="muted">
          Sign in to synchronise reading progress, notes, highlights and bookmarks for PDL catalogue books. Personal documents and their reading records stay on this device — use backups to protect them.
        </p>
      </GlassCard>
      <GlassCard className="settings-card">
        <h2>About</h2>
        <p className="muted">PDL — Personal Digital Library · Platform release candidate 1.0 (offline-first)</p>
      </GlassCard>
    </div>
  );
}
