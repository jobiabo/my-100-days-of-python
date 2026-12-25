# MILESTONE: 0 (Project Foundation) + 1 (Local Application Foundation)
Status: **built — awaiting your review. Not self-approved.**

## OBJECTIVE
Runnable repo with Flask + React PWA, and a tested local data layer where document metadata can be created,
listed, edited and deleted, survives refresh, and sits behind storage adapters.

## IMPLEMENTED
- Repo hygiene (`.gitignore` blocks documents/secrets/DB files, `.env.example`, `.editorconfig`)
- Flask app factory, env config, `/api/health`, JSON errors, security headers, CORS allow-list
- PWA shell (manifest, icons, service worker, update prompt), router, three-region responsive layout
- Design tokens, glass/noise styling, 20 reusable components/states
- IndexedDB with versioned migrations; `DocumentRepository` (create/list/get/update/soft-delete, validation, version check)
- Durable sync outbox written atomically with every change
- `FileStorage` adapters: OPFS (probed) + IndexedDB fallback; Settings → storage info, persistence request, self-test
- Library UI: Home, All documents (search, filter, sort, grid/list), details panel/drawer, add/edit/delete dialogs
- Server connectivity indicator
- Clearly-labelled placeholders: History, Collections, Favourites (not built), disabled Import/Read now/Favourite/Add to collection

## FILES CREATED (important)
`backend/app/{__init__,config,http}.py`, `backend/app/api/health.py`, `backend/tests/*`, `backend/requirements*.txt`
`frontend/src/services/local-db/*`, `…/file-storage/*`, `…/api/client.ts`, `…/crypto/hash.ts`
`frontend/src/features/{library,settings,sync}/*`, `frontend/src/components/*`, `frontend/src/app/*`, `frontend/src/styles/*`
`docs/*` (7 project records + analysis), `.gitignore`, `.env.example`, `README.md`, `CHANGELOG.md`, `scripts/check.sh`

## FILES MODIFIED
None (the repo only contained your uploaded docs, copied into `docs/`).

## DEPENDENCIES ADDED
Backend: **Flask** (API); dev: **pytest**.
Frontend runtime: **react, react-dom** (UI), **react-router-dom** (routing).
Frontend dev: **vite, @vitejs/plugin-react, typescript, vite-plugin-pwa** (build + service worker), **vitest, jsdom, fake-indexeddb, @testing-library/*** (tests), **eslint, typescript-eslint, eslint-plugin-react-hooks, prettier** (standards).
No icon library, state library, CSS framework or IndexedDB wrapper was added on purpose.

## TESTS PERFORMED
Backend pytest; frontend typecheck, ESLint, Vitest (repository, atomic outbox, rollback, migrations, version conflicts, file adapters, API client, selectors, UI flows incl. simulated refresh); production build; live Flask + Vite-proxy health call; colour-contrast calculation.

## TEST RESULTS
- Passed: backend 13/13; frontend 70/70; typecheck; lint; build.
- Not yet tested: real browsers (OPFS, offline restart, installability), real devices, keyboard/screen-reader pass, performance at scale, visual match to the missing reference image.

## KNOWN ISSUES
See `docs/PROJECT_STATUS.md` (outbox growth, no tombstone purge, no CSP, http-LAN crypto limitation, nav gap).

## ARCHITECTURAL DECISIONS
D-01…D-11 in `docs/ARCHITECTURE_DECISIONS.md`. Notably: outbox `seq` ordering (a test caught timestamp ties), atomic outbox writes, deletion keeps content (recoverable).

## OWNER ACTION REQUIRED
1. Unzip over your repo, follow README setup, run both servers.
2. Verify in Chrome: Add test record → refresh → still there; edit; delete; search/filter; resize to tablet/phone widths.
3. Settings → **Run storage self-test** (should say Passed) and note which backend it reports (OPFS vs IndexedDB). Try the same in Firefox/Safari if you can.
4. Offline check: `npm run build && npm run preview`, open http://localhost:4173, load once, stop Flask and the server tab's network (DevTools → Network → Offline), reload — app and records should still load.
5. Send the **UI reference image**; review visual direction.
6. Answer the pending decisions in `docs/REQUIREMENTS_ANALYSIS.md` §5 (P-01, P-02 first — they gate Milestone 2).
7. Reply "M1 approved" or list problems.

## NEXT MILESTONE
M2 — Document import: file picker, validation (extension/MIME/signature/size), SHA-256, duplicate warning, bytes to local storage, metadata extraction, clear errors. Blocked on P-01/P-02.
