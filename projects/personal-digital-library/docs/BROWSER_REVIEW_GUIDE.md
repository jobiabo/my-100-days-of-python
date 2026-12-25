# Browser review guide — Milestone 1

Use **Chrome or Edge** first (best OPFS support), then repeat key checks in Firefox/Safari if available.
Always use the hostname **`localhost`** (not `127.0.0.1`): browsers treat them as different sites with separate storage.

## 1. Run it locally

Prerequisites: Node 22+, Python 3.12+. From the repo root:

```bash
cp .env.example .env                  # PowerShell: Copy-Item .env.example .env
```
**Terminal 1 — backend**
```bash
cd backend
python -m venv .venv
source .venv/bin/activate             # PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
flask --app wsgi run                  # → http://127.0.0.1:5000/api/health
```
**Terminal 2 — frontend (development)**
```bash
cd frontend
npm install
npm run dev
```
**Open: http://localhost:5173**
Quick backend check: open http://localhost:5000/api/health — you should see `{"service":"pdl-api","status":"ok",...}`.
In the app's top bar the status chip should read **Online** (it says "Server unreachable" if Flask is stopped — expected, the app still works).

> Development mode does **not** run the service worker. Offline tests (section 6) use the production build on **http://localhost:4173**.

## 2. Run the storage self-test
1. Open **Settings** (sidebar) → card **Storage on this device**.
2. Note *Document file storage*: either **Origin Private File System (OPFS)** or **IndexedDB fallback** (with the reason).
3. Click **Run storage self-test**. Expected: green text "**Passed**: Wrote, read back and verified the SHA-256 of the bytes."
   It writes 64 KB of random data, reads it back, compares SHA-256, then deletes it.

## 3. Verify IndexedDB persistence
1. Home → **Add test record** → type a title (e.g. "Persistence test"), Add. It appears under *Recently added*.
2. Open DevTools (F12) → **Application** → **IndexedDB** → **pdl** (Firefox: *Storage* tab; Safari: *Storage* tab).
   - `documents`: your record (fields: id, title, version 1, deletedAt null …).
   - `sync_outbox`: one row `operation: upsert`, `status: pending`, `seq: 1`.
   - `file_blobs`, `meta`: empty in M1.
3. Edit the record (select card → **Edit details**) → `documents.version` becomes 2 and a second outbox row appears.
4. Delete it → record disappears from the UI but stays in `documents` as a tombstone (`deletedAt` set, version 3) and a `delete` row is queued.
5. Press **F5** (refresh): non-deleted records are still listed.

## 4. Verify OPFS or its fallback
- **Which is active:** Settings shows it, with a reason if OPFS isn't used. Chrome/Edge should show OPFS.
- **OPFS evidence:** DevTools → Application → Storage → *Origin private file system* (Chrome ≥ ~110 shows it in the tree; folder `pdl-files` exists but is empty because the self-test deletes its file).
- **Force the fallback** to test that path: open **http://localhost:5173/settings?pdl-storage=indexeddb** (production: `:4173`), then run the self-test. Expect backend "IndexedDB fallback", reason "Forced by the …diagnostic parameter", and Passed. Remove the parameter to return to normal.
  (Diagnostic only: in later milestones, files stored by one backend won't be visible to the other, so don't switch back and forth once real documents exist.)
- **Storage numbers:** the card shows used/quota and whether storage is *protected from eviction*. If "No", click **Request persistent storage** (Chrome decides automatically; Firefox asks you).

## 5. After restarting the browser
1. Add 2 records. Note their titles.
2. **Quit the browser completely** (all windows), start it again, open http://localhost:5173 (servers can be running or not).
3. Expected: both records still listed; Settings self-test still passes.
4. Also try: close just the tab and reopen; open the app in two tabs, add a record in tab A → it appears in tab B within a moment.
Not expected to persist: **Private/Incognito windows** (cleared on close), or after "Clear site data"/"Clear cookies and site data when you close the browser" settings.

## 6. Test offline availability (production build)
```bash
cd frontend
npm run build
npm run preview                       # → http://localhost:4173  (keep Flask running for step 1)
```
1. Open **http://localhost:4173** once while online. Within a few seconds a banner says "**PDL is ready to work offline**" (click OK).
   Confirm: DevTools → Application → **Service Workers** → status *activated and running*; Cache Storage has a `workbox-precache…` entry.
2. Add a record.
3. **Simulate offline:** DevTools → Network → tick **Offline**, then reload. App loads; record present; status chip shows **Offline**.
4. **Stronger test:** untick Offline, then **stop both servers (Ctrl+C in both terminals)**, then **quit and restart the browser** and open http://localhost:4173 again.
   Expected: the app still loads from the service-worker cache, with your records, and the chip says *Server unreachable* or *Offline*.
5. Installability (Chrome/Edge): an install icon appears in the address bar at http://localhost:4173 → Install → opens as a standalone "PDL" window.
Note: `localhost:5173` (dev) and `localhost:4173` (preview) are different origins, so each has its own separate library.

## 7. Responsive check
DevTools → Toggle device toolbar (Ctrl+Shift+M). ≥1200px: sidebar | library | details. 768–1199px: icon rail, details open as a side drawer on selecting a card. <768px: bottom navigation, details as a bottom sheet.

## 8. Compatibility limitations (please report what you observe)
- **Secure context required** for service worker, OPFS and SHA-256: only `https://` or `localhost`. Opening via a LAN IP over plain `http://` (e.g. testing on a phone) disables the offline shell and hashing. Use HTTPS or a tunnel for phone tests.
- **OPFS support differs by browser.** The app doesn't trust feature detection; it does a write/read/delete probe at start-up and falls back to IndexedDB if that fails. Expect Chromium → OPFS; Firefox/Safari may use the fallback depending on version. The self-test reports what actually happened — please send me what you see per browser.
- **Private/Incognito:** data is discarded when the window closes; some browsers restrict storage entirely (the app shows an error screen instead of a blank page).
- **Eviction:** browsers may clear data under storage pressure unless persistence is granted. Safari on iOS can also expire site data after a period of non-use for sites not installed to the home screen. Backup/restore (M7) is the safety net.
- **Multiple tabs:** edits are version-checked; a stale tab gets a "changed in another tab" message instead of overwriting. A database upgrade can be blocked by an old open tab (close other PDL tabs).
- **Not yet verified by me:** all of the above in real browsers. Automated tests use simulated IndexedDB/OPFS.
