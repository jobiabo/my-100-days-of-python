# Production launch runbook

Release candidate only. Stop at unresolved gates; keep credentials in a private vault or environment file, not the archive, repository or chat.

## 1. Legal and owner approval
Kryypton Technology is the owner-provided operator name; confirm its formal registered name and postal address. Supply the support/privacy email, hosting and backup processors, jurisdiction and effective date. Qualified counsel reviews licensing, terms, privacy, lawful basis, user requests, retention, cookie use, transfers and takedown. Finalise actual policy text, fill public VITE_PDL_* build settings and set VITE_PDL_LEGAL_REVIEWED=true only after actual review. The delivered pages are drafts.

## 2. Staging and server
- Owned domain and staging subdomain, DNS, real managed TLS certificate and HTTP-to-HTTPS redirection. Same origin for frontend/API.
- Linux, PostgreSQL 16+, Redis, Python/Gunicorn and Nginx. Configure DB roles with scripts/db/setup.sql. Restricted pdl_app for runtime, pdl_owner for migrations. PDL_ENV=production, HTTPS PDL_PUBLIC_BASE_URL, secret, Google credentials, Redis URI and trusted proxy count. Size DB pools against real capacity across all workers.
- Separate /opt/pdl, /var/www/pdl/dist and /var/lib/pdl/books. Private file storage outside web root. For X-Accel offload, set PDL_X_ACCEL_BOOKS=1, configure internal Nginx location and read-only Nginx storage group (setgid directory mode 2750); otherwise leave off.
- Match Flask and Nginx request limit (210 MB). PDF cap 200 MB and cover cap 5 MB. Validate file access, Range and hash on staging.

## 3. Deploy and configure OAuth
1. Backup existing data and files; apply alembic upgrade head as migration owner. Verify 0003. Never downgrade live without tested restore.
2. Build frontend using npm ci && npm run build and legally approved public policy settings. Deploy dist atomically; no frontend secret. Configure SPA fallback and SW.
3. Install backend/requirements-production.lock.txt for pinned Gunicorn/Redis/runtime dependencies. Use a restricted process account, supervisor, rotate logs, test nginx config and measure pool sizing.
4. Configure exact Google callback https://YOUR_DOMAIN/api/v1/auth/google/callback, approved privacy/terms, published production consent status and required verification. Test with actual Google test accounts. See SETUP_GOOGLE_SIGNIN.md.
5. Sign in with first admin and run server CLI. Verify /admin for admin, ordinary account and guest. Check server suspension/logout and revoked sessions.
6. Add only licensed books. Create categories, metadata/PDF/cover, rights basis and confirm rights. Publish, choose featured books. No examples seeded.

## 4. Hard gates
- Run scripts/check.sh with an isolated real PDL_TEST_DATABASE_URL ending _test; zero skips.
- Complete MOBILE_ACCEPTANCE.md on physical Android/iOS including offline reopen, annotations, reconnect, version and large-file quota.
- Independent security review and remediation, fresh Python/npm advisory scans.
- Run actual concurrent production-equivalent staging test, review thresholds/CPU/disk/DB/Redis/network/5xx/upload and file delivery.

## 5. Backups, maintenance and monitoring
- Configure scripts/db/backup.sh with example systemd timer, approved encrypted restricted destination and offsite replication. Record restore duration, row counts, migration, file hashes, health and download in staging. Retain secrets separately.
- Schedule pdl-analytics-retention.timer to aggregate identifiable daily analytics after 13 months; review private reading journal and backup retention separately.
- Configure on-call monitoring of HTTPS health/readiness, 5xx, latency, DB saturation, disk, backup failure and certificate expiry. Example probe/timer supplied. Test notification delivery and incident owner.

## 10,000+ users test
Local harness: fresh database ending _loadtest. Migrate it, set PDL_LOAD_DATABASE_URL and run python scripts/load/local_api_load.py --users 10001 --workers 8 using the backend venv. Delivered result: 10,001 distinct synthetic users, 20,002 handler invocations, 8 concurrent threads, zero failed journeys. This was Flask test client + PostgreSQL, not network, Redis, TLS or real OAuth. First 32-thread trial hit connection pool timeouts and was stopped.

Staging: scripts/load/staging.k6.js defaults to 10,100 VUs; run only on an authorized isolated HTTPS staging site, via k6 run -e BASE_URL=https://staging.example.com scripts/load/staging.k6.js. Optional synthetic session credential file, never actual customer credentials or repository contents. Use distributed generators if required and record sustained thresholds and resource limits. Add representative authorized sync and file-transfer workload before approving launch.

Owner, legal reviewer, deployment engineer and independent security reviewer must record date/evidence and sign off all remaining gates.
