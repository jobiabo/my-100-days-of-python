# Milestone A0 report — backend foundation (2026-12-22)

## Delivered
| Plan item | Where |
|---|---|
| Configuration and production startup checks | `backend/app/config.py`, `backend/app/env_file.py`, `backend/wsgi.py`, `.env.example` |
| Database layer (lazy, optional) | `backend/app/db.py`, `backend/app/models/` |
| Alembic + migration 0001 (audit log) | `backend/alembic.ini`, `backend/migrations/` |
| Least-privilege roles, append-only audit | `scripts/db/setup.sql`, migration 0001 |
| Audit service with allow-list | `backend/app/audit.py` |
| `/api/health/ready`, `/api/v1` blueprint | `backend/app/api/health.py`, `backend/app/api/v1/` |
| Rate limiting | `backend/app/ratelimit.py` (named limits ready for later milestones) |
| Security headers, proxy trust | `backend/app/http.py`, `backend/app/__init__.py`, `deploy/nginx.conf.example` |
| Test infrastructure + tests | `backend/tests/`, `backend/tests/db/` |
| Docs | `docs/SETUP_POSTGRESQL.md`, `docs/RUNBOOK_BACKUP_RESTORE.md`, `docs/ADR-002-...`, README, CHANGELOG, TESTING |
| Dev launcher hint | `scripts/dev.mjs` |

## What I ran, and the result
| Check | Result |
|---|---|
| Python syntax check of every new/changed file | passed |
| Backend tests that need only Flask (config, env loader, audit sanitiser, headers, health, v1, proxy handling), including all pre-existing backend tests | **57 passed, 0 failed** |
| Smoke run of the app factory: `/api/health` unchanged, new headers present, `/api/health/ready` returns 503 `not_configured` without a database | passed |
| `node --check scripts/dev.mjs` | passed |

**How these were run:** this sandbox has no network and no pytest, so I ran the test files with a small throw-away runner that implements the pytest features the tests use (fixtures, parametrize, `raises`, `importorskip`, `tmp_path`) and turns warnings into errors like `pytest.ini`. It is not shipped. Please treat the first real `pytest` run on your machine as the authoritative one.

## What I could NOT run (you must run these)
| Not run | Why | How you will verify |
|---|---|---|
| `tests/db/*` (migrations up/down, models-match-migration, audit rows, append-only permission test, readiness with a real DB) | no PostgreSQL, SQLAlchemy, Alembic or psycopg here | steps below |
| `tests/test_ratelimit.py` | Flask-Limiter not installed | `pytest` after `pip install -r requirements-dev.txt` |
| `tests/test_readiness.py` | SQLAlchemy/psycopg not installed | same |
| `scripts/db/setup.sql` | no `psql` here | `docs/SETUP_POSTGRESQL.md` step 2 |
| `alembic upgrade head` | as above | step 4 |
| Frontend suites | unchanged by A0; I did not re-run them | `npm test` as before |

**Areas of highest risk for a first-run surprise** (written from knowledge of the libraries, never executed):
1. Flask-Limiter's constructor and `exempt()` usage in `ratelimit.py` / `__init__.py` (library version differences).
2. `tests/db/test_migrations.py::test_models_match_the_migration` (autogenerate may report a cosmetic difference; if it does, send me the message and I will adjust the model or migration).
3. `setup.sql` psql-variable syntax (`\gexec`, `:"dbname"`).
4. `pytest.ini` turns warnings into errors, so a deprecation warning inside a new library would fail a test.
Each is small and local; tell me what you see and I will fix it.

## Acceptance steps (Linux)
1. Follow `docs/SETUP_POSTGRESQL.md` steps 1–4.
2. `cd backend && pytest` — expected: all tests run; **none of the database tests skipped**.
3. `cd ../frontend && npm run dev:all`, then open `http://127.0.0.1:5000/api/health/ready` — expect `"database": "ok"`; the web app behaves exactly as before.
4. Stop PostgreSQL (`sudo systemctl stop postgresql`), reload `/api/health/ready` — expect `"database": "unavailable"` (HTTP 503) and no password or host in the body; the web app still works. Start PostgreSQL again.

## Security review of what was added
- Secrets only from the environment; `repr(Config)` hides them (tested); `redact_database_url` exists for any logging.
- Production refuses unsafe configuration and lists every problem at once (tested).
- API responses cannot be rendered, framed or scripted (CSP, X-Frame-Options, nosniff); HSTS in production.
- `X-Forwarded-*` headers are ignored unless `PDL_TRUST_PROXY_HOPS` is set (tested).
- Audit metadata is allow-listed; the allow-list is itself guarded against secret-looking keys (tested).
- The app role cannot UPDATE/DELETE/TRUNCATE the audit table (database test; needs your PostgreSQL).
- DB tests refuse to run unless the database name ends in `_test`, because they drop tables.

## Deviations from the plan
- The audit table has no foreign key to `users` yet (users arrive in Milestone A). The plan called this out.
- Version ranges in `requirements.txt` are loose (I cannot resolve exact versions offline). Create a lock file after your first install: `pip freeze > requirements.lock.txt`.
- Added `requirements-prod.txt` (gunicorn, Redis extra for the limiter), as production needs them.

## Next
**Milestone A (Authentication)** needs, before I start, your confirmation of the A0 results above and these inputs:
1. A Google Cloud OAuth client (I will write a step-by-step guide) — you create it; the client secret goes only in your `.env`.
2. Confirmation that guest mode and "attach this device's library" behave as in ADR-002 §12.4.
I will first publish the Milestone A plan (files, migrations, tests, risks) and stop for your go-ahead, as with A0.
