# PDL 1.0 RC — release readiness

**25 December 2026 · Release candidate**

Built under Kryypton Technology (owner-provided operator name; registered details and support email still pending). The previous archive remains intact. No customer data, demo books, invented metrics, OAuth secrets or hosting credentials have been added.

| Requirement | Current implementation / verification | Launch gate |
|---|---|---|
| Google sign-up/sign-in/logout, suspension | Existing signed OIDC fake-provider test suite, PostgreSQL sessions, real suspension and revocation test | Real Google client test |
| Roles and first-admin command | Backend guard; server-only role CLI; last-admin protection; audit | Implemented, automated pass |
| Audit | User/book/category changes, asset versions, role changes and retention in transactions; append-only role and admin view | Implemented |
| Privacy and Terms | Detailed drafts; operator details via build inputs | BLOCKED — owner details and qualified legal review |
| Admin overview, charts and recent lists | Database queries, 5-minute sessions, UTC signup totals, published books and unique reading sessions; no invented numbers | Database verified |
| User manager | Name/email search, role/status, pagination, dates, suspend/restore | Automated pass |
| Book manager | Draft/upload, edit, PDF/cover replacement, publish/unpublish, withdraw/takedown, search, categories and featured | Automated pass |
| Rights, upload limits and storage | Rights confirmation, 200 MB PDF, 5 MB cover, signature/parse/re-encoding, private immutable objects | Staging + malware/content review |
| Discovery | Continue reading, Featured, Trending, Recently Added, Browse Categories, separate My Library and personal files | Implemented |
| Book details / save | Account-scoped saved titles, independent download state | Automated pass |
| Download | Byte progress, pause/resume with Range, cancel, OPFS staging and fallback, SHA-256, safe version replacement | Unit/service verified; physical devices pending |
| Offline reading | Original PDF.js reader, bookmarks/notes/highlights and progress; PWA precache | Full real-device offline journey pending |
| Persistence and remove | Completed copies stored per device; remove bytes without removing records | Unit/service verified |
| Update notice | File version, old copy retained until new file verifies | Automated pass |
| Sync | Atomic outbox and idempotent journal; upload and cursor pull; keep both concurrent note/highlight edits; personal records never uploaded | Automated pass; multi-device field test pending |
| Automated tests | Real PostgreSQL 16.2 + frontend tests; strict no-skip check | See evidence |
| Android / iOS | Physical-device acceptance checklist | BLOCKED |
| 10,000+ user load | 10,001 synthetic accounts, 20,002 handler requests, 8 workers, 0 failed journeys; 32-worker trial saturated pool and stopped | BLOCKED — actual concurrent production-equivalent load |
| Security | Engineering source review, negative tests and dependency scans; one upstream Pillow advisory remains with scoped mitigation | Independent security review required |
| Real hosting, HTTPS, Google production | Deploy configuration and runbook | BLOCKED — hosting/domain/Google access |
| Backup/recovery | Scheduled backup template, local synthetic restore rehearsal | Real-host offsite backup and restore test |
| Monitoring | Readiness probe, correlation IDs, timer examples | Actual on-call alerting and delivery |

## Decisions and limitations

- Admin dates and signup periods are UTC. Trending counts distinct authenticated readers of each published book in the latest 30-day window (date of opening). One account counts once per book; no trending entries when no reading exists.
- Save is account-based; download is device-based. Personal imports remain on the device. Offline access previously granted cannot be remotely erased; withdrawal and takedown deny subsequent server access.
- Replacing PDF or cover requires fresh rights confirmation and publication. Old objects remain private for backup/rollback; arrange reviewed cleanup over time.
- Progress/session changes are coalesced in the queue; note/highlight changes are distinct. Server receipts are idempotent. Concurrent notes/highlights are retained as separate copies; progress uses the latest client timestamp. Daily analytics are rollable after 13 months; private reading records remain for sync and need a reviewed retention policy.
- A partial download can pause/resume while the app remains open; completed copies persist after closing. Browser quota and eviction still apply. IDB fallback buffers a complete file; test large files on mobile.
- v2 features remain deliberately out of scope: announcements, feedback, curated collections, deep analytics, notifications, reviews, recommendations, native app, account linking/deletion, and personal file cloud sync.
- Local backups retain personal files and reading records, but do not export potentially license-restricted catalogue PDFs.

## Evidence
See docs/evidence/. The database suite ran using PostgreSQL 16.2 UTF-8 and an application role with restricted permissions, with zero skipped tests. Browser automation could not start the installed Chromium wrapper because its executable was absent; component/unit tests and the production PWA build are not a substitute for real-device testing.

Do not mark PDL publicly launched until all remaining gates have a recorded pass and owner sign-off.
