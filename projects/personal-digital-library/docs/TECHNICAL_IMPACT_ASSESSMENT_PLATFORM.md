# PDL Platform Expansion — Technical Impact Assessment

**Status:** For your review. No feature code has been written.
**Scope:** Google authentication, admin platform, platform book catalogue, discovery, offline platform books.
**Basis:** Inspection of `2.zip` (PDL 0.2.1), which is identical to the version I delivered except `package-lock.json`.

---

## 1. Executive summary

1. **PDL is a purely local application today.** The Flask backend has one endpoint (`/api/health`). There is no database, no accounts, no sessions and no sync engine. All user data lives in the browser (IndexedDB + OPFS).
2. **Almost everything in your brief needs infrastructure that does not exist yet:** PostgreSQL, migrations, an auth/session layer, server file storage, and a sync engine. Milestone A is therefore larger than "add a Google button". I recommend splitting it (A0 foundation, then A).
3. **The offline-books requirement depends on a sync engine that has not been built.** Your brief says "use the existing synchronisation architecture", but only the local outbox exists (ADR-001 rules, roadmap M9 not started). I propose an explicit **Milestone S (Sync)**; the offline acceptance criteria can be met without it, but remote sync of offline activity cannot.
4. **Two things I built in the MVP must change** for your requirements (section 3.4): reading progress and sessions are deliberately *not* in the sync outbox, and file writes load the whole file in memory.
5. **Eleven decisions need your approval** before code (section 12). Each follows the format you required. I recommend an option for each.
6. **Verification limit you should know about:** my sandbox has no network. Python packages for the new work (SQLAlchemy, Alembic, Authlib, psycopg, Flask-Limiter, pytest) are not installed here, so I cannot run backend database/auth tests myself. I can write them and run what is pure logic; you would run the rest on your machine. Section 11 explains how I will handle this.

---

## 2. Current architecture (verified from the code)

### Frontend (`frontend/`)
| Area | What exists |
|---|---|
| Stack | React 19, TypeScript strict, Vite, `vite-plugin-pwa` (Workbox), React Router, Vitest |
| Routing | `AppShell` (sidebar, topbar, details panel) with routes: Home, Library, History, Collections, Favourites, Notes, Settings; the reader `/read/:id` is outside the shell and lazy-loaded |
| Local database | IndexedDB `pdl-local` (single database name), **schema v2**. Stores: `documents`, `sync_outbox`, `meta`, `reading_state`, `collections`, `collection_documents`, `bookmarks`, `highlights`, `notes`, `reading_sessions`, `document_text` |
| Write path | `DocumentRepository` and generic `EntityStore<T>`: every write is one transaction, bumps `version`, deletes are tombstones, most writes append to `sync_outbox` |
| File storage | `FileStorage` interface with OPFS adapter and IndexedDB fallback. Keys: `doc-<id>`, `cover-<id>` |
| Import/Reader | Import pipeline (validation, SHA-256 duplicates, extraction), PDF.js reader, annotations, search index, backup/restore ZIP |
| IDs | Client-generated UUIDs (good for offline creation and for sync) |
| API client | `createApiClient` with `checkHealth` only. No credentials, no CSRF handling |
| Sync UI | `SyncStatus` shows online/offline/server reachable; explicitly "not set up yet" |

### Backend (`backend/`)
| Area | What exists |
|---|---|
| Stack | Flask 3.1 application factory, no ORM, no DB driver |
| Config | Env-based `Config` (env, CORS origins, max body 64 MB). `PDL_SECRET_KEY` is documented as "required from Milestone 8" but not read yet |
| HTTP hardening | `Cache-Control: no-store`, `nosniff`, `no-referrer`, `X-Frame-Options: DENY`, explicit CORS allow-list **without credentials**, JSON error handlers that do not leak internals |
| Tests | pytest: config and health |
| Missing | Migrations folder, models, auth, sessions, rate limiting, CSP, file serving |

### Documents already written that this work touches
- `docs/ADR-001`: PostgreSQL, private object storage and Flask were already the chosen remote stack, so PostgreSQL is **not a new technology decision**, but its first use needs your approval of hosting and tooling.
- `docs/drafts/draft_remote_schema.sql`: contains `users.password_hash NOT NULL`. **This conflicts with Google-only login** and must be rewritten (section 6).
- `docs/REQUIREMENTS_ANALYSIS.md`: open decisions P-04 (auth transport), P-05 (blob storage), P-06 (schema), P-07 (conflict policy), P-08 (PyMuPDF AGPL). This assessment answers P-04 and P-05 differently from the earlier recommendation (reason in 12.1 and 12.6).

---

## 3. What can be reused, what must change, what conflicts

### 3.1 Reusable as-is
- Client-generated UUIDs, `version`/`updatedAt`/`deletedAt` on every entity, tombstones, the outbox pattern.
- `FileStorage` abstraction and OPFS/IndexedDB fallback.
- PDF.js reader, annotation panel, reading tracker, cover renderer (`renderPdfCover` can also run in the admin upload form so the server needs no PDF rendering).
- Visual system (tokens, `GlassCard`, buttons, dialogs, toasts, empty/error states) for the admin UI.
- Backend factory, config pattern, JSON error shape, security headers.
- Backup/restore (extended later to include platform-book records).

