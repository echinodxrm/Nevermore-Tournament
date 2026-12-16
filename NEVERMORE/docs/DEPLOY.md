# Запуск на сервере: с нуля до работающего сайта

Сервер: Ubuntu 24.04, от 2 vCPU и 4 ГБ RAM (рекомендуется 4 vCPU / 8 ГБ). Лучше в одном регионе
с проектом Supabase (например, оба во Франкфурте) — так страницы открываются быстрее всего.
Сервер не в России: у части российских провайдеров домены Supabase недоступны.

Команды выполняются от root (или через `sudo`). Значения в `<угловых скобках>` замените своими.

## 0. До начала

- [ ] **Смените все ключи, которые где-либо публиковались** (чат, скриншоты, архивы):
  Supabase → Project Settings → API → перевыпустить secret key; @BotFather → `/revoke` → новый токен;
  новые `SESSION_SECRET` и `INTERNAL_API_SECRET` (`openssl rand -base64 48`).
- [ ] Домен куплен, в DNS две A-записи на IP сервера: `<домен>` и `www.<домен>`.
- [ ] Миграция `NEVERMORE/supabase/supabase_migration.sql` выполнена в Supabase → SQL Editor
      («Run without RLS» — RLS включает сама миграция).

## 1. Подготовка сервера

```bash
apt update && apt -y upgrade
apt -y install unzip ufw
# Брандмауэр: снаружи только SSH и веб
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
# Docker (официальный установщик)
curl -fsSL https://get.docker.com | sh
docker compose version
```

## 2. HTTPS: Caddy

```bash
apt -y install debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt update && apt -y install caddy
mkdir -p /var/log/caddy && chown caddy:caddy /var/log/caddy
```

Конфиг — после того как файлы проекта будут на сервере (шаг 3):

```bash
cp /opt/nevermore/NEVERMORE/deploy/Caddyfile /etc/caddy/Caddyfile
sed -i 's/nevermore.example.com/<домен>/g' /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy
```

Сертификат Caddy получит сам при первом заходе на `https://<домен>`.

## 3. Файлы проекта и окружение

С компьютера загрузите архив поставки на сервер:

```powershell
scp E:\путь\к\nevermore-xxx.zip root@<IP>:/root/
```

На сервере — первая установка:

```bash
mkdir -p /opt/nevermore && unzip -q /root/nevermore-xxx.zip -d /opt/nevermore
cd /opt/nevermore/NEVERMORE && cp .env.example .env && chmod 600 .env && nano .env
cd /opt/nevermore/TGBOT && cp .env.example .env && chmod 600 .env && nano .env
```

Обязательно для сервера:

| Переменная | Сайт (`NEVERMORE/.env`) | Бот (`TGBOT/.env`) |
|---|---|---|
| `APP_BASE_URL` | `https://<домен>` | `https://<домен>` |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | новые значения | те же |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | новый токен | тот же |
| `INTERNAL_API_SECRET` | новый | **тот же**, что у сайта |
| `SESSION_SECRET` | новый | — |
| `TRUST_PROXY_HEADERS` | `true` | — |
| `TMA_SHORT_NAME` | как в BotFather | тот же |

## 4. Запуск

```bash
cd /opt/nevermore/NEVERMORE && docker compose up -d --build   # первая сборка — 3–6 минут
cd /opt/nevermore/TGBOT && docker compose up -d --build
curl -s http://127.0.0.1:3000/api/health     # {"ok":true,"db":"ok",…}
curl -s http://127.0.0.1:8081/health         # бот жив
```

Владелец создаётся один раз и хранится в базе, а не на сервере: если вы уже создавали его
с домашнего компьютера (`npm run create-owner -- --username owner`), на сервере ничего делать не нужно.
Для новой базы выполните ту же команду дома — с новыми ключами Supabase в `.env`.

Откройте `https://<домен>/login`.

## 5. Telegram

- [ ] @BotFather → `/newapp` → бот → URL `https://<домен>/tma`, short name = `TMA_SHORT_NAME`.
- [ ] `/mybots` → бот → Bot Settings → Menu Button → тот же URL, текст «Турниры».
- [ ] Боту `/start`: в меню появились кнопки «Открыть приложение» и «Расписание турниров».

## 6. Обновления

С компьютера загрузите новый архив, на сервере:

```bash
bash /opt/nevermore/NEVERMORE/deploy/update.sh /root/nevermore-новый.zip
```

Скрипт сохранит `.env`, отложит прошлую версию в `/opt/nevermore.prev-…` (три последних)
и пересоберёт сайт и бота. Если в поставке новая миграция — выполните её в Supabase **до** обновления.

Откат на прошлую версию:

```bash
mv /opt/nevermore /opt/nevermore.bad && mv "$(ls -dt /opt/nevermore.prev-* | head -1)" /opt/nevermore
cd /opt/nevermore/NEVERMORE && docker compose up -d --build && cd ../TGBOT && docker compose up -d --build
```

## 7. Обслуживание

- Логи: `docker compose logs -f --tail=200` в папке сайта или бота; Caddy — `/var/log/caddy/nevermore.log`.
- Перезапуск: `docker compose restart`. Остановка: `docker compose down`.
- Обновления системы раз в месяц: `apt update && apt -y upgrade`, затем `reboot` (контейнеры поднимутся сами — `restart: unless-stopped`).
- Резервные копии: на бесплатном тарифе Supabase автоматических бэкапов нет — раз в неделю
  Supabase → Database → Backups (на Pro) или выгрузка `pg_dump` с домашнего компьютера.
- Картинки (логотипы, баннеры) сайт отдаёт со своего домена: `https://<домен>/media/…`, браузер зрителя в Supabase не обращается.
