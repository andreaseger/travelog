# syntax=docker/dockerfile:1
# Build: podman build -t travelog -f Containerfile .

FROM docker.io/library/node:26.15.0-bookworm-slim AS build
COPY --from=docker.io/oven/bun:1.4.5 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /src
COPY package.json bun.lock ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/domain/package.json packages/domain/
RUN bun install --frozen-lockfile
COPY . .
RUN cd apps/web && ./node_modules/.bin/vp build
# One self-contained file for the server: the runtime image needs no node_modules.
RUN bun build apps/server/src/main.ts --target=bun --outdir=/out --minify-syntax --sourcemap=linked

FROM docker.io/oven/bun:1.4.5-slim
WORKDIR /app
COPY --from=build /out/ ./
COPY --from=build /src/apps/web/dist ./web
COPY --from=build /src/packages/domain/drizzle ./drizzle
ENV NODE_ENV=production \
    PORT=3000 \
    WEB_DIST=/app/web \
    MIGRATIONS_DIR=/app/drizzle \
    DATABASE_PATH=/data/travelog.sqlite \
    ATTACHMENTS_DIR=/data/attachments
VOLUME /data
EXPOSE 3000
USER bun
CMD ["bun", "main.js"]
