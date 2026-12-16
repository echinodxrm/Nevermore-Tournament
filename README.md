<div align="center">

<img src="NEVERMORE/public/brand/nevermore-logo-256.png" alt="Nevermore" width="128" height="128">

# Nevermore

**Платформа для турниров PUBG Mobile: сайт, панель организатора, Telegram Mini App и бот.**

![Next.js](https://img.shields.io/badge/Next.js-14-000000?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-CSS-06B6D4?logo=tailwindcss&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?logo=supabase&logoColor=white)
![Node](https://img.shields.io/badge/Node-22-339933?logo=nodedotjs&logoColor=white)
![Telegram](https://img.shields.io/badge/Telegram-Bot%20%2B%20Mini%20App-26A5E4?logo=telegram&logoColor=white)

</div>

---

## О проекте

Nevermore закрывает весь цикл турнира: организатор создаёт турнир и стадии, команды регистрируются, игроки видят расписание и таблицы, результаты автоматически публикуются в Telegram, а зрителю остаётся открыть сайт или Mini App.

Проект состоит из двух частей с общей базой данных:

| Папка | Что это | Стек |
|---|---|---|
| [`NEVERMORE/`](NEVERMORE) | Публичный сайт, панель управления, Telegram Mini App, API | Next.js 14 (App Router), TypeScript, Tailwind CSS, Supabase |
| [`TGBOT/`](TGBOT) | Telegram-бот: команды организаторов, очередь отправки, регистрация, бэкапы | Node.js 22, TypeScript |

Сайт никогда не вызывает Telegram API напрямую: он ставит задачи в очередь `bot_outbox` в базе, а бот забирает их и отправляет. Так сайт остаётся быстрым, а сбой Telegram не ломает турнир.

## Возможности

**Для организаторов**
- Турниры, стадии, группы, слоты; библиотека команд с проверкой дублей и логотипами.
- Результаты игр: ручной ввод с черновиком, ревизиями и откатом, импорт из Excel, CSV и ссылки на Google Таблицу, экспорт в CSV.
- Очки, тай-брейки, судьи и помощники, жалобы на результаты, роли и права.
- Шаблоны таблиц и картинок итогов, свои шрифты с проверкой кириллицы; быстрая картинка результатов через Claude Haiku.
- Быстрое создание турнира и перенос из текста объявления (сайт, Mini App и бот: `/newtour`, `/transfer`, `/reglink`).
- Оплаты слотов с чеками, рассылки, реклама (баннер + ссылка, место выбирает владелец).

**Для игроков и зрителей**
- Каталог турниров: идут, регистрация, ждут итогов, прошедшие; живые таблицы групп.
- Telegram Mini App: главная игрока, часы, выбор часового пояса, регистрация, билет команды.
- Вход на сайт через бота, местное время рядом с МСК.
- Новогодний адвент: календарь, значки, промокоды, проверяемый розыгрыш.

**Telegram-бот**
- Привязка организатора (`/link`), тимлисты (`/teamlist`), итоги (`/results`), ID и пароли лобби (`/id`), приём пруфов и автоматическая регистрация (`/proof`, `/autoreg`).
- Личное сообщение капитану после регистрации (в боте или ссылкой на чат капитана, по выбору).
- Очередь с приоритетами, склейкой, паузами по чатам и аварийными выключателями.
- Ежедневный бэкап базы: файл сохраняется в папку и приходит владельцу в Telegram.

**Оформление**
- Сезонные темы (Новый год, 14 февраля, Наурыз, Пасха, Хэллоуин): вручную или по датам, маскот загружается владельцем.

## Архитектура

```
 Зритель / организатор ──► Сайт и панель (Next.js) ──┐
 Telegram Mini App ──────► API сайта                  ├──► Supabase (PostgreSQL + Storage)
                                                      │          ▲
                       Telegram ◄── Бот (Node 22) ────┘──────────┘
                                    очередь bot_outbox
```

- Один идемпотентный файл миграции: [`NEVERMORE/supabase/supabase_migration.sql`](NEVERMORE/supabase/supabase_migration.sql); его можно выполнять повторно.
- Доступ к данным только через сервер; у таблиц включён RLS, ключ `service_role` в браузер не попадает.
- Подробности: [`ARCHITECTURE.md`](NEVERMORE/docs/ARCHITECTURE.md), [`SECURITY.md`](NEVERMORE/docs/SECURITY.md).

## Быстрый старт

Нужны Node.js 22+ и проект в [Supabase](https://supabase.com).

```bash
# 1. База: Supabase → SQL Editor → выполнить NEVERMORE/supabase/supabase_migration.sql

# 2. Сайт
cd NEVERMORE
cp .env.example .env          # заполнить ключи Supabase и секреты
npm install
node --env-file=.env scripts/create-owner.script.ts --username owner
npm run dev                   # http://localhost:3000

# 3. Бот (в другом терминале)
cd TGBOT
cp .env.example .env          # токен бота, ключи Supabase, тот же INTERNAL_API_SECRET
npm install
npm start
```

Для продакшена: `npm run build`, затем `npm start`. Порядок запуска и проверки перед открытием для людей: [`LAUNCH_CHECKLIST.md`](NEVERMORE/docs/LAUNCH_CHECKLIST.md).

## Проверки

```bash
# сайт
npm run typecheck && npm run lint && npm test
npm run test:db      # интеграционные тесты на PostgreSQL (нужны bash и psql)

# бот
npx tsc --noEmit && npm run check
```

## Структура

```
NEVERMORE/
  src/app/         страницы сайта, панель, Mini App, API
  src/features/    предметные модули (турниры, слоты, результаты, адвент, реклама, темы…)
  src/lib/         безопасность, i18n, клиенты
  supabase/        миграция базы
  tests/           юнит- и SQL-тесты
  docs/            архитектура, безопасность, чек-лист запуска
  import/          планы переноса турниров (структура без количества команд)
TGBOT/
  src/             команды, очередь, регистрация, бэкапы
  tests/
```

## Безопасность

- Секреты (`.env`, ключи Supabase, токен бота) в репозиторий не попадают; образцы лежат в `.env.example`.
- Входные данные проверяются zod-схемами, ссылки принимаются только по `https://`.
- Подпись `initData` Mini App, HMAC между сайтом и ботом, CSP и защитные заголовки, ограничение частоты запросов.
- Если ключи где-то публиковались, перевыпустите их до запуска.

## Документация

- [`NEVERMORE/README.md`](NEVERMORE/README.md): команды сайта и история этапов
- [`TGBOT/README.md`](TGBOT/README.md): команды и настройка бота
- [`NEVERMORE/docs/`](NEVERMORE/docs): архитектура, безопасность, чек-лист запуска

## Лицензия

Лицензия пока не выбрана: код закрыт, все права сохранены за автором.
