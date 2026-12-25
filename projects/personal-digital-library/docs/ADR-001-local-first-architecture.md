# Architecture Decision Record (ADR-001)
## Local-first PWA with incremental cloud synchronization

- **Status:** Proposed baseline approved for project commencement
- **Date:** 2026-11-16

### Context
The application must remain useful offline, retain imported documents and annotations locally, and synchronize with a remote account when connectivity returns.

### Decision
Start with:
- React + TypeScript as an installable PWA.
- IndexedDB for structured local records and a durable sync outbox.
- OPFS or a tested browser file-storage fallback for local document bytes.
- Flask REST API for remote authentication, metadata synchronization, and document transfer.
- PostgreSQL for remote account data.
- Private object storage for remote document blobs.
- PDF.js for PDF display; PyMuPDF and python-docx for extraction/processing.

### Why IndexedDB rather than SQLite initially?
A browser PWA has native access to IndexedDB, not a portable SQLite database with unrestricted filesystem access. IndexedDB is suitable for offline structured data. Storage APIs will be isolated behind adapters so a future Tauri desktop build can use SQLite if justified.

### Synchronization rules
1. Client-generated UUIDs allow offline creation.
2. Every mutable entity has `updated_at`, `version`, and optional `deleted_at`.
3. Every local mutation is committed locally before it is queued for sync.
4. Outbox operations have unique operation IDs and are idempotent on the server.
5. Server changes are downloaded using a cursor/change feed.
6. Document blobs are synchronized separately using SHA-256 hashes.
7. Conflicts must be detected and preserved, not silently overwritten.
8. Deletions use tombstones until acknowledged.

### Consequences
- The first release can work offline in supported browsers.
- Browser storage quotas and eviction must be handled explicitly.
- A native desktop package may later improve filesystem integration and storage control.
- Sync is more complex than simple upload/download and must be implemented after local data persistence is tested.
