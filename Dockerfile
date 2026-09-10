# Версия pnpm берётся из поля packageManager в package.json — corepack иначе
# поставит последнюю, а лок-файл собран другой.

# --- Сборка фронта -----------------------------------------------------------
FROM node:24-slim AS web
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/

# pnpm по умолчанию отклоняет пакеты, опубликованные меньше суток назад. Это
# защита на этапе разрешения зависимостей, а здесь его нет: --frozen-lockfile
# ставит ровно то, что записано в лок-файле, вместе с хэшами целостности. Без
# этого сборка ломалась бы всякий раз, когда любая зависимость обновилась
# накануне. Локально политика продолжает работать.
RUN printf 'minimum-release-age=0\n' > .npmrc \
    && pnpm install --filter web --frozen-lockfile \
    && rm .npmrc

COPY apps/web apps/web
RUN pnpm --filter web build

# --- Зависимости сервера -----------------------------------------------------
# better-sqlite3 собирается из исходников, поэтому компилятор нужен здесь —
# в финальный образ он не попадёт.
FROM node:24-slim AS deps
WORKDIR /app
RUN corepack enable \
    && apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/server/package.json apps/server/

# Плоский node_modules без симлинков — иначе дерево не перенести в другой слой.
RUN printf 'minimum-release-age=0\n' > .npmrc \
    && pnpm install --filter server --prod --frozen-lockfile --node-linker=hoisted \
    && rm .npmrc

# --- Итоговый образ ----------------------------------------------------------
FROM node:24-slim
WORKDIR /app
# 0.0.0.0 обязателен: на петле проброшенный наружу порт недоступен.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 DB_PATH=/data/app.db

# Из слоя зависимостей приезжают только node_modules и манифесты — исходников
# сервера там нет, поэтому следующий COPY их не перетрёт.
COPY --from=deps /app ./
COPY apps/server apps/server
COPY --from=web /app/apps/web/dist apps/web/dist

# Сервер пишет только в каталог с базой, он же единственный том.
RUN mkdir -p /data && chown -R node:node /data /app
USER node

EXPOSE 3001
CMD ["node_modules/.bin/tsx", "apps/server/src/index.ts"]
