# syntax=docker/dockerfile:1.7
#
# Образ приложения Gastromania (Next.js, режим standalone). ЧЕРНОВИК: образ
# ещё ни разу не собирался в Docker (на машине разработки Docker нет); его
# шаги проверены только вручную по документации Next.js и пробной сборкой
# `NEXT_OUTPUT=standalone npm run build` вне контейнера.
#
# Не привязан к облаку: только публичные образы и переменные окружения.
#
# Сборка (из корня проекта):
#   docker compose --env-file deploy/env/app.env build app
#
# ВАЖНО: NEXT_PUBLIC_* вшиваются в JS при сборке (документация Next.js,
# «Environment Variables»). Один образ = одно окружение: для другого адреса
# Supabase образ нужно собрать заново.

ARG NODE_VERSION=22

# ---------- 1. зависимости ----------
FROM node:${NODE_VERSION}-alpine AS deps
# libc6-compat нужен части нативных модулей (в т.ч. sharp) на Alpine.
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---------- 2. сборка ----------
FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
# Дополнительные адреса, на которые ещё могут указывать ссылки на фото в
# базе (например, прежний облачный проект на время переезда).
ARG IMAGE_EXTRA_ORIGINS=""

ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    IMAGE_EXTRA_ORIGINS=$IMAGE_EXTRA_ORIGINS \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1

# Секретов (service_role, ключи iiko, CRON_SECRET) на этапе сборки нет и быть
# не должно: они подаются только при запуске контейнера.
RUN npm run build

# ---------- 3. запуск ----------
FROM node:${NODE_VERSION}-alpine AS runner
RUN apk add --no-cache libc6-compat
WORKDIR /app

# Идентификатор сборки для проверки версии (необязательно, например git sha).
ARG APP_VERSION=""
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    APP_VERSION=$APP_VERSION

# Непривилегированный пользователь. Каталог кеша создаётся заранее и
# принадлежит ему: на нём монтируется постоянный том, и Docker скопирует
# владельца при первом создании тома.
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs \
 && mkdir -p /app/.next/cache && chown -R nextjs:nodejs /app

COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=build --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000

# Проверка «живости»: адрес не требует авторизации и не ходит во внешние
# сервисы (см. app/api/health/route.ts). start-period покрывает холодный
# старт Next.js.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

# Корректное завершение: Next.js ловит SIGTERM и дорабатывает активные
# запросы (документация Next.js, «after»: рекомендуется 10–30 секунд).
CMD ["node", "server.js"]
