# TGBOT — Telegram-бот Nevermore. Node 22 запускает TypeScript напрямую (снятие типов), сборки нет.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --no-audit --no-fund; else npm install --omit=dev --no-audit --no-fund; fi
COPY src ./src
RUN addgroup -S bot && adduser -S bot -G bot
USER bot
EXPOSE 8080 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO- http://127.0.0.1:8081/health || exit 1
# SIGTERM → бот доводит текущую задачу, освобождает аренду и выходит
STOPSIGNAL SIGTERM
CMD ["node", "--disable-warning=ExperimentalWarning", "src/main.ts"]
