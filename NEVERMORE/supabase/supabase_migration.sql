-- =====================================================================
-- NEVERMORE — единая идемпотентная миграция (этапы 1–3)
-- =====================================================================
-- Применение: Supabase → SQL Editor → выполнить файл целиком. Повторный
-- запуск безопасен: объекты создаются через IF NOT EXISTS / CREATE OR
-- REPLACE, ограничения и колонки добавляются через ALTER только если их нет.
--
-- Модель доступа (SEC-16): RLS включён на всех таблицах, политик для
-- anon/authenticated нет, их права отозваны. Работает только service_role
-- (сервер сайта и бот). RPC — SECURITY DEFINER + search_path = ''.
--
-- Следующие этапы дописывают этот же файл: новые таблицы через
-- CREATE TABLE IF NOT EXISTS, изменения существующих — через ALTER TABLE.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Расширения
-- ---------------------------------------------------------------------
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 0.1. Удаление прототипной схемы (только если она обнаружена)
-- ---------------------------------------------------------------------
-- Владелец проекта подтвердил: данные прототипа не сохраняются, база
-- строится с нуля. Удаление срабатывает ТОЛЬКО на старой форме таблиц
-- (нет колонок новой схемы), поэтому повторный запуск ничего не удаляет.
do $$
begin
  if to_regclass('public.tournaments') is not null
     and not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'tournaments' and column_name = 'slug') then
    drop table if exists public.group_slots, public.matches, public.groups, public.stages,
                         public.teams, public.tournaments cascade;
    raise notice 'nevermore: удалена прототипная схема турниров';
  end if;
  if to_regclass('public.app_users') is not null
     and not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'app_users' and column_name = 'session_version') then
    drop table if exists public.app_users cascade;
    raise notice 'nevermore: удалена прототипная таблица app_users';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Перечисления
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'app_role') then
    create type public.app_role as enum ('owner', 'organizer', 'judge', 'assistant');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'staff_role') then
    create type public.staff_role as enum ('judge', 'assistant');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'publish_status') then
    create type public.publish_status as enum ('draft', 'published');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'tournament_status') then
    create type public.tournament_status as enum ('upcoming', 'live', 'finished');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'stage_status') then
    create type public.stage_status as enum ('registration', 'confirmation', 'running', 'finished');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'group_status') then
    create type public.group_status as enum ('draft', 'collecting', 'confirming', 'ready', 'running', 'finished');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'match_status') then
    create type public.match_status as enum ('scheduled', 'live', 'finished', 'postponed');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'slot_source') then
    create type public.slot_source as enum ('qualified', 'manual', 'replacement', 'reserve');
  end if;
end $$;
-- Этап 8: роль «менеджер» (регистрация, слоты, тимлист, чаты, рассылки — без результатов)
alter type public.app_role add value if not exists 'manager';
alter type public.staff_role add value if not exists 'manager';

-- ---------------------------------------------------------------------
-- 2. Общая триггерная функция updated_at
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Доступ: пользователи, сессии, попытки входа
-- ---------------------------------------------------------------------
create table if not exists public.app_users (
  id                      uuid primary key default gen_random_uuid(),
  username                text not null,
  password_hash           text not null,
  role                    public.app_role not null,
  display_name            text,
  is_active               boolean not null default true,
  subscription_expires_at timestamptz,
  session_version         integer not null default 1,
  created_by              uuid references public.app_users(id) on delete set null,
  last_login_at           timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint app_users_username_format check (username ~ '^[a-z0-9_.-]{3,32}$'),
  constraint app_users_password_hash_format check (password_hash ~ '^[0-9a-f]{32}:[0-9a-f]{128}$'),
  constraint app_users_session_version_positive check (session_version >= 1),
  constraint app_users_display_name_len check (display_name is null or char_length(display_name) <= 64)
);
create unique index if not exists app_users_username_ci_uidx on public.app_users (lower(username));
create index if not exists app_users_created_by_idx on public.app_users (created_by);
create index if not exists app_users_subscription_idx on public.app_users (subscription_expires_at) where role = 'organizer';

create table if not exists public.app_sessions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.app_users(id) on delete cascade,
  token_hash      text not null,
  session_version integer not null,
  expires_at      timestamptz not null,
  user_agent      text,
  ip              text,
  created_at      timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  revoked_at      timestamptz,
  constraint app_sessions_token_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint app_sessions_user_agent_len check (user_agent is null or char_length(user_agent) <= 512)
);
create unique index if not exists app_sessions_token_hash_uidx on public.app_sessions (token_hash);
create index if not exists app_sessions_user_idx on public.app_sessions (user_id, revoked_at);
create index if not exists app_sessions_expires_idx on public.app_sessions (expires_at);

create table if not exists public.login_attempts (
  id           bigint generated always as identity primary key,
  username_key text not null,
  ip           text not null,
  success      boolean not null,
  created_at   timestamptz not null default clock_timestamp()
);
create index if not exists login_attempts_pair_idx on public.login_attempts (username_key, ip, created_at desc);
create index if not exists login_attempts_ip_idx on public.login_attempts (ip, created_at desc);
create index if not exists login_attempts_created_idx on public.login_attempts (created_at);

-- ---------------------------------------------------------------------
-- 4. Telegram: реестр пользователей, привязка организаторов, коды
-- ---------------------------------------------------------------------
create table if not exists public.tg_users (
  telegram_user_id bigint primary key,
  last_username    text,
  first_name       text,
  started_bot      boolean not null default false,
  blocked_bot      boolean not null default false,
  first_seen_at    timestamptz not null default now(),
  last_seen_at     timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint tg_users_id_positive check (telegram_user_id > 0),
  constraint tg_users_username_format check (last_username is null or last_username ~ '^[A-Za-z0-9_]{4,32}$')
);
create index if not exists tg_users_username_ci_idx on public.tg_users (lower(last_username));

create table if not exists public.tg_organizers (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.app_users(id) on delete cascade,
  telegram_user_id bigint not null,
  linked_at        timestamptz not null default now(),
  constraint tg_organizers_id_positive check (telegram_user_id > 0)
);
create unique index if not exists tg_organizers_user_uidx on public.tg_organizers (user_id);
create unique index if not exists tg_organizers_tg_uidx on public.tg_organizers (telegram_user_id);

