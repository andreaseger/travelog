# syntax=docker/dockerfile:1
# Build: podman build -t travelog -f Containerfile .
# A release passes VERSION (YYYY.M.PATCH), REVISION (short commit) and BRANCH; a local build is "dev".

# What gets built runs on any processor, so it is built once, on the builder's own; only the last
# stage is made for each platform (linux/amd64, linux/arm64). That one has no RUN, so building it for
# another processor needs no emulation (CI has none).
FROM --platform=$BUILDPLATFORM docker.io/oven/bun:1.4.5 AS bun

FROM --platform=$BUILDPLATFORM docker.io/library/node:26.15.0-bookworm-slim AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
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
RUN mkdir -p /volume/data

FROM docker.io/oven/bun:1.4.5-slim
ARG VERSION=dev
ARG REVISION=
ARG BRANCH=
LABEL org.opencontainers.image.title="Travelog" \
      org.opencontainers.image.description="Self-hosted planner for long multi-city trips" \
      org.opencontainers.image.source="https://github.com/andreaseger/travelog" \
      org.opencontainers.image.url="https://github.com/andreaseger/travelog" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}" \
      travelog.branch="${BRANCH}"
WORKDIR /app
COPY LICENSE ./
COPY --from=build /out/ ./
COPY --from=build /src/apps/web/dist ./web
COPY --from=build /src/packages/domain/drizzle ./drizzle
COPY --from=build /src/apps/server/data/cities.json ./cities.json
ENV NODE_ENV=production \
    PORT=3000 \
    WEB_DIST=/app/web \
    MIGRATIONS_DIR=/app/drizzle \
    CITIES_PATH=/app/cities.json \
    DATABASE_PATH=/data/travelog.sqlite \
    TRAVELOG_VERSION=${VERSION} \
    TRAVELOG_REVISION=${REVISION}
# A named volume takes over this owner; a folder of the host has to belong to uid 1000 itself.
COPY --from=build --chown=1000:1000 /volume/ /
VOLUME /data
EXPOSE 3000
USER bun
CMD ["bun", "main.js"]
