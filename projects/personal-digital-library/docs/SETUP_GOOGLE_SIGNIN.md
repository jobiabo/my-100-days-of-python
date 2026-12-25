# Setting up Google sign-in

You create a free OAuth client in Google Cloud Console once. Nothing is paid for. The **client secret** goes
only in your server `.env` file — never in the frontend, never in Git.

## 1. Create the project and consent screen
1. Open <https://console.cloud.google.com/> and sign in with the Google account that will own the app.
2. Create a project (e.g. "PDL").
3. **APIs & Services → OAuth consent screen** (Google may call this "Google Auth platform"):
   - User type: **External**.
   - App name: `PDL`; support email: yours; developer contact: yours.
   - Scopes: add only `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` (the basic ones).
   - While the app is in **Testing** status only the test users you list (max 100) can sign in. Add your own Google
     address as a test user now.
   - **Before real users sign up** (you expect 10,000+), set the publishing status to **In production**. Google's
     requirements for this change over time (for example a privacy-policy URL and a verified domain), so read what the
     console asks at that moment. Use the Privacy Policy and Terms pages at `/privacy` and `/terms` once you have
     reviewed and completed them.

## 2. Create the OAuth client
1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. Application type: **Web application**; name: `PDL web`.
3. **Authorised redirect URIs** (exact match, including path and port):
   - Development: `http://localhost:5173/api/v1/auth/google/callback`
   - Production: `https://YOUR-DOMAIN/api/v1/auth/google/callback`
4. Leave "Authorised JavaScript origins" empty (PDL does not load Google scripts in the browser).
5. Create it and copy the **Client ID** and **Client secret**.

## 3. Configure PDL (`.env` in the project root)
```
PDL_GOOGLE_CLIENT_ID=<client id>
PDL_GOOGLE_CLIENT_SECRET=<client secret>
PDL_PUBLIC_BASE_URL=http://localhost:5173
PDL_SECRET_KEY=<python3 -c "import secrets; print(secrets.token_hex(32))">
PDL_DATABASE_URL=...   # see docs/SETUP_POSTGRESQL.md
PDL_CORS_ORIGINS=http://localhost:5173
```
Run `cd backend && alembic upgrade head` (creates the account tables), then `cd ../frontend && npm run dev:all`.
Open **http://localhost:5173** (not 127.0.0.1:5000 and not another port) and press **Sign in**.

> Use `localhost:5173` everywhere. Cookies and Google's redirect must see the same address.

## 4. Make yourself the administrator
Sign in once first (this creates your account), then on the server:
```bash
cd backend && source .venv/bin/activate
flask --app wsgi pdl promote-admin --email you@example.com
```
There is no other way to become an administrator: no screen, URL or setting can grant it.

## Troubleshooting
| Symptom | Cause |
|---|---|
| "Google sign-in has not been set up on this server yet" on the login page | `PDL_GOOGLE_CLIENT_ID/SECRET`, `PDL_SECRET_KEY`, `PDL_PUBLIC_BASE_URL` or `PDL_DATABASE_URL` missing in `.env`; restart the API |
| Google shows `redirect_uri_mismatch` | the redirect URI in the console is not exactly `http://localhost:5173/api/v1/auth/google/callback` |
| Google shows "Access blocked / app not verified" | app is in Testing and your account is not listed as a test user |
| Back on the login page with "attempt expired or already used" | cookies blocked, or you started on a different address than `PDL_PUBLIC_BASE_URL` |
| 503 on `/api/v1/auth/google/start` | the database is not reachable (`/api/health/ready`) |
