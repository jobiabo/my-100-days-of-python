import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/Buttons';
import { Dialog } from '../../components/Dialog';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/Toast';
import { useAuth } from './AuthContext';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase();
}

/** Top-bar entry: "Sign in" for guests, the profile for signed-in users. */
export function AccountMenu() {
  const { status, user, signOut, offline } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);

  if (status === 'checking') return null;
  if (status === 'guest' || !user) {
    return (
      <Link className="btn btn--secondary" to="/login">
        <Icon name="user" /> Sign in
      </Link>
    );
  }

  async function leave(removeLocalData: boolean) {
    setBusy(true);
    const { serverConfirmed } = await signOut({ removeLocalData });
    if (!serverConfirmed) {
      toast.info('You were signed out on this device. The server could not be reached, so sign out again while online to end the session there too.');
    }
    window.location.assign('/'); // reopens the app in guest mode
  }

  return (
    <>
      <button type="button" className="account-chip" onClick={() => setOpen(true)} aria-label={`Account: ${user.fullName}`}>
        <span aria-hidden="true">{initials(user.fullName)}</span>
        <span className="account-chip__name">{user.fullName}</span>
      </button>

      <Dialog open={open} onClose={() => { setOpen(false); setConfirmRemove(false); setUnderstood(false); }} title="Your account">
        <p>
          <strong>{user.fullName}</strong>
          <br />
          <span className="muted">{user.email}</span>
          {user.role === 'ADMIN' && (
            <>
              <br />
              <span className="badge">Administrator</span>
            </>
          )}
        </p>
        {status === 'sessionEnded' && <p role="status">Your session has ended. You can keep reading offline; sign in again to use platform features.</p>}
        {offline && <p className="muted" role="status">You appear to be offline. Showing the last known account.</p>}

        {user.role === 'ADMIN' && status === 'signedIn' && !offline && <Link className="btn btn--primary" to="/admin" onClick={() => setOpen(false)}>Administration</Link>}
        {!confirmRemove ? (
          <div className="dialog__actions" style={{ flexWrap: 'wrap' }}>
            {status === 'sessionEnded' && (
              <Link className="btn btn--primary" to="/login">
                Sign in again
              </Link>
            )}
            <Button onClick={() => void leave(false)} loading={busy}>
              Sign out
            </Button>
            <Button variant="danger" onClick={() => setConfirmRemove(true)}>
              Sign out and remove local data…
            </Button>
          </div>
        ) : (
          <>
            <p>
              This signs you out <strong>and deletes this account’s library from this device</strong>: imported documents, notes, highlights and reading history stored here.
              Use it on a shared computer. Data already synchronised to the server is not deleted, but personal document files are only stored on the device they were imported on.
            </p>
            <label className="check-list__item">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
              <span>I understand this cannot be undone. (Tip: create a backup in Settings first.)</span>
            </label>
            <div className="dialog__actions">
              <Button onClick={() => { setConfirmRemove(false); setUnderstood(false); }}>Back</Button>
              <Button variant="danger" icon="trash" disabled={!understood} loading={busy} onClick={() => void leave(true)}>
                Sign out and remove data
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}