create table if not exists public.tg_link_codes (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references public.app_users(id) on delete cascade,
  code_hash               text not null,
  expires_at              timestamptz not null,
  consumed_at             timestamptz,
  consumed_by_telegram_id bigint,
  created_at              timestamptz not null default now(),
  constraint tg_link_codes_hash_format check (code_hash ~ '^[0-9a-f]{64}$')
);
create unique index if not exists tg_link_codes_hash_uidx on public.tg_link_codes (code_hash);
create index if not exists tg_link_codes_user_idx on public.tg_link_codes (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- 5. Mini App: сессии и профиль игрока
-- ---------------------------------------------------------------------
create table if not exists public.tma_sessions (
  id               uuid primary key default gen_random_uuid(),
  telegram_user_id bigint not null,
  token_hash       text not null,
  expires_at       timestamptz not null,
  user_agent       text,
  created_at       timestamptz not null default now(),
  revoked_at       timestamptz,
  constraint tma_sessions_token_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint tma_sessions_id_positive check (telegram_user_id > 0)
);
create unique index if not exists tma_sessions_token_hash_uidx on public.tma_sessions (token_hash);
create index if not exists tma_sessions_tg_idx on public.tma_sessions (telegram_user_id, expires_at);

create table if not exists public.player_profiles (
  telegram_user_id      bigint primary key references public.tg_users(telegram_user_id) on delete cascade,
  game_nick             text,
  pubg_id               text,
  timezone              text not null default 'Europe/Moscow',
  public_display_name   text,
  notifications_enabled boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint player_profiles_nick_len check (game_nick is null or char_length(game_nick) between 1 and 32),
  constraint player_profiles_pubg_id_format check (pubg_id is null or pubg_id ~ '^[0-9]{5,15}$'),
  constraint player_profiles_display_len check (public_display_name is null or char_length(public_display_name) between 1 and 32),
  constraint player_profiles_tz_len check (char_length(timezone) between 1 and 64)
);

-- ---------------------------------------------------------------------
-- 6. Внутренний API: защита от повторов (SEC-7)
-- ---------------------------------------------------------------------
create table if not exists public.internal_api_nonces (
  nonce      text primary key,
  created_at timestamptz not null default now(),
  constraint internal_api_nonces_format check (nonce ~ '^[A-Za-z0-9_-]{16,64}$')
);
create index if not exists internal_api_nonces_created_idx on public.internal_api_nonces (created_at);

-- ---------------------------------------------------------------------
-- 7. Турниры, персонал, аудит
-- ---------------------------------------------------------------------
create table if not exists public.tournaments (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references public.app_users(id) on delete restrict,
  slug             text not null,
  title            text not null,
  description      text not null default '',
  banner_path      text,
  publish_status   public.publish_status not null default 'draft',
  is_visible       boolean not null default false,
  status           public.tournament_status not null default 'upcoming',
  starts_at        timestamptz,
  ends_at          timestamptz,
  prize_text       text,
  format_text      text,
  autopost_enabled boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint tournaments_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  constraint tournaments_title_len check (char_length(title) between 2 and 120),
  constraint tournaments_description_len check (char_length(description) <= 4000),
  constraint tournaments_dates_order check (starts_at is null or ends_at is null or ends_at >= starts_at)
);
create unique index if not exists tournaments_slug_uidx on public.tournaments (slug);
create index if not exists tournaments_owner_idx on public.tournaments (owner_id, created_at desc);
create index if not exists tournaments_public_idx on public.tournaments (publish_status, is_visible, starts_at);

create table if not exists public.tournament_staff (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  user_id       uuid not null references public.app_users(id) on delete cascade,
  role          public.staff_role not null,
  permissions   text[] not null default '{}',
  created_by    uuid references public.app_users(id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint tournament_staff_permissions_known check (
    permissions <@ array['results.edit', 'slots.edit', 'proofs.review', 'disputes.review',
                         'lobby.edit', 'roster.replace', 'telegram.publish']::text[]
  )
);
create unique index if not exists tournament_staff_pair_uidx on public.tournament_staff (tournament_id, user_id);
create index if not exists tournament_staff_user_idx on public.tournament_staff (user_id);

create table if not exists public.audit_log (
  id               bigint generated always as identity primary key,
  actor_user_id    uuid references public.app_users(id) on delete set null,
  actor_role       text,
  actor_telegram_id bigint,
  action           text not null,
  object_type      text not null,
  object_id        text,
  tournament_id    uuid references public.tournaments(id) on delete set null,
  before_data      jsonb,
  after_data       jsonb,
  ip               text,
  user_agent       text,
  created_at       timestamptz not null default now(),
  constraint audit_log_action_format check (action ~ '^[a-z0-9_.]{3,64}$')
);
create index if not exists audit_log_tournament_idx on public.audit_log (tournament_id, created_at desc);
create index if not exists audit_log_actor_idx on public.audit_log (actor_user_id, created_at desc);
create index if not exists audit_log_created_idx on public.audit_log (created_at desc);

-- ---------------------------------------------------------------------
-- 8. Стадии, группы, команды, слоты, матчи
-- ---------------------------------------------------------------------
create table if not exists public.stages (
  id              uuid primary key default gen_random_uuid(),
  tournament_id   uuid not null references public.tournaments(id) on delete cascade,
  name            text not null,
  position        integer not null default 0,
  status          public.stage_status not null default 'registration',
  is_final        boolean not null default false,
  map_preset      text,
  games_count     integer not null default 1,
  points_snapshot jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint stages_name_len check (char_length(name) between 1 and 40),
  constraint stages_games_count_range check (games_count between 1 and 30),
  constraint stages_id_tournament_key unique (id, tournament_id)
);
create index if not exists stages_tournament_idx on public.stages (tournament_id, position);

create table if not exists public.groups (
  id            uuid primary key default gen_random_uuid(),
  stage_id      uuid not null,
  tournament_id uuid not null,
  name          text not null,
  position      integer not null default 0,
  capacity      integer not null default 18,
  status        public.group_status not null default 'draft',
  starts_at     timestamptz,
  map_name      text,
  banner_path   text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint groups_stage_fk foreign key (stage_id, tournament_id)
    references public.stages (id, tournament_id) on delete cascade,
  constraint groups_tournament_fk foreign key (tournament_id) references public.tournaments (id) on delete cascade,
  constraint groups_name_len check (char_length(name) between 1 and 40),
  -- capacity — ориентир для организатора, а не жёсткий лимит (решение владельца, см. ARCHITECTURE.md)
  constraint groups_capacity_range check (capacity between 1 and 100),
  constraint groups_id_stage_key unique (id, stage_id)
);
create index if not exists groups_stage_idx on public.groups (stage_id, position);
create index if not exists groups_tournament_idx on public.groups (tournament_id, starts_at);

create table if not exists public.teams (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null,
  name            text not null,
  name_normalized text not null,
  tag             text not null,
  tag_normalized  text not null,
  logo_path       text,
  note            text,
  created_by      uuid references public.app_users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint teams_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$'),
  constraint teams_name_len check (char_length(name) between 1 and 48),
  constraint teams_tag_len check (char_length(tag) between 1 and 12),
  constraint teams_note_len check (note is null or char_length(note) <= 1000)
);
create unique index if not exists teams_slug_uidx on public.teams (slug);
create unique index if not exists teams_name_normalized_uidx on public.teams (name_normalized);
create index if not exists teams_tag_normalized_idx on public.teams (tag_normalized);
create index if not exists teams_created_by_idx on public.teams (created_by);

create table if not exists public.team_aliases (
  id               uuid primary key default gen_random_uuid(),
  team_id          uuid not null references public.teams(id) on delete cascade,
  alias            text not null,
  alias_normalized text not null,
  created_at       timestamptz not null default now(),
  constraint team_aliases_len check (char_length(alias) between 1 and 48)
);
create unique index if not exists team_aliases_team_alias_uidx on public.team_aliases (team_id, alias_normalized);
create index if not exists team_aliases_alias_idx on public.team_aliases (alias_normalized);

-- Контакты капитанов: приватные данные, наружу только через панельный слой
create table if not exists public.team_captains (
  id               uuid primary key default gen_random_uuid(),
  team_id          uuid not null references public.teams(id) on delete cascade,
  telegram_user_id bigint,
  username         text,
  is_primary       boolean not null default false,
  created_at       timestamptz not null default now(),
  constraint team_captains_contact_present check (telegram_user_id is not null or username is not null),
  constraint team_captains_username_format check (username is null or username ~ '^[A-Za-z0-9_]{4,32}$'),
  constraint team_captains_tg_positive check (telegram_user_id is null or telegram_user_id > 0)
);
create index if not exists team_captains_team_idx on public.team_captains (team_id);
create unique index if not exists team_captains_primary_uidx on public.team_captains (team_id) where is_primary;
create index if not exists team_captains_tg_idx on public.team_captains (telegram_user_id);

create table if not exists public.group_slots (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null,
  stage_id     uuid not null,
  slot_number  integer not null,
  team_id      uuid references public.teams(id) on delete set null,
  source       public.slot_source not null default 'manual',
  confirmed_at timestamptz,
  ticket_token text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint group_slots_group_fk foreign key (group_id, stage_id)
    references public.groups (id, stage_id) on delete cascade,
  -- Перевес разрешён (19/18): верхняя граница только техническая
  constraint group_slots_number_range check (slot_number between 1 and 200),
  constraint group_slots_ticket_format check (ticket_token ~ '^[0-9a-f]{32}$')
);
create unique index if not exists group_slots_group_number_uidx on public.group_slots (group_id, slot_number);
create unique index if not exists group_slots_stage_team_uidx on public.group_slots (stage_id, team_id) where team_id is not null;
create unique index if not exists group_slots_ticket_uidx on public.group_slots (ticket_token);
create index if not exists group_slots_team_idx on public.group_slots (team_id);

create table if not exists public.matches (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null,
  stage_id      uuid not null,
  group_id      uuid not null,
  game_number   integer not null default 1,
  starts_at     timestamptz not null,
  status        public.match_status not null default 'scheduled',
  map_name      text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint matches_stage_fk foreign key (stage_id, tournament_id)
    references public.stages (id, tournament_id) on delete cascade,
  constraint matches_tournament_fk foreign key (tournament_id) references public.tournaments (id) on delete cascade,
  constraint matches_group_fk foreign key (group_id, stage_id)
    references public.groups (id, stage_id) on delete cascade,
  constraint matches_game_number_range check (game_number between 1 and 30)
);
create unique index if not exists matches_group_game_uidx on public.matches (group_id, game_number);
create index if not exists matches_starts_idx on public.matches (starts_at);
create index if not exists matches_tournament_idx on public.matches (tournament_id, starts_at);
create index if not exists matches_stage_idx on public.matches (stage_id);

-- ---------------------------------------------------------------------
-- 9. Шаблоны очков (глобальный шаблон владельца + шаблоны организаторов)
-- ---------------------------------------------------------------------
create table if not exists public.points_templates (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid references public.app_users(id) on delete cascade,
  name              text not null,
  is_global_default boolean not null default false,
  placement_points  integer[] not null,
  kill_points       numeric(6,2) not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint points_templates_name_len check (char_length(name) between 1 and 60),
  constraint points_templates_places_len check (cardinality(placement_points) between 1 and 100),
  constraint points_templates_kill_points_range check (kill_points >= 0 and kill_points <= 100),
  constraint points_templates_global_owner check (not is_global_default or owner_id is null)
);
create unique index if not exists points_templates_global_uidx on public.points_templates (is_global_default) where is_global_default;
create index if not exists points_templates_owner_idx on public.points_templates (owner_id);

-- Дефолтный пресет: 1→10, 2→6, 3→5, 4→4, 5→3, 6→2, 7–9→1, 10+→0, 1 килл = 1 очко
insert into public.points_templates (owner_id, name, is_global_default, placement_points, kill_points)
select null, 'Nevermore Standard', true, array[10,6,5,4,3,2,1,1,1]::integer[], 1
where not exists (select 1 from public.points_templates where is_global_default);

-- ---------------------------------------------------------------------
-- 9а. Этап 2: настройки очков и тай-брейков турнира, расписание игр,
--     результаты с ревизиями. Изменения существующих таблиц — только через
--     ADD COLUMN IF NOT EXISTS и DO-блоки с проверкой pg_constraint.
-- ---------------------------------------------------------------------

-- Очки турнира: выбранный шаблон (для подписи) + собственные значения.
-- NULL в placement_points/kill_points = «как в глобальном шаблоне».
alter table public.tournaments add column if not exists points_template_id uuid references public.points_templates(id) on delete set null;
alter table public.tournaments add column if not exists placement_points integer[];
alter table public.tournaments add column if not exists kill_points numeric(6,2);
alter table public.tournaments add column if not exists tiebreak_order text[] not null
  default array['total', 'wwcd', 'placement_points', 'kills', 'last_game_place', 'manual']::text[];
-- Разумный максимум киллов одной команды за игру (валидация ввода, 5C)
alter table public.tournaments add column if not exists max_team_kills integer not null default 40;
create index if not exists tournaments_points_template_idx on public.tournaments (points_template_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_placement_points_valid') then
    alter table public.tournaments add constraint tournaments_placement_points_valid check (
      placement_points is null or (
        cardinality(placement_points) between 1 and 100
        and array_position(placement_points, null) is null
        and 0 <= all (placement_points) and 1000 >= all (placement_points)
      )
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tournaments_kill_points_range') then
    alter table public.tournaments add constraint tournaments_kill_points_range check (kill_points is null or (kill_points >= 0 and kill_points <= 100));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tournaments_tiebreak_valid') then
    alter table public.tournaments add constraint tournaments_tiebreak_valid check (
      cardinality(tiebreak_order) between 1 and 6
      and tiebreak_order[1] = 'total'
      and tiebreak_order <@ array['total', 'wwcd', 'placement_points', 'kills', 'last_game_place', 'manual']::text[]
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tournaments_max_team_kills_range') then
    alter table public.tournaments add constraint tournaments_max_team_kills_range check (max_team_kills between 1 and 99);
  end if;
end $$;

-- Стадия: снимок очков фиксируется при старте (5C), интервал между играми группы
alter table public.stages add column if not exists points_snapshot_at timestamptz;
alter table public.stages add column if not exists game_interval_minutes integer not null default 30;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stages_points_snapshot_object') then
    alter table public.stages add constraint stages_points_snapshot_object check (points_snapshot is null or jsonb_typeof(points_snapshot) = 'object');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stages_game_interval_range') then
    alter table public.stages add constraint stages_game_interval_range check (game_interval_minutes between 5 and 240);
  end if;
end $$;

-- Группа: дедлайн подтверждений и ручной порядок для неразрешённых ничьих (решение судьи)
alter table public.groups add column if not exists confirm_deadline timestamptz;
alter table public.groups add column if not exists manual_order uuid[] not null default '{}';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'groups_manual_order_len') then
    alter table public.groups add constraint groups_manual_order_len check (cardinality(manual_order) <= 200);
  end if;
end $$;

-- Слот: кто вписал команду (вручную — аккаунт панели; капитан через бота — NULL)
alter table public.group_slots add column if not exists added_by uuid references public.app_users(id) on delete set null;
create index if not exists group_slots_added_by_idx on public.group_slots (added_by);

-- Игра (match): время может быть ещё не назначено; состояние результатов и публикации.
-- finalized_revision — ревизия, которая показана публично; правки после неё не видны
-- зрителям, пока судья не опубликует исправление (finalize_count > 1 = «обновлено»).
alter table public.matches alter column starts_at drop not null;
alter table public.matches add column if not exists results_revision integer not null default 0;
alter table public.matches add column if not exists results_note text;
alter table public.matches add column if not exists finalized_revision integer;
alter table public.matches add column if not exists finalized_at timestamptz;
alter table public.matches add column if not exists finalize_count integer not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'matches_results_note_len') then
    alter table public.matches add constraint matches_results_note_len check (results_note is null or char_length(results_note) <= 500);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'matches_finalized_revision_valid') then
    alter table public.matches add constraint matches_finalized_revision_valid check (
      finalized_revision is null or (finalized_revision >= 1 and finalized_revision <= results_revision)
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'matches_id_group_key') then
    alter table public.matches add constraint matches_id_group_key unique (id, group_id);
  end if;
end $$;

-- Текущие результаты игры: одна строка на команду. Связь (match_id, group_id) не даёт
-- записать результат игры одной группы под видом другой.
create table if not exists public.game_results (
  id         uuid primary key default gen_random_uuid(),
  match_id   uuid not null,
  group_id   uuid not null,
  team_id    uuid not null references public.teams(id) on delete restrict,
  place      integer,
  kills      integer not null default 0,
  absent     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint game_results_match_fk foreign key (match_id, group_id)
    references public.matches (id, group_id) on delete cascade,
  constraint game_results_place_range check (place is null or place between 1 and 200),
  constraint game_results_kills_range check (kills between 0 and 99),
  constraint game_results_absent_shape check (
    (absent and place is null and kills = 0) or (not absent and place is not null)
  )
);
create unique index if not exists game_results_match_team_uidx on public.game_results (match_id, team_id);
create unique index if not exists game_results_match_place_uidx on public.game_results (match_id, place) where place is not null;
create index if not exists game_results_team_idx on public.game_results (team_id);
create index if not exists game_results_group_idx on public.game_results (group_id);

-- Ревизии результатов (5C): каждое сохранение — новая строка с полным снимком игры.
create table if not exists public.result_revisions (
  id             bigint generated always as identity primary key,
  match_id       uuid not null references public.matches(id) on delete cascade,
  tournament_id  uuid not null references public.tournaments(id) on delete cascade,
  revision       integer not null,
  kind           text not null,
  rows           jsonb not null,
  note           text,
  rolled_back_to integer,
  after_final    boolean not null default false,
  created_by     uuid references public.app_users(id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint result_revisions_kind check (kind in ('save', 'rollback')),
  constraint result_revisions_rows_array check (jsonb_typeof(rows) = 'array'),
  constraint result_revisions_revision_positive check (revision >= 1),
  constraint result_revisions_note_len check (note is null or char_length(note) <= 500)
);
create unique index if not exists result_revisions_match_rev_uidx on public.result_revisions (match_id, revision);
create index if not exists result_revisions_tournament_idx on public.result_revisions (tournament_id, created_at desc);
create index if not exists result_revisions_created_by_idx on public.result_revisions (created_by);

-- ---------------------------------------------------------------------
-- 9б. Этап 3: Telegram-привязки, очередь отправки, лобби, библиотека шапок
-- ---------------------------------------------------------------------

-- Автообновление опубликованного /teamlist при изменении слотов (5B: тумблер на группе)
alter table public.groups add column if not exists teamlist_autoupdate boolean not null default true;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'groups_id_tournament_key') then
    alter table public.groups add constraint groups_id_tournament_key unique (id, tournament_id);
  end if;
end $$;

-- Привязки тем Telegram к турниру/группе (6.1). thread_id NULL — чат без тем; уникальность
-- считает NULL как 0 (тема) и «весь турнир» как нулевой uuid (группа).
create table if not exists public.tg_chat_bindings (
  id                   uuid primary key default gen_random_uuid(),
  chat_id              bigint not null,
  thread_id            bigint,
  purpose              text not null,
  tournament_id        uuid not null references public.tournaments(id) on delete cascade,
  group_id             uuid,
  label                text,
  chat_title           text,
  is_active            boolean not null default true,
  inactive_reason      text,
  bound_by_user        uuid references public.app_users(id) on delete set null,
  bound_by_telegram_id bigint,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint tg_chat_bindings_purpose check (purpose in ('teamlist', 'lobby', 'proof', 'results', 'banner', 'general')),
  constraint tg_chat_bindings_group_fk foreign key (group_id, tournament_id) references public.groups (id, tournament_id) on delete cascade,
  constraint tg_chat_bindings_label_len check (label is null or char_length(label) <= 120),
  constraint tg_chat_bindings_title_len check (chat_title is null or char_length(chat_title) <= 255),
  constraint tg_chat_bindings_thread_positive check (thread_id is null or thread_id > 0)
);
create unique index if not exists tg_chat_bindings_uidx on public.tg_chat_bindings
  (chat_id, coalesce(thread_id, 0), purpose, tournament_id, coalesce(group_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists tg_chat_bindings_tournament_idx on public.tg_chat_bindings (tournament_id, purpose);
create index if not exists tg_chat_bindings_group_idx on public.tg_chat_bindings (group_id);
create index if not exists tg_chat_bindings_user_idx on public.tg_chat_bindings (bound_by_user);

-- Опубликованные ботом сообщения: правка «на месте» вместо нового поста (6.3, 6.4)
create table if not exists public.tg_published_messages (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null,
  object_id     uuid not null,
  binding_id    uuid references public.tg_chat_bindings(id) on delete set null,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  chat_id       bigint not null,
  thread_id     bigint,
  message_id    bigint not null,
  content_hash  text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  constraint tg_published_messages_kind check (kind in ('teamlist', 'lobby', 'results', 'banner', 'wwcd', 'general'))
);
create unique index if not exists tg_published_messages_live_uidx on public.tg_published_messages
  (kind, object_id, chat_id, coalesce(thread_id, 0)) where deleted_at is null;
create index if not exists tg_published_messages_object_idx on public.tg_published_messages (object_id, kind);
create index if not exists tg_published_messages_binding_idx on public.tg_published_messages (binding_id);
create index if not exists tg_published_messages_tournament_idx on public.tg_published_messages (tournament_id);

-- Очередь отправки (6.13). Секретов в payload нет: пароль лобби читается при отправке.
create table if not exists public.bot_outbox (
  id                    bigint generated always as identity primary key,
  kind                  text not null,
  status                text not null default 'pending',
  priority              integer not null default 50,
  payload               jsonb not null default '{}'::jsonb,
  dedupe_key            text,
  chat_id               bigint,
  tournament_id         uuid references public.tournaments(id) on delete cascade,
  recipient_telegram_id bigint,
  run_after             timestamptz not null default now(),
  first_enqueued_at     timestamptz not null default now(),
  expires_at            timestamptz,
  locked_until          timestamptz,
  locked_by             text,
  attempts              integer not null default 0,
  max_attempts          integer not null default 8,
  uncertain_attempts    integer not null default 0,
  last_error            text,
  last_http_status      integer,
  telegram_message_id   bigint,
  created_by            uuid references public.app_users(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  sent_at               timestamptz,
  constraint bot_outbox_kind_format check (kind ~ '^[a-z_]{3,40}$'),
  constraint bot_outbox_status check (status in ('pending', 'processing', 'sent', 'dead', 'expired', 'cancelled', 'superseded',
                                                 'skipped_no_binding', 'blocked_subscription', 'needs_start', 'blocked')),
  constraint bot_outbox_priority_range check (priority between 0 and 100),
  constraint bot_outbox_payload_object check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 16384),
  constraint bot_outbox_dedupe_len check (dedupe_key is null or char_length(dedupe_key) between 3 and 200),
  constraint bot_outbox_attempts_range check (attempts >= 0 and max_attempts between 1 and 50),
  constraint bot_outbox_error_len check (last_error is null or char_length(last_error) <= 500)
);
create index if not exists bot_outbox_claim_idx on public.bot_outbox (status, priority desc, run_after, created_at);
create index if not exists bot_outbox_status_run_idx on public.bot_outbox (status, run_after);
create unique index if not exists bot_outbox_dedupe_pending_uidx on public.bot_outbox (dedupe_key) where status = 'pending' and dedupe_key is not null;
create index if not exists bot_outbox_dedupe_idx on public.bot_outbox (dedupe_key);
create index if not exists bot_outbox_chat_idx on public.bot_outbox (chat_id, status);
create index if not exists bot_outbox_tournament_idx on public.bot_outbox (tournament_id, created_at desc);
create index if not exists bot_outbox_needs_start_idx on public.bot_outbox (recipient_telegram_id) where status = 'needs_start';
create index if not exists bot_outbox_created_by_idx on public.bot_outbox (created_by);

-- Журнал попыток (без секретов и без текста сообщений)
create table if not exists public.bot_outbox_events (
  id          bigint generated always as identity primary key,
  job_id      bigint not null references public.bot_outbox(id) on delete cascade,
  attempt     integer not null default 0,
  event       text not null,
  http_status integer,
  detail      text,
  created_at  timestamptz not null default now(),
  constraint bot_outbox_events_event check (event in ('enqueued', 'merged', 'claimed', 'sent', 'retry', 'dead', 'expired', 'reaped',
                                                      'possible_duplicate', 'skipped', 'blocked', 'requeued', 'superseded', 'cancelled')),
  constraint bot_outbox_events_detail_len check (detail is null or char_length(detail) <= 500)
);
create index if not exists bot_outbox_events_job_idx on public.bot_outbox_events (job_id, created_at);
create index if not exists bot_outbox_events_created_idx on public.bot_outbox_events (created_at desc);

-- Паузы по чатам переживают перезапуск бота (6.13 б)
create table if not exists public.tg_chat_throttle (
  chat_id           bigint primary key,
  next_allowed_at   timestamptz not null default now(),
  window_started_at timestamptz,
  window_count      integer not null default 0,
  paused_reason     text,
  updated_at        timestamptz not null default now()
);

-- Аварийные выключатели (SEC-28): 'global', 'tournament:<uuid>', 'kind:<тип>'
create table if not exists public.bot_queue_controls (
  scope      text primary key,
  paused     boolean not null default true,
  reason     text,
  updated_by uuid references public.app_users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint bot_queue_controls_scope check (scope = 'global' or scope ~ '^(tournament|kind):[a-z0-9_-]{1,64}$'),
  constraint bot_queue_controls_reason_len check (reason is null or char_length(reason) <= 200)
);
create index if not exists bot_queue_controls_updated_by_idx on public.bot_queue_controls (updated_by);

-- Один активный экземпляр бота (6.1): аренда с heartbeat и метриками для панели
create table if not exists public.bot_runtime_lock (
  name         text primary key,
  holder       text not null,
  acquired_at  timestamptz not null default now(),
  heartbeat_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  status       jsonb not null default '{}'::jsonb,
  constraint bot_runtime_lock_status_object check (jsonb_typeof(status) = 'object')
);

-- ID и пароль лобби (6.4): только service_role, наружу не отдаются, в логи не пишутся
create table if not exists public.lobby_credentials (
  match_id            uuid primary key references public.matches(id) on delete cascade,
  tournament_id       uuid not null references public.tournaments(id) on delete cascade,
  room_id             text not null,
  room_password       text,
  auto_delete_minutes integer,
  updated_by          uuid references public.app_users(id) on delete set null,
  updated_by_telegram bigint,
  updated_at          timestamptz not null default now(),
  published_at        timestamptz,
  constraint lobby_credentials_room_format check (room_id ~ '^[0-9A-Za-z_-]{3,32}$'),
  constraint lobby_credentials_password_len check (room_password is null or char_length(room_password) between 1 and 32),
  constraint lobby_credentials_autodelete_range check (auto_delete_minutes is null or auto_delete_minutes between 1 and 240)
);
create index if not exists lobby_credentials_tournament_idx on public.lobby_credentials (tournament_id);
create index if not exists lobby_credentials_updated_by_idx on public.lobby_credentials (updated_by);

-- Библиотека шапок турниров: файлы хранятся, пока владелец платформы их не удалит
create table if not exists public.media_assets (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null default 'tournament_header',
  path        text not null,
  width       integer,
  height      integer,
  bytes       integer,
  label       text,
  uploaded_by uuid references public.app_users(id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint media_assets_kind check (kind in ('tournament_header')),
  constraint media_assets_path_format check (path ~ '^tournaments/[0-9a-f-]{36}\.(png|webp|jpg|jpeg)$'),
  constraint media_assets_label_len check (label is null or char_length(label) <= 60)
);
create unique index if not exists media_assets_path_uidx on public.media_assets (path);
create index if not exists media_assets_kind_idx on public.media_assets (kind, created_at desc);
create index if not exists media_assets_uploaded_by_idx on public.media_assets (uploaded_by);

-- Баннеры, загруженные на этапе 2, попадают в библиотеку (повторный запуск ничего не дублирует)
insert into public.media_assets (kind, path, uploaded_by)
select distinct on (t.banner_path) 'tournament_header', t.banner_path, t.owner_id
  from public.tournaments t
 where t.banner_path ~ '^tournaments/[0-9a-f-]{36}\.(png|webp|jpg|jpeg)$'
on conflict (path) do nothing;

-- ---------------------------------------------------------------------
-- 9в. Этап 4А: новогодний адвент, вход зрителей через Telegram, кэш подписок
-- ---------------------------------------------------------------------

-- Вход на сайт через бота: браузер хранит nonce, бот подтверждает, кто нажал /start login_…
create table if not exists public.tg_login_requests (
  id               uuid primary key default gen_random_uuid(),
  nonce_hash       text not null,
  telegram_user_id bigint,
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  confirmed_at     timestamptz,
  consumed_at      timestamptz,
  constraint tg_login_requests_hash_format check (nonce_hash ~ '^[0-9a-f]{64}$'),
  constraint tg_login_requests_tg_positive check (telegram_user_id is null or telegram_user_id > 0)
);
create unique index if not exists tg_login_requests_hash_uidx on public.tg_login_requests (nonce_hash);
create index if not exists tg_login_requests_expires_idx on public.tg_login_requests (expires_at);

-- Результаты getChatMember: сайт и бот не дёргают Telegram на каждое нажатие
create table if not exists public.tg_membership_cache (
  chat_id          bigint not null,
  telegram_user_id bigint not null,
  is_member        boolean not null,
  status           text not null,
  checked_at       timestamptz not null default now(),
  primary key (chat_id, telegram_user_id),
  constraint tg_membership_cache_status_len check (char_length(status) <= 32)
);
create index if not exists tg_membership_cache_checked_idx on public.tg_membership_cache (checked_at);

-- Значки (адвент, позже — достижения). Выдаются Telegram-пользователю: у игроков нет аккаунтов панели
create table if not exists public.badges (
  id          uuid primary key default gen_random_uuid(),
  code        text not null,
  title       text not null,
  emoji       text not null default '🏅',
  description text,
  created_at  timestamptz not null default now(),
  constraint badges_code_format check (code ~ '^[a-z0-9_-]{2,40}$'),
  constraint badges_title_len check (char_length(title) between 1 and 60),
  constraint badges_emoji_len check (char_length(emoji) between 1 and 16),
  constraint badges_description_len check (description is null or char_length(description) <= 200)
);
create unique index if not exists badges_code_uidx on public.badges (code);

create table if not exists public.tg_user_badges (
  telegram_user_id bigint not null,
  badge_id         uuid not null references public.badges(id) on delete cascade,
  source           text not null default 'advent',
  granted_at       timestamptz not null default now(),
  primary key (telegram_user_id, badge_id),
  constraint tg_user_badges_tg_positive check (telegram_user_id > 0),
  constraint tg_user_badges_source check (source in ('advent', 'achievement', 'manual'))
);
create index if not exists tg_user_badges_badge_idx on public.tg_user_badges (badge_id);

-- Сезон адвента: дни считаются от starts_on по московскому времени
create table if not exists public.advent_seasons (
  id                  uuid primary key default gen_random_uuid(),
  year                integer not null,
  title               text not null default 'Новогодний адвент',
  starts_on           date not null,
  days_count          integer not null default 27,
  is_enabled          boolean not null default false,
  catch_up_days       integer not null default 0,
  fat_window_days     integer not null default 14,
  required_chats      jsonb not null default '[]'::jsonb,
  draw_winners_count  integer not null default 3,
  draw_seed           text,
  draw_seed_hash      text,
  draw_committed_at   timestamptz,
  drawn_at            timestamptz,
  draw_result         jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint advent_seasons_year_range check (year between 2024 and 2100),
  constraint advent_seasons_title_len check (char_length(title) between 1 and 80),
  constraint advent_seasons_days_range check (days_count between 1 and 31),
  constraint advent_seasons_catch_up_range check (catch_up_days between 0 and 31),
  constraint advent_seasons_fat_window_range check (fat_window_days between 1 and 60),
  constraint advent_seasons_chats_shape check (jsonb_typeof(required_chats) = 'array' and jsonb_array_length(required_chats) <= 5),
  constraint advent_seasons_winners_range check (draw_winners_count between 1 and 100),
  constraint advent_seasons_seed_pair check ((draw_seed is null) = (draw_seed_hash is null)),
  constraint advent_seasons_hash_format check (draw_seed_hash is null or draw_seed_hash ~ '^[0-9a-f]{64}$')
);
create unique index if not exists advent_seasons_year_uidx on public.advent_seasons (year);

create table if not exists public.advent_promo_pools (
  id         uuid primary key default gen_random_uuid(),
  season_id  uuid not null references public.advent_seasons(id) on delete cascade,
  title      text not null,
  created_at timestamptz not null default now(),
  constraint advent_promo_pools_title_len check (char_length(title) between 1 and 60)
);
create unique index if not exists advent_promo_pools_title_uidx on public.advent_promo_pools (season_id, title);

create table if not exists public.advent_promo_codes (
  id         bigint generated always as identity primary key,
  pool_id    uuid not null references public.advent_promo_pools(id) on delete cascade,
  code       text not null,
  claimed_by bigint,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint advent_promo_codes_code_len check (char_length(code) between 1 and 64),
  constraint advent_promo_codes_claim_pair check ((claimed_by is null) = (claimed_at is null))
);
create unique index if not exists advent_promo_codes_uidx on public.advent_promo_codes (pool_id, code);
create index if not exists advent_promo_codes_free_idx on public.advent_promo_codes (pool_id, id) where claimed_by is null;

create table if not exists public.advent_days (
  id             uuid primary key default gen_random_uuid(),
  season_id      uuid not null references public.advent_seasons(id) on delete cascade,
  day_number     integer not null,
  title          text,
  description    text,
  points         integer not null default 0,
  tickets        integer not null default 0,
  badge_id       uuid references public.badges(id) on delete set null,
  promo_pool_id  uuid references public.advent_promo_pools(id) on delete set null,
  is_fat         boolean not null default false,
  fat_condition  text not null default 'none',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint advent_days_number_range check (day_number between 1 and 31),
  constraint advent_days_title_len check (title is null or char_length(title) <= 60),
  constraint advent_days_description_len check (description is null or char_length(description) <= 300),
  constraint advent_days_points_range check (points between 0 and 100000),
  constraint advent_days_tickets_range check (tickets between 0 and 1000),
  constraint advent_days_condition check (fat_condition in ('none', 'played_match')),
  constraint advent_days_fat_shape check (is_fat = (fat_condition <> 'none'))
);
create unique index if not exists advent_days_uidx on public.advent_days (season_id, day_number);
create index if not exists advent_days_badge_idx on public.advent_days (badge_id);
create index if not exists advent_days_pool_idx on public.advent_days (promo_pool_id);

-- Один человек — одно открытие дня: unique(season, day, telegram_user_id) защищает и от гонок
create table if not exists public.advent_opens (
  id               uuid primary key default gen_random_uuid(),
  season_id        uuid not null references public.advent_seasons(id) on delete cascade,
  day_number       integer not null,
  telegram_user_id bigint not null,
  channel          text not null,
  points           integer not null default 0,
  tickets          integer not null default 0,
  badge_id         uuid references public.badges(id) on delete set null,
  promo_code_id    bigint references public.advent_promo_codes(id) on delete set null,
  promo_missing    boolean not null default false,
  opened_at        timestamptz not null default now(),
  constraint advent_opens_tg_positive check (telegram_user_id > 0),
  constraint advent_opens_channel check (channel in ('bot', 'site')),
  constraint advent_opens_day_range check (day_number between 1 and 31)
);
create unique index if not exists advent_opens_uidx on public.advent_opens (season_id, day_number, telegram_user_id);
create index if not exists advent_opens_user_idx on public.advent_opens (telegram_user_id, season_id);
create index if not exists advent_opens_badge_idx on public.advent_opens (badge_id);
create index if not exists advent_opens_promo_idx on public.advent_opens (promo_code_id);

-- Кто участвует и хочет напоминание «новый день открыт»
create table if not exists public.advent_participants (
  season_id        uuid not null references public.advent_seasons(id) on delete cascade,
  telegram_user_id bigint not null,
  notify           boolean not null default true,
  joined_at        timestamptz not null default now(),
  primary key (season_id, telegram_user_id),
  constraint advent_participants_tg_positive check (telegram_user_id > 0)
);

create table if not exists public.advent_announcements (
  season_id    uuid not null references public.advent_seasons(id) on delete cascade,
  day_number   integer not null,
  jobs         integer not null default 0,
  announced_at timestamptz not null default now(),
  primary key (season_id, day_number)
);

-- ---------------------------------------------------------------------
-- 9г. Этап 4Б: шаблоны таблиц-картинок и шрифты организаторов
-- ---------------------------------------------------------------------

-- Шрифты (SEC-11): только статичные TTF/OTF с кириллицей; файлы — в приватном бакете
create table if not exists public.template_fonts (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.app_users(id) on delete cascade,
  family     text not null,
  label      text not null,
  weight     integer not null default 400,
  italic     boolean not null default false,
  path       text not null,
  bytes      integer not null,
  created_at timestamptz not null default now(),
  constraint template_fonts_family_len check (char_length(family) between 1 and 80),
  constraint template_fonts_label_len check (char_length(label) between 1 and 80),
  constraint template_fonts_weight_range check (weight between 100 and 900),
  constraint template_fonts_path_format check (path ~ '^fonts/[0-9a-f-]{36}\.(ttf|otf)$'),
  constraint template_fonts_bytes_range check (bytes between 1 and 5242880)
);
create unique index if not exists template_fonts_path_uidx on public.template_fonts (path);
create index if not exists template_fonts_owner_idx on public.template_fonts (owner_id, created_at desc);

-- Шаблоны: «свой дизайн» (фон организатора с нарисованной сеткой) или «готовый» (рисуем мы)
create table if not exists public.table_templates (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references public.app_users(id) on delete cascade,
  title           text not null,
  mode            text not null,
  background_path text,
  width           integer not null,
  height          integer not null,
  layout          jsonb not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint table_templates_title_len check (char_length(title) between 1 and 60),
  constraint table_templates_mode check (mode in ('grid', 'preset')),
  constraint table_templates_background_shape check ((mode = 'grid') = (background_path is not null)),
  constraint table_templates_background_format check (background_path is null or background_path ~ '^templates/[0-9a-f-]{36}\.(png|webp)$'),
  constraint table_templates_size_range check (width between 200 and 4096 and height between 200 and 4096),
  constraint table_templates_layout_shape check (jsonb_typeof(layout) = 'object' and pg_column_size(layout) <= 65536)
);
create index if not exists table_templates_owner_idx on public.table_templates (owner_id, updated_at desc);

alter table public.tournaments add column if not exists results_template_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_results_template_fk') then
    alter table public.tournaments add constraint tournaments_results_template_fk
      foreign key (results_template_id) references public.table_templates(id) on delete set null;
  end if;
end $$;
create index if not exists tournaments_results_template_idx on public.tournaments (results_template_id);

-- ---------------------------------------------------------------------
-- 9д. Этап 4В-1: /proof — настройки, попытки, проверки, ростеры
-- ---------------------------------------------------------------------

-- Настройки пруфа для привязанной темы (purpose = 'proof')
create table if not exists public.proof_settings (
  binding_id          uuid primary key references public.tg_chat_bindings(id) on delete cascade,
  tournament_id       uuid not null references public.tournaments(id) on delete cascade,
  channels            jsonb not null default '[]'::jsonb,
  min_valid_players   integer not null default 4,
  max_players         integer not null default 10,
  recheck_minutes     integer not null default 30,
  updated_by_telegram bigint,
  updated_at          timestamptz not null default now(),
  constraint proof_settings_channels_shape check (jsonb_typeof(channels) = 'array' and jsonb_array_length(channels) between 1 and 5),
  constraint proof_settings_min_range check (min_valid_players between 1 and 10),
  constraint proof_settings_max_range check (max_players between 1 and 15 and max_players >= min_valid_players),
  constraint proof_settings_recheck_range check (recheck_minutes between 0 and 240)
);
create index if not exists proof_settings_tournament_idx on public.proof_settings (tournament_id);

-- Каждая заявка (и каждая перепроверка) — запись в журнале, даже если прохода нет
create table if not exists public.proof_attempts (
  id                uuid primary key default gen_random_uuid(),
  tournament_id     uuid not null references public.tournaments(id) on delete cascade,
  binding_id        uuid references public.tg_chat_bindings(id) on delete set null,
  kind              text not null default 'submit',
  chat_id           bigint,
  thread_id         bigint,
  message_id        bigint,
  submitted_by      bigint not null,
  team_name         text not null,
  team_key          text not null,
  team_id           uuid references public.teams(id) on delete set null,
  team_match        text not null default 'none',
  players           jsonb not null default '[]'::jsonb,
  status            text not null,
  valid_count       integer not null default 0,
  total_count       integer not null default 0,
  min_required      integer not null,
  report            text not null default '',
  created_at        timestamptz not null default now(),
  constraint proof_attempts_kind check (kind in ('submit', 'recheck')),
  constraint proof_attempts_status check (status in ('accepted', 'rejected', 'pending')),
  constraint proof_attempts_match check (team_match in ('matched', 'ambiguous', 'none')),
  constraint proof_attempts_team_len check (char_length(team_name) between 1 and 64 and char_length(team_key) between 1 and 80),
  constraint proof_attempts_players_shape check (jsonb_typeof(players) = 'array' and jsonb_array_length(players) <= 15),
  constraint proof_attempts_report_len check (char_length(report) <= 4096)
);
create index if not exists proof_attempts_tournament_idx on public.proof_attempts (tournament_id, created_at desc);
create index if not exists proof_attempts_submitter_idx on public.proof_attempts (submitted_by, created_at desc);
create index if not exists proof_attempts_team_idx on public.proof_attempts (tournament_id, team_key, created_at desc);
create index if not exists proof_attempts_binding_idx on public.proof_attempts (binding_id);
create index if not exists proof_attempts_team_fk_idx on public.proof_attempts (team_id);

create table if not exists public.proof_player_checks (
  id               bigint generated always as identity primary key,
  attempt_id       uuid not null references public.proof_attempts(id) on delete cascade,
  tournament_id    uuid not null,
  telegram_user_id bigint,
  username         text,
  status           text not null,
  missing_channels jsonb not null default '[]'::jsonb,
  created_at       timestamptz not null default now(),
  constraint proof_player_checks_status check (status in ('ok', 'not_subscribed', 'duplicate', 'unknown_id', 'check_failed')),
  constraint proof_player_checks_username check (username is null or username ~ '^[A-Za-z0-9_]{4,32}$')
);
create index if not exists proof_player_checks_tg_idx on public.proof_player_checks (tournament_id, telegram_user_id, created_at);
create index if not exists proof_player_checks_attempt_idx on public.proof_player_checks (attempt_id);
create index if not exists proof_player_checks_unknown_idx on public.proof_player_checks (lower(username), created_at) where status = 'unknown_id';

-- Засчитанные составы: один ростер на команду турнира, аккаунт — только в одном ростере турнира
create table if not exists public.rosters (
  id                  uuid primary key default gen_random_uuid(),
  tournament_id       uuid not null references public.tournaments(id) on delete cascade,
  team_key            text not null,
  team_name           text not null,
  team_id             uuid references public.teams(id) on delete set null,
  team_match          text not null default 'none',
  captain_telegram_id bigint not null,
  attempt_id          uuid references public.proof_attempts(id) on delete set null,
  status              text not null default 'ok',
  last_recheck_at     timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint rosters_status check (status in ('ok', 'problem')),
  constraint rosters_match check (team_match in ('matched', 'ambiguous', 'none'))
);
create unique index if not exists rosters_team_uidx on public.rosters (tournament_id, team_key);
create index if not exists rosters_team_fk_idx on public.rosters (team_id);
create index if not exists rosters_attempt_idx on public.rosters (attempt_id);

create table if not exists public.roster_members (
  roster_id        uuid not null references public.rosters(id) on delete cascade,
  tournament_id    uuid not null,
  telegram_user_id bigint not null,
  username         text,
  created_at       timestamptz not null default now(),
  primary key (roster_id, telegram_user_id),
  constraint roster_members_tg_positive check (telegram_user_id > 0)
);
create unique index if not exists roster_members_tournament_uidx on public.roster_members (tournament_id, telegram_user_id);

-- Перепроверка перед стартом группы выполняется один раз
create table if not exists public.proof_group_rechecks (
  group_id   uuid primary key references public.groups(id) on delete cascade,
  done_at    timestamptz not null default now(),
  problems   integer not null default 0
);

-- ---------------------------------------------------------------------
-- 9е. Этап 4В-2: конвейер стадий, регистрация капитанов, резерв
-- ---------------------------------------------------------------------

-- Правило проходки в стадию (E.1): откуда, сколько и как
create table if not exists public.stage_advancement_rules (
  target_stage_id        uuid primary key references public.stages(id) on delete cascade,
  tournament_id          uuid not null references public.tournaments(id) on delete cascade,
  source_stage_id        uuid references public.stages(id) on delete set null,
  mode                   text not null default 'top_per_group',
  qualify_count          integer not null default 4,
  reserve_count          integer not null default 4,
  require_proof          boolean not null default false,
  reserve_window_minutes integer not null default 60,
  updated_at             timestamptz not null default now(),
  constraint stage_rules_mode check (mode in ('top_per_group', 'top_overall', 'manual')),
  constraint stage_rules_count_range check (qualify_count between 1 and 200),
  constraint stage_rules_reserve_range check (reserve_count between 0 and 50),
  constraint stage_rules_window_range check (reserve_window_minutes between 10 and 1440),
  constraint stage_rules_not_self check (source_stage_id is null or source_stage_id <> target_stage_id)
);
create index if not exists stage_rules_tournament_idx on public.stage_advancement_rules (tournament_id);
create index if not exists stage_rules_source_idx on public.stage_advancement_rules (source_stage_id);

-- Окно регистрации (E.3)
create table if not exists public.stage_registration_windows (
  stage_id      uuid primary key references public.stages(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  opens_at      timestamptz not null,
  closes_at     timestamptz not null,
  notified_at   timestamptz,
  closed_at     timestamptz,
  updated_at    timestamptz not null default now(),
  constraint stage_windows_order check (closes_at > opens_at)
);
create index if not exists stage_windows_tournament_idx on public.stage_registration_windows (tournament_id);

-- Допущенные (E.2): статус, источник, резерв, личный срок ответа
create table if not exists public.stage_qualifications (
  id              uuid primary key default gen_random_uuid(),
  tournament_id   uuid not null references public.tournaments(id) on delete cascade,
  stage_id        uuid not null references public.stages(id) on delete cascade,
  team_id         uuid not null references public.teams(id) on delete cascade,
  source_stage_id uuid references public.stages(id) on delete set null,
  source_group_id uuid references public.groups(id) on delete set null,
  source_place    integer,
  source_total    numeric,
  status          text not null default 'admitted',
  reserve_order   integer,
  origin          text not null default 'computed',
  respond_by      timestamptz,
  invited_at      timestamptz,
  responded_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint stage_qual_status check (status in ('admitted', 'registered', 'declined', 'no_show', 'replaced', 'reserve')),
  constraint stage_qual_origin check (origin in ('computed', 'manual'))
);
create unique index if not exists stage_qual_team_uidx on public.stage_qualifications (stage_id, team_id);
create index if not exists stage_qual_status_idx on public.stage_qualifications (stage_id, status, reserve_order);
create index if not exists stage_qual_tournament_idx on public.stage_qualifications (tournament_id);
create index if not exists stage_qual_team_idx on public.stage_qualifications (team_id);
create index if not exists stage_qual_source_stage_idx on public.stage_qualifications (source_stage_id);
create index if not exists stage_qual_source_group_idx on public.stage_qualifications (source_group_id);

-- Журнал проходки (прозрачный, с откатом в один клик)
create table if not exists public.advancement_log (
  id                bigint generated always as identity primary key,
  tournament_id     uuid not null references public.tournaments(id) on delete cascade,
  stage_id          uuid not null references public.stages(id) on delete cascade,
  qualification_id  uuid references public.stage_qualifications(id) on delete set null,
  team_id           uuid references public.teams(id) on delete set null,
  action            text not null,
  details           jsonb not null default '{}'::jsonb,
  actor_user_id     uuid references public.app_users(id) on delete set null,
  actor_telegram_id bigint,
  rolled_back_at    timestamptz,
  rolled_back_by    uuid references public.app_users(id) on delete set null,
  created_at        timestamptz not null default now(),
  constraint advancement_log_action check (action in ('computed', 'manual_added', 'removed', 'registered', 'group_changed', 'declined',
                                                      'expired', 'reserve_promoted', 'window_set', 'rolled_back'))
);
create index if not exists advancement_log_stage_idx on public.advancement_log (stage_id, created_at desc);
create index if not exists advancement_log_tournament_idx on public.advancement_log (tournament_id);
create index if not exists advancement_log_qual_idx on public.advancement_log (qualification_id);
create index if not exists advancement_log_team_idx on public.advancement_log (team_id);
create index if not exists advancement_log_actor_idx on public.advancement_log (actor_user_id);
create index if not exists advancement_log_rb_idx on public.advancement_log (rolled_back_by);

-- ---------------------------------------------------------------------
-- 9ж. Шаблоны времени: длительность игры у стадии и свои шаблоны организаторов
-- ---------------------------------------------------------------------
-- Встроенные шаблоны (квалификация вечер/ночь, финал вечер/ночь) живут в коде сайта;
-- здесь только свои. Интервал игр = игра + перерыв, его по-прежнему хранит стадия.
alter table public.stages add column if not exists game_minutes integer;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stages_game_minutes_range') then
    alter table public.stages add constraint stages_game_minutes_range
      check (game_minutes is null or (game_minutes between 5 and 240 and game_minutes <= game_interval_minutes));
  end if;
end $$;

create table if not exists public.schedule_templates (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references public.app_users(id) on delete cascade,
  name          text not null,
  start_time    text not null,
  games_count   integer not null,
  game_minutes  integer not null,
  break_minutes integer not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint schedule_templates_name_len check (char_length(name) between 1 and 40),
  constraint schedule_templates_start_format check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  constraint schedule_templates_games_range check (games_count between 1 and 30),
  constraint schedule_templates_game_range check (game_minutes between 5 and 240),
  constraint schedule_templates_break_range check (break_minutes between 0 and 120),
  constraint schedule_templates_interval_range check (game_minutes + break_minutes between 5 and 240)
);
create unique index if not exists schedule_templates_owner_name_uidx on public.schedule_templates (owner_id, lower(name));

-- ---------------------------------------------------------------------
-- 9з. Новости: посты платформы (владелец) и турниров (организаторы)
-- ---------------------------------------------------------------------
-- Текст хранится как простая разметка (абзацы, списки, **жирный**, ссылки https) и
-- отрисовывается сайтом без HTML. Публично видны только опубликованные посты; пост турнира —
-- только если сам турнир опубликован и виден.
create table if not exists public.news_posts (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null,
  title         text not null,
  lead          text not null default '',
  body          text not null default '',
  cover_path    text,
  tournament_id uuid references public.tournaments(id) on delete set null,
  author_id     uuid references public.app_users(id) on delete set null,
  status        text not null default 'draft',
  pinned        boolean not null default false,
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint news_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$'),
  constraint news_title_len check (char_length(title) between 3 and 140),
  constraint news_lead_len check (char_length(lead) <= 300),
  constraint news_body_len check (char_length(body) <= 20000),
  constraint news_status check (status in ('draft', 'published')),
  constraint news_published_at check (status = 'draft' or published_at is not null)
);
create unique index if not exists news_slug_uidx on public.news_posts (slug);
create index if not exists news_public_idx on public.news_posts (status, pinned desc, published_at desc);
create index if not exists news_tournament_idx on public.news_posts (tournament_id);
create index if not exists news_author_idx on public.news_posts (author_id);

-- ---------------------------------------------------------------------
-- 9и. Этап 5А: бан-лист игроков (защита от подставных)
-- ---------------------------------------------------------------------
-- owner_id null — бан площадки (ставит владелец, действует во всех турнирах);
-- owner_id = организатор — его личный список, действует в турнирах этого организатора.
-- Игрок опознаётся по Telegram ID или по PUBG ID из профиля Mini App.
create table if not exists public.player_bans (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid references public.app_users(id) on delete cascade,
  telegram_user_id bigint,
  pubg_id          text,
  reason           text not null,
  expires_at       timestamptz,
  created_by       uuid references public.app_users(id) on delete set null,
  created_at       timestamptz not null default now(),
  constraint player_bans_target check (telegram_user_id is not null or pubg_id is not null),
  constraint player_bans_tg_positive check (telegram_user_id is null or telegram_user_id > 0),
  constraint player_bans_pubg_format check (pubg_id is null or pubg_id ~ '^[0-9]{5,15}$'),
  constraint player_bans_reason_len check (char_length(reason) between 3 and 300)
);
create index if not exists player_bans_tg_idx on public.player_bans (telegram_user_id) where telegram_user_id is not null;
create index if not exists player_bans_pubg_idx on public.player_bans (pubg_id) where pubg_id is not null;
create index if not exists player_bans_owner_idx on public.player_bans (owner_id);
create index if not exists player_bans_created_by_idx on public.player_bans (created_by);

do $$
begin
  alter table public.proof_player_checks drop constraint if exists proof_player_checks_status;
  alter table public.proof_player_checks add constraint proof_player_checks_status
    check (status in ('ok', 'not_subscribed', 'duplicate', 'unknown_id', 'check_failed', 'banned'));
end $$;

-- Опубликованные ревизии ищутся по команде (статистика команды): индекс по JSON-составу
create index if not exists result_revisions_rows_gin on public.result_revisions using gin (rows jsonb_path_ops);

-- ---------------------------------------------------------------------
-- 9к. Этап 5В: импорт результатов (Excel/CSV/вставка, скриншоты через Gemini)
-- ---------------------------------------------------------------------
-- Лимит распознаваний скриншотов в месяц (МСК) на организатора; 0 — опция выключена.
-- Владелец площадки ограничений не имеет. Ключ Gemini один — у владельца (Р31).
alter table public.app_users add column if not exists ocr_monthly_limit integer not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'app_users_ocr_limit_range') then
    alter table public.app_users add constraint app_users_ocr_limit_range check (ocr_monthly_limit between 0 and 100000);
  end if;
end $$;

create table if not exists public.result_imports (
  id             uuid primary key default gen_random_uuid(),
  tournament_id  uuid not null references public.tournaments(id) on delete cascade,
  match_id       uuid not null references public.matches(id) on delete cascade,
  owner_id       uuid not null references public.app_users(id) on delete cascade,
  created_by     uuid references public.app_users(id) on delete set null,
  source         text not null,
  status         text not null default 'parsed',
  file_path      text,
  raw_response   jsonb,
  rows_total     integer not null default 0,
  rows_matched   integer not null default 0,
  disputed       integer not null default 0,
  error          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint result_imports_source check (source in ('csv', 'xlsx', 'paste', 'screenshot')),
  constraint result_imports_status check (status in ('processing', 'parsed', 'needs_review', 'applied', 'failed')),
  constraint result_imports_path check (file_path is null or file_path ~ '^imports/[0-9a-f-]{36}\.webp$'),
  constraint result_imports_error_len check (error is null or char_length(error) <= 300)
);
create index if not exists result_imports_match_idx on public.result_imports (match_id, created_at desc);
create index if not exists result_imports_quota_idx on public.result_imports (owner_id, created_at) where source = 'screenshot';
create index if not exists result_imports_tournament_idx on public.result_imports (tournament_id);
create index if not exists result_imports_created_by_idx on public.result_imports (created_by);

-- Начать распознавание скриншота: проверка месячного лимита и запись в журнал одной транзакцией
-- (два судьи одновременно не превысят лимит). Месяц — по Москве.
create or replace function public.start_screenshot_import(p_tournament_id uuid, p_match_id uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_role text;
  v_limit integer;
  v_used integer;
  v_id uuid;
  v_month_start timestamptz := (date_trunc('month', now() at time zone 'Europe/Moscow')) at time zone 'Europe/Moscow';
begin
  select t.owner_id into v_owner from public.tournaments t
    join public.matches m on m.tournament_id = t.id and m.id = p_match_id
   where t.id = p_tournament_id;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  perform pg_advisory_xact_lock(hashtext('nm:ocr:' || v_owner::text));
  select u.role::text, u.ocr_monthly_limit into v_role, v_limit from public.app_users u where u.id = v_owner;
  select count(*) into v_used from public.result_imports
   where owner_id = v_owner and source = 'screenshot' and created_at >= v_month_start;
  if v_role <> 'owner' and v_used >= coalesce(v_limit, 0) then
    return jsonb_build_object('ok', false, 'error', case when coalesce(v_limit, 0) = 0 then 'disabled' else 'quota' end,
                              'used', v_used, 'limit', coalesce(v_limit, 0));
  end if;
  insert into public.result_imports (tournament_id, match_id, owner_id, created_by, source, status)
  values (p_tournament_id, p_match_id, v_owner, p_actor, 'screenshot', 'processing')
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'used', v_used + 1, 'limit', case when v_role = 'owner' then null else v_limit end);
end;
$$;

-- ---------------------------------------------------------------------
-- 9л. Этап 5Г: рекорды стадий, автопосты игр, рейтинг, рассылки
-- ---------------------------------------------------------------------
-- Рекорды пересчитываются целиком из опубликованных игр стадии (детерминированно),
-- таблица — только кэш последнего расчёта для публичных страниц и автопоста.
alter table public.tournaments add column if not exists record_streak_top integer not null default 3;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_record_streak_top') then
    alter table public.tournaments add constraint tournaments_record_streak_top check (record_streak_top between 1 and 10);
  end if;
end $$;

create table if not exists public.stage_records (
  tournament_id  uuid not null references public.tournaments(id) on delete cascade,
  stage_id       uuid not null references public.stages(id) on delete cascade,
  metric         text not null,
  value          numeric not null,
  team_id        uuid references public.teams(id) on delete set null,
  group_id       uuid references public.groups(id) on delete set null,
  match_id       uuid references public.matches(id) on delete set null,
  game_number    integer,
  achieved_at    timestamptz,
  updated_at     timestamptz not null default now(),
  -- PK без tournament_id: иначе PostgREST считает таблицу связкой tournaments↔stages и embed stages(...) становится неоднозначным (PGRST201)
  primary key (stage_id, metric),
  constraint stage_records_metric check (metric in ('team_kills_game', 'team_points_game', 'top_streak'))
);
-- Для баз, где таблица уже создана со старым PK (tournament_id, stage_id, metric)
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.stage_records'::regclass and contype = 'p'
      and array_length(conkey, 1) = 3
  ) then
    alter table public.stage_records drop constraint stage_records_pkey;
    alter table public.stage_records add constraint stage_records_pkey primary key (stage_id, metric);
  end if;
end $$;
create index if not exists stage_records_stage_idx on public.stage_records (stage_id);
create index if not exists stage_records_team_idx on public.stage_records (team_id);
create index if not exists stage_records_group_idx on public.stage_records (group_id);
create index if not exists stage_records_match_idx on public.stage_records (match_id);

-- Что уже ушло в тему по игре: повторная публикация постит только при смене победителя или рекорда
create table if not exists public.match_autoposts (
  match_id        uuid primary key references public.matches(id) on delete cascade,
  revision        integer not null,
  winner_team_id  uuid,
  record_keys     text[] not null default '{}',
  posted_at       timestamptz not null default now()
);

-- Месячный рейтинг финалов: период открыт, пока не закрыт снимком (идемпотентно)
create table if not exists public.rating_periods (
  month      date primary key,
  status     text not null default 'open',
  closed_at  timestamptz,
  constraint rating_periods_first_day check (extract(day from month) = 1),
  constraint rating_periods_status check (status in ('open', 'closed'))
);

create table if not exists public.rating_snapshots (
  month      date not null references public.rating_periods(month) on delete cascade,
  position   integer not null,
  rank       integer not null,
  team_id    uuid references public.teams(id) on delete set null,
  team_name  text not null,
  team_tag   text not null,
  team_slug  text,
  points     numeric not null,
  kills      integer not null,
  games      integer not null,
  wwcd       integer not null,
  primary key (month, position)
);
create index if not exists rating_snapshots_team_idx on public.rating_snapshots (team_id);

-- Закрыть месяц: снимок пишется один раз; повторный вызов ничего не меняет
create or replace function public.close_rating_period(p_month date, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_count integer := 0;
  r jsonb;
begin
  if p_month is null or extract(day from p_month) <> 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_month');
  end if;
  if p_month >= date_trunc('month', (now() at time zone 'Europe/Moscow'))::date then
    return jsonb_build_object('ok', false, 'error', 'month_not_finished');
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'bad_rows');
  end if;
  perform pg_advisory_xact_lock(hashtext('nm:rating:' || p_month::text));
  insert into public.rating_periods (month) values (p_month) on conflict (month) do nothing;
  select status into v_status from public.rating_periods where month = p_month for update;
  if v_status = 'closed' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  for r in select * from jsonb_array_elements(p_rows)
  loop
    v_count := v_count + 1;
    insert into public.rating_snapshots (month, position, rank, team_id, team_name, team_tag, team_slug, points, kills, games, wwcd)
    values (p_month, v_count, (r->>'rank')::integer, nullif(r->>'team_id', '')::uuid, left(r->>'team_name', 64), left(r->>'team_tag', 12),
            nullif(r->>'team_slug', ''), (r->>'points')::numeric, (r->>'kills')::integer, (r->>'games')::integer, (r->>'wwcd')::integer);
  end loop;
  update public.rating_periods set status = 'closed', closed_at = now() where month = p_month;
  return jsonb_build_object('ok', true, 'already', false, 'rows', v_count);
end;
$$;

-- Рассылки (SEC-29): журнал, лимиты на одну рассылку и на автора в сутки, постановка в очередь
create table if not exists public.broadcasts (
  id             uuid primary key default gen_random_uuid(),
  tournament_id  uuid references public.tournaments(id) on delete cascade,
  author_id      uuid references public.app_users(id) on delete set null,
  audience       text not null,
  scope_id       uuid,
  text           text not null,
  recipients     integer not null default 0,
  created_at     timestamptz not null default now(),
  constraint broadcasts_audience check (audience in ('tournament', 'stage', 'group', 'platform')),
  constraint broadcasts_text_len check (char_length(text) between 5 and 3500),
  constraint broadcasts_scope check ((audience in ('stage', 'group')) = (scope_id is not null)),
  constraint broadcasts_platform check ((audience = 'platform') = (tournament_id is null))
);
create index if not exists broadcasts_author_idx on public.broadcasts (author_id, created_at);
create index if not exists broadcasts_tournament_idx on public.broadcasts (tournament_id, created_at desc);

-- Получатели: капитаны команд из слотов (турнир / стадия / группа) или все, кто нажимал /start
-- (только для владельца). Без тех, кто выключил уведомления в Mini App или заблокировал бота.
create or replace function public.broadcast_recipients(p_audience text, p_tournament_id uuid, p_scope_id uuid)
returns table (telegram_user_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with captains as (
    select distinct c.telegram_user_id
      from public.group_slots s
      join public.groups g on g.id = s.group_id
      join public.team_captains c on c.team_id = s.team_id
     where p_audience in ('tournament', 'stage', 'group')
       and g.tournament_id = p_tournament_id
       and (p_audience <> 'stage' or g.stage_id = p_scope_id)
       and (p_audience <> 'group' or g.id = p_scope_id)
       and c.telegram_user_id is not null
    union
    select u.telegram_user_id
      from public.tg_users u
     where p_audience = 'platform'
  )
  select x.telegram_user_id
    from captains x
    join public.tg_users u on u.telegram_user_id = x.telegram_user_id
    left join public.player_profiles p on p.telegram_user_id = x.telegram_user_id
   where u.started_bot and not u.blocked_bot
     and coalesce(p.notifications_enabled, true);
$$;

create or replace function public.create_broadcast(
  p_author uuid,
  p_audience text,
  p_tournament_id uuid,
  p_scope_id uuid,
  p_text text,
  p_keyboard jsonb,
  p_max_recipients integer,
  p_daily_recipients integer,
  p_daily_broadcasts integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer;
  v_today_recipients integer;
  v_today_count integer;
  v_i integer := 0;
  v_tg bigint;
  v_job jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('nm:broadcast:' || p_author::text));
  select count(*) into v_count from public.broadcast_recipients(p_audience, p_tournament_id, p_scope_id);
  if v_count = 0 then
    return jsonb_build_object('ok', false, 'error', 'no_recipients');
  end if;
  if v_count > p_max_recipients then
    return jsonb_build_object('ok', false, 'error', 'too_many_recipients', 'recipients', v_count, 'limit', p_max_recipients);
  end if;
  select coalesce(sum(recipients), 0), count(*) into v_today_recipients, v_today_count
    from public.broadcasts
   where author_id = p_author and created_at > now() - interval '24 hours';
  if v_today_count >= p_daily_broadcasts then
    return jsonb_build_object('ok', false, 'error', 'daily_broadcasts', 'limit', p_daily_broadcasts);
  end if;
  if v_today_recipients + v_count > p_daily_recipients then
    return jsonb_build_object('ok', false, 'error', 'daily_recipients', 'left', greatest(p_daily_recipients - v_today_recipients, 0));
  end if;
  insert into public.broadcasts (tournament_id, author_id, audience, scope_id, text, recipients)
  values (p_tournament_id, p_author, p_audience, p_scope_id, p_text, v_count)
  returning id into v_id;
  for v_tg in select r.telegram_user_id from public.broadcast_recipients(p_audience, p_tournament_id, p_scope_id) r order by r.telegram_user_id
  loop
    v_job := public.enqueue_outbox_job(
      p_kind => 'send_text',
      p_payload => jsonb_strip_nulls(jsonb_build_object('chat_id', v_tg, 'text', p_text, 'keyboard', p_keyboard)),
      p_priority => 10,
      p_dedupe_key => 'bc:' || v_id::text || ':' || v_tg::text,
      p_chat_id => v_tg,
      p_tournament_id => p_tournament_id,
      p_recipient_telegram_id => v_tg,
      p_expires_at => now() + interval '24 hours',
      p_batch_index => v_i / 25,
      p_created_by => p_author
    );
    v_i := v_i + 1;
  end loop;
  return jsonb_build_object('ok', true, 'id', v_id, 'recipients', v_count);
end;
$$;

-- ---------------------------------------------------------------------
-- 9м. Discord: вебхук турнира (адрес — секрет, наружу отдаётся только маска)
-- ---------------------------------------------------------------------
create table if not exists public.tournament_discord (
  tournament_id  uuid primary key references public.tournaments(id) on delete cascade,
  webhook_url    text not null,
  enabled        boolean not null default true,
  results        boolean not null default true,
  news           boolean not null default true,
  last_error     text,
  updated_by     uuid references public.app_users(id) on delete set null,
  updated_at     timestamptz not null default now(),
  constraint tournament_discord_url check (webhook_url ~ '^https://(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)/api/webhooks/[0-9]{5,30}/[A-Za-z0-9_-]{20,100}$'),
  constraint tournament_discord_error_len check (last_error is null or char_length(last_error) <= 300)
);
create index if not exists tournament_discord_updated_by_idx on public.tournament_discord (updated_by);

-- ---------------------------------------------------------------------
-- 9н. Жалобы на результаты (K6) и поиск команды (комьюнити)
-- ---------------------------------------------------------------------
create table if not exists public.disputes (
  id              uuid primary key default gen_random_uuid(),
  tournament_id   uuid not null references public.tournaments(id) on delete cascade,
  match_id        uuid not null references public.matches(id) on delete cascade,
  team_id         uuid not null references public.teams(id) on delete cascade,
  filed_by        bigint not null,
  reason          text not null,
  screenshot_path text,
  status          text not null default 'open',
  resolution      text,
  resolved_by     uuid references public.app_users(id) on delete set null,
  resolved_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint disputes_status check (status in ('open', 'accepted', 'rejected', 'withdrawn')),
  constraint disputes_reason_len check (char_length(reason) between 10 and 1000),
  constraint disputes_resolution_len check (resolution is null or char_length(resolution) <= 1000),
  constraint disputes_path check (screenshot_path is null or screenshot_path ~ '^disputes/[0-9a-f-]{36}\.webp$'),
  constraint disputes_resolved check ((status in ('accepted', 'rejected')) = (resolved_at is not null))
);
create unique index if not exists disputes_open_uidx on public.disputes (match_id, team_id) where status = 'open';
create index if not exists disputes_tournament_idx on public.disputes (tournament_id, status, created_at desc);
create index if not exists disputes_match_idx on public.disputes (match_id);
create index if not exists disputes_team_idx on public.disputes (team_id);
create index if not exists disputes_resolved_by_idx on public.disputes (resolved_by);
create index if not exists disputes_filed_by_idx on public.disputes (filed_by);

-- Подать жалобу: только капитан команды из этой игры, только по опубликованной игре и не позже
-- чем через p_window_minutes после (последней) публикации; одна открытая и не больше трёх на игру.
create or replace function public.file_dispute(p_match_id uuid, p_telegram_user_id bigint, p_reason text, p_window_minutes integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match record;
  v_team uuid;
  v_id uuid;
begin
  select m.id, m.tournament_id, m.group_id, m.finalized_revision, m.finalized_at into v_match from public.matches m where m.id = p_match_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_match.finalized_revision is null then return jsonb_build_object('ok', false, 'error', 'not_published'); end if;
  if v_match.finalized_at is not null and now() > v_match.finalized_at + make_interval(mins => greatest(p_window_minutes, 1)) then
    return jsonb_build_object('ok', false, 'error', 'window_closed');
  end if;
  select c.team_id into v_team
    from public.team_captains c
   where c.telegram_user_id = p_telegram_user_id
     and (exists (select 1 from public.group_slots s where s.group_id = v_match.group_id and s.team_id = c.team_id)
          or exists (select 1 from public.game_results r where r.match_id = p_match_id and r.team_id = c.team_id))
   limit 1;
  if v_team is null then return jsonb_build_object('ok', false, 'error', 'not_captain'); end if;
  perform pg_advisory_xact_lock(hashtext('nm:dispute:' || p_match_id::text || ':' || v_team::text));
  if exists (select 1 from public.disputes where match_id = p_match_id and team_id = v_team and status = 'open') then
    return jsonb_build_object('ok', false, 'error', 'already_open');
  end if;
  if (select count(*) from public.disputes where match_id = p_match_id and team_id = v_team) >= 3 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  insert into public.disputes (tournament_id, match_id, team_id, filed_by, reason)
  values (v_match.tournament_id, p_match_id, v_team, p_telegram_user_id, btrim(p_reason))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'team_id', v_team, 'tournament_id', v_match.tournament_id);
end;
$$;

-- Комьюнити: объявления «ищу команду» / «ищем игроков», отклики, жалобы
create table if not exists public.lfg_posts (
  id               uuid primary key default gen_random_uuid(),
  author_telegram  bigint not null references public.tg_users(telegram_user_id) on delete cascade,
  kind             text not null,
  title            text not null,
  body             text not null default '',
  roles            text[] not null default '{}',
  team_name        text,
  players_needed   integer,
  device           text,
  language         text not null default 'ru',
  status           text not null default 'active',
  reports_count    integer not null default 0,
  expires_at       timestamptz not null default now() + interval '14 days',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint lfg_posts_kind check (kind in ('player', 'team')),
  constraint lfg_posts_title_len check (char_length(title) between 5 and 80),
  constraint lfg_posts_body_len check (char_length(body) <= 600),
  constraint lfg_posts_roles check (roles <@ array['igl', 'fragger', 'support', 'sniper', 'scout', 'any']::text[] and cardinality(roles) <= 6),
  constraint lfg_posts_team_name_len check (team_name is null or char_length(team_name) between 2 and 48),
  constraint lfg_posts_players check (players_needed is null or players_needed between 1 and 4),
  constraint lfg_posts_device check (device is null or device in ('phone', 'tablet', 'emulator')),
  constraint lfg_posts_language check (language in ('ru', 'en', 'uz', 'kk', 'other')),
  constraint lfg_posts_status check (status in ('active', 'closed', 'hidden'))
);
create index if not exists lfg_posts_feed_idx on public.lfg_posts (status, kind, created_at desc);
create index if not exists lfg_posts_author_idx on public.lfg_posts (author_telegram, created_at);

create table if not exists public.lfg_responses (
  id                  uuid primary key default gen_random_uuid(),
  post_id             uuid not null references public.lfg_posts(id) on delete cascade,
  responder_telegram  bigint not null references public.tg_users(telegram_user_id) on delete cascade,
  message             text not null default '',
  created_at          timestamptz not null default now(),
  constraint lfg_responses_message_len check (char_length(message) <= 300),
  unique (post_id, responder_telegram)
);
create index if not exists lfg_responses_responder_idx on public.lfg_responses (responder_telegram, created_at);

create table if not exists public.lfg_reports (
  id                uuid primary key default gen_random_uuid(),
  post_id           uuid not null references public.lfg_posts(id) on delete cascade,
  reporter_telegram bigint not null references public.tg_users(telegram_user_id) on delete cascade,
  reason            text not null,
  comment           text,
  created_at        timestamptz not null default now(),
  constraint lfg_reports_reason check (reason in ('spam', 'offensive', 'scam', 'other')),
  constraint lfg_reports_comment_len check (comment is null or char_length(comment) <= 300),
  unique (post_id, reporter_telegram)
);
create index if not exists lfg_reports_reporter_idx on public.lfg_reports (reporter_telegram);

-- Создать объявление: не больше 3 активных и 5 новых в сутки; бан площадки — нельзя
create or replace function public.lfg_create(
  p_author bigint, p_kind text, p_title text, p_body text, p_roles text[], p_team_name text,
  p_players_needed integer, p_device text, p_language text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('nm:lfg:' || p_author::text));
  if exists (select 1 from public.player_bans b where b.owner_id is null and b.telegram_user_id = p_author and (b.expires_at is null or b.expires_at > now())) then
    return jsonb_build_object('ok', false, 'error', 'banned');
  end if;
  update public.lfg_posts set status = 'closed' where author_telegram = p_author and status = 'active' and expires_at <= now();
  if (select count(*) from public.lfg_posts where author_telegram = p_author and status = 'active') >= 3 then
    return jsonb_build_object('ok', false, 'error', 'too_many_active');
  end if;
  if (select count(*) from public.lfg_posts where author_telegram = p_author and created_at > now() - interval '24 hours') >= 5 then
    return jsonb_build_object('ok', false, 'error', 'daily_limit');
  end if;
  insert into public.lfg_posts (author_telegram, kind, title, body, roles, team_name, players_needed, device, language)
  values (p_author, p_kind, btrim(p_title), coalesce(btrim(p_body), ''), coalesce(p_roles, '{}'), nullif(btrim(p_team_name), ''), p_players_needed, p_device, coalesce(p_language, 'ru'))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- Откликнуться: не на своё, один раз на объявление, не больше 20 откликов в сутки
create or replace function public.lfg_respond(p_post_id uuid, p_responder bigint, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_post record;
begin
  select id, author_telegram, title, status, expires_at into v_post from public.lfg_posts where id = p_post_id;
  if not found or v_post.status <> 'active' or v_post.expires_at <= now() then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_post.author_telegram = p_responder then return jsonb_build_object('ok', false, 'error', 'own_post'); end if;
  if exists (select 1 from public.player_bans b where b.owner_id is null and b.telegram_user_id = p_responder and (b.expires_at is null or b.expires_at > now())) then
    return jsonb_build_object('ok', false, 'error', 'banned');
  end if;
  perform pg_advisory_xact_lock(hashtext('nm:lfg-resp:' || p_responder::text));
  if (select count(*) from public.lfg_responses where responder_telegram = p_responder and created_at > now() - interval '24 hours') >= 20 then
    return jsonb_build_object('ok', false, 'error', 'daily_limit');
  end if;
  insert into public.lfg_responses (post_id, responder_telegram, message) values (p_post_id, p_responder, coalesce(btrim(p_message), ''))
  on conflict (post_id, responder_telegram) do nothing;
  if not found then return jsonb_build_object('ok', false, 'error', 'already_responded'); end if;
  return jsonb_build_object('ok', true, 'author', v_post.author_telegram, 'title', v_post.title);
end;
$$;

-- Пожаловаться: один раз на объявление; три жалобы — объявление скрывается до проверки
create or replace function public.lfg_report(p_post_id uuid, p_reporter bigint, p_reason text, p_comment text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not exists (select 1 from public.lfg_posts where id = p_post_id) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  insert into public.lfg_reports (post_id, reporter_telegram, reason, comment) values (p_post_id, p_reporter, p_reason, nullif(btrim(p_comment), ''))
  on conflict (post_id, reporter_telegram) do nothing;
  if not found then return jsonb_build_object('ok', true, 'already', true); end if;
  update public.lfg_posts set reports_count = reports_count + 1,
         status = case when reports_count + 1 >= 3 and status = 'active' then 'hidden' else status end
   where id = p_post_id
  returning reports_count into v_count;
  return jsonb_build_object('ok', true, 'reports', v_count);
end;
$$;

-- ---------------------------------------------------------------------
-- 9о. Бот в чатах: слоты сообщениями, VIP, авторегистрация по пруфу,
--     шаблоны сообщений с премиум-эмодзи, известные боту чаты и темы
-- ---------------------------------------------------------------------
-- VIP — только пометка (⭐ в тимлисте и панели), на правила не влияет
alter table public.group_slots add column if not exists is_vip boolean not null default false;
-- Авторегистрация занимает слоты с этого номера и до вместимости группы; меньшие — только вручную
alter table public.groups add column if not exists auto_slot_from integer not null default 3;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'groups_auto_slot_from_range') then
    alter table public.groups add constraint groups_auto_slot_from_range check (auto_slot_from between 1 and 100);
  end if;
end $$;
-- Что показывать в строке тимлиста (если у организатора нет своего шаблона строки)
alter table public.tournaments add column if not exists teamlist_fields text not null default 'name_tag_captain';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_teamlist_fields') then
    alter table public.tournaments add constraint tournaments_teamlist_fields check (teamlist_fields in ('name', 'name_tag', 'name_tag_captain'));
  end if;
end $$;
-- Тема пруфов с выбранной группой: засчитанная заявка сразу вписывает команду в эту группу
alter table public.proof_settings add column if not exists autoreg_group_id uuid references public.groups(id) on delete set null;
create index if not exists proof_settings_autoreg_group_idx on public.proof_settings (autoreg_group_id);
-- Тег и капитан из строки «Название | ТЕГ | @кеп»: нужны, чтобы дорегистрировать отложенную заявку
alter table public.proof_attempts add column if not exists team_tag text;
alter table public.proof_attempts add column if not exists captain_username text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'proof_attempts_tag_len') then
    alter table public.proof_attempts add constraint proof_attempts_tag_len check (team_tag is null or char_length(team_tag) between 1 and 12);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'proof_attempts_captain_format') then
    alter table public.proof_attempts add constraint proof_attempts_captain_format check (captain_username is null or captain_username ~ '^[A-Za-z0-9_]{4,32}$');
  end if;
end $$;

-- Шаблоны сообщений бота: организатор присылает образец боту в личку, бот хранит HTML
-- (вместе с <tg-emoji> премиум-эмодзи). Подстановки {…} заполняет бот при отправке.
create table if not exists public.bot_templates (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.app_users(id) on delete cascade,
  kind       text not null,
  html       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bot_templates_kind check (kind in ('teamlist', 'teamlist_row', 'teamlist_empty', 'lobby', 'register', 'payout')),
  constraint bot_templates_html_len check (char_length(html) between 1 and 8000)
);
create unique index if not exists bot_templates_user_kind_uidx on public.bot_templates (user_id, kind);

-- Чаты, где бот состоит, и темы форумов, которые бот видел (Bot API не отдаёт список тем)
create table if not exists public.tg_known_chats (
  chat_id    bigint primary key,
  title      text,
  is_forum   boolean not null default false,
  bot_status text not null,
  updated_at timestamptz not null default now(),
  constraint tg_known_chats_title_len check (title is null or char_length(title) <= 256),
  constraint tg_known_chats_status check (bot_status in ('administrator', 'member', 'left'))
);
create table if not exists public.tg_known_topics (
  chat_id    bigint not null references public.tg_known_chats(chat_id) on delete cascade,
  thread_id  bigint not null,
  name       text not null,
  closed     boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (chat_id, thread_id),
  constraint tg_known_topics_name_len check (char_length(name) between 1 and 128)
);

-- Команда по названию из чата: найти в библиотеке (название или алиас) или создать.
-- Капитан из «@кеп» становится основным капитаном команды.
create or replace function public.bot_team_upsert(
  p_name text, p_name_norm text, p_tag text, p_tag_norm text, p_slug text,
  p_captain_username text default null, p_captain_tg bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid;
  v_created boolean := false;
  v_tg bigint := p_captain_tg;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 48 or coalesce(p_name_norm, '') = ''
     or p_tag is null or char_length(btrim(p_tag)) not between 1 and 12 or coalesce(p_tag_norm, '') = ''
     or p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$'
     or (p_captain_username is not null and p_captain_username !~ '^[A-Za-z0-9_]{4,32}$') then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;
  select id into v_team from public.teams where name_normalized = p_name_norm;
  if v_team is null then
    select team_id into v_team from public.team_aliases where alias_normalized = p_name_norm order by created_at limit 1;
  end if;
  if v_team is null then
    insert into public.teams (slug, name, name_normalized, tag, tag_normalized)
    values (p_slug, btrim(p_name), p_name_norm, btrim(p_tag), p_tag_norm)
    on conflict do nothing
    returning id into v_team;
    if v_team is null then
      select id into v_team from public.teams where name_normalized = p_name_norm;
      if v_team is null then
        return jsonb_build_object('ok', false, 'error', 'slug_taken');
      end if;
    else
      v_created := true;
    end if;
  end if;
  if p_captain_username is not null or p_captain_tg is not null then
    if v_tg is null and p_captain_username is not null then
      select telegram_user_id into v_tg from public.tg_users where lower(last_username) = lower(p_captain_username) limit 1;
    end if;
    -- Основной капитан один: заменяем контакт, а не плодим строки
    update public.team_captains
       set username = coalesce(p_captain_username, username),
           telegram_user_id = case when p_captain_username is not null and lower(coalesce(username, '')) <> lower(p_captain_username)
                                   then v_tg else coalesce(v_tg, telegram_user_id) end
     where team_id = v_team and is_primary;
    if not found then
      insert into public.team_captains (team_id, telegram_user_id, username, is_primary)
      values (v_team, v_tg, p_captain_username, true);
    end if;
  end if;
  return jsonb_build_object('ok', true, 'team_id', v_team, 'created', v_created);
end;
$$;

-- Авторегистрация: первый свободный слот с auto_slot_from до вместимости. Команда, уже стоящая
-- в стадии, остаётся на своём месте (повторная заявка ничего не ломает).
create or replace function public.bot_autoreg_slot(p_group_id uuid, p_team_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
  v_existing record;
  v_number integer;
begin
  select * into v_group from public.groups where id = p_group_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'group_not_found');
  end if;
  if v_group.status in ('running', 'finished') then
    return jsonb_build_object('ok', false, 'error', 'group_closed');
  end if;
  select s.slot_number, g.name as group_name into v_existing
    from public.group_slots s join public.groups g on g.id = s.group_id
   where s.stage_id = v_group.stage_id and s.team_id = p_team_id
   limit 1;
  if found then
    return jsonb_build_object('ok', true, 'existing', true, 'slot_number', v_existing.slot_number, 'group_name', v_existing.group_name);
  end if;
  select n into v_number
    from generate_series(least(v_group.auto_slot_from, v_group.capacity), v_group.capacity) as n
   where not exists (select 1 from public.group_slots s where s.group_id = p_group_id and s.slot_number = n and s.team_id is not null)
   order by n
   limit 1;
  if v_number is null then
    return jsonb_build_object('ok', false, 'error', 'group_full', 'capacity', v_group.capacity);
  end if;
  return public.claim_slot(p_group_id, p_team_id, 'manual'::public.slot_source, true, null, v_number)
         || jsonb_build_object('existing', false, 'group_name', v_group.name);
end;
$$;

-- «-N» в теме тимлиста: освободить слот по номеру
create or replace function public.bot_slot_release_number(p_group_id uuid, p_slot_number integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot public.group_slots%rowtype;
  v_name text;
  v_res jsonb;
begin
  select * into v_slot from public.group_slots where group_id = p_group_id and slot_number = p_slot_number;
  if not found or v_slot.team_id is null then
    return jsonb_build_object('ok', false, 'error', 'slot_empty');
  end if;
  select name into v_name from public.teams where id = v_slot.team_id;
  v_res := public.release_slot(p_group_id, v_slot.id);
  return v_res || jsonb_build_object('team_name', v_name);
end;
$$;

-- «+v N» / «-v N»: пометка VIP
create or replace function public.bot_slot_set_vip(p_group_id uuid, p_slot_number integer, p_vip boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  update public.group_slots s
     set is_vip = coalesce(p_vip, false)
    from public.teams t
   where s.group_id = p_group_id and s.slot_number = p_slot_number and s.team_id = t.id
  returning t.name into v_name;
  if v_name is null then
    return jsonb_build_object('ok', false, 'error', 'slot_empty');
  end if;
  return jsonb_build_object('ok', true, 'team_name', v_name);
end;
$$;

-- ---------------------------------------------------------------------
-- 9п. Журнал слотов, выплаты (+ Google Sheets), стрим стадии
-- ---------------------------------------------------------------------
-- Журнал слотов: пишется триггером при любом изменении слота — из панели, бота, Mini App,
-- авторегистрации. Название, тег и капитан — снимок на момент события.
create table if not exists public.slot_events (
  id            bigint generated always as identity primary key,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  stage_id      uuid not null references public.stages(id) on delete cascade,
  group_id      uuid references public.groups(id) on delete set null,
  team_id       uuid references public.teams(id) on delete set null,
  team_name     text,
  team_tag      text,
  captain       text,
  slot_number   integer,
  kind          text not null,
  source        text,
  created_at    timestamptz not null default now(),
  constraint slot_events_kind check (kind in ('registered', 'removed', 'replaced', 'confirmed', 'unconfirmed', 'vip_on', 'vip_off'))
);
create index if not exists slot_events_stage_idx on public.slot_events (stage_id, created_at desc);
create index if not exists slot_events_tournament_idx on public.slot_events (tournament_id, created_at desc);
create index if not exists slot_events_group_idx on public.slot_events (group_id);
create index if not exists slot_events_team_idx on public.slot_events (team_id);

create or replace function public.log_slot_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament uuid;
  v_team uuid;
  v_kind text;
  v_name text;
  v_tag text;
  v_cap text;
begin
  select tournament_id into v_tournament from public.groups where id = coalesce(new.group_id, old.group_id);
  if v_tournament is null then return null; end if;
  if tg_op = 'INSERT' then
    if new.team_id is null then return null; end if;
    v_kind := 'registered'; v_team := new.team_id;
  elsif tg_op = 'DELETE' then
    -- Каскадное удаление (группа, стадия, турнир) журнал не пишет: удаляется всё вместе
    if old.team_id is null or pg_trigger_depth() > 1 then return null; end if;
    v_kind := 'removed'; v_team := old.team_id;
  elsif old.team_id is null and new.team_id is not null then
    v_kind := 'registered'; v_team := new.team_id;
  elsif old.team_id is not null and new.team_id is null then
    v_kind := 'removed'; v_team := old.team_id;
  elsif old.team_id is distinct from new.team_id then
    v_kind := 'replaced'; v_team := new.team_id;
  elsif old.confirmed_at is null and new.confirmed_at is not null then
    v_kind := 'confirmed'; v_team := new.team_id;
  elsif old.confirmed_at is not null and new.confirmed_at is null and new.team_id is not null then
    v_kind := 'unconfirmed'; v_team := new.team_id;
  elsif old.is_vip is distinct from new.is_vip and new.team_id is not null then
    v_kind := case when new.is_vip then 'vip_on' else 'vip_off' end; v_team := new.team_id;
  else
    return null;
  end if;
  select t.name, t.tag, (select c.username from public.team_captains c where c.team_id = t.id and c.is_primary limit 1)
    into v_name, v_tag, v_cap
    from public.teams t where t.id = v_team;
  insert into public.slot_events (tournament_id, stage_id, group_id, team_id, team_name, team_tag, captain, slot_number, kind, source)
  values (v_tournament, coalesce(new.stage_id, old.stage_id), coalesce(new.group_id, old.group_id), v_team, v_name, v_tag, v_cap,
          coalesce(new.slot_number, old.slot_number), v_kind, (case when tg_op = 'DELETE' then old.source else new.source end)::text);
  return null;
end;
$$;
drop trigger if exists group_slots_log_event on public.group_slots;
create trigger group_slots_log_event
  after insert or update or delete on public.group_slots
  for each row execute function public.log_slot_event();

-- Картинка итогов рисуется ИИ (Claude Haiku, SVG -> PNG) вместо шаблона таблиц
alter table public.tournaments add column if not exists results_ai_image boolean not null default false;

-- Обложка стадии (фон карточки в панели и Mini App) — из библиотеки «Шапок»
alter table public.stages add column if not exists cover_path text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stages_cover_path_format') then
    alter table public.stages add constraint stages_cover_path_format check (cover_path is null or cover_path ~ '^tournaments/[0-9a-f-]{36}\.(png|webp|jpg|jpeg)$');
  end if;
end $$;

-- Стрим: показывается на странице турнира, если включён у стадии (финалы, ивенты)
alter table public.stages add column if not exists stream_url text;
alter table public.stages add column if not exists stream_enabled boolean not null default false;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stages_stream_url_format') then
    alter table public.stages add constraint stages_stream_url_format
      check (stream_url is null or (char_length(stream_url) <= 300 and stream_url ~ '^https://'));
  end if;
end $$;

-- Оплаты слотов: команды покупают слот на стадии, организатор записывает оплату с чеком —
-- в панели или в закрытой группе бота (/payments). Таблица Google — лист на турнир:
-- стадии, сколько заработано за стадию, все чеки.
-- (В первой версии этапа 8 это называлось «выплаты» — старые таблицы переименовываются.)
do $$
begin
  if to_regclass('public.payouts') is not null and to_regclass('public.slot_payments') is null then
    alter table public.payouts rename to slot_payments;
  end if;
  if to_regclass('public.payout_settings') is not null and to_regclass('public.payment_settings') is null then
    alter table public.payout_settings rename to payment_settings;
  end if;
  if to_regclass('public.payout_chats') is not null and to_regclass('public.payment_chats') is null then
    alter table public.payout_chats rename to payment_chats;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'slot_payments' and column_name = 'receiver') then
    alter table public.slot_payments rename column receiver to payer;
  end if;
end $$;
drop function if exists public.payouts_sync_failed(uuid[], text);
drop index if exists public.payouts_tournament_idx;
drop index if exists public.payouts_team_idx;
drop index if exists public.payouts_created_by_idx;
drop index if exists public.payouts_unsynced_idx;
drop index if exists public.payouts_source_line_uidx;
drop index if exists public.payout_chats_user_idx;
drop index if exists public.payout_chats_tournament_idx;

create table if not exists public.slot_payments (
  id                  uuid primary key default gen_random_uuid(),
  tournament_id       uuid not null references public.tournaments(id) on delete cascade,
  team_name           text not null,
  amount              numeric(14, 2) not null,
  currency            text not null default 'RUB',
  payer               text,
  note                text,
  paid_at             timestamptz not null default now(),
  source              text not null default 'panel',
  source_chat_id      bigint,
  source_message_id   bigint,
  receipt_file_id     text,
  created_by          uuid references public.app_users(id) on delete set null,
  created_by_telegram bigint,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
alter table public.slot_payments drop column if exists place;
alter table public.slot_payments drop column if exists sheet_synced_at;
alter table public.slot_payments drop column if exists sheet_attempts;
alter table public.slot_payments drop column if exists sheet_error;
alter table public.slot_payments add column if not exists stage_id uuid references public.stages(id) on delete set null;
alter table public.slot_payments add column if not exists group_id uuid references public.groups(id) on delete set null;
alter table public.slot_payments add column if not exists team_id uuid references public.teams(id) on delete set null;
-- Чек: фото в приватном бакете; ссылка в таблице Google — /receipt/<token> (токен не угадать)
alter table public.slot_payments add column if not exists receipt_path text;
alter table public.slot_payments add column if not exists receipt_token text not null default encode(extensions.gen_random_bytes(16), 'hex');
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'slot_payments_checks') then
    alter table public.slot_payments add constraint slot_payments_checks check (
      char_length(team_name) between 1 and 64
      and amount > 0 and amount < 1000000000
      and currency in ('RUB', 'KZT', 'USD', 'EUR', 'UAH', 'BYN', 'UZS', 'USDT', 'UC')
      and (payer is null or char_length(payer) <= 64)
      and (note is null or char_length(note) <= 300)
      and source in ('panel', 'telegram')
      and receipt_token ~ '^[0-9a-f]{32}$'
      and (receipt_path is null or receipt_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$')
    );
  end if;
end $$;
create index if not exists slot_payments_tournament_idx on public.slot_payments (tournament_id, stage_id, paid_at desc);
create index if not exists slot_payments_stage_team_idx on public.slot_payments (stage_id, team_id);
create index if not exists slot_payments_group_idx on public.slot_payments (group_id);
create index if not exists slot_payments_team_idx on public.slot_payments (team_id);
create index if not exists slot_payments_created_by_idx on public.slot_payments (created_by);
create unique index if not exists slot_payments_receipt_token_uidx on public.slot_payments (receipt_token);
-- Одна строка сообщения бота записывается один раз (NULL из панели не конфликтуют)
create unique index if not exists slot_payments_source_line_uidx on public.slot_payments (source_chat_id, source_message_id, team_name, amount);

-- Таблица Google организатора: один лист на турнир, бот пересобирает его целиком
create table if not exists public.payment_settings (
  user_id        uuid primary key references public.app_users(id) on delete cascade,
  spreadsheet_id text,
  enabled        boolean not null default false,
  last_error     text,
  updated_at     timestamptz not null default now(),
  constraint payout_settings_sheet_format check (spreadsheet_id is null or spreadsheet_id ~ '^[A-Za-z0-9_-]{20,100}$'),
  constraint payout_settings_error_len check (last_error is null or char_length(last_error) <= 300)
);

-- Какие листы пора пересобрать: любая правка оплат турнира ставит отметку
create table if not exists public.payment_sheet_state (
  tournament_id uuid primary key references public.tournaments(id) on delete cascade,
  dirty_at      timestamptz not null default now(),
  synced_at     timestamptz,
  attempts      integer not null default 0,
  last_error    text,
  constraint payment_sheet_state_error_len check (last_error is null or char_length(last_error) <= 300)
);

create or replace function public.mark_payment_sheet_dirty()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament uuid := coalesce(new.tournament_id, old.tournament_id);
begin
  if pg_trigger_depth() > 1 and tg_op = 'DELETE' then return null; end if;
  insert into public.payment_sheet_state (tournament_id, dirty_at, attempts, last_error)
  values (v_tournament, now(), 0, null)
  on conflict (tournament_id) do update set dirty_at = now(), attempts = 0, last_error = null;
  return null;
end;
$$;
drop trigger if exists slot_payments_mark_sheet on public.slot_payments;
create trigger slot_payments_mark_sheet
  after insert or update or delete on public.slot_payments
  for each row execute function public.mark_payment_sheet_dirty();

-- Закрытая группа/тема для оплат: сообщения там бот разбирает как оплаты слотов организатора.
-- tournament_id / stage_id = null — берутся из первых строк сообщения.
create table if not exists public.payment_chats (
  chat_id       bigint not null,
  thread_key    bigint not null default 0,
  user_id       uuid not null references public.app_users(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete set null,
  created_at    timestamptz not null default now(),
  primary key (chat_id, thread_key)
);
alter table public.payment_chats add column if not exists stage_id uuid references public.stages(id) on delete set null;
create index if not exists payment_chats_user_idx on public.payment_chats (user_id);
create index if not exists payment_chats_tournament_idx on public.payment_chats (tournament_id);
create index if not exists payment_chats_stage_idx on public.payment_chats (stage_id);

-- Неудачная пересборка листа: попытка засчитана, текст ошибки — для панели
create or replace function public.payment_sheet_failed(p_tournament_id uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payment_sheet_state set attempts = attempts + 1, last_error = left(p_error, 300) where tournament_id = p_tournament_id;
$$;

-- ---------------------------------------------------------------------
-- 9р. Оформление (сезонные темы, маскот), реклама, перенос турниров,
--     доставка капитанам после регистрации, бэкапы
-- ---------------------------------------------------------------------

-- Одна строка настроек сайта. Тема: вручную или по датам (расписание — массив {theme, from, to} в формате MM-DD;
-- для Пасхи from/to = 'auto' — православная Пасха считается кодом).
create table if not exists public.site_settings (
  id             smallint primary key default 1,
  theme_mode     text not null default 'auto',
  manual_theme   text not null default 'default',
  theme_schedule jsonb not null default '[]'::jsonb,
  updated_at     timestamptz not null default now(),
  constraint site_settings_singleton check (id = 1),
  constraint site_settings_mode check (theme_mode in ('manual', 'auto')),
  constraint site_settings_theme check (manual_theme in ('default', 'newyear', 'valentine', 'nauryz', 'easter', 'halloween')),
  constraint site_settings_schedule check (jsonb_typeof(theme_schedule) = 'array' and pg_column_size(theme_schedule) <= 4096)
);
insert into public.site_settings (id, theme_schedule)
values (1, '[{"theme":"newyear","from":"12-15","to":"01-10"},{"theme":"valentine","from":"02-10","to":"02-15"},{"theme":"nauryz","from":"03-18","to":"03-25"},{"theme":"easter","from":"auto","to":"auto"},{"theme":"halloween","from":"10-25","to":"11-01"}]'::jsonb)
on conflict (id) do nothing;

-- Маскот: свой на каждую тему ('default' — когда для темы нет своего). Файл загружает владелец.
create table if not exists public.site_mascots (
  theme      text primary key,
  path       text not null,
  updated_at timestamptz not null default now(),
  constraint site_mascots_theme check (theme in ('default', 'newyear', 'valentine', 'nauryz', 'easter', 'halloween')),
  constraint site_mascots_path check (path ~ '^site/[0-9a-f-]{36}\.(png|webp)$')
);

-- Рекламные места: баннер + ссылка, место показа выбирает владелец
create table if not exists public.ad_placements (
  id         uuid primary key default gen_random_uuid(),
  slot       text not null,
  title      text not null,
  subtitle   text,
  image_path text,
  link_url   text not null,
  is_active  boolean not null default true,
  starts_at  timestamptz,
  ends_at    timestamptz,
  position   integer not null default 0,
  clicks     bigint not null default 0,
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ad_placements_slot check (slot in ('home_top', 'home_inline', 'events', 'event_page', 'tma_home', 'tma_tournaments')),
  constraint ad_placements_title_len check (char_length(title) between 1 and 80),
  constraint ad_placements_subtitle_len check (subtitle is null or char_length(subtitle) <= 160),
  constraint ad_placements_image check (image_path is null or image_path ~ '^site/[0-9a-f-]{36}\.(png|webp)$'),
  constraint ad_placements_link check (link_url ~ '^https://[^\s<>"'']{3,}$' and char_length(link_url) <= 508),
  constraint ad_placements_dates check (starts_at is null or ends_at is null or ends_at > starts_at),
  constraint ad_placements_position check (position between 0 and 1000)
);
create index if not exists ad_placements_slot_idx on public.ad_placements (slot, position) where is_active;
create index if not exists ad_placements_created_by_idx on public.ad_placements (created_by);

-- Клик по рекламе: счётчик + адрес перехода (только активная запись)
create or replace function public.ad_click(p_id uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  update public.ad_placements set clicks = clicks + 1
   where id = p_id and is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
  returning link_url;
$$;

-- Перенос турниров: «отпечаток» источника не даёт создать один турнир дважды; ссылки организатора и капчата
alter table public.tournaments add column if not exists external_key text;
alter table public.tournaments add column if not exists organizer_url text;
alter table public.tournaments add column if not exists captain_chat_url text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_external_key_format') then
    alter table public.tournaments add constraint tournaments_external_key_format check (external_key is null or external_key ~ '^[a-z0-9:_.-]{6,200}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tournaments_organizer_url_format') then
    alter table public.tournaments add constraint tournaments_organizer_url_format check (organizer_url is null or organizer_url ~ '^https://t\.me/[A-Za-z0-9_+/-]{2,120}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tournaments_captain_chat_url_format') then
    alter table public.tournaments add constraint tournaments_captain_chat_url_format check (captain_chat_url is null or captain_chat_url ~ '^https://t\.me/[A-Za-z0-9_+/-]{2,120}$');
  end if;
end $$;
create unique index if not exists tournaments_external_key_uidx on public.tournaments (external_key);

-- Куда присылать капитану информацию о регистрации: в бот (всё + тимлист) или ссылкой на капчат
alter table public.tg_users add column if not exists delivery_pref text not null default 'bot';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tg_users_delivery_pref') then
    alter table public.tg_users add constraint tg_users_delivery_pref check (delivery_pref in ('bot', 'chat'));
  end if;
end $$;

-- Команда встала в слот (любым путём: Mini App, бот, панель) → капитану в личку «вы зарегистрированы».
-- Если капитан не запускал бота, задача получит needs_start и уйдёт сразу после /start.
create or replace function public.enqueue_reg_welcome()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tg bigint;
  v_tournament uuid;
begin
  if new.team_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.team_id is not distinct from new.team_id then return new; end if;
  select c.telegram_user_id into v_tg
    from public.team_captains c
   where c.team_id = new.team_id and c.telegram_user_id is not null
   order by c.is_primary desc, c.created_at
   limit 1;
  if v_tg is null then return new; end if;
  select g.tournament_id into v_tournament from public.groups g where g.id = new.group_id;
  perform public.enqueue_outbox_job(
    p_kind => 'reg_welcome',
    p_payload => jsonb_build_object('slot_id', new.id, 'chat_id', v_tg),
    p_priority => 40,
    p_dedupe_key => 'regw:' || new.id || ':' || new.team_id,
    p_chat_id => v_tg,
    p_tournament_id => v_tournament,
    p_recipient_telegram_id => v_tg,
    p_expires_at => now() + interval '7 days',
    p_jitter => false,
    p_debounce_ms => 0
  );
  return new;
end;
$$;
drop trigger if exists group_slots_reg_welcome on public.group_slots;
create trigger group_slots_reg_welcome
  after insert or update of team_id on public.group_slots
  for each row execute function public.enqueue_reg_welcome();

-- Ежедневный бэкап (делает бот): список таблиц и выгрузка одной таблицы целиком.
-- Сессии, одноразовые коды, очередь и журналы доставки не выгружаются: для восстановления они не нужны.
create table if not exists public.backup_runs (
  id          bigint generated always as identity primary key,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  ok          boolean,
  bytes       bigint,
  tables      integer,
  rows        bigint,
  error       text,
  constraint backup_runs_error_len check (error is null or char_length(error) <= 500)
);
create index if not exists backup_runs_started_idx on public.backup_runs (started_at desc);

create or replace function public.backup_tables()
returns text[]
language sql
security definer
set search_path = ''
as $$
  select coalesce(array_agg(c.relname::text order by c.relname), '{}')
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname::text not in ('app_sessions', 'tma_sessions', 'internal_api_nonces', 'login_attempts', 'tg_link_codes', 'tg_login_requests',
                                 'bot_outbox', 'bot_outbox_events', 'backup_runs', 'bot_runtime_lock', 'tg_chat_throttle',
                                 'tg_membership_cache', 'lobby_credentials');
$$;

create or replace function public.backup_table(p_table text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not (p_table = any (public.backup_tables())) then
    raise exception 'table not allowed';
  end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t', p_table) into v;
  return v;
end;
$$;


-- ---------------------------------------------------------------------
-- 10. Триггеры updated_at
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['app_users', 'tg_users', 'player_profiles', 'tournaments', 'stages',
                           'groups', 'teams', 'group_slots', 'matches', 'points_templates', 'game_results',
                           'tg_chat_bindings', 'tg_published_messages', 'bot_outbox', 'tg_chat_throttle', 'lobby_credentials',
                           'advent_seasons', 'advent_days', 'table_templates', 'rosters', 'stage_advancement_rules', 'stage_registration_windows', 'stage_qualifications', 'schedule_templates', 'news_posts', 'result_imports', 'tournament_discord', 'disputes', 'lfg_posts', 'bot_templates', 'tg_known_chats', 'tg_known_topics', 'slot_payments', 'payment_settings', 'site_settings', 'site_mascots', 'ad_placements']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
                   t || '_set_updated_at', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 11. RPC-функции
-- ---------------------------------------------------------------------

-- 11.1. Состояние блокировки входа для пары (логин, IP) и для IP целиком.
-- 5 неудач за 15 минут по паре или 30 неудач за 15 минут с одного IP → пауза.
create or replace function public.login_lock_status(
  p_username text,
  p_ip text,
  p_max_pair_failures integer default 5,
  p_max_ip_failures integer default 30,
  p_window_seconds integer default 900
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := lower(btrim(coalesce(p_username, '')));
  v_since timestamptz := now() - make_interval(secs => p_window_seconds);
  v_last_success_id bigint;
  v_nth timestamptz;
  v_retry integer := 0;
begin
  -- id монотонно растёт, поэтому «после успешного входа» = id больше id успеха
  select max(id) into v_last_success_id
    from public.login_attempts
   where username_key = v_key and ip = p_ip and success and created_at >= v_since;

  -- n-я по свежести неудача в окне после последнего успешного входа
  select created_at into v_nth
    from public.login_attempts
   where username_key = v_key and ip = p_ip and not success
     and created_at >= v_since and id > coalesce(v_last_success_id, 0)
   order by id desc
   offset greatest(p_max_pair_failures - 1, 0) limit 1;
  if v_nth is not null then
    v_retry := greatest(v_retry, ceil(extract(epoch from (v_nth + make_interval(secs => p_window_seconds) - clock_timestamp())))::integer);
  end if;

  -- Лимит на IP целиком включается только если IP известен (сайт за прокси с TRUST_PROXY_HEADERS)
  v_nth := null;
  if p_ip <> 'unknown' then
    select created_at into v_nth
      from public.login_attempts
     where ip = p_ip and not success and created_at >= v_since
     order by id desc
     offset greatest(p_max_ip_failures - 1, 0) limit 1;
  end if;
  if v_nth is not null then
    v_retry := greatest(v_retry, ceil(extract(epoch from (v_nth + make_interval(secs => p_window_seconds) - clock_timestamp())))::integer);
  end if;

  return greatest(v_retry, 0);
end;
$$;

-- 11.2. Регистрация попытки входа. Возвращает секунды до разблокировки (0 — можно).
create or replace function public.register_login_attempt(
  p_username text,
  p_ip text,
  p_success boolean
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.login_attempts (username_key, ip, success)
  values (lower(btrim(coalesce(p_username, ''))), coalesce(p_ip, 'unknown'), p_success);

  -- Журнал попыток живёт сутки
  delete from public.login_attempts where created_at < now() - interval '1 day';

  return public.login_lock_status(p_username, coalesce(p_ip, 'unknown'));
end;
$$;

-- 11.3. Одноразовый код привязки Telegram-аккаунта организатора (SEC-14).
-- Код хранится только как SHA-256. Строка блокируется FOR UPDATE: два
-- одновременных /link с одним кодом не пройдут оба.
create or replace function public.consume_link_code(
  p_code_hash text,
  p_telegram_user_id bigint,
  p_username text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code public.tg_link_codes%rowtype;
  v_user public.app_users%rowtype;
  v_existing uuid;
begin
  if p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' or p_telegram_user_id is null or p_telegram_user_id <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;

  select * into v_code from public.tg_link_codes where code_hash = p_code_hash for update;
  if not found or v_code.consumed_at is not null or v_code.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'code_invalid_or_expired');
  end if;

  select * into v_user from public.app_users where id = v_code.user_id;
  if not found or not v_user.is_active then
    return jsonb_build_object('ok', false, 'error', 'account_inactive');
  end if;

  select user_id into v_existing from public.tg_organizers where telegram_user_id = p_telegram_user_id;
  if v_existing is not null and v_existing <> v_user.id then
    return jsonb_build_object('ok', false, 'error', 'telegram_linked_to_other_account');
  end if;

  insert into public.tg_users (telegram_user_id, last_username, started_bot, last_seen_at)
  values (p_telegram_user_id,
          case when p_username ~ '^[A-Za-z0-9_]{4,32}$' then p_username else null end,
          true, now())
  on conflict (telegram_user_id) do update
    set last_username = coalesce(excluded.last_username, public.tg_users.last_username),
        started_bot = true,
        last_seen_at = now();

  insert into public.tg_organizers (user_id, telegram_user_id)
  values (v_user.id, p_telegram_user_id)
  on conflict (user_id) do update set telegram_user_id = excluded.telegram_user_id, linked_at = now();

  update public.tg_link_codes
     set consumed_at = now(), consumed_by_telegram_id = p_telegram_user_id
   where id = v_code.id;

  -- Остальные неиспользованные коды этого пользователя аннулируются
  update public.tg_link_codes
     set expires_at = now()
   where user_id = v_user.id and consumed_at is null and id <> v_code.id and expires_at > now();

  insert into public.audit_log (actor_user_id, actor_role, actor_telegram_id, action, object_type, object_id, after_data)
  values (v_user.id, v_user.role::text, p_telegram_user_id, 'telegram.link', 'app_user', v_user.id::text,
          jsonb_build_object('telegram_user_id', p_telegram_user_id));

  return jsonb_build_object('ok', true, 'user_id', v_user.id, 'role', v_user.role);
end;
$$;

-- 11.4. Защита внутреннего API от повторов: true, если nonce новый.
create or replace function public.register_internal_nonce(p_nonce text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer;
begin
  delete from public.internal_api_nonces where created_at < now() - interval '10 minutes';
  insert into public.internal_api_nonces (nonce) values (p_nonce) on conflict (nonce) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted = 1;
end;
$$;

-- 11.5. Подписка организатора активна? (SEC-5; используется и ботом)
create or replace function public.is_subscription_active(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select u.is_active and (u.role = 'owner' or (u.subscription_expires_at is not null and u.subscription_expires_at > now()))
      from public.app_users u
     where u.id = p_user_id
  ), false);
$$;

-- 11.5а. Разлогинить пользователя везде: session_version + 1 и отзыв сессий (SEC-2)
create or replace function public.revoke_user_sessions(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
begin
  update public.app_users set session_version = session_version + 1
   where id = p_user_id
  returning session_version into v_version;
  if v_version is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  update public.app_sessions set revoked_at = now() where user_id = p_user_id and revoked_at is null;
  return v_version;
end;
$$;

-- 11.6. Уборка просроченных сессий и кодов (вызывается периодически сайтом)
create or replace function public.cleanup_expired_auth()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sessions integer;
  v_tma integer;
  v_codes integer;
begin
  delete from public.app_sessions where expires_at < now() - interval '7 days'
     or (revoked_at is not null and revoked_at < now() - interval '7 days');
  get diagnostics v_sessions = row_count;
  delete from public.tma_sessions where expires_at < now() - interval '1 day';
  get diagnostics v_tma = row_count;
  delete from public.tg_link_codes where expires_at < now() - interval '1 day';
  get diagnostics v_codes = row_count;
  return jsonb_build_object('app_sessions', v_sessions, 'tma_sessions', v_tma, 'link_codes', v_codes);
end;
$$;

-- ---------------------------------------------------------------------
-- 11а. Этап 2: слоты и результаты. Все функции атомарные: строка группы
--      (или игры) блокируется FOR UPDATE, поэтому параллельные запросы
--      к одной группе выполняются строго по очереди.
-- ---------------------------------------------------------------------

-- Первый свободный номер слота в группе (1..200)
create or replace function public.first_free_slot_number(p_group_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select n
    from generate_series(1, 200) as n
   where not exists (
     select 1 from public.group_slots s
      where s.group_id = p_group_id and s.slot_number = n and s.team_id is not null
   )
   order by n
   limit 1;
$$;

-- 11а.1. Занять слот. p_allow_overflow = true только для ручного добавления
-- организатором (решение владельца: перевес 19/18 разрешён с предупреждением).
-- Капитаны (этап 4) вызывают с false: вместимость соблюдается строго.
create or replace function public.claim_slot(
  p_group_id uuid,
  p_team_id uuid,
  p_source public.slot_source,
  p_allow_overflow boolean default false,
  p_actor uuid default null,
  p_slot_number integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
  v_filled integer;
  v_number integer;
  v_other_group text;
  v_slot_id uuid;
begin
  if p_group_id is null or p_team_id is null or p_source is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;
  select * into v_group from public.groups where id = p_group_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'group_not_found');
  end if;
  if not exists (select 1 from public.teams where id = p_team_id) then
    return jsonb_build_object('ok', false, 'error', 'team_not_found');
  end if;

  select g.name into v_other_group
    from public.group_slots s join public.groups g on g.id = s.group_id
   where s.stage_id = v_group.stage_id and s.team_id = p_team_id
   limit 1;
  if v_other_group is not null then
    return jsonb_build_object('ok', false, 'error', 'team_already_in_stage', 'group_name', v_other_group);
  end if;

  select count(*) into v_filled from public.group_slots where group_id = p_group_id and team_id is not null;
  if not coalesce(p_allow_overflow, false) and v_filled >= v_group.capacity then
    return jsonb_build_object('ok', false, 'error', 'group_full', 'filled', v_filled, 'capacity', v_group.capacity);
  end if;

  if p_slot_number is not null then
    if p_slot_number < 1 or p_slot_number > 200
       or (not coalesce(p_allow_overflow, false) and p_slot_number > v_group.capacity) then
      return jsonb_build_object('ok', false, 'error', 'slot_out_of_range');
    end if;
    v_number := p_slot_number;
  else
    v_number := public.first_free_slot_number(p_group_id);
    if v_number is null then
      return jsonb_build_object('ok', false, 'error', 'group_full', 'filled', v_filled, 'capacity', v_group.capacity);
    end if;
  end if;

  insert into public.group_slots (group_id, stage_id, slot_number, team_id, source, added_by)
  values (p_group_id, v_group.stage_id, v_number, p_team_id, p_source, p_actor)
  on conflict (group_id, slot_number) do update
     set team_id = excluded.team_id,
         source = excluded.source,
         added_by = excluded.added_by,
         confirmed_at = null,
         is_vip = false,
         ticket_token = encode(extensions.gen_random_bytes(16), 'hex')
   where public.group_slots.team_id is null
  returning id into v_slot_id;
  if v_slot_id is null then
    return jsonb_build_object('ok', false, 'error', 'slot_taken');
  end if;

  return jsonb_build_object(
    'ok', true, 'slot_id', v_slot_id, 'slot_number', v_number,
    'filled', v_filled + 1, 'capacity', v_group.capacity, 'overflow', v_filled + 1 > v_group.capacity
  );
exception
  when unique_violation then
    -- Та же команда параллельно заняла слот в другой группе стадии
    return jsonb_build_object('ok', false, 'error', 'team_already_in_stage');
end;
$$;

-- Освободить строку слота: сверх вместимости — удалить, в пределах — очистить.
-- Билет перевыпускается, чтобы старая ссылка не показывала чужую команду (SEC-26).
create or replace function public.clear_slot_row(p_slot_id uuid, p_capacity integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.group_slots where id = p_slot_id and slot_number > p_capacity;
  update public.group_slots
     set team_id = null, source = 'manual', confirmed_at = null, added_by = null, is_vip = false,
         ticket_token = encode(extensions.gen_random_bytes(16), 'hex')
   where id = p_slot_id;
end;
$$;

-- 11а.2. Убрать команду из слота
create or replace function public.release_slot(p_group_id uuid, p_slot_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
  v_slot public.group_slots%rowtype;
begin
  select * into v_group from public.groups where id = p_group_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'group_not_found');
  end if;
  select * into v_slot from public.group_slots where id = p_slot_id and group_id = p_group_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'slot_not_found');
  end if;
  if v_slot.team_id is null then
    return jsonb_build_object('ok', true, 'team_id', null, 'slot_number', v_slot.slot_number);
  end if;
  perform public.clear_slot_row(v_slot.id, v_group.capacity);
  return jsonb_build_object('ok', true, 'team_id', v_slot.team_id, 'slot_number', v_slot.slot_number);
end;
$$;

-- 11а.3. Заменить команду в занятом слоте (источник «замена»)
create or replace function public.replace_slot_team(p_group_id uuid, p_slot_id uuid, p_team_id uuid, p_actor uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
  v_slot public.group_slots%rowtype;
  v_other_group text;
begin
  select * into v_group from public.groups where id = p_group_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'group_not_found');
  end if;
  select * into v_slot from public.group_slots where id = p_slot_id and group_id = p_group_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'slot_not_found');
  end if;
  if v_slot.team_id is null then
    return jsonb_build_object('ok', false, 'error', 'slot_empty');
  end if;
  if v_slot.team_id = p_team_id then
    return jsonb_build_object('ok', true, 'old_team_id', v_slot.team_id, 'slot_number', v_slot.slot_number);
  end if;
  if not exists (select 1 from public.teams where id = p_team_id) then
    return jsonb_build_object('ok', false, 'error', 'team_not_found');
  end if;
  select g.name into v_other_group
    from public.group_slots s join public.groups g on g.id = s.group_id
   where s.stage_id = v_group.stage_id and s.team_id = p_team_id
   limit 1;
  if v_other_group is not null then
    return jsonb_build_object('ok', false, 'error', 'team_already_in_stage', 'group_name', v_other_group);
  end if;
  update public.group_slots
     set team_id = p_team_id, source = 'replacement', confirmed_at = null, added_by = p_actor,
         ticket_token = encode(extensions.gen_random_bytes(16), 'hex')
   where id = v_slot.id;
  return jsonb_build_object('ok', true, 'old_team_id', v_slot.team_id, 'slot_number', v_slot.slot_number);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'team_already_in_stage');
end;
$$;

-- 11а.4. Переместить команду в другой слот / группу той же стадии.
-- Занятый целевой слот — обмен командами. Группы блокируются в порядке id (без дедлоков).
create or replace function public.move_slot(
  p_from_group_id uuid,
  p_slot_id uuid,
  p_to_group_id uuid,
  p_to_slot_number integer default null,
  p_allow_overflow boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from public.groups%rowtype;
  v_to public.groups%rowtype;
  v_slot public.group_slots%rowtype;
  v_target public.group_slots%rowtype;
  v_number integer;
  v_filled integer;
  v_other_team uuid;
begin
  perform 1 from public.groups where id in (p_from_group_id, p_to_group_id) order by id for update;
  select * into v_from from public.groups where id = p_from_group_id;
  select * into v_to from public.groups where id = p_to_group_id;
  if v_from.id is null or v_to.id is null then
    return jsonb_build_object('ok', false, 'error', 'group_not_found');
  end if;
  if v_from.stage_id <> v_to.stage_id then
    return jsonb_build_object('ok', false, 'error', 'different_stage');
  end if;
  select * into v_slot from public.group_slots where id = p_slot_id and group_id = p_from_group_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'slot_not_found');
  end if;
  if v_slot.team_id is null then
    return jsonb_build_object('ok', false, 'error', 'slot_empty');
  end if;

  if p_to_slot_number is null then
    if v_from.id = v_to.id then
      return jsonb_build_object('ok', true, 'slot_number', v_slot.slot_number, 'swapped', false);
    end if;
    v_number := public.first_free_slot_number(v_to.id);
    if v_number is null then
      return jsonb_build_object('ok', false, 'error', 'group_full');
    end if;
  else
    if p_to_slot_number < 1 or p_to_slot_number > 200 then
      return jsonb_build_object('ok', false, 'error', 'slot_out_of_range');
    end if;
    v_number := p_to_slot_number;
  end if;
  if v_from.id = v_to.id and v_number = v_slot.slot_number then
    return jsonb_build_object('ok', true, 'slot_number', v_number, 'swapped', false);
  end if;

  select * into v_target from public.group_slots where group_id = v_to.id and slot_number = v_number for update;
  v_other_team := v_target.team_id;

  if not coalesce(p_allow_overflow, true) and v_other_team is null and v_from.id <> v_to.id then
    select count(*) into v_filled from public.group_slots where group_id = v_to.id and team_id is not null;
    if v_filled >= v_to.capacity or v_number > v_to.capacity then
      return jsonb_build_object('ok', false, 'error', 'group_full');
    end if;
  end if;

  -- Освобождаем исходный слот, чтобы не нарушить unique(stage_id, team_id) на время обмена
  update public.group_slots set team_id = null where id = v_slot.id;

  insert into public.group_slots (group_id, stage_id, slot_number, team_id, source, confirmed_at, added_by)
  values (v_to.id, v_to.stage_id, v_number, v_slot.team_id, v_slot.source, v_slot.confirmed_at, v_slot.added_by)
  on conflict (group_id, slot_number) do update
     set team_id = excluded.team_id, source = excluded.source, confirmed_at = excluded.confirmed_at,
         added_by = excluded.added_by, ticket_token = encode(extensions.gen_random_bytes(16), 'hex');

  if v_other_team is not null then
    update public.group_slots
       set team_id = v_other_team, source = v_target.source, confirmed_at = v_target.confirmed_at,
           added_by = v_target.added_by, ticket_token = encode(extensions.gen_random_bytes(16), 'hex')
     where id = v_slot.id;
  else
    perform public.clear_slot_row(v_slot.id, v_from.capacity);
  end if;

  return jsonb_build_object('ok', true, 'slot_number', v_number, 'swapped', v_other_team is not null, 'other_team_id', v_other_team);
end;
$$;

-- 11а.5. Сохранить результаты игры одной ревизией (5C).
-- Защита: блокировка игры, проверка ожидаемой ревизии (две вкладки / два судьи),
-- повторная серверная валидация (места уникальны 1..N, киллы 0..max, состав группы).
create or replace function public.save_game_results(
  p_match_id uuid,
  p_rows jsonb,
  p_expected_revision integer,
  p_note text,
  p_actor uuid,
  p_kind text default 'save',
  p_rolled_back_to integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches%rowtype;
  v_max_kills integer;
  v_total integer;
  v_distinct integer;
  v_played integer;
  v_bad_place integer;
  v_dup_place integer;
  v_bad_kills integer;
  v_missing integer;
  v_unknown integer;
  v_rev integer;
  v_snapshot jsonb;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_kind not in ('save', 'rollback') or p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;

  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'match_not_found');
  end if;
  if v_match.results_revision <> coalesce(p_expected_revision, -1) then
    return jsonb_build_object('ok', false, 'error', 'revision_conflict', 'current_revision', v_match.results_revision);
  end if;
  select max_team_kills into v_max_kills from public.tournaments where id = v_match.tournament_id;

  begin
    with r as (
      select x.team_id, coalesce(x.absent, false) as absent,
             case when coalesce(x.absent, false) then null else x.place end as place,
             case when coalesce(x.absent, false) then 0 else x.kills end as kills
        from jsonb_to_recordset(p_rows) as x(team_id uuid, place integer, kills integer, absent boolean)
    )
    select count(*),
           count(distinct team_id),
           count(*) filter (where not absent),
           count(*) filter (where not absent and (place is null or place < 1)),
           count(*) filter (where not absent and (kills is null or kills < 0 or kills > v_max_kills)),
           jsonb_agg(jsonb_build_object('team_id', team_id, 'place', place, 'kills', kills, 'absent', absent)
                     order by absent, place, team_id)
      into v_total, v_distinct, v_played, v_bad_place, v_bad_kills, v_snapshot
      from r;
  exception
    when invalid_text_representation or numeric_value_out_of_range or datatype_mismatch or invalid_parameter_value then
      return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end;

  if v_total = 0 or v_played = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty');
  end if;
  if v_distinct <> v_total or exists (select 1 from jsonb_array_elements(v_snapshot) e where e->>'team_id' is null) then
    return jsonb_build_object('ok', false, 'error', 'duplicate_team');
  end if;
  if v_bad_kills > 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_kills', 'max_kills', v_max_kills);
  end if;
  select count(*) into v_bad_place from jsonb_array_elements(v_snapshot) e
   where not (e->>'absent')::boolean and ((e->>'place') is null or (e->>'place')::integer not between 1 and v_played);
  if v_bad_place > 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_place', 'max_place', v_played);
  end if;
  select count(*) - count(distinct e->>'place') into v_dup_place from jsonb_array_elements(v_snapshot) e
   where not (e->>'absent')::boolean;
  if v_dup_place > 0 then
    return jsonb_build_object('ok', false, 'error', 'duplicate_place');
  end if;

  -- Состав: все команды из слотов группы обязаны быть в списке (сыграла или «не играла»);
  -- допускаются и прежние участники этой игры (если их заменили после неё).
  select count(*) into v_missing
    from public.group_slots s
   where s.group_id = v_match.group_id and s.team_id is not null
     and not exists (select 1 from jsonb_array_elements(v_snapshot) e where (e->>'team_id')::uuid = s.team_id);
  if v_missing > 0 then
    return jsonb_build_object('ok', false, 'error', 'missing_teams', 'missing', v_missing);
  end if;
  select count(*) into v_unknown
    from jsonb_array_elements(v_snapshot) e
   where not exists (select 1 from public.group_slots s where s.group_id = v_match.group_id and s.team_id = (e->>'team_id')::uuid)
     and not exists (select 1 from public.game_results g where g.match_id = v_match.id and g.team_id = (e->>'team_id')::uuid)
     and not exists (select 1 from public.result_revisions rv, jsonb_array_elements(rv.rows) re
                      where rv.match_id = v_match.id and re->>'team_id' = e->>'team_id');
  if v_unknown > 0 then
    return jsonb_build_object('ok', false, 'error', 'unknown_team');
  end if;

  delete from public.game_results where match_id = v_match.id;
  insert into public.game_results (match_id, group_id, team_id, place, kills, absent)
  select v_match.id, v_match.group_id, (e->>'team_id')::uuid, (e->>'place')::integer, (e->>'kills')::integer, (e->>'absent')::boolean
    from jsonb_array_elements(v_snapshot) e;

  v_rev := v_match.results_revision + 1;
  update public.matches
     set results_revision = v_rev,
         results_note = v_note,
         status = case when status in ('scheduled', 'live', 'postponed') then 'finished'::public.match_status else status end
   where id = v_match.id;

  insert into public.result_revisions (match_id, tournament_id, revision, kind, rows, note, rolled_back_to, after_final, created_by)
  values (v_match.id, v_match.tournament_id, v_rev, p_kind, v_snapshot, v_note,
          case when p_kind = 'rollback' then p_rolled_back_to else null end,
          v_match.finalized_revision is not null, p_actor);

  return jsonb_build_object('ok', true, 'revision', v_rev, 'after_final', v_match.finalized_revision is not null);
end;
$$;

-- 11а.6. Поиск команд библиотеки по названию, тегу и алиасам (нормализованным на сервере сайта).
-- Без pg_trgm: ILIKE по нормализованным полям + ранжирование (точное > префикс > вхождение).
create or replace function public.search_teams(p_query text, p_limit integer default 20)
returns table (id uuid, slug text, name text, tag text, logo_path text, score integer)
language sql
stable
security definer
set search_path = ''
as $$
  with q as (
    select v, replace(replace(replace(v, '\', '\\'), '%', '\%'), '_', '\_') as e
      from (select lower(btrim(coalesce(p_query, ''))) as v) s
  ),
  scored as (
    select t.id, t.slug, t.name, t.tag, t.logo_path,
           greatest(
             case when t.name_normalized = q.v then 100
                  when t.name_normalized like q.e || '%' then 80
                  when t.name_normalized like '%' || q.e || '%' then 60 else 0 end,
             case when t.tag_normalized = q.v then 95
                  when t.tag_normalized like q.e || '%' then 70 else 0 end,
             coalesce((select max(case when a.alias_normalized = q.v then 90
                                       when a.alias_normalized like q.e || '%' then 65
                                       when a.alias_normalized like '%' || q.e || '%' then 50 else 0 end)
                         from public.team_aliases a where a.team_id = t.id), 0)
           ) as score
      from public.teams t, q
     where q.v <> ''
  )
  select id, slug, name, tag, logo_path, score
    from scored
   where score > 0
   order by score desc, name
   limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

-- ---------------------------------------------------------------------
-- 11б. Этап 3: очередь отправки, аренда бота, права бота, привязки
-- ---------------------------------------------------------------------

create or replace function public.outbox_event(p_job_id bigint, p_attempt integer, p_event text, p_http integer default null, p_detail text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.bot_outbox_events (job_id, attempt, event, http_status, detail)
  values (p_job_id, coalesce(p_attempt, 0), p_event, p_http, left(p_detail, 500));
$$;

-- Детерминированный сдвиг турнира 0..5000 мс (6.13 в): одинаковое время у разных турниров
-- разносится, у одного турнира сдвиг всегда одинаковый.
create or replace function public.outbox_tournament_offset_ms(p_tournament_id uuid)
returns integer
language sql
immutable
security definer
set search_path = ''
as $$
  select case when p_tournament_id is null then 0
              else (abs(hashtextextended(p_tournament_id::text, 0)) % 5001)::integer end;
$$;

-- 11б.1. Поставить задачу в очередь со склейкой по dedupe_key (6.13 д).
--  * критичные (priority >= 100): без склейки и со сдвигом не больше 2 с;
--  * склейка: новая заявка обновляет pending-задачу и сдвигает run_after на p_debounce_ms,
--    но не позже first_enqueued_at + p_max_debounce_ms.
create or replace function public.enqueue_outbox_job(
  p_kind text,
  p_payload jsonb,
  p_priority integer default 50,
  p_dedupe_key text default null,
  p_chat_id bigint default null,
  p_tournament_id uuid default null,
  p_recipient_telegram_id bigint default null,
  p_run_after timestamptz default null,
  p_expires_at timestamptz default null,
  p_jitter boolean default true,
  p_batch_index integer default 0,
  p_batch_step_ms integer default 2000,
  p_max_jitter_ms integer default 5000,
  p_debounce_ms integer default 3000,
  p_max_debounce_ms integer default 15000,
  p_max_attempts integer default 8,
  p_created_by uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := case when coalesce(p_priority, 50) >= 100 then null else nullif(btrim(coalesce(p_dedupe_key, '')), '') end;
  v_base timestamptz := coalesce(p_run_after, now());
  v_offset integer := 0;
  v_existing public.bot_outbox%rowtype;
  v_id bigint;
  v_try integer := 0;
begin
  if p_kind is null or p_kind !~ '^[a-z_]{3,40}$' or p_payload is null or jsonb_typeof(p_payload) <> 'object'
     or coalesce(p_priority, 50) not between 0 and 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;

  if p_jitter then
    v_offset := least(public.outbox_tournament_offset_ms(p_tournament_id),
                      case when coalesce(p_priority, 50) >= 100 then 2000 else greatest(coalesce(p_max_jitter_ms, 5000), 0) end)
                + greatest(coalesce(p_batch_index, 0), 0) * greatest(coalesce(p_batch_step_ms, 0), 0);
  end if;

  loop
    v_try := v_try + 1;
    if v_key is not null then
      select * into v_existing from public.bot_outbox where dedupe_key = v_key and status = 'pending' for update;
      if found then
        update public.bot_outbox
           set payload = p_payload,
               priority = greatest(priority, coalesce(p_priority, 50)),
               run_after = least(greatest(run_after, now() + make_interval(secs => p_debounce_ms / 1000.0)),
                                 first_enqueued_at + make_interval(secs => p_max_debounce_ms / 1000.0)),
               expires_at = coalesce(p_expires_at, expires_at),
               chat_id = coalesce(p_chat_id, chat_id)
         where id = v_existing.id;
        perform public.outbox_event(v_existing.id, v_existing.attempts, 'merged');
        return jsonb_build_object('ok', true, 'job_id', v_existing.id, 'merged', true);
      end if;
    end if;
    begin
      insert into public.bot_outbox (kind, priority, payload, dedupe_key, chat_id, tournament_id, recipient_telegram_id,
                                     run_after, first_enqueued_at, expires_at, max_attempts, created_by)
      values (p_kind, coalesce(p_priority, 50), p_payload, v_key, p_chat_id, p_tournament_id, p_recipient_telegram_id,
              v_base + make_interval(secs => (v_offset + case when v_key is not null then greatest(p_debounce_ms, 0) else 0 end) / 1000.0),
              now(), p_expires_at, greatest(least(coalesce(p_max_attempts, 8), 50), 1), p_created_by)
      returning id into v_id;
      perform public.outbox_event(v_id, 0, 'enqueued', null, case when v_offset > 0 then 'jitter_ms=' || v_offset else null end);
      return jsonb_build_object('ok', true, 'job_id', v_id, 'merged', false, 'jitter_ms', v_offset);
    exception
      when unique_violation then
        -- параллельная постановка с тем же ключом: повторяем и склеиваем
        if v_try >= 3 then raise; end if;
    end;
  end loop;
end;
$$;

-- 11б.2. Взять задачи (6.13 а). FOR UPDATE SKIP LOCKED + повторная проверка статуса: одну
-- задачу не возьмут два воркера. Пропускаются чаты на паузе, чаты и ключи, по которым уже идёт
-- отправка, остановленные выключателями турниры и типы. Из одного чата — одна задача за раз.
-- Защита от голодания: приоритет ниже 50 растёт на 1 за каждые 30 с ожидания, но не выше 50.
create or replace function public.claim_outbox_jobs(p_worker text, p_limit integer default 1, p_lease_seconds integer default 60)
returns setof public.bot_outbox
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids bigint[];
begin
  if p_worker is null or char_length(p_worker) not between 3 and 100 then
    raise exception 'invalid worker' using errcode = '22023';
  end if;

  with expired as (
    update public.bot_outbox
       set status = 'expired', locked_until = null
     where status = 'pending' and expires_at is not null and expires_at <= now()
    returning id, attempts
  )
  insert into public.bot_outbox_events (job_id, attempt, event) select id, attempts, 'expired' from expired;

  if exists (select 1 from public.bot_queue_controls c where c.scope = 'global' and c.paused) then
    return;
  end if;

  with ready as (
    select j.id, j.chat_id, j.run_after, j.created_at,
           case when j.priority >= 50 then j.priority
                else least(50, j.priority + floor(extract(epoch from (now() - j.created_at)) / 30)::integer) end as eff
      from public.bot_outbox j
     where j.status = 'pending'
       and j.run_after <= now()
       and not exists (select 1 from public.bot_queue_controls c
                        where c.paused and (c.scope = 'kind:' || j.kind
                                            or (j.tournament_id is not null and c.scope = 'tournament:' || j.tournament_id::text)))
       and (j.chat_id is null or not exists (select 1 from public.tg_chat_throttle t where t.chat_id = j.chat_id and t.next_allowed_at > now()))
       and (j.chat_id is null or not exists (select 1 from public.bot_outbox p where p.status = 'processing' and p.chat_id = j.chat_id))
       and (j.dedupe_key is null or not exists (select 1 from public.bot_outbox p where p.status = 'processing' and p.dedupe_key = j.dedupe_key))
  ),
  ranked as (
    select id, eff, run_after, created_at,
           row_number() over (partition by coalesce(chat_id, -id) order by eff desc, run_after, created_at, id) as rn
      from ready
  )
  select array_agg(id order by eff desc, run_after, created_at, id) into v_ids
    from (select id, eff, run_after, created_at from ranked where rn = 1
          order by eff desc, run_after, created_at, id
          limit greatest(least(coalesce(p_limit, 1), 50), 1)) s;

  if v_ids is null then
    return;
  end if;

  return query
  with locked as (
    select id from public.bot_outbox
     where id = any (v_ids) and status = 'pending'
     for update skip locked
  ),
  claimed as (
    update public.bot_outbox b
       set status = 'processing',
           locked_until = now() + make_interval(secs => greatest(least(coalesce(p_lease_seconds, 60), 600), 10)),
           locked_by = p_worker,
           attempts = b.attempts + 1
      from locked
     where b.id = locked.id
    returning b.*
  ),
  logged as (
    insert into public.bot_outbox_events (job_id, attempt, event, detail)
    select id, attempts, 'claimed', p_worker from claimed
  )
  select * from claimed order by array_position(v_ids, claimed.id);
end;
$$;

-- Пауза чата после отправки: минимальный интервал + лимит сообщений в минуту для групп
create or replace function public.touch_chat_throttle(p_chat_id bigint, p_min_interval_ms integer, p_group_per_minute integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.tg_chat_throttle%rowtype;
  v_next timestamptz := now() + make_interval(secs => greatest(coalesce(p_min_interval_ms, 1100), 0) / 1000.0);
begin
  if p_chat_id is null then return; end if;
  insert into public.tg_chat_throttle (chat_id, next_allowed_at) values (p_chat_id, now())
  on conflict (chat_id) do nothing;
  select * into v_row from public.tg_chat_throttle where chat_id = p_chat_id for update;
  if p_chat_id < 0 then
    if v_row.window_started_at is null or v_row.window_started_at <= now() - interval '60 seconds' then
      v_row.window_started_at := now();
      v_row.window_count := 1;
    else
      v_row.window_count := v_row.window_count + 1;
    end if;
    if v_row.window_count >= greatest(coalesce(p_group_per_minute, 20), 1) then
      v_next := greatest(v_next, v_row.window_started_at + interval '60 seconds');
    end if;
  end if;
  update public.tg_chat_throttle
     set next_allowed_at = greatest(next_allowed_at, v_next),
         window_started_at = v_row.window_started_at,
         window_count = v_row.window_count,
         paused_reason = null
   where chat_id = p_chat_id;
end;
$$;

-- 11б.3. Задача выполнена (ответ Telegram ok:true). Если аренду уже отобрал reaper — false.
create or replace function public.complete_outbox_job(
  p_job_id bigint,
  p_worker text,
  p_message_id bigint default null,
  p_chat_min_interval_ms integer default 1100,
  p_group_per_minute integer default 20,
  p_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.bot_outbox%rowtype;
begin
  update public.bot_outbox
     set status = 'sent', sent_at = now(), telegram_message_id = coalesce(p_message_id, telegram_message_id),
         locked_until = null, last_error = null
   where id = p_job_id and status = 'processing' and locked_by = p_worker
  returning * into v_job;
  if not found then
    return false;
  end if;
  perform public.touch_chat_throttle(v_job.chat_id, p_chat_min_interval_ms, p_group_per_minute);
  perform public.outbox_event(v_job.id, v_job.attempts, 'sent', 200, p_note);
  return true;
end;
$$;

-- 11б.4. Ошибка задачи. Решение (повтор/статус) принимает воркер по коду ответа Telegram,
-- функция применяет его атомарно: лимит попыток → dead, пауза чата при 429, склейка без
-- нарушения уникального индекса (старая задача → superseded, если уже есть новая pending).
create or replace function public.fail_outbox_job(
  p_job_id bigint,
  p_worker text,
  p_outcome text,
  p_error text,
  p_http_status integer default null,
  p_delay_ms integer default null,
  p_chat_pause_ms integer default null,
  p_possible_duplicate boolean default false
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.bot_outbox%rowtype;
  v_status text;
begin
  if p_outcome not in ('retry', 'dead', 'needs_start', 'blocked', 'skipped_no_binding', 'blocked_subscription', 'cancelled') then
    raise exception 'invalid outcome' using errcode = '22023';
  end if;
  select * into v_job from public.bot_outbox where id = p_job_id and status = 'processing' and locked_by = p_worker for update;
  if not found then
    return 'lease_lost';
  end if;

  if p_chat_pause_ms is not null and p_chat_pause_ms > 0 and v_job.chat_id is not null then
    insert into public.tg_chat_throttle (chat_id, next_allowed_at, paused_reason)
    values (v_job.chat_id, now() + make_interval(secs => p_chat_pause_ms / 1000.0), 'retry_after')
    on conflict (chat_id) do update
      set next_allowed_at = greatest(public.tg_chat_throttle.next_allowed_at, excluded.next_allowed_at),
          paused_reason = 'retry_after';
  end if;
  if p_possible_duplicate then
    perform public.outbox_event(v_job.id, v_job.attempts, 'possible_duplicate', p_http_status, 'неизвестно, дошло ли сообщение');
  end if;

  v_status := case
    when p_outcome = 'retry' and v_job.attempts >= v_job.max_attempts then 'dead'
    when p_outcome = 'retry' then 'pending'
    else p_outcome
  end;
  if v_status = 'pending' and v_job.dedupe_key is not null
     and exists (select 1 from public.bot_outbox o where o.dedupe_key = v_job.dedupe_key and o.status = 'pending' and o.id <> v_job.id) then
    v_status := 'superseded';
  end if;

  update public.bot_outbox
     set status = v_status,
         run_after = case when v_status = 'pending' then now() + make_interval(secs => greatest(coalesce(p_delay_ms, 1000), 0) / 1000.0) else run_after end,
         locked_until = null,
         uncertain_attempts = uncertain_attempts + case when p_possible_duplicate then 1 else 0 end,
         last_error = left(p_error, 500),
         last_http_status = p_http_status
   where id = v_job.id;
  perform public.outbox_event(v_job.id, v_job.attempts,
    case v_status when 'pending' then 'retry' when 'dead' then 'dead' when 'superseded' then 'superseded'
                  when 'cancelled' then 'cancelled' when 'blocked_subscription' then 'blocked'
                  when 'blocked' then 'blocked' else 'skipped' end,
    p_http_status, left(p_error, 500));
  return v_status;
end;
$$;

-- 11б.5. Возврат «зависших» задач с истёкшей арендой (воркер упал во время отправки)
create or replace function public.reap_stale_outbox_jobs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.bot_outbox%rowtype;
  v_count integer := 0;
  v_status text;
begin
  for v_job in
    select * from public.bot_outbox where status = 'processing' and locked_until < now() for update skip locked
  loop
    v_status := case when v_job.attempts >= v_job.max_attempts then 'dead' else 'pending' end;
    if v_status = 'pending' and v_job.dedupe_key is not null
       and exists (select 1 from public.bot_outbox o where o.dedupe_key = v_job.dedupe_key and o.status = 'pending') then
      v_status := 'superseded';
    end if;
    update public.bot_outbox
       set status = v_status, locked_until = null, run_after = now(),
           uncertain_attempts = uncertain_attempts + 1,
           last_error = 'аренда истекла: воркер остановился во время отправки'
     where id = v_job.id;
    perform public.outbox_event(v_job.id, v_job.attempts, 'reaped', null, 'возможен дубль: исход прошлой попытки неизвестен');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- 11б.6. Пользователь нажал /start: личные задачи «нужно нажать /start» возвращаются в очередь
create or replace function public.requeue_needs_start(p_telegram_user_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.bot_outbox%rowtype;
  v_count integer := 0;
  v_status text;
begin
  for v_job in
    select * from public.bot_outbox where status in ('needs_start', 'blocked') and recipient_telegram_id = p_telegram_user_id
       and (expires_at is null or expires_at > now()) for update
  loop
    v_status := case when v_job.dedupe_key is not null
                       and exists (select 1 from public.bot_outbox o where o.dedupe_key = v_job.dedupe_key and o.status = 'pending')
                     then 'superseded' else 'pending' end;
    update public.bot_outbox set status = v_status, run_after = now(), attempts = 0, last_error = null where id = v_job.id;
    perform public.outbox_event(v_job.id, 0, case when v_status = 'pending' then 'requeued' else 'superseded' end);
    v_count := v_count + case when v_status = 'pending' then 1 else 0 end;
  end loop;
  return v_count;
end;
$$;

-- 11б.7. Аренда «один активный экземпляр бота» (6.1). Повторный вызов тем же holder — heartbeat.
create or replace function public.acquire_bot_lock(p_name text, p_holder text, p_ttl_seconds integer default 30, p_status jsonb default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_holder text;
begin
  if p_name is null or p_holder is null or char_length(p_holder) not between 3 and 100 then
    return false;
  end if;
  insert into public.bot_runtime_lock (name, holder, expires_at, status)
  values (p_name, p_holder, now() + make_interval(secs => greatest(coalesce(p_ttl_seconds, 30), 5)), coalesce(p_status, '{}'::jsonb))
  on conflict (name) do update
     set holder = excluded.holder,
         acquired_at = case when public.bot_runtime_lock.holder = excluded.holder then public.bot_runtime_lock.acquired_at else now() end,
         heartbeat_at = now(),
         expires_at = excluded.expires_at,
         status = case when p_status is null then public.bot_runtime_lock.status else excluded.status end
   where public.bot_runtime_lock.holder = excluded.holder or public.bot_runtime_lock.expires_at < now()
  returning holder into v_holder;
  return v_holder = p_holder;
end;
$$;

create or replace function public.release_bot_lock(p_name text, p_holder text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with d as (delete from public.bot_runtime_lock where name = p_name and holder = p_holder returning 1)
  select exists (select 1 from d);
$$;

-- 11б.8. Права Telegram-пользователя в турнире (зеркало permissions.policy.ts, раздел 4):
-- владелец — всё; организатор — свои турниры; судья — набор по умолчанию; помощник — выданное.
create or replace function public.bot_actor_access(p_telegram_user_id bigint, p_tournament_id uuid, p_action text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_users%rowtype;
  v_owner uuid;
  v_staff public.tournament_staff%rowtype;
  v_allowed boolean := false;
begin
  select u.* into v_user
    from public.tg_organizers o join public.app_users u on u.id = o.user_id
   where o.telegram_user_id = p_telegram_user_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_linked');
  end if;
  if not v_user.is_active then
    return jsonb_build_object('ok', false, 'error', 'account_inactive');
  end if;
  select owner_id into v_owner from public.tournaments where id = p_tournament_id;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_user.role = 'owner' or (v_user.role = 'organizer' and v_owner = v_user.id) then
    v_allowed := true;
  else
    select * into v_staff from public.tournament_staff where tournament_id = p_tournament_id and user_id = v_user.id;
    if found then
      v_allowed := case
        when v_staff.role = 'judge' then p_action in ('tournament.view', 'results.edit', 'proofs.review', 'disputes.review', 'roster.replace')
        when v_staff.role::text = 'manager' then p_action in ('tournament.view', 'slots.edit', 'stages.edit', 'proofs.review', 'lobby.edit',
                                                             'roster.replace', 'telegram.publish', 'telegram.broadcast', 'audit.view')
        else p_action = 'tournament.view' or (p_action = any (v_staff.permissions))
      end;
    else
      -- чужой турнир выглядит как несуществующий
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
  end if;
  if not v_allowed then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'user_id', v_user.id);
  end if;
  return jsonb_build_object('ok', true, 'user_id', v_user.id, 'role', v_user.role,
                            'subscription_active', public.is_subscription_active(v_owner));
end;
$$;

-- Турниры, где Telegram-пользователь может выполнить действие (для inline-кнопок бота)
create or replace function public.bot_list_tournaments(p_telegram_user_id bigint, p_action text, p_limit integer default 10)
returns table (id uuid, title text, starts_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.title, t.starts_at
    from public.tournaments t
   where t.status <> 'finished'
     and (public.bot_actor_access(p_telegram_user_id, t.id, p_action) ->> 'ok')::boolean
   order by t.starts_at desc nulls last, t.created_at desc
   limit least(greatest(coalesce(p_limit, 10), 1), 20);
$$;

-- 11б.9. Привязать тему (повторная привязка той же темы обновляет и реактивирует запись)
create or replace function public.upsert_chat_binding(
  p_chat_id bigint,
  p_thread_id bigint,
  p_purpose text,
  p_tournament_id uuid,
  p_group_id uuid,
  p_label text,
  p_chat_title text,
  p_user_id uuid,
  p_telegram_id bigint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select id into v_id from public.tg_chat_bindings
   where chat_id = p_chat_id and coalesce(thread_id, 0) = coalesce(p_thread_id, 0) and purpose = p_purpose
     and tournament_id = p_tournament_id
     and coalesce(group_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(p_group_id, '00000000-0000-0000-0000-000000000000'::uuid)
   for update;
  if found then
    update public.tg_chat_bindings
       set is_active = true, inactive_reason = null, label = coalesce(left(p_label, 120), label),
           chat_title = coalesce(left(p_chat_title, 255), chat_title), bound_by_user = p_user_id, bound_by_telegram_id = p_telegram_id
     where id = v_id;
    return v_id;
  end if;
  insert into public.tg_chat_bindings (chat_id, thread_id, purpose, tournament_id, group_id, label, chat_title, bound_by_user, bound_by_telegram_id)
  values (p_chat_id, p_thread_id, p_purpose, p_tournament_id, p_group_id, left(p_label, 120), left(p_chat_title, 255), p_user_id, p_telegram_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Группа превратилась в супергруппу: Telegram прислал migrate_to_chat_id (6.13 е)
create or replace function public.migrate_telegram_chat(p_old_chat_id bigint, p_new_chat_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.tg_chat_bindings set chat_id = p_new_chat_id where chat_id = p_old_chat_id;
  get diagnostics v_count = row_count;
  update public.tg_published_messages set deleted_at = now() where chat_id = p_old_chat_id and deleted_at is null;
  update public.bot_outbox set chat_id = p_new_chat_id where chat_id = p_old_chat_id and status in ('pending', 'processing');
  delete from public.tg_chat_throttle where chat_id = p_old_chat_id;
  return v_count;
end;
$$;

-- 11б.10. Панель «Здоровье системы» (5F, 6.13 ж): сводка очереди одним запросом
create or replace function public.outbox_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) as n from public.bot_outbox group by status) s), '{}'::jsonb),
    'pending_by_kind', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) as n from public.bot_outbox where status = 'pending' group by kind) k), '{}'::jsonb),
    'oldest_pending_seconds', (select extract(epoch from (now() - min(run_after)))::integer from public.bot_outbox where status = 'pending' and run_after <= now()),
    'sent_last_hour', (select count(*) from public.bot_outbox where status = 'sent' and sent_at > now() - interval '1 hour'),
    'dead_last_day', (select count(*) from public.bot_outbox where status = 'dead' and updated_at > now() - interval '1 day')
  );
$$;

-- 11б.11. «Повторить» задачу из dead-letter (панель владельца)
create or replace function public.requeue_dead_job(p_job_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.bot_outbox%rowtype;
begin
  select * into v_job from public.bot_outbox where id = p_job_id for update;
  if not found then return 'not_found'; end if;
  if v_job.status not in ('dead', 'skipped_no_binding', 'blocked_subscription', 'expired', 'cancelled') then return 'not_dead'; end if;
  if v_job.dedupe_key is not null and exists (select 1 from public.bot_outbox o where o.dedupe_key = v_job.dedupe_key and o.status = 'pending') then
    return 'superseded';
  end if;
  update public.bot_outbox
     set status = 'pending', attempts = 0, uncertain_attempts = 0, run_after = now(), locked_until = null,
         expires_at = case when expires_at is not null and expires_at <= now() then null else expires_at end
   where id = v_job.id;
  perform public.outbox_event(v_job.id, 0, 'requeued', null, 'повтор из панели');
  return 'pending';
end;
$$;

-- ---------------------------------------------------------------------
-- 11в. Этап 4А: вход через бота, адвент
-- ---------------------------------------------------------------------

-- 11в.1. Бот: человек нажал /start login_<nonce>. Подтверждение одноразовое, 10 минут.
create or replace function public.confirm_tg_login(p_nonce_hash text, p_telegram_user_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.tg_login_requests%rowtype;
begin
  if p_nonce_hash !~ '^[0-9a-f]{64}$' or coalesce(p_telegram_user_id, 0) <= 0 then
    return 'not_found';
  end if;
  select * into v_req from public.tg_login_requests where nonce_hash = p_nonce_hash for update;
  if not found then return 'not_found'; end if;
  if v_req.expires_at < now() or v_req.consumed_at is not null then return 'expired'; end if;
  if v_req.confirmed_at is not null then
    return case when v_req.telegram_user_id = p_telegram_user_id then 'already' else 'expired' end;
  end if;
  update public.tg_login_requests
     set telegram_user_id = p_telegram_user_id, confirmed_at = now()
   where id = v_req.id;
  return 'confirmed';
end;
$$;

-- 11в.2. Сайт: забрать подтверждённый вход (ровно один раз)
create or replace function public.consume_tg_login(p_nonce_hash text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tg bigint;
begin
  if p_nonce_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  update public.tg_login_requests
     set consumed_at = now()
   where nonce_hash = p_nonce_hash
     and confirmed_at is not null
     and consumed_at is null
     and expires_at >= now()
  returning telegram_user_id into v_tg;
  -- Старые запросы убираются заодно
  delete from public.tg_login_requests where expires_at < now() - interval '1 day';
  return v_tg;
end;
$$;

-- 11в.3. Активный сезон: включён и сегодня (МСК) в окне показа (за неделю до старта и неделю после)
create or replace function public.advent_current_season(p_now timestamptz default now())
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
    from public.advent_seasons s
   where s.is_enabled
     and (p_now at time zone 'Europe/Moscow')::date between s.starts_on - 7 and s.starts_on + s.days_count + 6
   order by s.year desc
   limit 1;
$$;

-- Номер «сегодняшнего» дня сезона (может быть ≤ 0 до старта и > days_count после)
create or replace function public.advent_today(p_season_id uuid, p_now timestamptz default now())
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select ((p_now at time zone 'Europe/Moscow')::date - s.starts_on) + 1
    from public.advent_seasons s where s.id = p_season_id;
$$;

-- 11в.4. Сыграл ли Telegram-пользователь (капитан команды) опубликованный матч за последние N дней
create or replace function public.advent_played_recently(p_telegram_user_id bigint, p_days integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.team_captains tc
      join public.game_results gr on gr.team_id = tc.team_id and not gr.absent
      join public.matches m on m.id = gr.match_id
     where tc.telegram_user_id = p_telegram_user_id
       and m.finalized_revision is not null
       and coalesce(m.finalized_at, m.starts_at, m.updated_at) >= now() - make_interval(days => greatest(p_days, 1))
  );
$$;

-- 11в.5. Открыть день. Подписку на каналы проверяет вызывающий (getChatMember), остальное — здесь,
-- в одной транзакции: окно дня, условие «жирного» дня, единственность открытия, выдача промокода
-- из пула (SKIP LOCKED: два человека одновременно не получат один код), значок, билеты.
create or replace function public.advent_open_day(
  p_telegram_user_id bigint,
  p_day integer,
  p_channel text,
  p_subscribed boolean,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_season public.advent_seasons%rowtype;
  v_day public.advent_days%rowtype;
  v_today integer;
  v_open_id uuid;
  v_code_id bigint;
  v_code text;
  v_badge public.badges%rowtype;
begin
  if coalesce(p_telegram_user_id, 0) <= 0 or p_channel not in ('bot', 'site') then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;
  select * into v_season from public.advent_seasons where id = public.advent_current_season(p_now);
  if not found then return jsonb_build_object('ok', false, 'error', 'no_season'); end if;
  v_today := public.advent_today(v_season.id, p_now);
  if p_day is null or p_day < 1 or p_day > v_season.days_count then
    return jsonb_build_object('ok', false, 'error', 'invalid_day');
  end if;
  if p_day > v_today then return jsonb_build_object('ok', false, 'error', 'day_locked'); end if;
  if p_day < v_today - v_season.catch_up_days then return jsonb_build_object('ok', false, 'error', 'day_missed'); end if;

  select * into v_day from public.advent_days where season_id = v_season.id and day_number = p_day;
  if not found then return jsonb_build_object('ok', false, 'error', 'day_not_configured'); end if;

  if exists (select 1 from public.advent_opens where season_id = v_season.id and day_number = p_day and telegram_user_id = p_telegram_user_id) then
    return jsonb_build_object('ok', false, 'error', 'already_opened');
  end if;
  if jsonb_array_length(v_season.required_chats) > 0 and not coalesce(p_subscribed, false) then
    return jsonb_build_object('ok', false, 'error', 'not_subscribed');
  end if;
  if v_day.fat_condition = 'played_match' and not public.advent_played_recently(p_telegram_user_id, v_season.fat_window_days) then
    return jsonb_build_object('ok', false, 'error', 'condition_failed', 'condition', v_day.fat_condition, 'window_days', v_season.fat_window_days);
  end if;

  insert into public.advent_opens (season_id, day_number, telegram_user_id, channel, points, tickets, badge_id)
  values (v_season.id, p_day, p_telegram_user_id, p_channel, v_day.points, v_day.tickets, v_day.badge_id)
  on conflict (season_id, day_number, telegram_user_id) do nothing
  returning id into v_open_id;
  if v_open_id is null then
    return jsonb_build_object('ok', false, 'error', 'already_opened');
  end if;

  if v_day.promo_pool_id is not null then
    update public.advent_promo_codes c
       set claimed_by = p_telegram_user_id, claimed_at = now()
     where c.id = (select x.id from public.advent_promo_codes x
                    where x.pool_id = v_day.promo_pool_id and x.claimed_by is null
                    order by x.id limit 1 for update skip locked)
    returning c.id, c.code into v_code_id, v_code;
    update public.advent_opens
       set promo_code_id = v_code_id, promo_missing = (v_code_id is null)
     where id = v_open_id;
  end if;

  if v_day.badge_id is not null then
    insert into public.tg_user_badges (telegram_user_id, badge_id, source)
    values (p_telegram_user_id, v_day.badge_id, 'advent')
    on conflict do nothing;
    select * into v_badge from public.badges where id = v_day.badge_id;
  end if;

  insert into public.advent_participants (season_id, telegram_user_id)
  values (v_season.id, p_telegram_user_id)
  on conflict do nothing;

  return jsonb_build_object(
    'ok', true,
    'open_id', v_open_id,
    'day', p_day,
    'title', v_day.title,
    'description', v_day.description,
    'points', v_day.points,
    'tickets', v_day.tickets,
    'badge', case when v_badge.id is null then null else jsonb_build_object('title', v_badge.title, 'emoji', v_badge.emoji) end,
    'promo_code', v_code,
    'promo_missing', v_day.promo_pool_id is not null and v_code_id is null
  );
end;
$$;

-- 11в.6. Состояние адвента для одного человека: сетка дней, итоги, значки, промокоды.
-- Награды неоткрытых дней не раскрываются (сюрприз), видно только «жирный» день.
create or replace function public.advent_state(p_telegram_user_id bigint, p_now timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_season public.advent_seasons%rowtype;
  v_today integer;
begin
  select * into v_season from public.advent_seasons where id = public.advent_current_season(p_now);
  if not found then return jsonb_build_object('active', false); end if;
  v_today := public.advent_today(v_season.id, p_now);
  return jsonb_build_object(
    'active', true,
    'season_id', v_season.id,
    'year', v_season.year,
    'title', v_season.title,
    'starts_on', v_season.starts_on,
    'days_count', v_season.days_count,
    'today', v_today,
    'catch_up_days', v_season.catch_up_days,
    'required_chats', v_season.required_chats,
    'seed_hash', v_season.draw_seed_hash,
    'drawn', v_season.drawn_at is not null,
    'notify', coalesce((select p.notify from public.advent_participants p where p.season_id = v_season.id and p.telegram_user_id = p_telegram_user_id), true),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
               'day', g.n,
               'is_fat', coalesce(d.is_fat, false),
               'configured', d.id is not null,
               'opened', o.id is not null,
               'title', case when o.id is not null then d.title end,
               'points', o.points,
               'tickets', o.tickets,
               'promo_code', c.code,
               'promo_missing', o.promo_missing
             ) order by g.n)
        from generate_series(1, v_season.days_count) g(n)
        left join public.advent_days d on d.season_id = v_season.id and d.day_number = g.n
        left join public.advent_opens o on o.season_id = v_season.id and o.day_number = g.n and o.telegram_user_id = p_telegram_user_id
        left join public.advent_promo_codes c on c.id = o.promo_code_id
    ), '[]'::jsonb),
    'totals', (
      select jsonb_build_object('opened', count(*), 'points', coalesce(sum(o.points), 0), 'tickets', coalesce(sum(o.tickets), 0))
        from public.advent_opens o where o.season_id = v_season.id and o.telegram_user_id = p_telegram_user_id
    ),
    'badges', coalesce((
      select jsonb_agg(jsonb_build_object('title', b.title, 'emoji', b.emoji) order by ub.granted_at)
        from public.tg_user_badges ub join public.badges b on b.id = ub.badge_id
       where ub.telegram_user_id = p_telegram_user_id
    ), '[]'::jsonb)
  );
end;
$$;

-- 11в.7. Напоминание «открылся новый день»: раз в день, личные сообщения участникам с notify.
-- Идемпотентно (advent_announcements), задачи — фоновые, растянуты по 50 мс.
create or replace function public.advent_announce_due(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_season public.advent_seasons%rowtype;
  v_today integer;
  v_count integer := 0;
begin
  select * into v_season from public.advent_seasons where id = public.advent_current_season(p_now);
  if not found then return 0; end if;
  v_today := public.advent_today(v_season.id, p_now);
  if v_today < 1 or v_today > v_season.days_count then return 0; end if;
  -- Ночью после 23:00 не будим: если бот лежал весь день, напоминание просто пропускается
  if extract(hour from (p_now at time zone 'Europe/Moscow')) >= 23 then return 0; end if;
  insert into public.advent_announcements (season_id, day_number) values (v_season.id, v_today)
  on conflict do nothing;
  if not found then return 0; end if;

  with targets as (
    select p.telegram_user_id, row_number() over (order by p.joined_at) as rn
      from public.advent_participants p
      join public.tg_users u on u.telegram_user_id = p.telegram_user_id
     where p.season_id = v_season.id and p.notify and u.started_bot and not u.blocked_bot
       and not exists (select 1 from public.advent_opens o
                        where o.season_id = v_season.id and o.day_number = v_today and o.telegram_user_id = p.telegram_user_id)
  ), ins as (
    insert into public.bot_outbox (kind, priority, payload, chat_id, recipient_telegram_id, run_after, expires_at, max_attempts)
    select 'advent_daily', 10,
           jsonb_build_object('chat_id', t.telegram_user_id, 'day', v_today),
           t.telegram_user_id, t.telegram_user_id,
           p_now + make_interval(secs => (t.rn * 0.05)::double precision),
           p_now + interval '20 hours', 3
      from targets t
    returning 1
  )
  select count(*) into v_count from ins;
  update public.advent_announcements set jobs = v_count where season_id = v_season.id and day_number = v_today;
  return v_count;
end;
$$;

-- 11в.8. Включить/выключить напоминания
create or replace function public.advent_set_notify(p_telegram_user_id bigint, p_notify boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_season uuid := public.advent_current_season(now());
begin
  if v_season is null or coalesce(p_telegram_user_id, 0) <= 0 then return false; end if;
  insert into public.advent_participants (season_id, telegram_user_id, notify)
  values (v_season, p_telegram_user_id, coalesce(p_notify, true))
  on conflict (season_id, telegram_user_id) do update set notify = excluded.notify;
  return true;
end;
$$;

-- 11в.9. Билеты для розыгрыша 31 декабря (снимок на момент розыгрыша)
create or replace function public.advent_ticket_totals(p_season_id uuid)
returns table (telegram_user_id bigint, tickets bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select o.telegram_user_id, sum(o.tickets)::bigint
    from public.advent_opens o
   where o.season_id = p_season_id and o.tickets > 0
   group by o.telegram_user_id;
$$;

-- ---------------------------------------------------------------------
-- 11г. Этап 4В-1: /proof
-- ---------------------------------------------------------------------

-- 11г.1. Точное совпадение команды библиотеки по нормализованному названию, тегу или алиасу
create or replace function public.match_team_exact(p_normalized text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with m as (
    select t.id from public.teams t where t.name_normalized = p_normalized or t.tag_normalized = p_normalized
    union
    select a.team_id from public.team_aliases a where a.alias_normalized = p_normalized
  )
  select case (select count(*) from m)
           when 0 then jsonb_build_object('match', 'none')
           when 1 then jsonb_build_object('match', 'matched', 'team_id', (select id from m))
           else jsonb_build_object('match', 'ambiguous') end;
$$;

-- 11г.2. Оценка заявки (6.6) одной транзакцией. Бот уже проверил подписки (p_checks: username,
-- telegram_user_id или null, missing — каналы без подписки). Здесь — правило «1 турнир = 1 аккаунт»
-- и квота. Аккаунты блокируются advisory-lock в порядке id: один аккаунт, поданный двумя
-- командами одновременно, засчитается только одной. Повторная заявка той же команды заменяет ростер.
-- 11д.0. Игрок в бан-листе для этого турнира: бан площадки или бан организатора турнира, ещё не истёк.
create or replace function public.player_banned(p_tournament_id uuid, p_telegram_user_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.player_bans b
     where (b.expires_at is null or b.expires_at > now())
       and (b.owner_id is null or b.owner_id = (select t.owner_id from public.tournaments t where t.id = p_tournament_id))
       and (b.telegram_user_id = p_telegram_user_id
            or (b.pubg_id is not null and b.pubg_id = (select pp.pubg_id from public.player_profiles pp where pp.telegram_user_id = p_telegram_user_id)))
  );
$$;

create or replace function public.evaluate_proof_submission(
  p_tournament_id uuid,
  p_binding_id uuid,
  p_kind text,
  p_chat_id bigint,
  p_thread_id bigint,
  p_message_id bigint,
  p_submitted_by bigint,
  p_team_name text,
  p_team_key text,
  p_team_id uuid,
  p_team_match text,
  p_checks jsonb,
  p_min integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt uuid;
  v_roster uuid;
  v_status text;
  v_valid integer := 0;
  v_unknown integer := 0;
  v_total integer;
  v_c jsonb;
  v_tg bigint;
  v_owner uuid;
  v_out jsonb := '[]'::jsonb;
  v_row_status text;
begin
  if p_tournament_id is null or coalesce(p_submitted_by, 0) <= 0 or p_kind not in ('submit', 'recheck') or jsonb_typeof(p_checks) <> 'array'
     or jsonb_array_length(p_checks) = 0 or jsonb_array_length(p_checks) > 15 or p_min not between 1 and 10 then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;
  v_total := jsonb_array_length(p_checks);

  -- Блокируем ростер команды и все поданные аккаунты (по возрастанию — без взаимных блокировок)
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id::text || ':team:' || p_team_key, 0));
  for v_tg in
    select distinct (c->>'telegram_user_id')::bigint from jsonb_array_elements(p_checks) c
     where c->>'telegram_user_id' is not null order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended(p_tournament_id::text || ':tg:' || v_tg, 0));
  end loop;

  select id into v_roster from public.rosters where tournament_id = p_tournament_id and team_key = p_team_key;

  for v_c in select * from jsonb_array_elements(p_checks) loop
    v_tg := (v_c->>'telegram_user_id')::bigint;
    if v_tg is null then
      v_row_status := 'unknown_id';
      v_unknown := v_unknown + 1;
    elsif jsonb_array_length(coalesce(v_c->'missing', '[]'::jsonb)) > 0 then
      v_row_status := 'not_subscribed';
    elsif coalesce(v_c->>'failed', 'false') = 'true' then
      v_row_status := 'check_failed';
    else
      select m.roster_id into v_owner from public.roster_members m
       where m.tournament_id = p_tournament_id and m.telegram_user_id = v_tg;
      if public.player_banned(p_tournament_id, v_tg) then
        v_row_status := 'banned';
      elsif v_owner is not null and v_owner is distinct from v_roster then
        v_row_status := 'duplicate';
      else
        v_row_status := 'ok';
        v_valid := v_valid + 1;
      end if;
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'username', v_c->>'username', 'telegram_user_id', v_tg, 'status', v_row_status,
      'missing', coalesce(v_c->'missing', '[]'::jsonb)));
  end loop;

  v_status := case when v_valid >= p_min then 'accepted' when v_valid + v_unknown >= p_min then 'pending' else 'rejected' end;

  insert into public.proof_attempts (tournament_id, binding_id, kind, chat_id, thread_id, message_id, submitted_by, team_name, team_key,
                                     team_id, team_match, players, status, valid_count, total_count, min_required)
  values (p_tournament_id, p_binding_id, p_kind, p_chat_id, p_thread_id, p_message_id, p_submitted_by, left(p_team_name, 64), p_team_key,
          p_team_id, p_team_match, p_checks, v_status, v_valid, v_total, p_min)
  returning id into v_attempt;

  insert into public.proof_player_checks (attempt_id, tournament_id, telegram_user_id, username, status, missing_channels)
  select v_attempt, p_tournament_id, (x->>'telegram_user_id')::bigint,
         case when x->>'username' ~ '^[A-Za-z0-9_]{4,32}$' then x->>'username' end,
         x->>'status', x->'missing'
    from jsonb_array_elements(v_out) x;

  -- Перепроверка ростер не меняет: аккаунты остаются за командой до решения судьи
  if p_kind = 'recheck' then
    if v_roster is not null then
      update public.rosters
         set status = case when v_valid >= p_min then 'ok' else 'problem' end, last_recheck_at = now(), updated_at = now()
       where id = v_roster;
    end if;
  elsif v_status = 'accepted' then
    if v_roster is null then
      insert into public.rosters (tournament_id, team_key, team_name, team_id, team_match, captain_telegram_id, attempt_id)
      values (p_tournament_id, p_team_key, left(p_team_name, 64), p_team_id, p_team_match, p_submitted_by, v_attempt)
      returning id into v_roster;
    else
      update public.rosters
         set team_name = left(p_team_name, 64), team_id = coalesce(p_team_id, team_id), team_match = p_team_match,
             captain_telegram_id = p_submitted_by, attempt_id = v_attempt, status = 'ok', updated_at = now()
       where id = v_roster;
      delete from public.roster_members where roster_id = v_roster;
    end if;
    insert into public.roster_members (roster_id, tournament_id, telegram_user_id, username)
    select v_roster, p_tournament_id, (x->>'telegram_user_id')::bigint,
           case when x->>'username' ~ '^[A-Za-z0-9_]{4,32}$' then x->>'username' end
      from jsonb_array_elements(v_out) x where x->>'status' = 'ok';
  end if;

  return jsonb_build_object('ok', true, 'attempt_id', v_attempt, 'roster_id', case when v_status = 'accepted' then v_roster end,
                            'status', case when p_kind = 'recheck' then (case when v_valid >= p_min then 'accepted' else 'rejected' end) else v_status end, 'valid', v_valid, 'total', v_total, 'min', p_min, 'players', v_out);
end;
$$;

-- 11г.3. Отчёт хранится в попытке (бот собирает текст, сайт показывает «Скопировать отчёт»)
create or replace function public.set_proof_report(p_attempt_id uuid, p_report text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.proof_attempts set report = left(coalesce(p_report, ''), 4096) where id = p_attempt_id;
$$;

-- 11г.4. Ожидающие заявки с этим @username (человек нажал /start — заявку можно досчитать)
create or replace function public.pending_proofs_for_username(p_username text)
returns table (attempt_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct a.id
    from public.proof_player_checks c
    join public.proof_attempts a on a.id = c.attempt_id
   where c.status = 'unknown_id'
     and lower(c.username) = lower(p_username)
     and a.status = 'pending'
     and a.created_at > now() - interval '24 hours'
     -- только последняя заявка команды
     and not exists (select 1 from public.proof_attempts b
                      where b.tournament_id = a.tournament_id and b.team_key = a.team_key and b.created_at > a.created_at)
   limit 20;
$$;

-- 11г.6. Группы, перед стартом которых пора перепроверить пруфы (раз на группу)
create or replace function public.proof_groups_due(p_now timestamptz default now())
returns table (group_id uuid, tournament_id uuid, binding_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (g.id) g.id, g.tournament_id, ps.binding_id
    from public.groups g
    join public.proof_settings ps on ps.tournament_id = g.tournament_id and ps.recheck_minutes > 0
    join public.tg_chat_bindings b on b.id = ps.binding_id and b.is_active
   where g.starts_at is not null
     and g.starts_at > p_now
     and g.starts_at <= p_now + make_interval(mins => ps.recheck_minutes)
     and g.status <> 'finished'
     and not exists (select 1 from public.proof_group_rechecks r where r.group_id = g.id)
   order by g.id, ps.updated_at desc
   limit 20;
$$;

-- ---------------------------------------------------------------------
-- 11д. Этап 4В-2: проходка и регистрация
-- ---------------------------------------------------------------------

create or replace function public.advancement_note(
  p_tournament uuid, p_stage uuid, p_qual uuid, p_team uuid, p_action text, p_details jsonb, p_user uuid, p_tg bigint
) returns bigint
language sql
security definer
set search_path = ''
as $$
  insert into public.advancement_log (tournament_id, stage_id, qualification_id, team_id, action, details, actor_user_id, actor_telegram_id)
  values (p_tournament, p_stage, p_qual, p_team, p_action, coalesce(p_details, '{}'::jsonb), p_user, p_tg)
  returning id;
$$;

-- 11д.1. Записать рассчитанный список допущенных (расчёт таблиц — на сайте, тем же калькулятором).
-- Уже существующие записи не трогаются. Одна запись журнала на весь расчёт — откатывается целиком.
create or replace function public.apply_stage_qualifications(p_stage_id uuid, p_rows jsonb, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage public.stages%rowtype;
  v_ids uuid[];
begin
  select * into v_stage from public.stages where id = p_stage_id;
  if not found or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 300 then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('qual:' || p_stage_id::text, 0));
  with ins as (
    insert into public.stage_qualifications (tournament_id, stage_id, team_id, source_stage_id, source_group_id, source_place, source_total, status, reserve_order, origin)
    select v_stage.tournament_id, p_stage_id, (r->>'team_id')::uuid, (r->>'source_stage_id')::uuid, (r->>'source_group_id')::uuid,
           (r->>'source_place')::integer, (r->>'source_total')::numeric,
           case when r->>'reserve_order' is null then 'admitted' else 'reserve' end, (r->>'reserve_order')::integer, 'computed'
      from jsonb_array_elements(p_rows) r
      join public.teams t on t.id = (r->>'team_id')::uuid
    on conflict (stage_id, team_id) do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from ins;
  if array_length(v_ids, 1) is not null then
    perform public.advancement_note(v_stage.tournament_id, p_stage_id, null, null, 'computed',
                                    jsonb_build_object('ids', to_jsonb(v_ids), 'count', array_length(v_ids, 1)), p_actor, null);
  end if;
  return jsonb_build_object('ok', true, 'inserted', coalesce(array_length(v_ids, 1), 0));
end;
$$;

-- Окно открыто для этой записи: общее окно стадии или личный срок резерва
create or replace function public.qualification_window_open(p_q public.stage_qualifications, p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_q.respond_by is not null then p_now < p_q.respond_by
    else exists (select 1 from public.stage_registration_windows w
                  where w.stage_id = p_q.stage_id and p_now >= w.opens_at and p_now < w.closes_at)
  end;
$$;

-- 11д.2. Регистрация капитана в группу (бот и Mini App вызывают одну функцию, E.5).
-- Капитан — по telegram_user_id из team_captains. Смена группы — перенос слота.
create or replace function public.register_stage_slot(p_qualification_id uuid, p_group_id uuid, p_telegram_user_id bigint, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_q public.stage_qualifications%rowtype;
  v_group public.groups%rowtype;
  v_rule public.stage_advancement_rules%rowtype;
  v_res jsonb;
  v_slot public.group_slots%rowtype;
begin
  select * into v_q from public.stage_qualifications where id = p_qualification_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not exists (select 1 from public.team_captains c where c.team_id = v_q.team_id and c.telegram_user_id = p_telegram_user_id) then
    return jsonb_build_object('ok', false, 'error', 'not_captain');
  end if;
  if v_q.status not in ('admitted', 'registered') then return jsonb_build_object('ok', false, 'error', 'not_admitted', 'status', v_q.status); end if;
  if not public.qualification_window_open(v_q, p_now) then return jsonb_build_object('ok', false, 'error', 'window_closed'); end if;
  select * into v_group from public.groups where id = p_group_id and stage_id = v_q.stage_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'group_not_found'); end if;
  select * into v_rule from public.stage_advancement_rules where target_stage_id = v_q.stage_id;
  if found and v_rule.require_proof and not exists (
    select 1 from public.rosters r where r.tournament_id = v_q.tournament_id and r.team_id = v_q.team_id and r.status = 'ok') then
    return jsonb_build_object('ok', false, 'error', 'proof_required');
  end if;

  select * into v_slot from public.group_slots where stage_id = v_q.stage_id and team_id = v_q.team_id;
  if found then
    if v_slot.group_id = p_group_id then return jsonb_build_object('ok', true, 'unchanged', true, 'slot_number', v_slot.slot_number); end if;
    v_res := public.move_slot(v_slot.group_id, v_slot.id, p_group_id, null, false);
    if not (v_res->>'ok')::boolean then return v_res; end if;
    -- обмен со слотом другой команды капитану недоступен: move_slot без номера берёт свободное место
    perform public.advancement_note(v_q.tournament_id, v_q.stage_id, v_q.id, v_q.team_id, 'group_changed',
                                    jsonb_build_object('from', v_slot.group_id, 'to', p_group_id), null, p_telegram_user_id);
  else
    v_res := public.claim_slot(p_group_id, v_q.team_id, 'qualified', false, null, null);
    if not (v_res->>'ok')::boolean then return v_res; end if;
    perform public.advancement_note(v_q.tournament_id, v_q.stage_id, v_q.id, v_q.team_id, 'registered',
                                    jsonb_build_object('group', p_group_id), null, p_telegram_user_id);
  end if;
  update public.stage_qualifications set status = 'registered', responded_at = p_now, updated_at = now() where id = v_q.id;
  return jsonb_build_object('ok', true, 'slot_number', v_res->'slot_number', 'group_name', v_group.name);
end;
$$;

-- Выдвинуть резерв по порядку: личный срок ответа = окно резерва из правила
create or replace function public.promote_reserves(p_stage_id uuid, p_count integer, p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window integer;
  v_q record;
  v_n integer := 0;
begin
  if p_count <= 0 then return 0; end if;
  select coalesce(r.reserve_window_minutes, 60) into v_window from public.stage_advancement_rules r where r.target_stage_id = p_stage_id;
  v_window := coalesce(v_window, 60);
  for v_q in
    select * from public.stage_qualifications where stage_id = p_stage_id and status = 'reserve'
     order by reserve_order, created_at limit p_count for update skip locked
  loop
    update public.stage_qualifications
       set status = 'admitted', respond_by = p_now + make_interval(mins => v_window), invited_at = null, updated_at = now()
     where id = v_q.id;
    perform public.advancement_note(v_q.tournament_id, p_stage_id, v_q.id, v_q.team_id, 'reserve_promoted',
                                    jsonb_build_object('respond_by', p_now + make_interval(mins => v_window)), null, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- 11д.3. Отказ капитана (или снятие организатором): слот освобождается, место — резерву
create or replace function public.decline_stage_slot(p_qualification_id uuid, p_telegram_user_id bigint, p_actor uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_q public.stage_qualifications%rowtype;
  v_slot public.group_slots%rowtype;
  v_promoted integer;
begin
  select * into v_q from public.stage_qualifications where id = p_qualification_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if p_actor is null and not exists (select 1 from public.team_captains c where c.team_id = v_q.team_id and c.telegram_user_id = p_telegram_user_id) then
    return jsonb_build_object('ok', false, 'error', 'not_captain');
  end if;
  if v_q.status not in ('admitted', 'registered') then return jsonb_build_object('ok', false, 'error', 'not_admitted'); end if;
  select * into v_slot from public.group_slots where stage_id = v_q.stage_id and team_id = v_q.team_id;
  if found then perform public.release_slot(v_slot.group_id, v_slot.id); end if;
  update public.stage_qualifications set status = 'declined', responded_at = now(), updated_at = now() where id = v_q.id;
  perform public.advancement_note(v_q.tournament_id, v_q.stage_id, v_q.id, v_q.team_id, 'declined',
                                  jsonb_build_object('had_slot', v_slot.id is not null), p_actor, p_telegram_user_id);
  v_promoted := public.promote_reserves(v_q.stage_id, 1);
  return jsonb_build_object('ok', true, 'promoted', v_promoted);
end;
$$;

-- 11д.4. Раз в минуту (бот): открылось окно → приглашения; закрылось окно или истёк срок
-- резерва → «не явилась» + следующий резерв. Приглашения — личные задачи stage_invite капитанам.
create or replace function public.process_registration_windows(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w record;
  v_expired integer := 0;
  v_promoted integer := 0;
  v_invites integer := 0;
  v_stage uuid;
  v_n integer;
begin
  -- Открытые окна: отметить «разослано»
  update public.stage_registration_windows set notified_at = p_now
   where notified_at is null and opens_at <= p_now and closes_at > p_now;

  -- Истёк общий срок: не ответившие допущенные (без личного срока) → «не явилась»
  for v_w in select * from public.stage_registration_windows where closed_at is null and closes_at <= p_now for update skip locked loop
    with gone as (
      update public.stage_qualifications set status = 'no_show', updated_at = now()
       where stage_id = v_w.stage_id and status = 'admitted' and respond_by is null
      returning id, tournament_id, team_id
    )
    select count(*) into v_n from gone;
    insert into public.advancement_log (tournament_id, stage_id, action, details)
    select v_w.tournament_id, v_w.stage_id, 'expired', jsonb_build_object('count', v_n) where v_n > 0;
    v_expired := v_expired + v_n;
    v_promoted := v_promoted + public.promote_reserves(v_w.stage_id, v_n, p_now);
    update public.stage_registration_windows set closed_at = p_now where stage_id = v_w.stage_id;
  end loop;

  -- Истёк личный срок резерва → «не явилась» + следующий
  for v_stage, v_n in
    with gone as (
      update public.stage_qualifications set status = 'no_show', updated_at = now()
       where status = 'admitted' and respond_by is not null and respond_by <= p_now
      returning stage_id
    )
    select stage_id, count(*)::integer from gone group by stage_id
  loop
    v_expired := v_expired + v_n;
    v_promoted := v_promoted + public.promote_reserves(v_stage, v_n, p_now);
  end loop;

  -- Приглашения: допущенные без приглашения, у которых окно открыто (общее или личное)
  with targets as (
    select q.id as qid, c.telegram_user_id as tg, q.tournament_id,
           coalesce(q.respond_by, w.closes_at) as deadline
      from public.stage_qualifications q
      join public.team_captains c on c.team_id = q.team_id and c.telegram_user_id is not null
      left join public.stage_registration_windows w on w.stage_id = q.stage_id
     where q.status = 'admitted' and q.invited_at is null
       and ((q.respond_by is not null and q.respond_by > p_now) or (w.opens_at <= p_now and w.closes_at > p_now))
  ), jobs as (
    insert into public.bot_outbox (kind, priority, payload, chat_id, recipient_telegram_id, tournament_id, expires_at, max_attempts)
    select 'stage_invite', 50, jsonb_build_object('chat_id', t.tg, 'qualification_id', t.qid), t.tg, t.tg, t.tournament_id, t.deadline, 5
      from targets t
    returning 1
  ), marked as (
    update public.stage_qualifications q set invited_at = p_now
     where q.id in (select qid from targets)
    returning 1
  )
  select (select count(*) from jobs) into v_invites;

  return jsonb_build_object('expired', v_expired, 'promoted', v_promoted, 'invites', v_invites);
end;
$$;

-- 11д.5. Откат записи журнала в один клик (только то, что безопасно вернуть)
create or replace function public.rollback_advancement(p_log_id bigint, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_log public.advancement_log%rowtype;
  v_q public.stage_qualifications%rowtype;
  v_slot public.group_slots%rowtype;
  v_n integer;
begin
  select * into v_log from public.advancement_log where id = p_log_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_log.rolled_back_at is not null then return jsonb_build_object('ok', false, 'error', 'already_rolled_back'); end if;

  if v_log.action = 'computed' then
    if exists (select 1 from public.stage_qualifications
                where id = any (select (jsonb_array_elements_text(v_log.details->'ids'))::uuid) and status = 'registered') then
      return jsonb_build_object('ok', false, 'error', 'has_registered');
    end if;
    delete from public.stage_qualifications
     where id = any (select (jsonb_array_elements_text(v_log.details->'ids'))::uuid);
    get diagnostics v_n = row_count;
  elsif v_log.action in ('registered', 'manual_added', 'reserve_promoted') then
    select * into v_q from public.stage_qualifications where id = v_log.qualification_id for update;
    if not found then return jsonb_build_object('ok', false, 'error', 'gone'); end if;
    select * into v_slot from public.group_slots where stage_id = v_q.stage_id and team_id = v_q.team_id;
    if v_log.action = 'registered' then
      if v_q.status <> 'registered' then return jsonb_build_object('ok', false, 'error', 'state_changed'); end if;
      if v_slot.id is not null then perform public.release_slot(v_slot.group_id, v_slot.id); end if;
      update public.stage_qualifications set status = 'admitted', updated_at = now() where id = v_q.id;
    elsif v_log.action = 'manual_added' then
      if v_q.status = 'registered' then return jsonb_build_object('ok', false, 'error', 'has_registered'); end if;
      delete from public.stage_qualifications where id = v_q.id;
    else
      if v_q.status <> 'admitted' then return jsonb_build_object('ok', false, 'error', 'state_changed'); end if;
      update public.stage_qualifications
         set status = 'reserve', respond_by = null, invited_at = null, updated_at = now()
       where id = v_q.id;
    end if;
    v_n := 1;
  elsif v_log.action = 'removed' then
    insert into public.stage_qualifications (tournament_id, stage_id, team_id, source_stage_id, source_group_id, source_place, status, reserve_order, origin)
    values (v_log.tournament_id, v_log.stage_id, v_log.team_id, (v_log.details->>'source_stage_id')::uuid, (v_log.details->>'source_group_id')::uuid,
            (v_log.details->>'source_place')::integer,
            case when v_log.details->>'status' in ('admitted', 'reserve') then v_log.details->>'status' else 'admitted' end,
            (v_log.details->>'reserve_order')::integer, coalesce(v_log.details->>'origin', 'manual'))
    on conflict (stage_id, team_id) do nothing;
    get diagnostics v_n = row_count;
  else
    return jsonb_build_object('ok', false, 'error', 'not_reversible');
  end if;

  update public.advancement_log set rolled_back_at = now(), rolled_back_by = p_actor where id = v_log.id;
  perform public.advancement_note(v_log.tournament_id, v_log.stage_id, null, v_log.team_id, 'rolled_back',
                                  jsonb_build_object('log_id', v_log.id, 'action', v_log.action, 'rows', v_n), p_actor, null);
  return jsonb_build_object('ok', true, 'rows', v_n);
end;
$$;

-- 11д.6. Группы стадии с живой занятостью — для бота и Mini App
create or replace function public.stage_groups_occupancy(p_stage_id uuid)
returns table (group_id uuid, name text, starts_at timestamptz, capacity integer, filled integer, sort_position integer)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.name, g.starts_at, g.capacity,
         (select count(*)::integer from public.group_slots s where s.group_id = g.id and s.team_id is not null),
         g.position
    from public.groups g
   where g.stage_id = p_stage_id and g.status <> 'finished'
   order by g.position, g.starts_at nulls last, g.name;
$$;

-- 11д.8. Капитан, указанный только по @username, получает Telegram ID при первом контакте
-- с ботом или Mini App (иначе приглашение некому отправить). Заполняется только пустой ID,
-- уже записанный ID никогда не перезаписывается.
create index if not exists team_captains_username_pending_idx
  on public.team_captains (lower(username)) where telegram_user_id is null;

create or replace function public.link_captain_by_username()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.last_username is null then return new; end if;
  if tg_op = 'UPDATE' and old.last_username is not distinct from new.last_username then return new; end if;
  update public.team_captains
     set telegram_user_id = new.telegram_user_id
   where telegram_user_id is null
     and lower(username) = lower(new.last_username);
  return new;
end;
$$;
revoke all on function public.link_captain_by_username() from public, anon, authenticated;

drop trigger if exists tg_users_link_captain on public.tg_users;
create trigger tg_users_link_captain
  after insert or update of last_username on public.tg_users
  for each row execute function public.link_captain_by_username();

-- 11д.7. Организатор: добавить команду в допущенные вручную / убрать (с журналом)
create or replace function public.add_stage_qualification(p_stage_id uuid, p_team_id uuid, p_as_reserve boolean, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage public.stages%rowtype;
  v_id uuid;
  v_order integer;
begin
  select * into v_stage from public.stages where id = p_stage_id;
  if not found or not exists (select 1 from public.teams where id = p_team_id) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  perform pg_advisory_xact_lock(hashtextextended('qual:' || p_stage_id::text, 0));
  if p_as_reserve then
    select coalesce(max(reserve_order), 0) + 1 into v_order from public.stage_qualifications where stage_id = p_stage_id;
  end if;
  insert into public.stage_qualifications (tournament_id, stage_id, team_id, status, reserve_order, origin)
  values (v_stage.tournament_id, p_stage_id, p_team_id, case when p_as_reserve then 'reserve' else 'admitted' end, v_order, 'manual')
  on conflict (stage_id, team_id) do nothing
  returning id into v_id;
  if v_id is null then return jsonb_build_object('ok', false, 'error', 'already_listed'); end if;
  perform public.advancement_note(v_stage.tournament_id, p_stage_id, v_id, p_team_id, 'manual_added', jsonb_build_object('reserve', p_as_reserve), p_actor, null);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.remove_stage_qualification(p_qualification_id uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_q public.stage_qualifications%rowtype;
  v_slot public.group_slots%rowtype;
begin
  select * into v_q from public.stage_qualifications where id = p_qualification_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_q.status = 'registered' then return jsonb_build_object('ok', false, 'error', 'registered'); end if;
  delete from public.stage_qualifications where id = v_q.id;
  perform public.advancement_note(v_q.tournament_id, v_q.stage_id, null, v_q.team_id, 'removed',
    jsonb_build_object('status', v_q.status, 'reserve_order', v_q.reserve_order, 'origin', v_q.origin,
                       'source_stage_id', v_q.source_stage_id, 'source_group_id', v_q.source_group_id, 'source_place', v_q.source_place), p_actor, null);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------
-- 12. Storage-бакеты (SEC-9): публичный — баннеры и логотипы,
--     приватный — скриншоты, пруфы, бланки (только подписанные ссылки)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('public-media', 'public-media', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('private-media', 'private-media', false, 10485760, array['image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;
    -- Этап 4Б: шрифты шаблонов (только сервер, проверка формата — font-file.policy.ts)
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('private-fonts', 'private-fonts', false, 5242880, array['font/ttf', 'font/otf'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;
    -- Этап 8: чеки оплат слотов (только сервер; ссылка — через /receipt/<token>)
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('payment-receipts', 'payment-receipts', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;
  else
    raise notice 'nevermore: схема storage не найдена, бакеты не созданы (не Supabase)';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 13. RLS и права (SEC-16)
-- ---------------------------------------------------------------------
-- RLS включается на ВСЕХ таблицах схемы public (в том числе на будущих этапах),
-- политик для anon/authenticated нет. Функции: execute только у service_role.
do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
      execute format('revoke all on all sequences in schema public from %I', r);
      execute format('revoke all on all functions in schema public from %I', r);
      execute format('alter default privileges in schema public revoke all on tables from %I', r);
      execute format('alter default privileges in schema public revoke all on sequences from %I', r);
      execute format('alter default privileges in schema public revoke all on functions from %I', r);
    end if;
  end loop;
end $$;

-- Функции схемы public, созданные этим расширением кода (не расширениями Postgres)
do $$
declare
  f record;
  v_service boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if v_service then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant all on all tables in schema public to service_role;
    grant all on all sequences in schema public to service_role;
  end if;
end $$;

commit;

-- PostgREST (Supabase API) перечитывает схему сразу, без ожидания: иначе новые колонки
-- какое-то время «не существуют» для запросов сайта. На чистом PostgreSQL — безвредный NOTIFY.
notify pgrst, 'reload schema';
