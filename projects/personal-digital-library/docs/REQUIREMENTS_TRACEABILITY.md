# Requirements traceability

Status key: ✅ implemented **and** tested · 🟡 partial · ☐ not started. "Tested" = automated tests; real-browser checks are listed in the milestone report.

## Functional requirements (Blueprint §5)
| ID | Requirement | Status | Evidence / notes |
|---|---|---|---|
| FR-01 | Import PDF/DOCX/TXT | ☐ | M2 (UI button present but disabled, labelled) |
| FR-02 | Metadata (title, author, format, size, date, hash, availability) | 🟡 | Data model, validation, persistence tested; extraction in M2 |
| FR-03 | SHA-256 duplicate detection | 🟡 | `sha256Hex` + `findByContentHash` tested; import flow M2 |
| FR-04 | Library views | 🟡 | All documents + Recently added; others M3–M5 |
| FR-05 | PDF reader | ☐ | M4 |
| FR-06 | Progress | ☐ | M4–M5 |
| FR-07 | Reading sessions | ☐ | M5 |
| FR-08 | Favourites | ☐ | M3 |
| FR-09 | Collections | ☐ | M3 |
| FR-10 | Bookmarks | ☐ | M5 |
| FR-11 | Highlights | ☐ | M6 |
| FR-12 | Notes | ☐ | M6 |
| FR-13 | Search | 🟡 | Title/author/file name/type filter tested; extracted text M6 |
| FR-14 | Statistics | ☐ | M7 |
| FR-15 | Goals | ☐ | M7 |
| FR-16 | Export notes | ☐ | M6 |
| FR-17 | Backup/restore | ☐ | M7 |
| FR-18 | Offline | 🟡 | Local data works with no server (tested); PWA shell built; real offline restart **not yet verified in a browser** |
| FR-19–22 | Sync | ☐ | M9 (outbox foundation only) |
| FR-23 | Account | ☐ | M8 |
| FR-24 | Tombstones | 🟡 | Local tombstones + outbox delete tested; ack/purge M9 |

## Non-functional (Blueprint §6)
| Requirement | Status | Notes |
|---|---|---|
| Durability (persist before "saved") | ✅ | UI awaits transaction commit |
| Data integrity / transactions | ✅ | Atomic record+outbox; rollback tested |
| Portability (storage behind adapters) | ✅ | `FileStorage`, `DocumentRepository` interfaces |
| Security headers / CORS allow-list | ✅ | Backend tests |
| Accessibility | 🟡 | Semantic HTML, labels, focus rings, contrast computed, reduced motion; no screen-reader audit yet |
| Performance with thousands of records | ☐ | Not measured |
| Observability (no content in logs) | 🟡 | Errors logged without document content |
| HTTPS/auth/rate limiting/privacy of remote | ☐ | M8+ |

## UI acceptance criteria (UI spec §13)
| # | Criterion | Status |
|---|---|---|
| 1 | Three-region desktop layout | 🟡 built; visual check vs reference image pending (image not supplied) |
| 2 | PDL monogram | ✅ |
| 3–4 | Glass gradient direction; subtle noise | 🟡 built; needs owner visual approval |
| 5 | Sidebar destinations | ✅ (see A-04) |
| 6 | Centre prioritises search, Continue Reading, library | 🟡 Continue Reading is an empty state until M4–5 |
| 7 | Details panel | ✅ |
| 8 | Missing metadata graceful | ✅ tested |
| 9 | PDF/DOCX/TXT represented | ✅ placeholders with text labels |
| 10 | Responsive | 🟡 CSS + drawer tested in jsdom; not checked on real devices |
| 11 | Focus/state feedback | 🟡 implemented; manual keyboard pass pending |
| 12 | Loading/empty/error states | ✅ |
| 13 | Central tokens | ✅ |
| 14 | Performance of effects | 🟡 blur limited to 3 surfaces + fallbacks; not profiled |
| 15 | Accessible/comfortable | 🟡 see 10–11 |
