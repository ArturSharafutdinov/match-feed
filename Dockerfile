# The pnpm version comes from the packageManager field of package.json:
# corepack would otherwise take the latest, which did not write the lockfile.

# --- Web build -----------------------------------------------------------------
FROM node:24-slim AS web
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/

# A minimum release age (on by default in newer pnpm) guards dependency
# resolution. --frozen-lockfile resolves nothing: it installs exactly what the
# lockfile records, with integrity hashes. Without switching the age check off,
# the build could fail whenever a dependency was updated the day before.
RUN printf 'minimum-release-age=0\n' > .npmrc \
    && pnpm install --filter web --frozen-lockfile \
    && rm .npmrc

COPY shared shared
COPY apps/web apps/web
RUN pnpm --filter web build

# --- Server dependencies -------------------------------------------------------
# The compiler is for a better-sqlite3 build without a prebuilt binary; it does not
# reach the final image.
FROM node:24-slim AS deps
WORKDIR /app
RUN corepack enable \
    && apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/server/package.json apps/server/

# A flat node_modules without symlinks, or the tree cannot be copied to another stage.
RUN printf 'minimum-release-age=0\n' > .npmrc \
    && pnpm install --filter server --prod --frozen-lockfile --node-linker=hoisted \
    && rm .npmrc

# --- Final image ---------------------------------------------------------------
FROM node:24-slim
WORKDIR /app
# 0.0.0.0 is required: a published port cannot reach the loopback interface.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 DB_PATH=/data/app.db

# The dependency stage brings node_modules and manifests only, no server sources,
# so the next COPY overwrites nothing.
COPY --from=deps /app ./
COPY shared shared
COPY apps/server apps/server
COPY --from=web /app/apps/web/dist apps/web/dist

# The server writes only to the database directory, which is the only volume.
RUN mkdir -p /data && chown -R node:node /data /app
USER node

EXPOSE 3001
CMD ["node_modules/.bin/tsx", "apps/server/src/index.ts"]
