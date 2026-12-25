# Implementation roadmap

Source: master prompt §7 and Blueprint §14. Status: ✅ built, awaiting owner approval · ⏳ next · ☐ not started.

| M | Name | Status | Exit criterion |
|---|---|---|---|
| 0 | Project foundation | ✅ | App runs locally; setup documented |
| 1 | Local application foundation | ✅ | Create/list/update local metadata; survives refresh |
| 2 | Document import pipeline | ⏸ approved direction (P-01, P-02); **on hold until M1 approved** | Imported documents persist; duplicates detected |
| 3 | Library management | ☐ | Browse and organise (collections, favourites, recents) |
| 4 | Document reader (PDF.js; DOCX/TXT) | ☐ (needs P-03) | PDF opens offline and resumes |
| 5 | Reading management | ☐ | Sessions, bookmarks, progress persist |
| 6 | Notes, highlights, search | ☐ | Annotations reopen at the right place |
| 7 | Statistics and backup | ☐ | Backup restores a usable library |
| 8 | Remote backend | ☐ (needs P-04–P-07) | Account data securely available remotely |
| 9 | Synchronisation | ☐ | Offline edits sync without duplication or loss |
| 10 | Hardening and finalisation | ☐ | Release candidate passes acceptance suite |

Dependencies to respect: *Recently Opened / Continue Reading* (M3 UI) need reader and progress data from M4–M5 —
M3 builds the UI with honest empty states. *Search of extracted text* (M6) needs text extraction from M2/M4.
