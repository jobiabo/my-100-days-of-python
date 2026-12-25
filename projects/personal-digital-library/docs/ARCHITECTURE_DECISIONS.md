# Architecture decisions

## Approved
| ID | Decision | Source |
|---|---|---|
| ADR-001 | Local-first PWA; IndexedDB + OPFS; Flask + PostgreSQL; PDF.js; incremental sync with outbox, tombstones, SHA-256 blob sync | `docs/ADR-001-local-first-architecture.md` (approved baseline) |

## Owner-approved decisions (2026-11-17)
| ID | Decision |
|---|---|
| AD-02 (P-01) | Client-side extraction: PDF.js (PDF), Mammoth.js (DOCX), File API + TextDecoder (TXT); modular processor interface; offline-capable; OCR deferred |
| AD-03 (P-02) | Import policy: 100 MB configurable limit; SHA-256 duplicates warn / allow / open-existing; storage check before large imports; failed or interrupted imports must not corrupt the library |

## Implementation decisions made in M0–M1 (within ADR-001; please review)
| ID | Decision | Why |
|---|---|---|
| D-01 | Outbox store uses an auto-increment `seq` key with a unique `operationId` index | Millisecond timestamps can tie; `seq` guarantees replay order. Found by a failing test. |
| D-02 | Every local mutation appends an outbox row in the **same** IndexedDB transaction | ADR-001 rules 3–4; avoids "saved but never queued". Payload shape is provisional until M9. |
| D-03 | Deletion = tombstone (`deletedAt`, version bump); content fields are **kept** | FR-24; keeps recovery possible. Privacy purge policy is an open question (below). |
| D-04 | Local records carry no `owner_id` | One local library per browser profile until accounts exist (open decision in Blueprint §17). |
| D-05 | Fallback blobs stored as ArrayBuffer, not Blob | Avoids historic browser bugs with Blobs in IndexedDB. |
| D-06 | OPFS chosen only after a real write/read/delete probe | Some browsers expose OPFS without `createWritable()`. |
| D-07 | Additive, versioned IndexedDB migrations; later milestones add their own stores | Avoids designing every store up front; no destructive migrations without approval. |
| D-08 | PWA update mode `prompt` | An update must never reload the page mid-reading. |
| D-09 | Service worker caches the app shell only; never `/api` | API data may be private. |
| D-10 | Plain CSS + design tokens, in-house SVG icons, system font | No new dependency; fonts/icon library are deferred decisions; works offline. |
| D-12 | `?pdl-storage=indexeddb` diagnostic parameter forces the IndexedDB file-storage fallback | Lets the fallback path be verified in a real browser; Settings states when it is forced |
| D-11 | `react-router-dom` for navigation; React context for state | Ordinary tooling; no state library needed yet. |

## Pending approval requests (nothing below has been implemented)
See `docs/REQUIREMENTS_ANALYSIS.md` §5 — P-01 … P-09.
