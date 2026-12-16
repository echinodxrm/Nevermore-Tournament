#!/usr/bin/env bash
# Обновление NEVERMORE + TGBOT на сервере из архива поставки.
#   sudo bash /opt/nevermore/NEVERMORE/deploy/update.sh ~/nevermore-xxx.zip
# Делает: распаковывает архив, переносит .env из текущей версии, сохраняет прошлую версию
# рядом (/opt/nevermore.prev-…, три последних), пересобирает и перезапускает сайт и бота.
# Миграцию базы скрипт НЕ запускает: выполните supabase_migration.sql в Supabase → SQL Editor.
set -euo pipefail

ZIP="${1:?Укажите путь к архиву: update.sh ~/nevermore-xxx.zip}"
ROOT=/opt/nevermore
[ -f "$ZIP" ] || { echo "Нет файла $ZIP"; exit 1; }
command -v unzip >/dev/null || { echo "Установите unzip: apt install -y unzip"; exit 1; }

TMP="$(mktemp -d /opt/nevermore.new-XXXXXX)"
trap 'rm -rf "$TMP"' ERR
unzip -q "$ZIP" -d "$TMP"

for app in NEVERMORE TGBOT; do
  [ -d "$TMP/$app" ] || { echo "В архиве нет папки $app"; exit 1; }
  if [ -f "$ROOT/$app/.env" ]; then
    cp -p "$ROOT/$app/.env" "$TMP/$app/.env"
  else
    echo "Внимание: нет $ROOT/$app/.env — создайте его из .env.example до запуска"
  fi
  chmod 600 "$TMP/$app/.env" 2>/dev/null || true
done

if [ -d "$ROOT" ]; then
  mv "$ROOT" "$ROOT.prev-$(date +%Y%m%d-%H%M%S)"
fi
mv "$TMP" "$ROOT"
trap - ERR
# Храним три прошлые версии для быстрого отката
ls -dt "$ROOT".prev-* 2>/dev/null | tail -n +4 | xargs -r rm -rf

for app in NEVERMORE TGBOT; do
  if [ -f "$ROOT/$app/.env" ]; then
    echo "→ $app: сборка и запуск"
    (cd "$ROOT/$app" && docker compose up -d --build --remove-orphans)
  fi
done
docker image prune -f >/dev/null

echo "Готово. Проверка: curl -s http://127.0.0.1:3000/api/health && curl -s http://127.0.0.1:8081/health"
echo "Откат: sudo mv $ROOT $ROOT.bad && sudo mv \$(ls -dt $ROOT.prev-* | head -1) $ROOT && пересобрать оба сервиса"
