# PostgreSQL setup for development (Linux)

Tested target: PostgreSQL 16 or newer on Debian/Ubuntu. Other distributions: install the equivalent
server package and use the same commands. The database is only needed for the platform features; the
current web app works without it.

## 1. Install
```bash
sudo apt update
sudo apt install postgresql postgresql-contrib
sudo systemctl enable --now postgresql
psql --version        # should print 16 or newer
```
(Fedora: `sudo dnf install postgresql-server` then `sudo postgresql-setup --initdb`.)

## 2. Create the roles and databases
From the project folder (choose your own passwords; keep them out of Git):
```bash
for DB in pdl_dev pdl_test; do
  sudo -u postgres psql -v ON_ERROR_STOP=1 \
    -v owner_password='CHOOSE_OWNER_PASSWORD' \
    -v app_password='CHOOSE_APP_PASSWORD' \
    -v dbname=$DB -f scripts/db/setup.sql
done
```
This creates:
- `pdl_owner` — owns the tables; used only to run migrations.
- `pdl_app` — used by the running API; cannot change the schema and cannot edit or delete audit-log rows.
- databases `pdl_dev` and `pdl_test`.

The script is safe to run again.

## 3. Configure `.env` (project root)
```
PDL_DATABASE_URL=postgresql://pdl_app:CHOOSE_APP_PASSWORD@localhost:5432/pdl_dev
PDL_MIGRATION_DATABASE_URL=postgresql://pdl_owner:CHOOSE_OWNER_PASSWORD@localhost:5432/pdl_dev
PDL_TEST_DATABASE_URL=postgresql://pdl_owner:CHOOSE_OWNER_PASSWORD@localhost:5432/pdl_test
PDL_SECRET_KEY=<output of: python3 -c "import secrets; print(secrets.token_hex(32))">
```
If a password contains `@ : / ? # %`, URL-encode it (or pick a simpler one).

## 4. Install Python packages and migrate
```bash
cd backend
source .venv/bin/activate            # create with: python3 -m venv .venv
pip install -r requirements-dev.txt
alembic upgrade head                 # runs as pdl_owner via PDL_MIGRATION_DATABASE_URL
```
Re-run `scripts/db/setup.sql` after the first migration if you created the roles *after* migrating
(it re-applies the append-only rule on the audit log).

## 5. Check it works
```bash
pytest                               # database tests must run, not skip
flask --app wsgi run
curl http://127.0.0.1:5000/api/health/ready   # {"database":"ok",...}
```

## Troubleshooting
| Symptom | Likely cause |
|---|---|
| `password authentication failed` | wrong password in `.env`, or special characters not URL-encoded |
| `FATAL: role "pdl_app" does not exist` | `scripts/db/setup.sql` was not run for that database |
| Tests say `PDL_TEST_DATABASE_URL is not set` | add it to `.env` (or export it in the shell) |
| `Refusing to run ... must end in '_test'` | the test URL points at the wrong database. This protects `pdl_dev` |
| `/api/health/ready` says `unavailable` | PostgreSQL not running (`sudo systemctl status postgresql`) or wrong URL |
| `permission denied for schema public` | run `scripts/db/setup.sql` for that database |
