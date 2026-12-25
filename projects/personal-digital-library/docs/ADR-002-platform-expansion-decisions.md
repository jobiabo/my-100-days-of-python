# ADR-002 — Platform expansion: approved decisions

- **Status:** Approved by the project owner
- **Date:** 2026-12-22
- **Source:** `TECHNICAL_IMPACT_ASSESSMENT_PLATFORM.md` section 12 and Addendum 1 ("approve all section 12", including the revised 12.6 and 12.10)

| # | Decision | Approved position |
|---|---|---|
| 12.1 | Google sign-in | Server-side OpenID Connect Authorization Code flow with PKCE. *Amendment 2026-12-22: implemented with PyJWT (signature/claims verification) and requests (code exchange) instead of Authlib, so every security rule could be tested here with forged tokens; the approved flow and properties are unchanged. Authlib can still be swapped in behind `app/auth/oidc.py`.* Scopes: `openid email profile`. Identity key is the Google `sub`; email is never used to find or merge accounts. |
| 12.2 | Sessions and topology | Opaque server-side sessions in PostgreSQL; `HttpOnly; Secure; SameSite=Lax` cookie; CSRF header plus Origin check; frontend and API on one origin. Session records are designed so a future mobile app can receive the same session as an opaque token. |
| 12.3 | Database | PostgreSQL 16+, SQLAlchemy 2.x, Alembic, psycopg 3. Tests run against real PostgreSQL. All migrations additive. |
| 12.4 | Identity vs local library | Guest mode is kept. Per-user local database names. First sign-in offers "attach this device's library", with a backup prompt first. Sign-out keeps local data by default; optional "sign out and remove local data". |
| 12.5 | Admin model | Role read from the database on every request; deny-by-default admin blueprint; `flask pdl promote-admin` is the only way to create an admin; step-up re-authentication for role changes; the last admin cannot be demoted or suspended. |
| 12.6 (revised) | Platform book storage | Private storage behind a `BookStorage` adapter. Development: server disk. Production at 10,000+ users: private S3-compatible storage with short-lived pre-signed URLs used only for the initial download (or nginx `X-Accel-Redirect` on a self-hosted server). Mandatory rights declaration; `ACCOUNT_DOWNLOAD` access level; two removal modes (withdraw / takedown); SHA-256 versioned files. |
| 12.7 | Local data model | `DocumentRecord` gains `source`, `platformBookId`, `platformVersion` (IndexedDB v3, additive). Remote annotation tables use an exactly-one-of (`document_id`, `platform_book_id`) constraint. |
| 12.8 | Sync guarantees | Coalescing outbox, enabled for reading state and sessions. New Milestone S (sync). Conflict policy P-07: last-writer-wins for progress, keep-both for notes and highlights. |
| 12.9 | Download engine | Streaming `FileStorage` write API (temp file, verify, atomic commit), resumable with Range/If-Range on OPFS, incremental SHA-256, foreground downloads only. |
| 12.10 (revised) | Dependencies | Authlib, SQLAlchemy, Alembic, psycopg 3, pypdf, Pillow, Flask-Limiter (memory in development, Redis in production), gunicorn, `@noble/hashes`. No paid service is introduced by this list. |
| 12.11 | Presence and engagement | Heartbeat + daily activity flag + platform-book events only; no tracking of personal documents; admin sees aggregates only; documented trending formula; retention: raw events 13 months, then aggregates. |

## Product answers recorded (section 14)
Web first, mobile later · PostgreSQL installed locally for development · 10,000+ users as design target · personal document files stay on the device · multiple admins possible · book limit 200 MB, cover limit 5 MB · rights workflow accepted · guest mode kept · privacy policy and terms pages (templates, to be legally reviewed).

## Still open (do not block A0)
Production hosting and domain · first admin's Google account · whether the future mobile app is native or a wrapper.

## Still requiring a separate approval later (as originally stated)
Account linking, permanent account deletion, any AI-based recommendation, any paid external service not in the list above, changes to these decisions.
