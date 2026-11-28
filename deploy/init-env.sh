#!/usr/bin/env bash
# Creates .env.production with strong random secrets.
#   ./deploy/init-env.sh loans.ftgconsult.com it@ftgconsult.com     # public server with a domain (HTTPS)
#   ./deploy/init-env.sh --pilot 192.168.1.50                         # private network pilot, plain http
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env.production ] && { echo ".env.production already exists — not overwriting."; exit 1; }

rand() { openssl rand -base64 64 | tr -dc 'A-Za-z0-9' | head -c "$1"; }
# SQL Server requires upper, lower, digit and symbol.
sqlpw() { echo "$(rand 28)aA1!"; }

if [ "${1:-}" = "--pilot" ]; then
  host="${2:?usage: --pilot <server-ip>}"
  site=":80"; origin="http://$host"; insecure=true; email="admin@example.com"
else
  domain="${1:?usage: init-env.sh <domain> <email>}"; email="${2:?usage: init-env.sh <domain> <email>}"
  site="$domain"; origin="https://$domain"; insecure=false
fi
admin_pw="$(rand 12)-$(rand 6)7"

sed -e "s|^SITE_ADDRESS=.*|SITE_ADDRESS=$site|" \
    -e "s|^WEB_ORIGIN=.*|WEB_ORIGIN=$origin|" \
    -e "s|^ACME_EMAIL=.*|ACME_EMAIL=$email|" \
    -e "s|^ALLOW_INSECURE_HTTP=.*|ALLOW_INSECURE_HTTP=$insecure|" \
    -e "s|^JWT_SECRET=.*|JWT_SECRET=$(rand 64)|" \
    -e "s|^MSSQL_SA_PASSWORD=.*|MSSQL_SA_PASSWORD=$(sqlpw)|" \
    -e "s|^DB_PASSWORD=.*|DB_PASSWORD=$(sqlpw)|" \
    -e "s|^REDIS_PASSWORD=.*|REDIS_PASSWORD=$(rand 40)|" \
    -e "s|^SEED_ADMIN_EMAIL=.*|SEED_ADMIN_EMAIL=$email|" \
    -e "s|^SEED_ADMIN_PASSWORD=.*|SEED_ADMIN_PASSWORD=$admin_pw|" \
    .env.production.example > .env.production
chmod 600 .env.production
echo "Created .env.production (readable only by you)."
echo "First administrator: $email  /  $admin_pw   ← store this safely, change it after first sign-in."
