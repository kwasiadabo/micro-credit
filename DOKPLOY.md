# Deploying SikaDesk on Dokploy

[Dokploy](https://dokploy.com) builds and runs the app from GitHub with Docker Compose. Its built-in Traefik provides the domain and the HTTPS certificate. This guide uses **`docker-compose.dokploy.yml`**.

| Service | Role | Exposed |
|---|---|---|
| `web` | Serves the app; forwards `/api` to the API | Through your domain (Dokploy/Traefik, HTTPS) |
| `api` | Application server | No |
| `worker` | End of day nightly at 23:30 (with susu commission); at 07:00 payment reminders and, on the 1st, the software vendor bill; sends queued text messages and checks pending MoMo payments every minute | No |
| `mssql` | SQL Server 2022 (Express by default) | No |
| `redis` | Job queue (password protected) | No |
| `migrate` | Runs on **every deploy** before the API: creates the app's own database login (never `sa`), applies migrations, loads base data, then exits | No |
| `volume-init` | Runs on every deploy: lets SQL Server write to the backup volume | No |

## Before you start

- A Dokploy server on **x86-64** (SQL Server does not run on ARM) with **4 GB RAM or more**.
- A domain or subdomain (e.g. `loans.ftgconsult.com`) with an **A record** pointing to the Dokploy server's IP.
- Access to the GitHub repository `kwasiadabo/micro-credit`. It is public; for a private repository, connect GitHub under **Settings → Git**.

## 1. Generate the secrets

On any computer with `openssl` (Mac/Linux terminal):

```bash
for v in JWT_SECRET REDIS_PASSWORD; do echo "$v=$(openssl rand -base64 64 | tr -dc A-Za-z0-9 | head -c 64)"; done
for v in MSSQL_SA_PASSWORD DB_PASSWORD; do echo "$v=$(openssl rand -base64 64 | tr -dc A-Za-z0-9 | head -c 28)aA1!"; done
```

Keep the output for step 3, and save it in a password manager: you need these values to restore onto a new server.

## 2. Create the service

1. In Dokploy, **Projects → Create Project**, e.g. "SikaDesk – FTG".
2. Inside it, **Create Service → Compose**, named e.g. `microcredit`.
3. **General → Provider: GitHub** (or Git), with:
   - Repository: `kwasiadabo/micro-credit`
   - Branch: `main`
   - **Compose Path: `./docker-compose.dokploy.yml`**
4. **Save**.

Leave **Isolated Deployments** off (the default).

## 3. Environment

Open the **Environment** tab and paste the following, replacing the domain, email and admin password and pasting your generated secrets. Dokploy saves this as the `.env` file the compose file reads.

```env
DOMAIN=loans.ftgconsult.com

JWT_SECRET=<generated>
MSSQL_SA_PASSWORD=<generated>
DB_PASSWORD=<generated>
REDIS_PASSWORD=<generated>

# First administrator — created on the first deploy only. Change the password after signing in.
SEED_ADMIN_EMAIL=it@ftgconsult.com
SEED_ADMIN_PASSWORD=<a strong password, 12+ characters>

# "Ask SikaDesk" analytics assistant — optional; stays off without a key (see README → Ask SikaDesk)
# ANTHROPIC_API_KEY=sk-ant-...
# AI_MONTHLY_BUDGET_USD=100
# AI_DAILY_QUESTIONS=80
# SIKABA_DAILY_QUESTIONS=60        # Sikaba, the guide to the app (uses the same key and budget)

# Customer text messages — optional; without a provider messages are recorded, not sent (README → Operations)
# SMS_PROVIDER=nalo              # nalo, hubtel, mnotify or arkesel
# SMS_SENDER_ID=FTG              # registered (approved) with the provider, 11 characters max
# NALO_AUTH_KEY=...              # Nalo: auth key from the Nalo portal (or NALO_USERNAME + NALO_PASSWORD)
# SMS_API_KEY=...                # Hubtel client id, or the mNotify / Arkesel key
# SMS_API_SECRET=...             # Hubtel client secret
# SMS_DELIVERY_URL=...           # Nalo delivery reports call back here; default https://<DOMAIN> (leave unset)

# MTN MoMo — optional; off without these (README → Operations)
# MOMO_MODE=production           # off, mock, sandbox or production
# MOMO_COLLECTION_KEY=...        # subscription key, API user and API key from the MTN MoMo partner portal
# MOMO_COLLECTION_USER=...
# MOMO_COLLECTION_API_KEY=...
# MOMO_DISBURSEMENT_KEY=...
# MOMO_DISBURSEMENT_USER=...
# MOMO_DISBURSEMENT_API_KEY=...
# MOMO_CALLBACK_URL=https://loans.ftgconsult.com/api/v1/momo/callback

# Software vendor bill (defaults shown; the fee can also be set in Company settings, minimum GH¢10)
# SOFTWARE_SUPPORT_FEE=10
# VENDOR_NAME=Variable-X Solutions
# VENDOR_MOMO_NUMBER=0500008001

# Optional (defaults shown)
# MSSQL_PID=Express
# EOD_CRON="0 30 23 * * *"
# TZ_BUSINESS=Africa/Accra
# JWT_EXPIRES_IN=8h
```

**Save.**

## 4. Domain

**Domains → Add Domain**:

| Field | Value |
|---|---|
| Host | `loans.ftgconsult.com` (same as `DOMAIN`) |
| Service Name | **`web`** |
| Container Port | **`80`** |
| HTTPS | **On**, Certificate: **Let's Encrypt** |

Optionally click **Preview Compose** to see the Traefik labels Dokploy adds to `web`.

## 5. Deploy

Click **Deploy**. The first build takes a few minutes. In **Deployments → logs** you should see:

```
migrate-1 | Database "microcredit" ready; application login "microcredit_app" owns it (no server-level rights).
migrate-1 | == 20261128000001-initial-schema: migrated
          … (all migrations)
migrate-1 | == 20261128000001-base: migrated
```

Then `api` becomes healthy and `web` and `worker` start. Allow about 10 seconds for the certificate.

Open `https://loans.ftgconsult.com/api/ready`. It should show `{"ok":true}`. Then sign in at `https://loans.ftgconsult.com` with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` and:
1. **Change the administrator password** (top right → Change password).
2. Under **Company settings**, check the name and contact details and upload the logo.
3. Set up **Branches**, **Users**, **Credit products**, **Bank accounts** and this year's movable holidays.

## 6. Backups (do this before real data goes in)

SikaDesk backs itself up. Every night at 01:15 (after end of day) the `worker`:

1. has SQL Server write a full, checksummed backup of the database into the `db-backups` volume (`<DB_NAME>-<stamp>.bak`);
2. adds an archive of the uploaded files: customer documents and photos, vouchers, the logo (`uploads-<stamp>.tar.gz`);
3. copies both to an S3-compatible bucket and checks each copy's size, if a bucket is set up (below);
4. deletes files older than 14 days on the server and 90 days in the bucket.

Every run is recorded. **Administration → Backups** shows the last good backup, whether it was copied off the server, and the last 30 runs, with **Back up now**. Administrators see a red banner on every page if no backup has succeeded for 26 hours, the last one failed, or backups are not being copied off the server.

**Setting up the off-server copy.** Create a bucket with any S3-compatible provider (Cloudflare R2, Backblaze B2, Wasabi, AWS S3) in a different location from the server, and an access key that can only read and write that bucket. Then set these under **Environment** and click **Deploy**:

| Setting | Example |
|---|---|
| `BACKUP_S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` (empty for AWS S3) |
| `BACKUP_S3_REGION` | `auto` (AWS: the bucket's region, e.g. `eu-west-1`) |
| `BACKUP_S3_BUCKET` | `ftg-sikadesk-backups` |
| `BACKUP_S3_ACCESS_KEY_ID` / `BACKUP_S3_SECRET_ACCESS_KEY` | the bucket key |
| `BACKUP_S3_PREFIX` | `sikadesk/` (folder inside the bucket) |
| `BACKUP_S3_KEEP_DAYS` | `90` (copies older than this are deleted; `0` keeps them all) |
| `BACKUP_ENCRYPTION_KEY` | 32+ random characters (`openssl rand -base64 48`). Copies off the server are encrypted with it (AES-256-GCM). Keep it safe and apart from the server: to restore a copy, `BACKUP_ENCRYPTION_KEY=… node scripts/decrypt-backup.js <file>.enc`, then restore as usual. |
| `BACKUP_S3_FORCE_PATH_STYLE` | `true` only for MinIO and similar self-hosted storage |

Other settings: `BACKUP_ENABLED` (default `true`), `BACKUP_CRON` (default `0 15 1 * * *`, 01:15, after end of day), `BACKUP_KEEP_DAYS` (on the server, default 14). The keys stay on the server: the Backups page shows only the bucket name and host.

Then sign in as an administrator, open **Administration → Backups** and click **Back up now**. It should finish with *Succeeded* and *Copied*, and the green "Backups are working" line appears.

> The worker is on the `frontend` network as well as `backend`: it needs the internet for the bucket, text messages and MTN MoMo. It publishes no ports.

**Folder permissions.** SQL Server (uid 10001) writes the backups and the worker (uid 1000) reads them; `volume-init` sets the `db-backups` volume to owner 10001, group 1000, mode `2770` on every deploy.

> If you set up the older **Schedules** job (`sqlcmd … BACKUP DATABASE`) and the **Volume Backups** for `db-backups` and `uploads`, you can remove them once the Backups page shows *Backups are working*. Never use Volume Backups on `mssql-data`: copying a live database's files can produce a corrupt copy.

**Test a restore** on a spare Dokploy project every few months.

### Restoring

1. Stop the `api` and `worker` services. Copy the chosen `.bak` into the `db-backups` volume (from the bucket, or it may still be there: the server keeps 14 days).
2. Open a terminal into **`mssql`** (Docker → container → Terminal) and run:

   ```bash
   /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -Q "ALTER DATABASE [microcredit] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; RESTORE DATABASE [microcredit] FROM DISK = N'/var/opt/mssql/backup/microcredit-YYYYMMDD-HHMMSS.bak' WITH REPLACE, CHECKSUM; ALTER DATABASE [microcredit] SET MULTI_USER;"
   ```

3. If the uploaded files are needed too, unpack the matching `uploads-<stamp>.tar.gz` into the `uploads` volume (`tar -xzf … -C <uploads>`), owned by uid 1000.
4. Click **Deploy**. `migrate` re-links the app's login to the restored database and applies any newer migrations.

## 7. Updating

Push to `main` and click **Deploy**. Alternatively, enable **Auto Deploy** (under General) so each push to `main` deploys automatically.

Every deploy:
1. rebuilds the images,
2. runs `migrate`, which applies only new migrations,
3. restarts the app.

Data, uploads and backups live in volumes and are kept.

**Always make sure last night's backup succeeded before deploying a version that contains a database migration.**

## 8. Operating

| Task | Where |
|---|---|
| Logs | **Logs** tab, pick the service (`api`, `worker`, `web`, `mssql`, `migrate`) |
| Health | `https://<domain>/api/ready`; add an uptime monitor |
| End of day ran? | `worker` logs: look for `end of day completed` |
| Run end of day manually | Terminal into `api`: `node scripts/run-eod.js 2026-11-28` |
| Locked-out user | An administrator unlocks them under **Users** |
| Monitoring | Dokploy's **Monitoring** tab (CPU, memory, disk) |

## Troubleshooting

| Symptom | Fix |
|---|---|
| Deploy fails in `migrate` | Read its log. A wrong `MSSQL_SA_PASSWORD` gives "Login failed for user 'sa'". If SQL Server was first started with a different SA password, that password stays in the `mssql-data` volume. |
| `api` unhealthy, log says "Refusing to start in production" | The line names the setting to fix, usually `JWT_SECRET` or `DOMAIN` |
| 404 or "no available server" at the domain | Domain must point to service **`web`**, port **`80`**; redeploy after adding the domain |
| Can't sign in as the administrator ("Username or password is incorrect") | The admin is created only on the first deploy, so later changes to `SEED_ADMIN_PASSWORD` don't apply. In **Environment**, set `SEED_ADMIN_EMAIL` to the admin email and add `ADMIN_PASSWORD_RESET=<new strong password>` (12+ characters, letters and numbers, not containing the part of the email before @). **Deploy**. The `migrate` log shows "password reset from ADMIN_PASSWORD_RESET". Sign in, then delete `ADMIN_PASSWORD_RESET` from Environment. |
| Certificate not issued | The A record must resolve to the Dokploy server, and port 80 must be reachable from the internet |
| `mssql` won't start | The server needs x86-64 and at least 2 GB of free RAM |
| Bind-mount warnings | Not applicable: this compose file uses named volumes only |

The general server notes in [DEPLOYMENT.md](DEPLOYMENT.md) (go-live checklist, data protection) apply to Dokploy as well.
