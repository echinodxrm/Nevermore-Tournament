# NEVERMORE — сайт и Mini App (Next.js standalone). Сборка: docker build -t nevermore-web --build-arg NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co .
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi

FROM node:22-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Публичный URL Supabase встраивается в сборку (CSP в middleware и next/image)
ARG NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
COPY --from=builder --chown=app:app /app/public ./public
COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY --from=builder --chown=app:app /app/.next/static ./.next/static
# sharp (логотипы и баннеры, SEC-9) грузит нативный модуль платформы динамически — трассировка
# standalone его не находит, поэтому пакеты копируются явно из установленных зависимостей (linuxmusl-x64)
COPY --from=deps --chown=app:app /app/node_modules/sharp ./node_modules/sharp
COPY --from=deps --chown=app:app /app/node_modules/@img ./node_modules/@img
COPY --from=deps --chown=app:app /app/node_modules/detect-libc ./node_modules/detect-libc
COPY --from=deps --chown=app:app /app/node_modules/semver ./node_modules/semver
# Отрисовка таблиц-картинок (нативный модуль под musl ставится npm автоматически)
COPY --from=deps --chown=app:app /app/node_modules/@napi-rs ./node_modules/@napi-rs
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]
