# Deploying SikaDesk

This guide takes a fresh Linux server to a running, HTTPS-secured system. Everything runs in Docker containers.

| Container | Job | Reachable from outside? |
|---|---|---|
| **web** (Caddy) | Serves the app, gets and renews HTTPS certificates, adds security headers, forwards `/api` | Yes: ports 80 and 443 only |
| **api** | The application server | No |
| **worker** | End of day every night at 23:30 (Africa/Accra), with susu commission; at 07:00 payment reminders and, on the 1st, the software vendor bill; sends queued text messages and checks pending MoMo payments every minute | No |
| **mssql** | SQL Server 2022 database | No |
| **redis** | Queue for the end-of-day job (password protected) | No |

The database, Redis, API and worker sit on a private Docker network with no published ports.

## 1. What you need

| | Minimum | Recommended |
|---|---|---|
| Server | 2 vCPU, 4 GB RAM, 40 GB SSD | 4 vCPU, 8 GB RAM, 80 GB SSD |
| Processor | **x86-64 (amd64)**. SQL Server does not run on ARM. | |
| Operating system | Ubuntu 22.04/24.04 LTS (or any Linux with Docker) | |
| Software | Docker Engine 24+ with the Compose plugin, and git | |
| Network | Ports **80** and **443** open to users; port 22 (SSH) restricted to administrators | |
| Domain | A name such as `loans.ftgconsult.com` with an **A record** pointing to the server's IP | |

**SQL Server edition.** The stack uses the free **Express** edition, which allows up to 10 GB per database. That is ample for a long time at microfinance scale. For a licensed edition, set `MSSQL_PID=Standard` (or `Web`) in `.env.production`.

Install Docker on Ubuntu:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER    # log out and back in afterwards
```

## 2. First installation

```bash
sudo mkdir -p /opt/ftg-microcredit && sudo chown $USER /opt/ftg-microcredit
git clone https://github.com/kwasiadabo/micro-credit.git /opt/ftg-microcredit
cd /opt/ftg-microcredit

# 1. Create the settings file with strong random secrets (domain, then your email address).
./deploy/init-env.sh loans.ftgconsult.com it@ftgconsult.com
#    It prints the first administrator's password. Store it in a password manager now.

# 2. Build and start everything.
./deploy/deploy.sh
```

`deploy.sh` does the following:
1. Builds the images.
2. Starts SQL Server and Redis.
3. Creates the database and a dedicated **application login** that owns only that database (no server rights, never `sa`).
4. Runs the database migrations.
5. Loads the base data: the administrator, Ghana public holidays and three starter credit products.
6. Starts the app.

The first HTTPS certificate is issued automatically within a minute of the domain resolving to the server.

Then open `https://loans.ftgconsult.com`. Sign in with the administrator email and printed password, and immediately:
1. **Change the administrator password** (top right → Change password).
2. Under **Company settings**, check the name, address and phone, and upload the logo if needed.
3. Under **Branches**, **Users**, **Credit products**, **Bank accounts** and **Calendar & holidays**, set up the real data. Add this year's movable holidays (Easter, Eid, Farmers' Day).

### Private-network pilot (no domain)

For a trial inside the office only, with no internet exposure:

```bash
./deploy/init-env.sh --pilot 192.168.1.50   # the server's LAN address
./deploy/deploy.sh                           # then browse to http://192.168.1.50
```

This runs on plain HTTP and requires `ALLOW_INSECURE_HTTP=true`, which the script sets. **Never expose a pilot to the internet.** Move to a domain with HTTPS before real customer data goes in.

## 3. Updating to a new version

```bash
cd /opt/ftg-microcredit
./deploy/backup.sh          # always back up first
git pull
./deploy/deploy.sh          # rebuilds, applies new migrations, restarts with zero data loss
```

The running version is the git commit shown in `deploy.sh` output and `docker compose ps`.

**Rolling back code:** `git checkout <previous-commit> && ./deploy/deploy.sh`. If the update included a database migration, restore the backup taken before the update (see below).

## 4. Backups

SikaDesk backs itself up. Every night at 01:15 (after end of day) the `worker`:

1. has SQL Server write a full, checksummed backup of the database into `./backups` (`<DB_NAME>-<stamp>.bak`);
2. adds an archive of the uploaded files: customer documents and photos, vouchers, the logo (`uploads-<stamp>.tar.gz`);
3. copies both to an S3-compatible bucket and checks each copy's size, if a bucket is set up (below);
4. deletes files older than 14 days on the server and 90 days in the bucket.