### 3.2 Must be added
- PostgreSQL + migrations + a data-access layer.
- Authentication (Google), sessions, CSRF, role enforcement, rate limiting, audit log.
- Admin API and admin UI (separate route tree).
- Platform catalogue: tables, private file storage, upload validation, serving endpoint with Range support.
- Presence, engagement events, aggregation queries.
- Local stores for catalogue cache and download state (IndexedDB schema v3).
- Streaming download engine.
- Sync engine (new Milestone S).

### 3.3 Must change in existing code
| Existing behaviour | Why it must change |
|---|---|
| Local DB name is a single constant (`pdl-local`) | Once accounts exist, two people on one browser profile would share one library |
| App has no concept of "signed in" | Needs `AuthContext`, route guards (UX only; the server is the authority) |
| API client sends no credentials/CSRF | Needs same-origin cookie sessions and a CSRF header |
| CORS has no credentials | Avoid cross-site cookies entirely by serving frontend and API from one origin (12.2) |
| `Cache-Control: no-store` on everything | Fine for API data; the file endpoint needs `ETag` + Range handling, and covers need cache headers |
| Global `MAX_CONTENT_LENGTH` = 64 MB | Admin uploads need a larger per-route limit; everything else keeps the small limit |
| PWA precaches all chunks | Exclude admin chunks from the service-worker precache (admin code is not needed offline) and never cache `/api/auth/*` |
| No Content-Security-Policy | Add one; required once admin features and an OAuth redirect exist |

### 3.4 Two MVP decisions I made that conflict with your new requirements (my responsibility)
1. **Reading state and sessions are not in the outbox** (I turned the outbox off for them to stop it growing on every page turn). Your offline requirement says progress must be queued for sync. **Fix:** a *coalescing* outbox (one pending entry per entity, replaced in place), then enable it for these stores. This is a sync-guarantee change, so it is in approval request 8.
2. **`FileStorage.put()` takes a whole Blob, and `sha256Hex()` reads the whole file into memory.** Fine for imports; wrong for hundreds-of-MB downloads on phones. **Fix:** a streaming write interface and incremental hashing (approval request 9).

### 3.5 Conflicts with the original requirements
- Draft schema's password column (above).
- FR-19 says sync applies to "selected cloud-backed documents"; whether personal documents' bytes are uploaded to the server is still undecided (A-07/P-05). Your brief does not require uploading personal documents. **Recommendation:** keep personal document files device-only in this phase; sync only metadata, progress and annotations. Please confirm (open question Q4).
- P-08 (PyMuPDF is AGPL): I avoid the question for the catalogue by using `pypdf` (BSD) for validation.

---

## 4. Required additions — architecture

```
Browser (PWA, same origin)
  React app ── IndexedDB (records, outbox, catalogue cache, download state)
            └─ OPFS / IDB fallback (document + downloaded book bytes)
        │  HTTPS, HttpOnly session cookie, CSRF header
        ▼
Flask API
  /api/auth/*     Google OIDC (code + PKCE), logout, session info
  /api/me/*       profile, presence heartbeat, engagement events
  /api/catalogue/* public catalogue for signed-in users (+ file download)
  /api/admin/*    ADMIN only; deny-by-default; audited
  /api/sync/*     (Milestone S)
        │
        ├─ PostgreSQL   accounts, sessions, catalogue, events, audit
        └─ Private file store (server disk first; S3-compatible later) behind a storage adapter
```

**Personal documents vs platform books (your "important separation").** They stay separate everywhere that matters:
- **Server:** different tables (`documents` owned by a user vs `platform_books` owned by the platform), different file storage prefixes, different endpoints.
- **Client:** a saved platform book gets a local record with an explicit `source` discriminator (`'personal' | 'platform'`) so the reader, progress and annotations work unchanged, while ownership is never ambiguous (approval request 7).
- **Server annotations** (when sync arrives) reference either a personal document or a platform book through two nullable foreign keys with a `CHECK` that exactly one is set.

---

## 5. Authentication approach (needs approval: 12.1, 12.2)

**Recommended:** server-side OpenID Connect *Authorization Code flow with PKCE*, performed by Flask.

