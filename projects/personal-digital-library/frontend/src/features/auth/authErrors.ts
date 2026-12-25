/** Stable codes from the server (`/login?error=<code>`) -> messages a person can act on. */
const MESSAGES: Record<string, string> = {
  access_denied: 'You cancelled the Google sign-in, so no account was created or changed.',
  invalid_state: 'That sign-in attempt expired or was already used. Please try again.',
  provider_unreachable: 'We could not reach Google to finish signing you in. Check your connection and try again.',
  token_exchange_failed: 'Google did not complete the sign-in. Please try again.',
  invalid_token: 'Google’s response could not be verified, so you were not signed in. Please try again.',
  email_not_verified: 'Your Google email address is not verified, so an account cannot be created with it. Verify it with Google and try again.',
  email_missing: 'Google did not share an email address with PDL, which is needed to create an account.',
  account_suspended: 'This account has been suspended. Contact the administrator if you think this is a mistake.',
  not_configured: 'Google sign-in is not set up on this server yet.',
  service_unavailable: 'Sign-in is temporarily unavailable. Please try again in a moment.',
};

export function describeAuthError(code: string | null): string | null {
  if (!code) return null;
  return MESSAGES[code] ?? 'Something went wrong while signing you in. Please try again.';
}
