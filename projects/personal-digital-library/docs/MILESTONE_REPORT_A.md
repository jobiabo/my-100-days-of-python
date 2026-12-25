# Milestone A report — Authentication (2026-12-22)

## What you can now do
- Open the app → **Sign in** (top bar) → **Continue with Google**. New people get an account automatically; returning people
  get their account back. This single button is both sign-up and sign-in.
- **Continue as guest** keeps the original local-only mode.
- First sign-in on a device that already has a guest library: a dialog offers **Add my library** (nothing is deleted or
  overwritten; the guest copy stays).
- Profile chip in the top bar → account dialog → **Sign out**, or **Sign out and remove local data** (for shared computers).
- If Google sign-in is not configured, the login page says so plainly (the button is not silently dead).
- Draft **Privacy** and **Terms** pages (`/privacy`, `/terms`): templates with bracketed gaps, **not legal advice**.
- Administrators are created only by `flask --app wsgi pdl promote-admin --email ...` on the server.

## What was built
| Area | Where |
|---|---|
| Google OIDC (code + PKCE, server-side ID-token validation) | `backend/app/auth/oidc.py`, `service.py`, `routes.py` |
| Server-side sessions, keyed-hash tokens, idle + absolute expiry, rotation on login | `service.py`, `tokens.py` |
| CSRF (Origin allow-list + per-session token header), `login_required`, `admin_required` (404 for non-admins) | `web.py` |
| Roles, suspension enforced on every request, last-admin protection, audit of role changes | `store.py`, `cli.py` |
| Accounts / identities / sessions / sign-in attempts + FK from audit log | `models/identity.py`, migration `0002` |
| Rate limiting on sign-in routes (30/min/IP) | `ratelimit.py`, `__init__.py` |
| Per-account local library (own IndexedDB + OPFS folder), guest stays as before | `frontend/src/services/identity.ts`, `app/services.ts` |
| Login page, account menu, session-ended banner, attach-library offer | `frontend/src/features/auth/` |
| Setup guide for Google | `docs/SETUP_GOOGLE_SIGNIN.md` |

## Deviation from the approved plan (please read)
ADR-002 12.1 said Authlib. I implemented the same flow with **PyJWT + requests** (both widely used; PyJWT does the signature,
expiry and audience checks, I check issuer, nonce and verified email). Reason: Authlib is not installed in my sandbox, so
with it none of the sign-in logic could have been tested; this way I could test forged, unsigned, wrong-audience, expired,
replayed and cross-browser sign-ins. It also removes one dependency. The approved properties (code flow, PKCE, server-side
validation, secret never in the browser) are unchanged, and `oidc.py` is the only file that would change to switch to Authlib.
Tell me if you want Authlib anyway.

## What I ran
| Check | Result |
|---|---|
| Backend tests runnable without PostgreSQL (config, audit, headers, health, **all sign-in/session/CSRF/role tests with a fake Google**, existing tests) | **111 passed, 0 failed** (via my throw-away runner; 19 DB/limiter tests skipped as expected) |
| Frontend identity, auth-client and error-message logic executed under Node | passed |
| Python syntax of all files incl. migration `0002` and the DB tests | passed |

Security behaviours covered by the passing tests: forged state; replayed state; login finished in a different browser;
expired attempt; wrong audience / issuer / nonce / expired / unverified email / missing email / wrong signing key /
unsigned token; Google refusing the code; open-redirect attempts; logout really invalidates the server session; CSRF
(no token, wrong token, cross-site Origin); idle and absolute expiry; suspension takes effect on the next request and
blocks sign-in; ordinary users and visitors get 404 on admin routes; forged role headers/cookies/query grant nothing;
the last admin cannot be demoted; no route accepts a role; HTTPS deployments use the `__Host-` cookie.

## What I could NOT run (you must)
| Not run | How you verify |
|---|---|
| `tests/db/*` including the new `test_auth_store_db.py` (PostgreSQL implementation of the store) and migration 0002 | `docs/SETUP_POSTGRESQL.md`, then `cd backend && alembic upgrade head && pytest` (no DB test should skip) |
| Rate-limit and readiness tests | `pip install -r requirements-dev.txt && pytest` |
| All frontend suites, including the new React tests (`features/auth/__tests__`, `services/__tests__`) and the updated App tests | `cd frontend && npm test` |
| Real Google sign-in end to end | `docs/SETUP_GOOGLE_SIGNIN.md`; needs your Google client |
| Browser behaviour (cookie flow through the Vite proxy, the reload after first sign-in, attach-library) | acceptance steps below |

**Highest-risk spots** (never executed): `SqlAlchemyAuthStore` SQL (thin, mirrors the tested in-memory store); Flask-Limiter
blueprint limit; the React effects in `AuthContext` (a reload loop is the failure to watch for); attach-library on very
large libraries (it builds the backup in memory, like the existing backup feature).

## Acceptance steps (Linux, ~20 minutes)
1. Finish A0 (PostgreSQL) and `docs/SETUP_GOOGLE_SIGNIN.md` (client, `.env`).
2. `cd backend && alembic upgrade head && pytest` → expect everything to run, **zero database tests skipped**.
3. `cd ../frontend && npm install && npm test && npm run dev:all`.
4. Open `http://localhost:5173`. Top bar shows **Sign in**. Press it → **Continue with Google** → choose your account →
   you return to the app, the page reloads once, and the top bar shows your name.
5. In another browser profile, sign in with a second Google account → separate account; its library is empty.
6. Import a document as guest first (sign out), then sign in → the **Add my library** dialog appears → add → the document appears.
7. Sign out → back to guest. Sign in → your library is back. Use **Sign out and remove local data** → after sign-in again the library is empty.
8. Stop the API; reload → still shows your name (offline), library works. Start the API → it re-checks silently.
9. In a terminal: `flask --app wsgi pdl promote-admin --email <your email>` → "now an administrator". Run it again → "already an administrator".
10. On the login page with the Google variables removed from `.env` → the page explains Google sign-in is not set up.

## Known limitations (deliberate or deferred)
- No account linking, no account deletion (each needs your separate approval, as agreed).
- Suspended users can still read their local files; only server features stop.
- No admin screens yet (Milestone B).
- Offline "sign out" cannot end the server session; the app tells you and the session expires on its own.

## Next
Milestone B (administration foundation): protected `/admin` area, users list/search/suspend/restore, online-user presence,
registration statistics, audit-log viewer. Everything it needs (roles, `admin_required`, audit) is in place.