Every run is recorded. **Administration → Backups** shows the last good backup, whether it was copied off the server, and the last 30 runs, with **Back up now**. Administrators see a red banner on every page if no backup has succeeded for 26 hours, the last one failed, or backups are not being copied off the server.

**Setting up the off-server copy.** Create a bucket with any S3-compatible provider (Cloudflare R2, Backblaze B2, Wasabi, AWS S3) in a different location from the server, and an access key that can only read and write that bucket. Then set these in `.env.production` and run `./deploy/deploy.sh`:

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

**Folder permissions.** SQL Server (uid 10001) writes the backups and the worker (uid 1000) reads them. The one-shot `backup-init` service sets `./backups` to owner 10001, group 1000, mode `2770` on every start. Run `deploy/backup.sh` and `deploy/restore.sh` as `root` or as the uid-1000 user (on Ubuntu cloud servers usually `ubuntu`).

**By hand.** `./deploy/backup.sh` still makes the same two files (for example just before an update). It does not copy them off the server and is not shown on the Backups page.

### Restoring

```bash
ls backups/                              # pick a timestamp, e.g. 20261128-011500
./deploy/restore.sh 20261128-011500      # asks you to type RESTORE to confirm
```

This stops the app, restores the database and uploaded files, re-links the application login, and starts everything again. **Test a restore every few months** on a spare server.

## 5. Day-to-day operations

```bash
C="docker compose -f docker-compose.prod.yml --env-file .env.production"

$C ps                       # status and health of every container
$C logs -f api              # application logs (JSON); also: web, worker, mssql
$C logs worker | grep "end of day"    # confirm nightly processing ran
$C restart api worker       # restart the app without touching the database
$C exec api node scripts/run-eod.js 2026-11-28    # run end of day manually for a date
```

**Health.**
- `https://<domain>/api/ready` returns `{"ok":true}` when the app and database are working. Point an uptime monitor at it (UptimeRobot, Better Stack, etc.).
- Containers restart automatically after a crash or a server reboot.

**Locked-out users.** An administrator unlocks them under **Users**.

