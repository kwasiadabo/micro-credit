#!/usr/bin/env bash
# Backs up the database and uploaded files into ./backups (keep this folder copied off the server!).
# Schedule nightly, e.g. crontab:  15 1 * * *  /opt/ftg-microcredit/deploy/backup.sh >> /var/log/ftg-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
. deploy/_env.sh
MSSQL_SA_PASSWORD="$(envval MSSQL_SA_PASSWORD)"
DB_NAME="$(envval DB_NAME)"
C="docker compose -f docker-compose.prod.yml --env-file .env.production"
STAMP="$(date +%Y%m%d-%H%M%S)"
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p backups

echo "▸ Database ${DB_NAME} → backups/${DB_NAME}-${STAMP}.bak"
$C exec -T mssql /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -b -Q \
  "BACKUP DATABASE [${DB_NAME}] TO DISK = N'/var/opt/mssql/backup/${DB_NAME}-${STAMP}.bak' WITH INIT, CHECKSUM, STATS = 25"

echo "▸ Uploaded files → backups/uploads-${STAMP}.tar.gz"
docker run --rm -v ftg-microcredit_uploads:/data:ro -v "$PWD/backups:/out" alpine \
  tar -czf "/out/uploads-${STAMP}.tar.gz" -C /data .

find backups -type f \( -name '*.bak' -o -name 'uploads-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete
echo "✓ Backup ${STAMP} complete. Copy ./backups to another machine or cloud storage."
