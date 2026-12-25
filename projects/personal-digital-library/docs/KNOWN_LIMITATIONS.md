# MVP 0.2.0 — scope and known limitations

## What the MVP is
A fully offline, single-device personal library. Everything works with the backend stopped and with no network.

## Not included (deliberately)
| Item | Why | Next step |
|---|---|---|
| Accounts, PostgreSQL, cloud sync | Project rule: prove local persistence first. The sync outbox already records document, collection, note, bookmark and highlight changes. | Milestone 9 — design sync protocol, then Flask endpoints. |
| Reading position / sessions in the outbox | High-frequency writes; would bloat the outbox. | Sync will scan these stores. |
| OCR for scanned PDFs | Out of scope for v1 (Blueprint). Scanned PDFs can be read but not searched/highlighted; the user is told on import. | Optional later. |
| Highlights in DOCX/TXT | Highlights use the PDF text layer. Notes and bookmarks work for all formats. | Text-range anchoring. |
| DOCX layout fidelity | DOCX is shown as clean text (headings/images/tables not rendered). | Server-side conversion or richer renderer. |
| Continuous-scroll PDF / thumbnails | One page at a time keeps memory low on phones. | Virtualised page list. |
| Backups > 4 GB | ZIP64 not implemented. | Streamed ZIP64. |
| Encrypted/password PDFs | Rejected with a clear message. | Password prompt. |

## Behaviour worth knowing
- Duplicate detection is by exact file content (SHA-256), not by title.
- Deleting a document removes its file, notes, highlights, bookmarks, history and collection links (confirmed first).
- Restore is a merge: existing records are never overwritten; locally deleted ones are revived.
- Browsers can evict site storage under pressure. Settings shows storage status; make backups regularly.
- Maximum import size is 200 MB per file (constant `MAX_IMPORT_BYTES`).

## Verification status
See `docs/PROJECT_STATUS.md` ("Verified" / "Not verified yet").
