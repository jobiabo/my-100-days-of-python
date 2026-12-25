# Requirements analysis (discovery phase)

Documents reviewed in full: Master Commencement Prompt, Requirements & Engineering Blueprint (docx),
UI Requirements Specification, ADR-001, draft remote PostgreSQL schema, README, Commencement Checklist.

## 1. Understanding in brief
**Product:** a private, offline-first library for PDF/DOCX/TXT: import via file picker, organise (collections,
favourites), read, track progress/sessions, bookmark, highlight, note, search, statistics/goals, backup/restore,
then two-way incremental sync with an account.
**Architecture (ADR-001):** React/TS PWA; IndexedDB (records + durable outbox); OPFS (bytes, tested fallback);
Flask + PostgreSQL + private blob storage; PDF.js; client UUIDs; `version/updated_at/deleted_at` on mutable entities;
idempotent operation IDs; cursor change feed; SHA-256 blob sync; conflicts preserved; tombstones.
**UI:** lavender/violet/blue glassmorphism + noise; sidebar | library | details; responsive; accessible; tokens.
**Roadmap:** M0–M10 as in `IMPLEMENTATION_ROADMAP.md`. Principle: prove local persistence before any sync.

## 2. Contradictions and gaps between documents
| # | Finding | Consequence / how handled |
|---|---|---|
| A-01 | The UI spec and master prompt cite a "supplied reference image"; **no image was uploaded**. | Layout built from the written spec only. Please send the image so I can compare. |
| A-02 | PyMuPDF/python-docx are Python (server) tools, but **import must work offline** (FR-01/02/13/18). Metadata/text extraction at import therefore has to run in the browser. | Needs client-side extraction libraries (PDF.js already planned; a DOCX reader is new). See P-01. |
| A-03 | Favourites sit in M3 (master) but M5 (Blueprint); "Recently Opened/Continue Reading" are M3 deliverables but depend on reader/progress data from M4–M5. | Follow master order; M3 builds those UIs with honest empty states until data exists. |
| A-04 | UI spec sidebar lists 5 destinations (Home, History, Collections, Favourites, Settings) but Blueprint IA also has My Library, Notes, Highlights, Statistics. | M1 reaches "All documents" from Home ("View all"/search). Need your decision on final nav (P-10). |
| A-05 | UI wants sort by "Last Opened"; no such field exists in the data model. | Derive from reading progress/sessions in M4–M5; not offered yet. |
| A-06 | ADR status reads "Proposed baseline approved". | Treated as approved baseline. Please confirm. |
| A-07 | FR-19 syncs "selected cloud-backed documents" while Blueprint §17 leaves open whether all docs are cloud-backed. | Must be decided before M8/M9 (P-05). |
| A-08 | FR-17 backup format, and ratings feature, unspecified. | Decide in M7; ratings excluded per UI spec. |
| A-09 | Master prompt: Python/PostgreSQL stack "do not change"; schema draft says "apply only after review". | Schema reviewed below; not applied. |

## 3. Issues found in `draft_remote_schema.sql`
1. **Primary keys on client-generated UUIDs alone.** A user could submit another user's UUID (collision, probing, denial of service). Use `PRIMARY KEY (owner_id, id)`.
2. **Foreign keys reference only `id`**, so a row can point at *another user's* document. The `UNIQUE(owner_id,id)` constraints exist but aren't used; make child FKs composite `(owner_id, document_id)`.
3. **`ON DELETE CASCADE` fights tombstones (FR-24).** Hard cascades erase history sync still needs; `notes … SET NULL` silently detaches notes.
4. **No `version/updated_at/deleted_at` on `favorites`, `collection_documents`, `reading_sessions`.** Un-favouriting or removing from a collection cannot be synchronised.
5. Missing vs Blueprint: `notes.highlight_id`, `documents.description`, `document_blobs`, `reading_goals`, change-log/cursor, operation receipts, conflicts, device id (the file acknowledges several).
6. Naming drift: `position_data` vs Blueprint `last_position`.
7. `updated_at`/`version` must be **server-controlled**; client clocks cannot order changes — use a server change sequence for the cursor.
Not applied; resolve through P-06 before M8.

## 4. Technical and security risks
| Risk | Mitigation / when |
|---|---|
| Browser storage eviction & quotas | Persistent-storage request + usage display built (M1); backup in M7 |
| OPFS gaps (e.g. no `createWritable` on some Safari) | Probe + IndexedDB fallback built (M1) |
| `crypto.subtle` needs HTTPS/localhost | Documented; affects LAN phone tests |
| PDF highlight drift | Store page coords + text quote anchors (M6) |
| Scanned PDFs without text | Detect and label (M2/M6); OCR out of scope |
| Large uploads | Chunked, resumable, hash-verified (M9) |
| Extracted text/filenames are untrusted | Escape on render; React escapes by default; never `dangerouslySetInnerHTML` |
| Auth token storage / CSRF | Decide in P-04 |
| No CSP yet | Add in M10 once origins are final |
| Licence: **PyMuPDF is AGPL-3.0** | Needs your call (P-08) |

## 5. Decisions needed from you (nothing here has been implemented)
| ID | Needed before | Question (recommendation) |
|---|---|---|
| P-01 ✅ **APPROVED 2026-11-17** | M2 | Approve client-side extraction libraries: PDF.js (planned) for PDF metadata/text; a small DOCX reader (e.g. mammoth) for DOCX; TXT needs none. *Recommend yes.* |
| P-02 ✅ **APPROVED 2026-11-17** | M2 | Max file size (rec. 100 MB default, configurable) and duplicate behaviour (rec.: warn, let user import anyway). |
| P-03 | M4 | DOCX reading: render extracted HTML (offline, simple, loses pagination) vs convert to PDF server-side (fidelity, needs server). *Recommend HTML first.* |
| P-04 | M8 | Auth transport: HttpOnly cookie session + CSRF vs bearer tokens; Argon2id hashing. *Recommend HttpOnly cookies, Argon2id.* |
| P-05 | M8 | Remote blob storage (S3-compatible private bucket vs private server disk), hosting, and whether all documents or only selected ones are cloud-backed. |
| P-06 | M8 | Approve the schema corrections in §3 before any migration is written. |
| P-07 | M9 | Conflict policy per entity: last-writer-wins for progress; keep-both conflict records for notes/highlights. *Recommend.* |
| P-08 | M2/M8 | PyMuPDF AGPL: acceptable for a private/self-hosted app? Alternatives: commercial licence, or pypdf/pdfminer-based extraction. |
| P-09 | M3 | Deletion semantics: add a recycle bin? When are tombstones' personal fields purged? One local profile per device, or several? |
| P-10 | M3 | Final sidebar (add Library/Notes/Highlights?), mobile nav (bottom bar built provisionally), typeface, icon set, brand hex values. |

## 6. Owner decisions recorded
**P-01 (approved):** client-side extraction — PDF: PDF.js; DOCX: Mammoth.js; TXT: File API + TextDecoder. Extraction layer must be modular
(one processor per format behind a common interface, replaceable/extendable). Import and basic text extraction must not require a network;
backend processing is optional when online. Scanned-PDF OCR deferred.
**P-02 (approved):** max file size 100 MB, configurable; SHA-256 duplicate detection (never filename alone); warn on duplicates, allow
intentional import, offer "open existing"; check available storage before committing large imports; interrupted/failed imports must not
corrupt existing library data (stage the file, commit record + bytes only when complete, clean up partials).
**Status:** recorded only. Implementation of M2 has NOT started and will not until M1 is approved.
