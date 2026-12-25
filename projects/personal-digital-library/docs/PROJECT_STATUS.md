# Current status — v1.0 release candidate

See [RELEASE_READINESS.md](RELEASE_READINESS.md) for the authoritative current checklist, evidence and remaining launch gates. The following historical record is retained for traceability.

---

# Project status — 2026-12-22

## Platform expansion
- Approved: all 11 decisions in `docs/ADR-002-platform-expansion-decisions.md`.
- **Milestone A0 (backend foundation): built, awaiting your review.** Report: `docs/MILESTONE_REPORT_A0.md`
  (read the "could NOT run" section first).
- **Milestone A (authentication): built, awaiting your review.** Report: `docs/MILESTONE_REPORT_A.md`.
- Next: Milestone B (administration foundation).

---
# Project status — 2026-11-24 (MVP 0.2.0)

## MVP delivered
Import, reader, bookmarks/highlights/notes, collections, favourites, offline search, statistics, export, backup/restore.
See `CHANGELOG.md` and `docs/KNOWN_LIMITATIONS.md`.

## Verification of this MVP build — READ THIS
The MVP was written in an environment with **no network**, so `npm install`, `npm run build`, `npm test`,
`npm run lint` and a real browser could **not** be run. What *was* verified there:
- Pure logic executed under Node against real files: ZIP read/write (cross-checked with `unzip`), DOCX extraction
  (python-docx file), PDF text extraction via PDF.js (reportlab file), search, statistics, notes export, signature checks.
- TypeScript strict type-check of all non-React modules.
**Not yet verified (you must run):** `scripts/check.sh`, the new vitest suites (IndexedDB, backup round-trip, importer,
App UI), the PDF.js canvas/text-layer/highlight rendering in a real browser, offline PWA behaviour of PDFs.
Follow `docs/BROWSER_REVIEW_GUIDE.md` plus the MVP checklist in `docs/MVP_ACCEPTANCE_CHECKLIST.md`. Expect to fix small
typing/lint/test issues on the first run.

---
# (Earlier status, 2026-11-17)
# Project status — 2026-11-17 (updated)

**Current milestone:** M0 + M1 built; **owner browser review in progress — M1 NOT approved.** M2 is on hold.
**Decisions received:** P-01, P-02 approved (see `REQUIREMENTS_ANALYSIS.md` §6). Remaining P-03…P-10 still open.
**Review instructions:** `docs/BROWSER_REVIEW_GUIDE.md`.

## Done (verified by automated tests unless noted)
- Backend skeleton + `/api/health` — 13 tests.
- Local data layer (migrations, repository, outbox, file storage) — 50 tests.
- UI shell, design system, library screens with create/edit/delete — 20 tests.
- Typecheck, lint and production build pass. Frontend now 71 tests (added forced-fallback test).

## Not verified yet
- Behaviour in real browsers (real OPFS, real service-worker offline restart, Safari/Firefox). Owner checklist in `docs/MILESTONE_REPORT_M0-M1.md`.
- The UI reference image has **still not been received** (re-upload did not arrive); layout follows the written spec only. No visual changes will be made until it is seen.

## Known issues
1. Outbox grows without bound until sync (M9) exists.
2. Tombstones are never purged yet (needs sync acknowledgement).
3. Server status only shows reachability; real sync states arrive in M9.
4. No CSP yet (planned M10; needs final API origin).
5. `crypto.subtle` (SHA-256) is unavailable on plain-http LAN origins — affects phone testing without HTTPS.
6. Sidebar has no direct "Library"/"Notes"/"Highlights" entry (spec lists five destinations) — see analysis A-05.

## Pending approvals
P-01 … P-09 in `docs/REQUIREMENTS_ANALYSIS.md` §5.
