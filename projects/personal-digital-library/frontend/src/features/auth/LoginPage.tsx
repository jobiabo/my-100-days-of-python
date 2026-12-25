import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { GlassCard } from '../../components/Glass';
import { Icon } from '../../components/Icon';
import { useAuth } from './AuthContext';
import { describeAuthError } from './authErrors';

/** Only same-site paths are honoured, mirroring the server's check. */
function safeReturnTo(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') && !value.startsWith('/login') ? value : '/';
}

export function LoginPage() {
  const { status, googleEnabled, googleStartUrl } = useAuth();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('return_to'));
  const error = describeAuthError(params.get('error'));

  if (status === 'signedIn') return <Navigate to={returnTo} replace />;

  const unavailable = googleEnabled === false;
  return (
    <main className="login" id="main">
      <GlassCard className="login__card">
        <h1>Welcome to PDL</h1>
        <p className="muted">Your personal digital library. Create an account or sign in to discover books from PDL and keep your reading in step.</p>

        {error && (
          <p className="login__error" role="alert">
            {error}
          </p>
        )}

        {unavailable ? (
          <>
            <span className="btn btn--primary btn--block" role="link" aria-disabled="true">
              Continue with Google
            </span>
            <p className="muted" role="status">
              Google sign-in has not been set up on this server yet, so it cannot be used right now. You can still use PDL as a guest.
            </p>
          </>
        ) : (
          <a className="btn btn--primary btn--block" href={googleStartUrl(returnTo)}>
            <Icon name="user" /> Continue with Google
          </a>
        )}
        <p className="muted login__hint">
          New here? Continuing with Google creates your account automatically. Already registered? The same button signs you back in to your library.
        </p>

        <hr className="login__rule" />
        <Link className="btn btn--secondary btn--block" to="/">
          Continue as guest
        </Link>
        <p className="muted login__hint">
          As a guest, you can browse the catalogue and read your personal files on this device. Sign in to save or download catalogue books and sync their reading records. You can sign in later and bring your library with you.
        </p>
        <p className="muted login__legal">
          By continuing you agree to the <Link to="/terms">Terms</Link> and the <Link to="/privacy">Privacy Policy</Link>.
        </p>
      </GlassCard>
    </main>
  );
}
