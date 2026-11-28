# syntax=docker/dockerfile:1.7
# Builds the web app and serves it with Caddy (automatic HTTPS, security headers, /api proxy).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @mc/web --include-workspace-root --no-audit --no-fund
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
RUN npm run build --workspace @mc/web

FROM caddy:2.8-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
