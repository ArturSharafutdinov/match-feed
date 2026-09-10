FROM node:24-slim

# better-sqlite3 собирается из исходников — нужен компилятор.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN corepack enable

COPY pnpm-workspace.yaml package.json ./
COPY apps/server/package.json apps/server/
RUN pnpm install --filter server --frozen-lockfile=false

COPY apps/server apps/server

ENV DB_PATH=/data/app.db
VOLUME /data
EXPOSE 3001

CMD ["pnpm", "--filter", "server", "start"]
