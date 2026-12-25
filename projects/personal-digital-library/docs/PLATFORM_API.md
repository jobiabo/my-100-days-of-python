# Platform API v1

All requests use same-origin session cookies. Mutations require Origin/Referer validation and X-CSRF-Token from the session endpoint. Admin requests return 404 if the caller is not an active administrator.

## Public discovery
- GET /api/v1/categories
- GET /api/v1/books?q=&category=&section=featured|trending|recent&page=1&size=20
- GET /api/v1/books/:id and GET /api/v1/books/:id/cover

Only published books are shown to guests. Draft covers can be viewed by administrators.

## Accounts
- GET /api/v1/auth/session; Google start/callback/logout are unchanged.
- POST /api/v1/presence marks the current UTC day active.
- GET /api/v1/me/library; PUT or DELETE /api/v1/me/library/:id.
- GET /api/v1/books/:id/file requires an active session and published book. PDF bytes, X-PDL-SHA256, X-PDL-Version, ETag and Range support.
- POST /api/v1/me/sync accepts {operations:[{operationId,deviceId,bookId,entityId,entityType,operation,baseVersion,payload}]}. Max 50 operations and 2 MB; the client sends at most 10. Types: reading_state, reading_session, bookmark, highlight, note; upsert or delete. Returns {acknowledged:[...]} only after committed transaction.
- GET /api/v1/me/sync?after=0 returns up to 50 committed operations with book metadata, decimal-string cursor and more. Session determines user; the browser cannot choose a different account.

## Admin
- GET /api/v1/admin/overview
- GET /api/v1/admin/users?q=&role=&status=&page=&size=
- PATCH /api/v1/admin/users/:id/status JSON {status:"ACTIVE"|"SUSPENDED"}. Restoring does not revive revoked sessions.
- GET /api/v1/admin/books?q=&status=&category=&page=&size=
- POST /api/v1/admin/books multipart fields: title, author, description, language, categoryId, pdf, cover, optional featured, rightsBasis, rightsConfirmed.
- PATCH /api/v1/admin/books/:id JSON metadata or multipart with optional replacements. New PDF increments version; new PDF, cover or rights basis forces rights review.
- POST /api/v1/admin/books/:id/status JSON {status:"DRAFT"|"PUBLISHED"|"WITHDRAWN"|"TAKEDOWN"}. Takedown terminal; retained metadata supports reading records.
- POST /api/v1/admin/categories JSON {name}; PATCH or DELETE /api/v1/admin/categories/:id.
- GET /api/v1/admin/audit?action=&page=&size=.

List envelope {items,total,page,size}. Errors {error:{code,message}}; 401 unauthenticated, 403 CSRF, 404 inaccessible, 409 invalid state, 413 too large, 429 throttled, 503 busy/unconfigured. X-Request-ID correlates logs. Role changes are server CLI only. The flask pdl rollup-activity command aggregates daily analytics older than 13 calendar months and audits the action.