1. The browser goes to `/api/auth/google/start`. The server creates `state`, `nonce` and a PKCE verifier (stored server-side, short-lived) and redirects to Google.
2. Google redirects to `/api/auth/google/callback?code=…`.
3. The server exchanges the code using the client secret (which exists only in server environment variables), **validates the ID token** (signature via Google's JWKS, `iss`, `aud`, `exp`, `nonce`, `email_verified`), and only then reads claims.
4. The server looks up `auth_identities(provider='google', subject=<sub>)`. Found → sign in. Not found → create user + identity in one transaction. Email is **never** used to find or merge accounts.
5. A new opaque session is created and set as an `HttpOnly; Secure; SameSite=Lax` cookie. The frontend receives no token at all.

Properties: nothing the frontend sends is trusted; no third-party JavaScript on our pages; the client secret never reaches the browser; logout deletes the server-side session row, so it is genuinely invalid immediately.

**Account linking:** not needed in this phase (Google is the only provider and no remote accounts exist yet). The schema keeps identities in a separate table so a later "link another provider" flow is possible, and I will not build it without a separate approval, as you asked.

**Sessions:** server-side session table in PostgreSQL (store only a hash of the session id). Reasons: logout and suspension take effect immediately, "last activity" and presence come cheaply, and nothing sensitive sits in a cookie. Absolute lifetime 30 days, idle timeout 7 days (configurable).

**CSRF:** `SameSite=Lax` cookie, `Origin` header check on every state-changing request, and a per-session CSRF token echoed in a custom header. OAuth callback is protected by `state`.

**Offline behaviour of auth (design choice you should know about):** the app must still open and read offline. The frontend caches the last known profile; being offline never logs you out. The session is only checked when online.

**Google setup you must do (free):** create an OAuth client in Google Cloud Console, configure the consent screen, and add redirect URIs (`http://localhost:5173/api/auth/google/callback` for development, your HTTPS domain for production). While the consent screen is in "Testing" mode only listed test users can sign in; it must be switched to "In production" for the public (no Google verification review is needed for basic `openid email profile` scopes, but Google's rules can change, so check at the time).

---

## 6. Database changes (PostgreSQL; additive; nothing destructive)

Conceptual entities, grouped by milestone. UUID primary keys, `timestamptz`, foreign keys, `CHECK` constraints, and indexes named for their queries.

**A0/A: identity**
- `users`: `id`, `full_name`, `email` (not unique-identity; a contact attribute, indexed), `avatar_url`, `role` (`USER|ADMIN`, `CHECK`), `status` (`ACTIVE|SUSPENDED`, `CHECK`), `created_at`, `last_login_at`, `last_seen_at`.
- `auth_identities`: `user_id` FK, `provider`, `subject`, `UNIQUE(provider, subject)`.
- `user_sessions`: `id_hash`, `user_id` FK, `created_at`, `last_active_at`, `expires_at`, `user_agent` (truncated), `revoked_at`.
- `user_daily_activity`: `(user_id, day)` primary key (feeds daily active users and retention without storing a presence history).
- `admin_audit_logs` (append-only; the app database role gets INSERT and SELECT only).

**C: catalogue**
- `platform_books`: metadata fields from your brief, `status` (`DRAFT|PUBLISHED|UNPUBLISHED|TAKEN_DOWN`), `featured_rank` (nullable), `current_version`, `rights_basis`, `rights_notes`, `access_level`, timestamps.
- `platform_book_versions`: `book_id`, `version`, `storage_key`, `sha256`, `size_bytes`, `page_count`, `created_at` (so replaced files are identifiable, and offline "update available" works).
- `book_categories`, `book_category_links`.

**D/E**
- `book_collections`, `book_collection_items` (curated shelves; "Featured" can be one of these).
- `book_reading_events`, `book_reading_sessions`, `book_user_favourites`.
- `announcements`, `user_feedback`.
- `user_presence` is **not** a separate table (see 8.2).

**Draft-schema corrections (the P-06 item):** remove `password_hash`; `users.email` stops being the identity key; the personal-sync tables (`documents`, `bookmarks`, …) are deferred to Milestone S and get `owner_id` plus the XOR foreign key for platform books.

**Migrations:** Alembic, reviewed one at a time. All migrations in this plan are additive.

**Local (IndexedDB) v3, additive:** `catalog_books` (cached metadata), `book_downloads` (state machine, bytes received, expected hash, version), `DocumentRecord` gains optional `source`, `platformBookId`, `platformVersion`. Existing records default to `source: 'personal'`.

---

## 7. Admin access-control approach (needs approval: 12.5)

- Role lives **only in the database**. It is read from the database on every request through the session; it is never trusted from a cookie, token, header or frontend value. Changing a value in browser storage grants nothing.
- Everything under `/api/admin/*` is one Flask blueprint with a `before_request` that requires an authenticated, `ACTIVE`, `ADMIN` user. **Deny by default:** a new admin route is protected automatically; there is a test that enumerates all registered routes and fails if any `/api/admin/*` route is reachable without the guard.
- Non-admins get `404` on admin routes (does not reveal they exist), not `403`.
- There is no endpoint, parameter or UI that creates an admin. Users cannot set their own role.
- **Bootstrap:** a server-side command only, `flask pdl promote-admin --email you@example.com`, run on the server by you. It refuses unless that Google account has already signed in once (so it binds to the Google `sub`, not to an email string that could later be reassigned), and it writes an audit record. No credentials are hard-coded; no environment variable can silently elevate someone at runtime. Safeguard: the last remaining admin cannot be demoted or suspended.
- **Step-up confirmation** for sensitive actions (role changes, suspending a user, removing a book): a typed confirmation in the UI plus server-side re-authentication with Google (`prompt=login`, valid for 10 minutes) for role changes.
- **Separation:** same repository and same SPA, separate lazy-loaded route tree at `/admin`, separate API blueprint, separate layout. A separate deployable can come later; I do not recommend it now (more infrastructure for no security gain, because the server enforces everything).

---

## 8. Platform books: storage, access model, offline

### 8.1 Storage and the access model you asked me to explain (needs approval: 12.6)

**Storage:** files are saved by the server in a **private directory outside any web root**, named by random id (never by user-supplied file names), behind a `BookStorage` adapter so an S3-compatible private bucket can replace it without code changes elsewhere. Clients never receive file paths or storage credentials. Downloads go through `GET /api/catalogue/books/<id>/file`, which checks the session and the book's policy, supports `Range`/`If-Range`, and returns `ETag` = SHA-256.

**Upload validation (admin only):** size limit per file (proposed 200 MB, configurable), extension and magic bytes (`%PDF-`), full parse with `pypdf` (page count, title), SHA-256 computed server-side, cover images re-encoded through Pillow (strips metadata and polyglot payloads) and size-limited. Replacing a file creates a new **version** row; old versions stay in storage until you purge them.

**Rights policy (your content policy section):** I cannot judge copyright, so the system forces you to state it. Each book requires:
- `rights_basis`: `OWNED`, `PUBLIC_DOMAIN`, `CC_LICENSED`, `PUBLISHER_PERMISSION`, or `OTHER_DOCUMENTED`;
- licence text or URL and a notes field;
- an explicit "I have the right to distribute this file" confirmation, recorded in the audit log with your user and timestamp.

**A book cannot be published without these.** The access levels are:
- `ACCOUNT_DOWNLOAD`: any signed-in, active user may download and keep an offline copy (this is what your offline requirement implies).
- `ONLINE_READ_ONLY` (optional, later): readable in the app while online, not downloadable. **Honest limit:** the browser cannot enforce this once content is displayed, so it only deters casual copying; I do not recommend relying on it for protected works.
- No anonymous public download in this phase.

**Because an offline copy sits on the user's device, PDL cannot technically prevent copying.** The only safe policy is to publish what you have the right to distribute. I will say this in the admin upload screen.

**Unpublish semantics for downloaded copies** (your section 9): two separate actions.
1. **Withdraw from catalogue:** stops discovery and new downloads; existing offline copies keep working.
2. **Takedown (rights problem):** on its next online check, each device marks the book "withdrawn" and deletes the *file* only; the user's progress, bookmarks, notes and highlights are preserved and the user is told why.

Neither action deletes user records.

### 8.2 Presence, engagement and privacy (needs approval: 12.11)

- **Online now:** the app sends `POST /api/me/heartbeat` every 60 s while the tab is visible and the user is online. The server updates `users.last_seen_at` and upserts `user_daily_activity`. "Online" = `last_seen_at` within `PDL_PRESENCE_WINDOW_SECONDS` (default 300). Total registered and currently online are separate queries. Offline users are by definition not online.
- **Engagement events** come only from platform books (open, start, session, progress, complete, favourite). Events carry a client-generated id and are queued offline, sent later, and deduplicated by the server. **Personal documents are never reported to the server for analytics.** Admin dashboards show aggregates only; there is no admin screen that shows an individual's reading history.
- **Unique readers:** counted as distinct users, not events; a page refresh never creates a "reader".
- **Trending (transparent, documented, tunable):** within a 7-day window, a *qualifying session* is a session of at least 60 seconds. Score = number of distinct users with a qualifying session; ties broken by total reading minutes with each user's contribution capped at 60 minutes per day. One person opening a book 100 times counts once. Because events are client-reported, a determined user can fake *their own* activity, but cannot inflate counts beyond one reader per account; combined with rate limiting this is acceptable for the stated purpose.
- **Reading-activity totals on the dashboard** count platform-book sessions only. Personal-library reading is local and is not included; the dashboard will say so rather than estimate.

### 8.3 Offline download engine (needs approval: 12.9)

State machine per platform book: `NOT_DOWNLOADED → QUEUED → DOWNLOADING → DOWNLOADED`, with `FAILED` and `UPDATE_AVAILABLE`. "Saved to My Library" (a local record exists) and "Available offline" (the verified file exists locally) are **independent** flags, as required.

Mechanism:
1. `fetch()` the file endpoint with a stream reader, writing chunks into a **temporary** OPFS file (`tmp-<book>-<version>`), updating progress in IndexedDB.
2. On completion compute the SHA-256 and compare it with the server's value. **Only a verified file is committed** (renamed to its final key). A failure leaves the previous file untouched.
3. Pause/resume uses the temp file's byte count and an HTTP `Range` request with `If-Range` (ETag). Cancel deletes the temp file.
4. After commit, reading never calls the backend. Signed URLs are not used; the stream is authenticated by the session cookie and the stored copy has no dependency on it.
5. The IndexedDB fallback cannot append efficiently, so pause/resume is limited there (chunks are stored as separate records and assembled on commit); this is the "where technically supported" case.

**Honest limitations to accept:**
- Downloads run only while the app is open. Surviving tab close needs the Background Fetch API (Chromium only), which I do not recommend relying on.
- Browsers can evict storage; the existing persistence request and Settings storage panel remain the mitigation.
- Incremental hashing needs a small audited library, because WebCrypto cannot hash a stream (request 9 / 10).

**Updates:** the catalogue response includes `current_version` and `sha256`. If it differs from the downloaded version the state becomes `UPDATE_AVAILABLE`. The new version downloads beside the old; the old file is not replaced while the book is open, and is removed only after the new one verifies and the user switches. Annotations are tagged with the version they were made on; after an update the app warns that page positions may differ.

---

## 9. Frontend impact

- New: `AuthContext`, login screen (Continue with Google, clear error messages), profile menu, session-expiry handling, `ApiClient` with same-origin credentials + CSRF header.
- Home page restructured to your sections: Continue Reading (personal + platform), Featured, Trending, Recently Added, Categories, My Library, later Recommended. Personal library data stays authoritative locally and is never overwritten by catalogue data.
- New: Offline Downloads screen (downloaded books, progress, sizes, available storage, failed items, remove-download).
- New: `/admin` area with the same glass visual identity: Overview, Users, Books, Categories, Featured, Audit log (later: Announcements, Feedback).
- Charts: I will draw them with plain SVG/CSS as the History page already does, so no charting dependency is needed.
- Guest mode (approval 12.4): the existing app keeps working without an account for the personal library.

---

## 10. Security concerns and mitigations

| Concern | Mitigation |
|---|---|
| Spoofed identity | Server validates the ID token (signature, `iss`, `aud`, `exp`, `nonce`); frontend input is never trusted |
| Account takeover through email reuse | Identity key is Google `sub`; email never used to merge accounts |
| Privilege escalation | Role only in DB; deny-by-default admin blueprint; route-enumeration test; promote-admin is CLI only |
| Session theft/fixation | Opaque random ids, only hashes stored, rotate on login, `HttpOnly; Secure; SameSite=Lax`, server-side revoke |
| CSRF | SameSite + Origin check + CSRF header token; OAuth `state` |
| XSS | React escaping (kept), no `dangerouslySetInnerHTML`, strict CSP, admin-entered text rendered as text |
| SQL injection | Parameterised queries via the ORM only; no string-built SQL |
| Malicious uploads | Magic bytes, `pypdf` parse, size limit, random storage names, image re-encode, never served from a web root, `Content-Disposition` and `nosniff` |
| Data isolation | Every personal query scoped by `owner_id`; ownership tests per endpoint; admin never receives personal documents or per-person reading detail |
| Abuse | Rate limiting on auth, heartbeat, events, feedback and uploads; request size limits |
| Suspension | Checked on every request via the session; sync, catalogue and downloads denied immediately. **A suspended person's local files stay on their device**; we cannot and will not claim to remove them |
| Audit integrity | Append-only table (no UPDATE/DELETE for the app role), metadata passed through an allow-list so secrets/personal data cannot enter |
| Transport | HTTPS required in production (Google redirect and `Secure` cookies need it); `localhost` is exempt in development |
| Secrets | Google client secret and session key only from server environment; `.env` never committed; startup refuses to run in production without them |

---

## 11. Testing plan and verification honesty

- **Backend (pytest):** auth callback with a *fake* OIDC provider (forged/expired/wrong-audience/replayed-nonce tokens must be rejected); session lifecycle; role enforcement matrix (anonymous, USER, SUSPENDED, ADMIN) over every admin route; upload validation (wrong type, oversize, fake PDF, path-traversal names); audit-log completeness; presence window maths; trending calculation with adversarial data; ownership isolation tests.
- **Frontend (Vitest):** auth context, guards, download state machine (with a fake `fetch` and in-memory storage), hash verification and corruption cases, interruption/resume, remove-download keeps records, catalogue cache vs personal library separation.
- **Manual acceptance:** a checklist for each milestone, including the 11 offline acceptance criteria exactly as you wrote them (DevTools offline mode).
- **What I can and cannot run in my environment:** pure logic (hashing, state machines, trending maths) and anything depending only on Flask/Pillow/pypdf/PyJWT, which are installed here. I **cannot** run tests that need PostgreSQL, SQLAlchemy/Alembic, Authlib, or a real browser. I will write those tests and tell you precisely which suites I ran and which are for you to run, in each milestone report. Nothing will be reported as passing unless it was run.

---

## 12. Critical approval requests

Format per your brief: **Proposal · Why · How · Alternatives · Pros/Cons · Security & privacy · Cost · Recommendation.**

### 12.1 Google sign-in method (new major authentication system)
- **Proposal:** Server-side OIDC Authorization Code flow with PKCE, using the Authlib library.
- **Why:** You require standards-based OIDC, server-side token validation and no exposed secrets.
- **How:** Section 5.
- **Alternatives:** (a) *Google Identity Services button*: the browser receives a Google ID token and posts it to Flask, which verifies it with `google-auth`. Simpler button UX, no client secret, but loads Google's JavaScript on our pages and ties login UX to third-party script/CSP. (b) Hand-rolled OIDC: rejected, easy to get wrong.
- **Pros/Cons:** Recommended option: no third-party JS, one well-reviewed library, secret stays on the server; slightly more redirect plumbing. Alternative (a): easier for a first working login, but weaker control.
- **Security/privacy:** We store name, email, avatar URL and Google `sub` only; we request scopes `openid email profile` only. No Google API access.
- **Cost:** Free (Google), Authlib is open source.
- **Recommendation:** Authorization Code + PKCE with Authlib.

### 12.2 Session architecture and deployment topology
- **Proposal:** Opaque server-side sessions in PostgreSQL; `HttpOnly; Secure; SameSite=Lax` cookie; CSRF header + Origin check; frontend and API served from the **same origin** (reverse proxy in production, Vite proxy in development, as today).
- **Why:** Immediate logout/suspension, cheap presence, no tokens in JavaScript.
- **How:** Section 5.
- **Alternatives:** JWT access tokens (hard to revoke, tokens in JS), Flask signed-cookie sessions (cannot be revoked server-side).
- **Pros/Cons:** + revocable, auditable, simple CSRF story; − one DB read per request (negligible here), requires same-origin deployment.
- **Security/privacy:** Only session-id hashes at rest; user-agent stored truncated.
- **Cost:** None beyond the database.
- **Recommendation:** As proposed. This supersedes the earlier P-04 recommendation of Argon2id passwords, which is no longer needed because there are no passwords.

### 12.3 PostgreSQL, ORM and migrations (first use of the approved database)
- **Proposal:** PostgreSQL 16+, SQLAlchemy 2.x, Alembic, psycopg 3. Tests run against real PostgreSQL.
- **Why:** Required by ADR-001; everything central depends on it.
- **How:** `docker compose up` for local PostgreSQL, or a local install; migrations in `backend/migrations`.
- **Alternatives:** SQLite for dev (diverges from production; different constraints and types); raw SQL via psycopg (more code, easy to introduce injection mistakes).
- **Pros/Cons:** + production parity, constraints enforced; − you need Docker or a local PostgreSQL install on your machine (see Q2).
- **Security/privacy:** Dedicated least-privilege DB role for the app (no DDL, no UPDATE/DELETE on the audit table).
- **Cost:** Free to develop. Production needs hosting: a managed PostgreSQL instance is typically a small monthly fee; a self-managed server is cheaper but you own backups and patching. **I need your hosting decision (Q1) before Milestone A goes live, not before it is built.**
- **Recommendation:** As proposed.

### 12.4 Identity vs the existing local library (changes the user identity architecture)
- **Proposal:** Keep a **guest mode** so the current local-only personal library still works with no account. On first sign-in, offer "Attach this device's library to your account". Local database names become per-user (`pdl-local-<userId>`; guest stays `pdl-local`); sign-out keeps data on the device by default, with an optional "Sign out and remove local data" for shared devices.
- **Why:** Prevents mixing two people's data on a shared browser and protects the MVP's existing users from losing data on upgrade.
- **How:** DB name chosen at start-up from the active identity; attaching is a copy/rename done with a confirmation and a pre-attach backup prompt.
- **Alternatives:** Require login for everything (breaks local-first principle and existing data); single shared DB with an `owner` column (more invasive, easy to leak across users).
- **Pros/Cons:** + safe and backward compatible; − two modes to test, and "attach" migration must be bulletproof.
- **Security/privacy:** Local data is not encrypted at rest by the browser beyond OS-level protections; on shared devices users should use the removal option. I will state this in the UI.
- **Cost:** None.
- **Recommendation:** As proposed.

### 12.5 Admin role model and bootstrap
- **Proposal:** Role column read from the DB each request; CLI-only `promote-admin`; deny-by-default admin blueprint; step-up re-authentication for role changes; last-admin protection.
- **Why/How:** Section 7.
- **Alternatives:** `PDL_ADMIN_EMAILS` environment allow-list that auto-elevates on login (easier, but email-based elevation is the weaker binding and cannot be audited the same way); a seed SQL script (works but easy to forget and not repeatable).
- **Pros/Cons:** + hard to misuse, auditable; − requires shell access to the server once.
- **Security/privacy:** No admin-creation endpoint exists at all.
- **Cost:** None.
- **Recommendation:** As proposed.

### 12.6 Platform book storage and access model (changes public/private storage architecture)
- **Proposal:** Private server directory behind a `BookStorage` adapter; downloads only through the authenticated API; rights fields mandatory for publishing; `ACCOUNT_DOWNLOAD` access level; two removal modes (withdraw vs takedown); SHA-256 versioned files.
- **Why:** Your brief: no exposed buckets or paths, intentional access policy, offline support, rights discipline.
- **How:** Section 8.1.
- **Alternatives:** S3-compatible private bucket from day one (better durability and scaling, adds a paid service and credentials management); public bucket with obscure URLs (rejected: a leak is permanent).
- **Pros/Cons:** + simple, no extra service, swappable later; − server disk needs backups and is tied to one server.
- **Security/privacy:** Files cannot be fetched without a valid session and policy check; per-book rights record; audit trail for publish/takedown.
- **Cost:** Server disk only now; object storage later (usually pay per GB stored and transferred).
- **Recommendation:** Server disk now, adapter ready for S3 later. Also confirm you accept that published books can be copied by users once downloaded, and that you will publish only books you have the right to distribute.

### 12.7 Platform books in the local data model (changes core data ownership)
- **Proposal:** Add `source`, `platformBookId`, `platformVersion` to `DocumentRecord` (IndexedDB v3, additive), so saved platform books reuse the reader, progress, notes, highlights and collections. Remote annotation tables get an exactly-one-of (`document_id`, `platform_book_id`) constraint.
- **Why:** Reuses all tested reader/annotation code; keeps a single place where progress lives.
- **How:** Section 4.
- **Alternatives:** Polymorphic `(kind, id)` references on every annotation store (cleaner on paper, touches every store, higher bug risk now).
- **Pros/Cons:** + smallest change; − the `source` field must be honoured by backup, delete and sync code (I will add tests for each).
- **Security/privacy:** Deleting a platform book locally never touches the server; deleting a personal document never affects the catalogue.
- **Cost:** None.
- **Recommendation:** As proposed.

### 12.8 Synchronisation guarantees and a new Sync milestone (changes synchronisation guarantees)
- **Proposal:** (1) Coalescing outbox (one pending entry per entity) and enable it for reading state and sessions. (2) Add **Milestone S**: sync endpoints, idempotent operation receipts, change feed with cursor, conflict policy P-07 (last-writer-wins for progress; keep-both for notes/highlights). (3) Engagement events use the same idempotent queue.
- **Why:** Your offline requirement needs progress/notes queued and synchronised without loss; today progress is not queued and no sync engine exists.
- **How:** ADR-001 rules 1–8 unchanged; additions are coalescing and the XOR platform-book reference.
- **Alternatives:** Defer all sync (then offline activity is only local until later; the 11 acceptance criteria still pass, but §8 of the offline requirement does not); scan stores instead of queueing (fine for progress, but duplicates logic).
- **Pros/Cons:** + meets the requirement honestly; − Milestone S is large and sits between D and E.
- **Security/privacy:** Every sync endpoint is owner-scoped and tested for cross-user access.
- **Cost:** Developer effort only.
- **Recommendation:** Approve coalescing outbox now (small, safe) and schedule Milestone S after D, before E.

### 12.9 Download engine and FileStorage extension
- **Proposal:** Add a streaming write API to `FileStorage` (`beginWrite → write chunks → commit/abort`, plus size query for resume) implemented for OPFS (temp file then rename) and the IndexedDB fallback; incremental SHA-256 with a small audited library.
- **Why:** Large files must not be held in memory; commits must be atomic; hashes must be verified.
- **How:** Section 8.3. Existing `put/get/has/delete` keep working unchanged.
- **Alternatives:** Keep whole-Blob `put` (risk: memory failures on phones for big books); `Background Fetch` (not cross-browser).
- **Pros/Cons:** + safe and resumable on OPFS; − pause/resume is reduced in the IndexedDB fallback; foreground-only downloads.
- **Security/privacy:** Hash mismatch discards the download; no partial file is ever readable by the reader.
- **Cost:** None.
- **Recommendation:** As proposed.

### 12.10 New dependencies (major third-party libraries)
| Package | Purpose | Notes |
|---|---|---|
| Authlib | OIDC flow | Open source, widely used |
| SQLAlchemy 2.x, Alembic, psycopg 3 | DB, migrations, driver | Standard stack |
| pypdf | Validate/inspect uploaded PDFs | BSD, avoids PyMuPDF AGPL question |
| Pillow | Re-encode cover images | Already present in my environment |
| Flask-Limiter | Rate limiting | Uses in-memory storage for a single instance; Redis only if you run several instances |
| `@noble/hashes` (frontend) | Incremental SHA-256 | Small, audited, no dependencies |
| gunicorn (production) | WSGI server | Replaces Flask dev server |

No paid service is introduced. I will pin versions and keep the lockfile in sync.
- **Recommendation:** Approve this list.

### 12.11 Presence and engagement collection (significant privacy consequence)
- **Proposal:** Heartbeat (user id + last-seen time), daily activity flag, and platform-book engagement events only; no personal-document tracking; aggregates in admin; documented trending formula; a visible privacy notice and an account-level explanation of what is collected.
- **Why:** Needed for "online users", DAU, trending and engagement.
- **How:** Section 8.2.
- **Alternatives:** Presence over WebSockets (needs more infrastructure); no presence (cannot satisfy your dashboard requirement).
- **Pros/Cons:** + minimal data, easy to explain; − "online" is approximate (up to the 5-minute window, only while the tab is open).
- **Security/privacy:** Retention proposal: raw events 13 months, then aggregates only; users can request account deletion (a flow that will itself need your approval, as you asked).
- **Cost:** None.
- **Recommendation:** As proposed.

---

## 13. Proposed milestones (revised)

| # | Milestone | Contents | Gate |
|---|---|---|---|
| **A0** | Backend foundation | PostgreSQL, Alembic, config for secrets, test infrastructure, production-safe startup checks, CSP, rate limiting, audit-log table | Review |
| **A** | Authentication | Google OIDC, users/identities/sessions, logout, role foundation, guest mode + attach-library flow, login UI, error messages | Review |
| **B** | Admin foundation | Guarded `/admin`, layout, users (search, filter, pagination, suspend/restore), registration stats, presence/online users, audit log viewer, promote-admin command | Review |
| **C** | Platform catalogue | Upload, validation, storage adapter, categories, publish/unpublish/takedown, featured, rights fields, versions | Review |
| **D** | Discovery | Home sections, book details, save to My Library, catalogue cache, favourites | Review |
| **F** | Offline books | IndexedDB v3, streaming download, verification, states, Offline Downloads screen, update detection, the 11 acceptance criteria | Review |
| **S** | Synchronisation | Coalescing outbox, sync endpoints, receipts, change feed, conflict records, engagement event delivery | Review |
| **E** | Analytics & extras | Engagement analytics, trending view, announcements, feedback, curated collections | Review |

Reason for the changes to your order: F depends on C and D, and S is required by your sync requirement but was missing from your list. The offline acceptance criteria (1–11) can pass at F without S because changes are queued locally; true remote synchronisation arrives at S.

**Recommended order for section 11 extras:** (1) Announcements, (2) Feedback, (3) Curated collections (featured books can be one collection), (4) Account analytics, (5) Notifications, (6) Reviews/ratings last, after the engagement model proves stable. Recommendations and AI features are not planned without your separate approval; the first recommendation step would be rule-based (favourite categories + reading history), as you suggested.

---

## 14. Questions I need answered (not approvals, but they block decisions)

1. **Hosting (Q1):** where will this run in production (your own server/VPS, a managed platform), and do you have or plan to buy a domain? HTTPS and Google sign-in require one.
2. **Dev machine (Q2):** can you run Docker (or install PostgreSQL) on your computer? Which operating system?
3. **Scale (Q3):** roughly how many users and books in the first year? (Affects whether server disk and a single instance are enough.)
4. **Personal documents (Q4):** keep personal document *files* device-only for now and sync only metadata/progress/annotations?
5. **Admin (Q5):** which Google account becomes the first administrator, and will there ever be more than one admin?
6. **Limits (Q6):** maximum book size (I proposed 200 MB) and maximum cover size (proposed 5 MB).
7. **Rights (Q7):** do you accept the mandatory rights-declaration workflow, and that users can retain copies of downloaded books?
8. **Guest mode (Q8):** keep guest mode for the personal library, or require an account for everything?
9. **Privacy (Q9):** do you need a privacy policy/terms page before launch (recommended if you collect Google profile data)?

---

## 15. What happens next

I will not write feature code until you review this document. The quickest path:

1. Answer section 14 (short answers are fine).
2. Approve, reject or amend each request in section 12 (for example "approve 12.1–12.3, 12.5, 12.10; discuss 12.4").
3. I then produce the detailed Milestone A0 plan (files, migrations, tests, risks), and stop for your go-ahead.

---

# Addendum 1 — Your answers to section 14, and what they change

## A1.1 Answers recorded

| # | Your answer | How I recorded it |
|---|---|---|
| Q1 | Web first, mobile app later | **Hosting and domain not yet answered** (see A1.4) |
| Q2 | Install PostgreSQL on your computer | Accepted for development. **Operating system not stated** (see A1.4) |
| Q3 | 10,000+ users | Design target. Changes three recommendations (A1.3) |
| Q4 | Yes | Personal document **files stay on the device**; only metadata, progress and annotations will sync |
| Q5 | "Yes" | Read as: multiple admins are possible. **The first admin's Google account is still needed** (A1.4) |
| Q6 | Yes | Book limit 200 MB, cover limit 5 MB |
| Q7 | Yes | Mandatory rights declaration; users may keep downloaded copies |
| Q8 | Yes | Guest mode is kept (approval 12.4 still applies) |
| Q9 | Yes | I will add draft Privacy Policy and Terms pages in Milestone A. They are templates, not legal advice; have them reviewed before launch |

**Product consequence of Q4 you should be aware of:** if someone signs in on a new phone or computer, their notes, progress and platform books will follow them, but the PDFs they imported themselves will not. The app will say this plainly. If you later want personal files to follow users, that needs encrypted server storage and a separate approval.

## A1.2 Mobile app later: what it changes

- **Authentication (12.1, 12.2):** the web design stands. A native mobile app cannot use browser cookies the same way, and Google sign-in on a phone uses a different flow (system browser or Google's mobile SDK, with its own client IDs). I will build sessions so the same server-side session record can later be issued to a mobile app as an opaque token, and so the server can accept mobile Google client IDs. **No schema change will be needed later.** If your mobile app will be a wrapped version of this web app (for example Capacitor) rather than fully native, cookies still work.
- **API design:** I will version the API (`/api/v1/...`), keep it strictly JSON, and keep business rules on the server, so a mobile client is a second consumer of the same API.
- **Sync matters more:** a native app has no IndexedDB or OPFS; it will keep its own local database and files and rely on the sync protocol. That makes Milestone S the shared contract between web and mobile, so I will document the sync protocol as a versioned specification.
- **Downloads:** the download endpoint (Range requests, SHA-256, versioned files) stays client-agnostic, so the future mobile downloader uses exactly the same endpoints.
- **Not blocking now:** please tell me later whether the mobile app will be native (Swift/Kotlin/React Native/Flutter) or a wrapper.

## A1.3 10,000+ users: revised recommendations

These are **changes to what I recommended earlier**, so they need your confirmation.

1. **File delivery (changes 12.6).** Streaming 100–200 MB files through Flask would tie up server workers when many people download at once. Revised recommendation:
   - Development: private server disk (as before).
   - Production at this scale: **private S3-compatible object storage**, where the API checks the session and book policy and then issues a **short-lived pre-signed URL used only for the initial download**. The offline copy never depends on that URL afterwards (your requirement). Alternative on your own server: nginx serves the file after Flask authorises it (`X-Accel-Redirect`).
   - **Cost:** object storage is billed by stored data and, at some providers, by data transferred out. For example, 1,000 downloads of a 100 MB book is about 100 GB of transfer. Providers differ a lot here (some charge no transfer fee), so compare before choosing. This depends on your hosting answer.
2. **Rate limiting (changes 12.10).** A production server runs several worker processes, and an in-memory limiter counts per process, so limits would be inaccurate. Revised recommendation: Flask-Limiter configured with a storage URL; development uses memory (nothing to install), production uses **Redis** (a small extra service; free to run yourself, small monthly fee if managed). I will not require Redis on your computer.
3. **Trending and analytics queries.** Computing trending from raw events on every home-page load will not scale. Revised design: a small pre-aggregated `book_daily_stats` table updated as events arrive, trending computed from it and cached for 5–15 minutes. Admin tables use keyset pagination and indexes on the filter columns.
4. **Presence.** Heartbeat stays at 60 seconds, but the server ignores a heartbeat if the user was updated less than 60 seconds ago. Even with a large share of users online this is tens of small writes per second, which PostgreSQL handles easily.
5. **Google consent screen.** Above 100 users the consent screen must be "In production", so this must be done before launch.
6. **Operations.** At this scale you need automated PostgreSQL backups and at least one tested restore. I will include a backup/restore runbook in A0.

## A1.4 Still missing from you (statements, not blockers for A0)

- **Hosting and domain:** not needed to build A0 or A (everything runs on localhost). Needed before launch, before the Google production redirect URI is set up, and to finalise the file-storage choice in A1.3(1) before Milestone C goes live.
- **Operating system** (Windows, macOS or Linux): I will write exact PostgreSQL setup steps for your system in the A0 plan.
- **First admin's Google account:** needed at Milestone B, when you run the one-time promote command. Please confirm whether "yes" in Q5 meant more than one admin.

## A1.5 Approval status

**None of the 11 approval requests in section 12 has been approved yet.** Your answers to section 14 are inputs, not approvals, so I have not started any implementation. Two requests are revised by this addendum:

- **12.6 (storage):** revised as in A1.3(1).
- **12.10 (dependencies):** Flask-Limiter now has a production storage setting (Redis in production only).

All other recommendations stand.
