# Testing

## Commands
| Area | Command | Result (2026-11-17) |
|---|---|---|
| Backend | `cd backend && pytest` | 13 passed |
| Frontend types | `npm run typecheck` | clean |
| Frontend lint | `npm run lint` | clean |
| Frontend tests | `npm test` | 71 passed (7 files) |
| Build/PWA | `npm run build` | OK, 15 files precached |
| Live smoke | Flask + Vite proxy: `/api/health` direct and proxied | OK |

## What the tests prove
- **Persistence:** records survive closing/reopening the database and a simulated page refresh.
- **Atomicity:** if the outbox write fails, the document write is rolled back; ordering is by `seq`.
- **Concurrency:** stale `expectedVersion` (another tab) is rejected and writes nothing.
- **Validation:** bad titles, formats, sizes, hashes rejected with nothing written.
- **Migrations:** v1→v2 additive upgrade keeps data.
- **Files:** adapter contract (exact bytes, replace, delete, unsafe keys rejected) for IndexedDB and OPFS (fake handles); OPFS probe falls back correctly.
- **API client:** success, HTTP error, network failure, bad payload, timeout.
- **UI:** navigation, empty/loading/error states, create/edit/delete flow, search/filter, drawer on narrow screens.

## Not covered (be honest)
Real-browser OPFS/service worker, offline restart, visual regression, screen-reader testing, keyboard-only audit,
performance with thousands of records. Colour contrast was computed (all key pairs ≥ 5.7:1 vs AA 4.5:1).


## Backend (Milestone A0, 2026-12-22)
| Command | What it covers |
|---|---|
| `cd backend && pytest` | Config validation (every production refusal), `.env` loader, audit allow-list, security headers, `/api/health` contract, readiness |
| same, with Flask-Limiter installed | JSON 429 shape, health probes exempt, limiter off in tests |
| same, with `PDL_TEST_DATABASE_URL` set (database name must end in `_test`) | migrations up/down/repeat, models match migration, audit rows, append-only rule for `pdl_app`, readiness with a real database |

Database tests are **skipped, not failed**, when no test database is configured. Run them at least once with PostgreSQL
(see `docs/SETUP_POSTGRESQL.md`): a run where they are skipped does not prove the database layer.