**Lost administrator password.** Another administrator resets it under **Users**. If no administrator can sign in, re-run the seed with a new `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `.env.production`. That creates a new administrator only if that email doesn't exist yet:

```bash
$C run --rm api npx sequelize-cli db:seed --seed 20261128000001-base.cjs
```

### API description (OpenAPI)

For anyone connecting another system: `GET /api/v1/openapi.json` (signed in, `Authorization: Bearer <token>`) returns an OpenAPI 3.1 description of every route, with its inputs and the permission it needs. It is built from the code at start-up, so it always matches the running version. Load it into Swagger UI, Postman or Insomnia.

## 6. Configuration reference (`.env.production`)

| Setting | Meaning |
|---|---|
| `SITE_ADDRESS` / `WEB_ORIGIN` | Your domain, e.g. `loans.ftgconsult.com` / `https://loans.ftgconsult.com` |
| `ACME_EMAIL` | Receives certificate expiry notices |
| `JWT_SECRET` | Signs sign-in sessions. Changing it signs everyone out. |
| `MSSQL_SA_PASSWORD` | SQL Server administrator. Used only by setup, backup and restore; the app never receives it. |
| `DB_USER` / `DB_PASSWORD` | The app's own database login (owner of its database only) |
| `DB_TRUST_SERVER_CERT` | `true` for the bundled database container. For an external SQL Server (e.g. Azure SQL), set `DB_HOST` to it and `false`, so its certificate is verified. |
| `REDIS_PASSWORD` | Protects the job queue |
| `EOD_CRON` | End-of-day schedule (default 23:30) |
| `TZ_BUSINESS` | Business time zone (default Africa/Accra) |
| `MSSQL_PID` | SQL Server edition: `Express` (free), `Standard` or `Web` |
| `ANTHROPIC_API_KEY` | Switches on **Ask SikaDesk**, the plain-English analytics assistant. Empty = off. |
| `AI_MONTHLY_BUDGET_USD` / `AI_DAILY_QUESTIONS` | Company-wide monthly spend cap (default 100) and questions per user per day (default 80) |
| `SIKABA_DAILY_QUESTIONS` / `SIKABA_EFFORT` | Sikaba, the guide to the app (same key, same monthly cap): questions per user per day (default 60) and how hard it thinks (default `low`) |
| `AI_MODEL` / `AI_EFFORT` | Claude model (default `claude-opus-5-5`) and reasoning effort (default `medium`) |
| `SMS_PROVIDER` | `log` (default: messages are recorded, not sent), `nalo`, `hubtel`, `mnotify` or `arkesel` |
| `NALO_AUTH_KEY` or `NALO_USERNAME` / `NALO_PASSWORD` | Nalo Solutions: the auth key from the Nalo portal (preferred), or the account username and password. `NALO_BASE_URL` overrides the API address (default `https://sms.nalosolutions.com/smsbackend/Resl_Nalo`). |
| `SMS_SENDER_ID` / `SMS_API_KEY` / `SMS_API_SECRET` | Sender name registered with the provider (max 11 characters); the provider's key (Hubtel: client id) and, for Hubtel, client secret |
| `MOMO_MODE` | `off` (default), `mock` (testing: no money moves; numbers ending in 0 fail), `sandbox` (MTN test environment, EUR) or `production` (mtnghana, GHS) |
| `MOMO_COLLECTION_KEY` / `_USER` / `_API_KEY` | MTN MoMo Collections product: subscription key, API user and API key (receiving repayments) |
| `MOMO_DISBURSEMENT_KEY` / `_USER` / `_API_KEY` | MTN MoMo Disbursements product (paying loans out to a wallet) |
| `MOMO_CALLBACK_URL` | `https://<your domain>/api/v1/momo/callback`. Optional: pending payments are also checked every minute. |
| `SOFTWARE_SUPPORT_FEE` | Software support fee per loan (GH¢, default 10) until an amount is saved in **Company settings** (which can't go below GH¢10) |
| `VENDOR_NAME` / `VENDOR_MOMO_NUMBER` | Who the monthly software support bill is paid to, by mobile money (default Variable-X Solutions, 0500008001) |
| `TOTP_ENCRYPTION_KEY` | Encrypts two-step sign-in secrets (32+ characters). Default: derived from `JWT_SECRET`; changing either means everyone sets up their authenticator again. |
| `MOMO_BASE_URL` / `MOMO_TARGET_ENV` / `MOMO_CURRENCY` | Overrides; normally left out (set from the mode) |

The file is created with permissions `600` (readable only by its owner) and is git-ignored. Keep a copy of it in your password manager: you need it to restore onto a new server.

The API refuses to start in production if:
- the signing secret is a placeholder,
- the database connection is unencrypted,
- the database login is `sa`,
- the site isn't HTTPS (unless a private pilot was explicitly allowed).

## 7. Go-live checklist

- [ ] Domain points to the server, and `https://` loads with a valid certificate
- [ ] Firewall allows only 22 (restricted), 80 and 443 (`sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable`)
- [ ] Administrator password changed; demo/test accounts **not** present (production never loads demo data)
- [ ] Company details, logo, branches, users, products, bank accounts and this year's holidays set up
- [ ] Off-server copy set up (`BACKUP_S3_*`); **Administration → Backups** shows *Backups are working*; one restore tested
- [ ] Uptime monitor on `/api/ready`
- [ ] `.env.production` saved in a password manager
- [ ] Staff trained: sign-in lockout, change password, sign out on shared computers
- [ ] Data protection: registration with the Data Protection Commission (Act 843) and a retention policy for customer records
- [ ] Security report section 6 reviewed (`docs/FTG-Micro-Credit-Security-Assessment.pdf`); consider two-step sign-in for administrators next

## 8. Troubleshooting

| Symptom | Check |
|---|---|
| Site not reachable | `$C ps` shows all containers running; ports 80/443 are open in the firewall and the cloud provider's security group |
| Certificate not issued | DNS A record resolves to this server (`dig +short <domain>`); port 80 is reachable from the internet; `$C logs web` |
| `api` unhealthy | `$C logs api`: a "Refusing to start in production" line lists the setting to fix |
| Database won't start | Server has at least 2 GB free RAM and an x86-64 CPU; `$C logs mssql` |
| End of day didn't run | `$C logs worker`; run it manually with `run-eod.js` (see section 5) |
