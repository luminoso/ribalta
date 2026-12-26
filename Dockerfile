# The result is plain JavaScript, so this part runs once, on the machine that builds.
FROM --platform=$BUILDPLATFORM docker.io/library/node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

# Brings PUID, PGID, UMASK, TZ, FILE__ secrets, custom scripts and Docker mods.
FROM ghcr.io/linuxserver/baseimage-alpine:3.25
LABEL org.opencontainers.image.title="Ribalta" \
      org.opencontainers.image.description="Every upcoming event in your area on one page" \
      org.opencontainers.image.source="https://github.com/luminoso/ribalta" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
# Without icu-data-full, Node knows English only and every date is written wrong. The check makes
# that, or a Node that cannot run TypeScript, fail here and not at start.
RUN apk add --no-cache icu-data-full nodejs && \
    node -e 'process.exit(process.features.typescript && new Date(0).toLocaleDateString("sv-SE") === "1970-01-01" ? 0 : 1)'
ENV NODE_ENV=production NODE_NO_WARNINGS=1 NODE_COMPILE_CACHE=/tmp/node-cache DATA_DIR=/config
COPY --from=build /app/package.json /app/LICENSE /app/NOTICE /app/
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/server /app/server
COPY --from=build /app/shared /app/shared
COPY --from=build /app/dist /app/dist
COPY root/ /
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS -o /dev/null "http://127.0.0.1:${PORT:-8080}/healthz"
VOLUME /config
