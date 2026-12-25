# Engineering security review — release candidate

Scope: supplied and new Flask/React/PWA code, schema, deployment examples and automated negative tests. This is not an independent penetration-test report or security certification.

## Controls checked
- Per-request server session and role authorization. OAuth PKCE/state/nonce, signed ID token verification, replay/CSRF/expiry tests. Admin role CLI-only; last admin/self suspension prevented; sessions revoked on suspension.
- Same-origin CSRF headers and secure cookies on HTTPS. Account-specific rate limits for authenticated platform requests, guest/IP limits, Redis required in production. Nginx example avoids logging OAuth query strings.
- Upload request limit, PDF structure/signature and encryption validation, cover type/dimension limit and re-encode, generated storage keys, failed-transaction cleanup and SHA-256. File access requires active session and published book. Existing offline copies cannot be remotely erased.
- Audit and actions share transaction, audit metadata allowlist, restricted app role cannot alter audit or reading journal. Migrations separate role.
- Account-scoped sync, UUID and payload validation, exact operation acknowledgments and atomically applied pull cursor. Personal imports/records excluded; synced notes are server-held and not end-to-end encrypted.
- Service worker precaches app shell/PDF.js, not private APIs. SQLAlchemy hides bound parameters. Errors have correlation IDs and generic response messages.
- npm production advisory scan reported zero known vulnerabilities in returned results. Python development and production advisory scans are preserved in docs/evidence. The initial scan identified an old pytest advisory; pytest was upgraded to 9.2.0 and the advisory no longer appears. The final scans report one unresolved advisory, CVE-2026-137940 in Pillow 13.0.0, with no fixed version listed. The affected ImageMath operation is not used in PDL; cover decoding is explicitly restricted to JPEG, PNG and WebP. This is a scoped mitigation rather than a patch; require review and upgrade when a fix is available. Re-run advisory scans before launch.

## Findings and launch blockers
| Priority | Follow-up |
|---|---|
| Blocker | Validate real HTTPS, Google callback/consent screen and production status. |
| Blocker | Independent security review, malicious-file and cross-account tests on staging, legal approval. |
| Blocker | Production-equivalent concurrent load. Local 32-worker run hit default 15-connection pool timeouts; 8-worker run completed 10,001 account journeys. Pool settings now configurable; tune to actual DB budget. |
| High | Unpatched upstream Pillow CVE-2026-137940: affected ImageMath is not invoked; decoder allowlist added. Review mitigation and watch for fixed release. |
| High | Controlled upload pipeline or isolated malware scanner; format validation is not malware scanning. Limit admin accounts and protect Google admin accounts. |
| High | Private directory, read-only Nginx group if using offload, no public direct file path; encrypted restricted offsite backups and verified restore. |
| High | Confirm retention/deletion policy for private reading records/accounts/audit/backups, schedule analytics retention, monitor failures, activate on-call alerts. |
| Medium | Test prolonged concurrent offline notes/highlights and clock differences; keep-both copies are recoverable but can require manual reconciliation. |
| Medium | Browser quota/eviction, tab close, iOS fallback memory and service worker installation require device checks. |
| Medium | Rights takedown/licence workflow, retention of withdrawn assets and notice process require operator review. |

No live DNS/certificate, Google account, external monitoring account, production backups or physical devices were modified.
