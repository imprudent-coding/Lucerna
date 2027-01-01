# The choices are explained in docs/decisions/0010-docker-image.md.

FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS node

FROM node AS build
WORKDIR /repo
ENV CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

# These files alone decide the packages, so a change to the code does not download them again.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch

COPY . .
RUN pnpm install --frozen-lockfile --offline
RUN pnpm build

# A second build of each app, only for the licenses of the packages inside its bundle: as a file of
# the first one, the server would offer it with the interface.
RUN for app in server web; do \
      (cd "apps/$app" && node --input-type=module -e " \
        import { build } from 'vite'; \
        const license = { fileName: 'licenses.md' }; \
        await build({ logLevel: 'warn', build: { outDir: '/tmp/$app', emptyOutDir: true, license } }); \
      ") || exit 1; \
    done

# The files listed in docs/decisions/0009-server-foundation.md and 0017-images.md. The source map is left out because
# it contains the sources.
RUN set -eu; \
    sqlite=apps/server/node_modules/better-sqlite3; \
    binary="$sqlite/prebuilds/linux-$(node -p process.arch).node"; \
    mkdir -p /app/licenses "/app/$sqlite/prebuilds" /app/apps/server/dist /app/apps/web; \
    cp LICENSE /app/; \
    cp /tmp/server/licenses.md /app/licenses/server.md; \
    cp /tmp/web/licenses.md /app/licenses/web.md; \
    cp apps/server/package.json /app/apps/server/; \
    cp apps/server/dist/main.js /app/apps/server/dist/; \
    cp -R apps/web/dist /app/apps/web/; \
    cp -R "$sqlite/package.json" "$sqlite/LICENSE" "$sqlite/lib" "/app/$sqlite/"; \
    cp "$binary" "/app/$sqlite/prebuilds/"; \
    modules=$(dirname "$(realpath apps/server/node_modules/sharp)"); \
    to=/app/apps/server/node_modules; \
    platform="linux-$(node -p process.arch)"; \
    mkdir -p "$to/sharp" "$to/@img"; \
    cp -R "$modules/sharp/package.json" "$modules/sharp/LICENSE" "$modules/sharp/dist" "$to/sharp/"; \
    cp -RL "$modules/detect-libc" "$modules/semver" "$to/"; \
    for package in colour "sharp-$platform" "sharp-libvips-$platform"; do \
      cp -RL "$modules/@img/$package" "$to/@img/"; \
    done; \
    find "$to" -name '*.d.*ts' -delete -o -name '*.d.ts' -delete

FROM node
LABEL org.opencontainers.image.title="Lucerna" \
      org.opencontainers.image.description="Self-hosted virtual tabletop for D&D 5e (2014)" \
      org.opencontainers.image.source="https://github.com/imprudent-coding/lucerna" \
      org.opencontainers.image.licenses="AGPL-3.0-only"

# The package managers of the base image are not needed to run.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
      /usr/local/bin/corepack /usr/local/bin/npm /usr/local/bin/npx \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    && install -d -o 1000 -g 1000 /data

WORKDIR /app
COPY --from=build /app ./

ENV NODE_ENV=production
USER 1000:1000
VOLUME /data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=1s CMD \
  ["node", "-e", "fetch(`http://127.0.0.1:${process.env.LUCERNA_PORT || 3000}/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

# Without a shell in between, so that Node gets the signal of `docker stop`.
CMD ["node", "apps/server/dist/main.js"]

# Given by .github/workflows/release.yml. Last, so that they do not rebuild the layers above.
ARG VERSION=unreleased REVISION=unknown
LABEL org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.revision="$REVISION"
