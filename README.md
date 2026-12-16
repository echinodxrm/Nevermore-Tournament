<div align="center">

<img src="NEVERMORE/public/brand/nevermore-logo-256.png" alt="Nevermore" width="128" height="128">

# Nevermore

**A platform for PUBG Mobile tournaments: public website, organizer panel, Telegram Mini App and bot.**

![Next.js](https://img.shields.io/badge/Next.js-14-000000?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-CSS-06B6D4?logo=tailwindcss&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?logo=supabase&logoColor=white)
![Node](https://img.shields.io/badge/Node-22-339933?logo=nodedotjs&logoColor=white)
![Telegram](https://img.shields.io/badge/Telegram-Bot%20%2B%20Mini%20App-26A5E4?logo=telegram&logoColor=white)

</div>

---

## About

Nevermore covers the whole tournament cycle: organizers create tournaments and stages, teams register, players see schedules and standings, results are published to Telegram automatically, and viewers just open the website or the Mini App.

The project has two parts that share one database:

| Folder | What it is | Stack |
|---|---|---|
| [`NEVERMORE/`](NEVERMORE) | Public website, management panel, Telegram Mini App, API | Next.js 14 (App Router), TypeScript, Tailwind CSS, Supabase |
| [`TGBOT/`](TGBOT) | Telegram bot: organizer commands, send queue, registration, backups | Node.js 22, TypeScript |

The website never calls the Telegram API directly. It puts jobs into the `bot_outbox` queue in the database, and the bot picks them up and sends them. This keeps the site fast, and a Telegram outage does not break a tournament.

## Features

**For organizers**
- Tournaments, stages, groups and slots; a team library with duplicate checks and logos.
- Game results: manual entry with drafts, revisions and rollback; import from Excel, CSV or a Google Sheets link; CSV export.
- Points, tiebreakers, judges and assistants, result disputes, roles and permissions.
- Standings and result-image templates, custom fonts with Cyrillic checks; fast result images via Claude Haiku.
- Quick tournament creation and transfer from an announcement text (website, Mini App and bot: `/newtour`, `/transfer`, `/reglink`).
- Slot payments with receipts, broadcasts, ads (banner + link, placement chosen by the owner).

**For players and viewers**
- Tournament catalog: live, registration, awaiting results, past; live group standings.
- Telegram Mini App: player home, clock, timezone picker, registration, team ticket.
- Website login through the bot, local time shown next to MSK.
- New Year advent: calendar, badges, promo codes, a verifiable prize draw.

**Telegram bot**
- Organizer linking (`/link`), team lists (`/teamlist`), results (`/results`), lobby IDs and passwords (`/id`), proof intake and automatic registration (`/proof`, `/autoreg`).
- A direct message to the captain after registration (in the bot, or a link to the captain chat, as the captain chooses).
- Queue with priorities, message merging, per-chat pauses and emergency switches.
- Daily database backup: the file is saved to a folder and sent to the owner in Telegram.

**Look and feel**
- Seasonal themes (New Year, Valentine's Day, Nauryz, Easter, Halloween): manual or by dates, with a mascot uploaded by the owner.

## Architecture

```
 Viewer / organizer ──► Website and panel (Next.js) ──┐
 Telegram Mini App ───► Website API                    ├──► Supabase (PostgreSQL + Storage)
                                                       │          ▲
                       Telegram ◄── Bot (Node 22) ─────┘──────────┘
                                    bot_outbox queue
```

- One idempotent migration file: [`NEVERMORE/supabase/supabase_migration.sql`](NEVERMORE/supabase/supabase_migration.sql); it is safe to run repeatedly.
- Data is accessed only through the server; row-level security is enabled on tables, and the `service_role` key never reaches the browser.
- Details: [`ARCHITECTURE.md`](NEVERMORE/docs/ARCHITECTURE.md), [`SECURITY.md`](NEVERMORE/docs/SECURITY.md).

## Quick start

Requires Node.js 22+ and a [Supabase](https://supabase.com) project.

```bash
# 1. Database: Supabase → SQL Editor → run NEVERMORE/supabase/supabase_migration.sql

# 2. Website
cd NEVERMORE
cp .env.example .env          # fill in the Supabase keys and secrets
npm install
node --env-file=.env scripts/create-owner.script.ts --username owner
npm run dev                   # http://localhost:3000

# 3. Bot (in another terminal)
cd TGBOT
cp .env.example .env          # bot token, Supabase keys, the same INTERNAL_API_SECRET
npm install
npm start
```

For production: `npm run build`, then `npm start`. Launch order and pre-release checks: [`LAUNCH_CHECKLIST.md`](NEVERMORE/docs/LAUNCH_CHECKLIST.md).

## Checks

```bash
# website
npm run typecheck && npm run lint && npm test
npm run test:db      # integration tests on PostgreSQL (needs bash and psql)

# bot
npx tsc --noEmit && npm run check
```

## Structure

```
NEVERMORE/
  src/app/         website pages, panel, Mini App, API
  src/features/    domain modules (tournaments, slots, results, advent, ads, themes…)
  src/lib/         security, i18n, clients
  supabase/        database migration
  tests/           unit and SQL tests
  docs/            architecture, security, launch checklist
  import/          tournament transfer plans (structure only, no team counts)
TGBOT/
  src/             commands, queue, registration, backups
  tests/
```

## Security

- Secrets (`.env`, Supabase keys, the bot token) are never committed; samples live in `.env.example`.
- Input is validated with zod schemas; links are accepted only over `https://`.
- Mini App `initData` signature check, HMAC between the website and the bot, CSP and security headers, rate limiting.
- If any key was ever exposed, rotate it before launch.

## Documentation

- [`NEVERMORE/README.md`](NEVERMORE/README.md): website commands and stage history
- [`TGBOT/README.md`](TGBOT/README.md): bot commands and setup
- [`NEVERMORE/docs/`](NEVERMORE/docs): architecture, security, launch checklist

## License

No license has been chosen yet: the code is closed and all rights are reserved by the author.
