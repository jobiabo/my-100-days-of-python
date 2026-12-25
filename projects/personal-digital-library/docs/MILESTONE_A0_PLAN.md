# Milestone A0 — Backend foundation (plan for your go-ahead)

**Goal:** give the Flask backend everything the later milestones stand on: PostgreSQL, migrations, safe configuration, rate limiting, security headers, test infrastructure, an audit-log table and an operations runbook. **No authentication, no users, no admin screens yet** (those are Milestones A and B). The existing app keeps working exactly as it does today, with or without the database.

## 1. What I will build

| # | Item | Details |
|---|---|---|
| 1 | **Configuration** | New env vars: `PDL_DATABASE_URL`, `PDL_SECRET_KEY`, `PDL_RATELIMIT_STORAGE_URI` (default `memory://`), `PDL_TRUST_PROXY_HOPS`, plus placeholders documented for Google (used from Milestone A). In `production` the app **refuses to start** without a secret key, a database URL and an `https://` public base URL. Secrets are never logged or returned by any endpoint. |
| 2 | **Database layer** | `backend/app/db.py` (engine, session scope, naming conventions for constraints), `backend/app/models/` (declarative base). Connection pooling and `pool_pre_ping`. Sessions are request-scoped and always closed. |
| 3 | **Alembic migrations** | `backend/migrations/` configured from `PDL_DATABASE_URL`. Migration `0001`: `admin_audit_logs` (id, actor_user_id *nullable, FK added in Milestone A*, action, target_type, target_id, metadata JSONB, created_at; indexes on `created_at` and on `(actor_user_id, created_at)`). Every migration has a working downgrade, or is explicitly marked irreversible and reviewed. |
| 4 | **Least-privilege database roles** | `scripts/db/roles.sql`: an owner role that runs migrations, and an app role that has no DDL rights and **no UPDATE/DELETE on the audit table**. |
| 5 | **Audit service** | `app/audit.py` with `record(action, target, metadata)` that passes metadata through an allow-list of keys, so secrets and unnecessary personal data cannot be stored. |
| 6 | **Health endpoints** | `/api/health` stays unchanged (the frontend uses it). New `/api/health/ready` also checks the database and reports `ok` or `unavailable` without leaking connection details. |
| 7 | **API versioning** | New endpoints will live under `/api/v1`. A `v1` blueprint is created now and empty. |
| 8 | **Rate limiting** | Flask-Limiter with a conservative default and stricter named limits ready for auth, heartbeat, events and uploads. JSON `429` error in the existing error shape. Memory storage in development, Redis URL in production. Correct client-IP handling behind a reverse proxy (only trusted when configured). |
| 9 | **Security headers** | Add a Content-Security-Policy and `Permissions-Policy` for API responses, and ship `deploy/nginx.conf.example` showing the same-origin layout (SPA + `/api` proxy), the SPA CSP, HTTPS redirect, HSTS and request-size limits. Existing headers are kept. |
| 10 | **Test infrastructure** | pytest fixtures that create an isolated test database, run the migrations, and wrap each test in a rolled-back transaction. **If `PDL_TEST_DATABASE_URL` is not set, database tests are skipped with a clear message** so the existing tests still pass on any machine. |
| 11 | **Documentation** | `docs/SETUP_POSTGRESQL.md` (Windows, macOS and Linux install, creating `pdl_dev` and `pdl_test`, the two roles), `docs/RUNBOOK_BACKUP_RESTORE.md` (`pg_dump`/`pg_restore`, scheduled backups, a restore drill you should rehearse before launch), updated `.env.example`, README and CHANGELOG, ADR-002 added to the repo. |
| 12 | **Dev launcher** | `npm run dev:all` keeps working and warns if the database is not configured instead of failing. |

## 2. Architectural implications
- The backend becomes stateful for the first time. The app stays usable without it because the frontend is local-first.
- `Cache-Control: no-store` and the JSON error shape are kept. Nothing in the frontend changes in A0.

## 3. New dependencies (all approved in 12.10)
`SQLAlchemy 2.x`, `Alembic`, `psycopg 3` (binary), `Flask-Limiter`, `gunicorn` (production only). I will use compatible version ranges and you regenerate `requirements.lock.txt` with `pip freeze` after installing, because I cannot resolve exact versions without network access.

## 4. Security implications
Secrets only from the environment; startup refuses unsafe production configuration; least-privilege DB role; append-only audit table; rate limiting and CSP in place **before** any authentication code exists; no endpoint reveals database details.

## 5. Database changes
One new table (`admin_audit_logs`) plus Alembic's `alembic_version`. Additive only; no existing data exists to migrate.

## 6. Testing
- Config validation (every production refusal case, bad URLs, missing secrets).
- Audit allow-list (disallowed keys dropped, nested values rejected).
- Rate-limit behaviour and JSON 429 shape.
- Header tests (CSP and existing headers present).
- Database tests: migrations apply and roll back, `/api/health/ready` reports ok/unavailable, the app role cannot UPDATE or DELETE audit rows.
- Existing frontend tests untouched.

## 7. Honest verification statement
Python packages for this milestone (SQLAlchemy, Alembic, psycopg, Flask-Limiter, pytest) are **not installed in my sandbox and I have no network**, and there is no PostgreSQL here. So:
- **I can run:** the Python syntax check and pure-logic parts (config validation, audit allow-list).
- **You will run:** the database tests, migrations and the readiness endpoint, using the acceptance steps below. My A0 report will list exactly what I ran and what I could not. Nothing will be reported as passing unless I ran it.

## 8. Acceptance steps for you
1. Install PostgreSQL 16+ and create `pdl_dev` and `pdl_test` using `docs/SETUP_POSTGRESQL.md`.
2. Copy `.env.example` to `.env` and fill `PDL_DATABASE_URL`, `PDL_TEST_DATABASE_URL`, `PDL_SECRET_KEY`.
3. `cd backend && pip install -r requirements-dev.txt && alembic upgrade head`.
4. `pytest` — all tests pass (database tests run, none skipped).
5. `npm run dev:all`, then open `http://127.0.0.1:5000/api/health/ready` and see `database: ok`; the web app behaves as before.
6. Stop PostgreSQL, reload `/api/health/ready` and confirm it reports `unavailable` without errors, and that the web app still works.

## 9. Out of scope for A0
Google login, users, sessions, roles, admin UI, catalogue, sync, mobile.

## 10. What I need from you to start
1. **"Go" for A0.**
2. **Your operating system** (Windows, macOS or Linux), so `SETUP_POSTGRESQL.md` has exact steps for you first.
