-- Прототипная схема из исходного архива — ровно та форма, что стояла в Supabase владельца
-- (в ней уже была колонка tournaments.owner_id). Регрессия: миграция обязана распознать
-- эту форму по отсутствию tournaments.slug и заменить её, а не оставить старые таблицы.
create table app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  password_hash text not null,
  role text not null default 'organizer' check (role in ('owner', 'organizer')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table tournaments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references app_users(id) on delete cascade,
  title text not null,
  description text not null default '',
  starts_on date,
  ends_on date,
  status text not null default 'soon',
  publish_status text not null default 'draft',
  show_in_public boolean not null default false,
  created_at timestamptz not null default now()
);
create table stages (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments(id) on delete cascade,
  name text not null,
  position int not null default 0,
  time_slots text[] not null default array['18:00', '21:00'],
  created_at timestamptz not null default now()
);
create table groups (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references stages(id) on delete cascade,
  name text not null,
  position int not null default 0,
  slots_count int not null default 16
);
create table teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tag text not null,
  aliases text[] not null default '{}',
  logo_url text,
  captain_contact text not null default '',
  extra_captain text,
  note text,
  created_at timestamptz not null default now()
);
create table group_slots (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  slot_number int not null,
  team_id uuid references teams(id) on delete set null,
  unique (group_id, slot_number)
);
create table matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments(id) on delete cascade,
  stage_id uuid references stages(id) on delete set null,
  group_id uuid references groups(id) on delete set null,
  starts_at timestamptz not null,
  status text not null default 'scheduled',
  map text not null default '',
  note text
);

insert into app_users (username, password_hash, role) values ('old_owner', repeat('x', 40), 'owner');
insert into tournaments (owner_id, title) select id, 'old' from app_users;
insert into teams (name, tag) values ('Old Team', 'OLD');
