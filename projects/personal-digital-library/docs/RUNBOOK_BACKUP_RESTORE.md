# Backup and restore runbook

Back up PostgreSQL accounts, catalogue, reading journal, analytics and audit; all private immutable book/cover objects; secrets separately in a vault. Personal files stay on readers' devices and can be backed up in PDL.

## Automated backup
Use a dedicated backup account with read rights. Configure libpq PGHOST, PGPORT, PGUSER, PGDATABASE and private PGPASSFILE (0600), PDL_BOOK_STORAGE_DIR and PDL_BACKUP_DIR. scripts/db/backup.sh produces an atomic timestamped DB dump and book archive, verifies SHA-256 and dump manifest. Files are immutable; disable storage cleanup during backup. Install deploy/systemd/pdl-backup.* after adapting paths and accounts. Encrypt and replicate to restricted offsite storage. Set and review retention/pruning policy.

## Restore (never directly into live DB)
1. From the backup directory run sha256sum -c SHA256SUMS.
2. Create a new scratch DB and separate private storage folder. Run pg_restore --exit-on-error --no-owner --dbname=PDL_RESTORE_DB database.dump. Extract books.tar.gz into the new folder; verify permissions.
3. Reapply scripts/db/setup.sql for restored DB; configure a separate staging app.
4. Verify migration revision, table row counts and every current PDF SHA-256 against DB; verify covers. Start staging API, check /api/health/ready, Google sign-in and a protected download.
5. Record elapsed time, hash/count evidence, issues and fixes. Rehearse after significant deployment or schema change.

A local synthetic restore rehearsal passed; see docs/evidence. Real-host encrypted offsite backup scheduling and staging restore remain launch gates.
