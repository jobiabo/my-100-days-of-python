# Personal Digital Library (PDL) — Platform 1.0 release candidate

PDL is built under Kryypton Technology. It is an offline-first web app for discovering licensed catalogue books, downloading them to read offline, and organising personal documents. The existing local PDF/DOCX/TXT reader, search, collections, notes and backups are preserved.

**Status: release candidate, not an approved production launch.** Read [release readiness](docs/RELEASE_READINESS.md) and the [launch runbook](docs/LAUNCH_RUNBOOK.md) before going live.

## Included
- Google OpenID Connect sign-up/sign-in; server sessions, CSRF, roles and suspension.
- Protected admin area: real overview, charts, users, books, categories and append-only audit history.
- Validated PDF and cover uploads, rights declaration, private immutable files, publication and versioning.
- Discovery, featured/trending/recent shelves, categories, My Library, book details and separate Offline Downloads.
- Verified resumable catalogue downloads, offline PDF reading, annotation sync and account-specific local storage.
- Deployment configuration, strict tests, load harness, recovery rehearsal, security review and launch gates.

## Development quick start

Requirements: Node.js 22+, npm 10+, Python 3.12+, PostgreSQL 16+. Google OAuth credentials enable accounts. Redis is required in production for shared rate limiting.

1. Copy .env.example to .env. Configure PostgreSQL using docs/SETUP_POSTGRESQL.md; populate the database URL, migration URL and session secret. Follow docs/SETUP_GOOGLE_SIGNIN.md for local OAuth.
2. In backend/: create a Python venv, activate it, install dependencies and run migrations.

        python -m venv .venv
        source .venv/bin/activate
        pip install -r requirements.lock.txt
        alembic upgrade head
        flask --app wsgi run

3. In frontend/ (second terminal):

        npm ci
        npm run dev

4. Open http://localhost:5173. Vite proxies the API to Flask. Without Google configuration you can use guest personal files and browse published books; without PostgreSQL personal files still work locally.

### First admin
Sign in once using the intended admin's Google account, then run on the trusted server:

    cd backend
    flask --app wsgi pdl promote-admin --email YOUR_ADMIN_EMAIL

Confirm the prompt and refresh the session. Open /admin. Create a category and a book draft, record and confirm its rights, then publish. No demo users, books or dashboard figures are seeded.

### Release checks
Configure your isolated test database ending _test and the restricted application role per docs/SETUP_POSTGRESQL.md. Export PDL_TEST_DATABASE_URL and run:

    ./scripts/check.sh

This release check refuses to skip database tests. To build the PWA:

    cd frontend
    npm run build
    npm run preview

The production build in frontend/dist contains the offline service worker and PDF.js assets. A secure origin (HTTPS or localhost) is needed for storage and PWA functionality. Test actual Android and iOS devices per docs/MOBILE_ACCEPTANCE.md.

## Layout
- backend/: Flask, PostgreSQL SQLAlchemy models, Alembic migrations, auth, platform API
- frontend/: React / TypeScript / Vite PWA, local data, reader, catalogue and admin
- deploy/: Nginx and Linux systemd examples
- scripts/: checks, backup, health probe and load scripts
- docs/: architecture decisions, implementation history, current launch records

Migration 0003 extends migration 0002. IndexedDB database v3 upgrades additively. Do not delete an existing production database or device library when upgrading.

See [API documentation](docs/PLATFORM_API.md), [security review](docs/SECURITY_REVIEW.md) and [backup and restore](docs/RUNBOOK_BACKUP_RESTORE.md). Historical milestone documents describe earlier states; the current release readiness record takes precedence.
