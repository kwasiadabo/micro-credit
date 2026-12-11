# syntax=docker/dockerfile:1.7
# API and end-of-day worker image (same image, different command).
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# Production dependencies of the API workspace only (argon2/tedious ship prebuilt binaries).
RUN npm ci --omit=dev --workspace @mc/api --include-workspace-root=false --no-audit --no-fund \
 && mkdir -p apps/api/node_modules packages/shared/node_modules

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4100 \
    UPLOAD_DIR=/app/uploads
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# npm keeps some workspace-specific versions next to the workspace — copy those too.
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY packages/shared/package.json packages/shared/
COPY packages/shared/src packages/shared/src
COPY apps/api/package.json apps/api/.sequelizerc apps/api/
COPY apps/api/src apps/api/src
COPY apps/api/scripts apps/api/scripts
COPY apps/api/assets apps/api/assets
# Sikaba answers from the built-in manual: the same chapters the web app shows, in the same place.
COPY apps/web/src/features/help/content apps/web/src/features/help/content
COPY package.json ./
# Run as the unprivileged "node" user; uploads live on a mounted volume it owns.
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
USER node
WORKDIR /app/apps/api
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4100/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.js"]
