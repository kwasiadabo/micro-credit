#!/usr/bin/env bash
# Restores a backup made by backup.sh. THIS REPLACES CURRENT DATA.
#   ./deploy/restore.sh 20261128-011500
set -euo pipefail
cd "$(dirname "$0")/.."
STAMP="${1:?usage: restore.sh <stamp>   (see ls backups/)}"
. deploy/_env.sh
MSSQL_SA_PASSWORD="$(envval MSSQL_SA_PASSWORD)"
DB_NAME="$(envval DB_NAME)"
C="docker compose -f docker-compose.prod.yml --env-file .env.production"
[ -f "backups/${DB_NAME}-${STAMP}.bak" ] || { echo "No backups/${DB_NAME}-${STAMP}.bak"; exit 1; }
read -r -p "Replace ALL current data with backup ${STAMP}? Type RESTORE: " ok
[ "$ok" = "RESTORE" ] || { echo "Cancelled."; exit 1; }

$C stop api worker web
$C exec -T mssql /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -b -Q \
  "ALTER DATABASE [${DB_NAME}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
   RESTORE DATABASE [${DB_NAME}] FROM DISK = N'/var/opt/mssql/backup/${DB_NAME}-${STAMP}.bak' WITH REPLACE, CHECKSUM;
   ALTER DATABASE [${DB_NAME}] SET MULTI_USER;"
if [ -f "backups/uploads-${STAMP}.tar.gz" ]; then
  docker run --rm -v ftg-microcredit_uploads:/data -v "$PWD/backups:/in:ro" alpine \
    sh -c "rm -rf /data/* && tar -xzf /in/uploads-${STAMP}.tar.gz -C /data && chown -R 1000:1000 /data"
fi
# The restored database's user must be re-linked to the login on this server.
MSSQL_SA_PASSWORD="$MSSQL_SA_PASSWORD" $C run --rm --no-deps -e MSSQL_SA_PASSWORD api node scripts/db-provision.js
$C up -d --wait
echo "✓ Restored ${STAMP}."
