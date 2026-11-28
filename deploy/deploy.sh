#!/usr/bin/env bash
# Build and (re)deploy. First run: provisions the database login, migrates and seeds.
# Later runs: rebuild, migrate, restart — data and uploads are kept.
#   ./deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env.production ] || { echo "Missing .env.production — run ./deploy/init-env.sh first."; exit 1; }
. deploy/_env.sh
export MSSQL_SA_PASSWORD="$(envval MSSQL_SA_PASSWORD)"   # only for the one-off provisioning step; the app never gets it
C="docker compose -f docker-compose.prod.yml --env-file .env.production"
export APP_VERSION="$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M)"
mkdir -p backups

echo "▸ Building images ($APP_VERSION)…"
$C build

echo "▸ Starting database and Redis…"
$C up -d --wait mssql redis

echo "▸ Database login and schema…"
# Provisioning connects as sa; the app itself never does.
$C run --rm --no-deps -e MSSQL_SA_PASSWORD api node scripts/db-provision.js
$C run --rm --no-deps api npx sequelize-cli db:migrate
$C run --rm --no-deps api npx sequelize-cli db:seed:all

echo "▸ Starting the application…"
$C up -d --wait --remove-orphans
$C ps
echo "✓ Deployed $APP_VERSION. Check: $(grep ^WEB_ORIGIN .env.production | cut -d= -f2)"
