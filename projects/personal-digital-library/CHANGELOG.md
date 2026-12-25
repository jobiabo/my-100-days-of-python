## 1.0.0-rc.1 — 2026-12-25

- Added database-backed admin, catalogue, discovery, saved books, audit and offline catalogue downloads.
- Added durable reading sync, analytics retention, deployment runbooks, strict DB release checks, backups, monitoring, load harness and evidence.
- Preserved existing personal-document reader and additive migrations.
- Legal review, real Google/domain, production-equivalent load and physical device testing remain launch gates.

# Changelog

## [Unreleased] — Milestone A: authentication
### Added
- Google sign-in/sign-up (authorization code + PKCE, server-side ID-token validation), server-side sessions, CSRF protection,
  roles (`USER`/`ADMIN`, enforced in the backend, 404 for non-admins), suspension, last-admin protection.
- `flask --app wsgi pdl promote-admin | demote-admin | list-admins` (the only way to create an administrator).
- Login page, account menu, session-ended banner, guest mode, per-account local libraries, "add my library" offer.
- Migration `0002` (users, auth identities, sessions, sign-in attempts, audit-log foreign key); draft Privacy/Terms pages.
- Docs: `SETUP_GOOGLE_SIGNIN.md`, `MILESTONE_REPORT_A.md`.
### Changed
- Backend dependencies: PyJWT[crypto] and requests (used instead of Authlib; see the report). `Services` now carries `auth` and `identity`.

## [Unreleased] — Milestone A0: backend foundation
### Added
- PostgreSQL layer (SQLAlchemy 2, psycopg 3) that is optional at runtime; Alembic migrations; migration `0001` creates the
  append-only `admin_audit_logs` table; `scripts/db/setup.sql` creates the owner/app roles (app role cannot alter audit rows).
- Audit service with an allow-list of metadata keys (secrets and personal data cannot be recorded).
- Production-safe configuration: refuses to start without secret key, database URL, HTTPS public URL, shared rate-limit storage.
- Rate limiting (Flask-Limiter; memory in development, Redis in production) returning the standard JSON 429; probes exempt.
- API security headers: Content-Security-Policy, Permissions-Policy, HSTS (production); trusted-proxy handling is opt-in.
- `/api/health/ready` (database status without details) and the empty `/api/v1` blueprint. `/api/health` is unchanged.
- `.env` loader for the backend, `deploy/nginx.conf.example`, PostgreSQL setup guide, backup/restore runbook, ADR-002.
- Backend tests: config, env loader, audit, headers, rate limiting, readiness, migrations, audit permissions.
### Not changed
- No frontend change; no authentication yet (Milestone A).

## [0.2.1]
### Added
- PDF **covers**: page 1 is rendered as a thumbnail on cards, list rows and the details panel. Generated on first display
  (so existing and restored documents get one), stored next to the file, removed on delete. DOCX/TXT keep the format icon.
### Fixed
- Removed the duplicate "Import documents" button from the Home and Library page headers (topbar button remains).
- Added `npm run dev:all` to start API and web together.

## [0.2.0] — MVP (offline-first core)
### Added
- **Import** PDF, DOCX and TXT from device storage (e.g. WhatsApp Downloads): extension + real signature check,
  200 MB limit, SHA-256 duplicate detection with Skip/Import-anyway prompt, metadata + text extraction, atomic
  file-then-record write with rollback.
- **Reader** (`/read/:id`): PDF.js page viewer (selectable text, fit width/page, zoom, keyboard paging), TXT/DOCX
  text reader, resume at last position, reading progress.
- **Annotations**: bookmarks, colour highlights (PDF), notes (per document or general), all persisted offline.
- **Organisation**: favourites, collections (many-to-many), recently added / continue reading / recently opened.
- **Search**: library metadata search plus offline full-text search inside documents (accent/case-insensitive).
- **History & statistics**: reading sessions, time per day (7-day chart), pages covered, completed/in progress,
  daily and weekly goals.
- **Export** notes/highlights/bookmarks to Markdown or TXT; **backup & restore** as a single ZIP (merge-only,
  never overwrites, verifies file hashes).
- IndexedDB schema v2 (additive migration), generic transactional `EntityStore`, delete cascades.
- Offline PDF support: PDF.js worker, fonts and CMaps precached by the service worker.
### Changed
- Removed the Milestone-1 "Add test record" harness and placeholder screens; sidebar now has real destinations.
### Not included (by design — see docs/KNOWN_LIMITATIONS.md)
- Accounts, PostgreSQL and cloud synchronisation (README: prove local persistence first). The outbox is in place.

## [0.1.0] — Milestones 0–1 (unreleased, awaiting owner approval)
### Added
- Repository foundation: `.gitignore` (blocks user documents, secrets, DB files), `.editorconfig`, `.env.example`.
- Flask API: app factory, env-based config, `/api/health`, JSON errors, security headers, explicit CORS allow-list.
- React + TypeScript PWA shell, design tokens (glassmorphism + noise), reusable components, responsive three-region layout.
- IndexedDB layer: versioned migrations, document repository (create/list/update/soft-delete, validation,
  optimistic version check), durable sync outbox written atomically with each change.
- File-storage adapters: OPFS with probed IndexedDB fallback; storage self-test and quota display in Settings.
- Connectivity indicator (server reachability only — not sync).
- Tests: 13 backend, 71 frontend.
- `?pdl-storage=indexeddb` diagnostic switch to exercise the file-storage fallback in a real browser.
- `docs/BROWSER_REVIEW_GUIDE.md`.
### Fixed
- Removed stray empty folders (`src/{app,components,…`) accidentally created by a shell command.
