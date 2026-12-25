# MVP acceptance checklist (manual, ~20 min)

Run `cd frontend && npm install && npm run dev`. Use a real PDF, a DOCX and a TXT.

1. **Import**: Import Document → pick the 3 files. Each appears; toast says imported. Import a PDF again → duplicate prompt; Skip works.
2. **Rejects**: rename a .exe/.zip to .pdf and import → clear error, nothing added. A password PDF → clear message.
3. **Persistence**: refresh the page → library unchanged. Close/reopen the browser → still there.
4. **PDF reader**: Read now → page shows, text selectable. Arrows change page; fit width/page and zoom work; jump to a page number.
5. **Resume**: go to page 5, go back to Library, reopen → opens on page 5. Home shows it under Continue reading.
6. **Highlight**: select text → colour bar appears → click colour → highlight stays after changing page and reloading. Add a note to it in the panel.
7. **Bookmark & note**: bookmark button; panel lists it; click jumps. Add a note on a page.
8. **TXT/DOCX**: opens as text, scroll position restored, text size +/- works.
9. **Collections/Favourites**: create a collection, add a document, open it; favourite a document → appears in Favourites.
10. **Search**: type a word from inside a PDF in the top search box → "Matches inside documents" with page links.
11. **History**: after reading >5 s, History shows a session and today's minutes; change goals.
12. **Export**: Notes page → Export Markdown → file contains highlights, notes, bookmarks.
13. **Backup/Restore**: Settings → Create backup. Delete a document. Restore → it returns with file, notes, highlights.
14. **Offline**: `npm run build && npm run preview`, load once, go offline (DevTools → Network → Offline), reload, open a PDF.
15. **Delete**: delete a document → confirm → file, notes and highlights gone.
