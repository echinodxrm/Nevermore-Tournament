-- Этап 4В-2: допущенные, регистрация капитана (окно, группа, смена группы), отказ → резерв,
-- дедлайн → «не явилась» + резерв, приглашения, откат журнала
\set ON_ERROR_STOP on
set client_min_messages = warning;

insert into public.stages (id, tournament_id, name, position, status) values
  ('c4000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '1/2', 5, 'registration');
insert into public.groups (id, stage_id, tournament_id, name, position, capacity, starts_at) values
  ('c4100000-0000-0000-0000-000000000001', 'c4000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'A', 1, 2, now() + interval '2 days'),
  ('c4100000-0000-0000-0000-000000000002', 'c4000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'B', 2, 2, now() + interval '2 days');
insert into public.stage_advancement_rules (target_stage_id, tournament_id, mode, qualify_count, reserve_count, reserve_window_minutes)
values ('c4000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'manual', 3, 2, 30);
-- Капитаны команд 1–5 (из проверок этапа 1)
insert into public.team_captains (team_id, telegram_user_id) select ('40000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, 8000 + i from generate_series(1, 5) i;
insert into public.tg_users (telegram_user_id, started_bot) select 8000 + i, true from generate_series(1, 5) i on conflict do nothing;

do $$
declare
  st uuid := 'c4000000-0000-0000-0000-000000000001';
  ga uuid := 'c4100000-0000-0000-0000-000000000001';
  gb uuid := 'c4100000-0000-0000-0000-000000000002';
  r jsonb;
  q1 uuid; q2 uuid; q3 uuid; q4 uuid;
  v_log bigint;
begin
  r := public.apply_stage_qualifications(st, '[
    {"team_id":"40000000-0000-0000-0000-000000000001","source_place":1},
    {"team_id":"40000000-0000-0000-0000-000000000002","source_place":2},
    {"team_id":"40000000-0000-0000-0000-000000000003","source_place":3},
    {"team_id":"40000000-0000-0000-0000-000000000004","source_place":4,"reserve_order":1},
    {"team_id":"40000000-0000-0000-0000-000000000005","source_place":5,"reserve_order":2}]', null);
  if (r->>'inserted')::int <> 5 then raise exception 'FAIL: список допущенных: %', r; end if;
  if (public.apply_stage_qualifications(st, '[{"team_id":"40000000-0000-0000-0000-000000000001"}]', null)->>'inserted')::int <> 0 then raise exception 'FAIL: повтор расчёта'; end if;
  select id into q1 from public.stage_qualifications where stage_id = st and team_id = '40000000-0000-0000-0000-000000000001';
  select id into q2 from public.stage_qualifications where stage_id = st and team_id = '40000000-0000-0000-0000-000000000002';
  select id into q3 from public.stage_qualifications where stage_id = st and team_id = '40000000-0000-0000-0000-000000000003';
  select id into q4 from public.stage_qualifications where stage_id = st and team_id = '40000000-0000-0000-0000-000000000004';

  -- Окна ещё нет → регистрация закрыта
  r := public.register_stage_slot(q1, ga, 8001);
  if r->>'error' <> 'window_closed' then raise exception 'FAIL: без окна: %', r; end if;
  insert into public.stage_registration_windows (stage_id, tournament_id, opens_at, closes_at)
  values (st, '60000000-0000-0000-0000-000000000001', now() - interval '1 minute', now() + interval '1 hour');

  -- Приглашения: трём допущенным, резервам — нет
  delete from public.bot_outbox;
  r := public.process_registration_windows();
  if (r->>'invites')::int <> 3 or (select count(*) from public.bot_outbox where kind = 'stage_invite') <> 3 then raise exception 'FAIL: приглашения: %', r; end if;
  if (public.process_registration_windows()->>'invites')::int <> 0 then raise exception 'FAIL: приглашения повторно'; end if;

  -- Чужой капитан не может; свой регистрируется, меняет группу
  if public.register_stage_slot(q1, ga, 8002)->>'error' <> 'not_captain' then raise exception 'FAIL: чужой капитан'; end if;
  r := public.register_stage_slot(q1, ga, 8001);
  if not (r->>'ok')::boolean then raise exception 'FAIL: регистрация: %', r; end if;
  r := public.register_stage_slot(q2, ga, 8002);
  if not (r->>'ok')::boolean then raise exception 'FAIL: вторая регистрация: %', r; end if;
  r := public.register_stage_slot(q3, ga, 8003);
  if r->>'error' <> 'group_full' then raise exception 'FAIL: переполнение группы капитаном: %', r; end if;
  r := public.register_stage_slot(q2, gb, 8002);
  if not (r->>'ok')::boolean or (select count(*) from public.group_slots where group_id = gb and team_id is not null) <> 1 then raise exception 'FAIL: смена группы: %', r; end if;
  if (select count(*) from public.group_slots where stage_id = st and team_id = '40000000-0000-0000-0000-000000000002') <> 1 then raise exception 'FAIL: дубль слота после смены группы'; end if;

  -- Отказ: слот освобождается, первый резерв выдвинут с личным сроком
  r := public.decline_stage_slot(q2, 8002);
  if not (r->>'ok')::boolean or (r->>'promoted')::int <> 1 then raise exception 'FAIL: отказ: %', r; end if;
  if (select status from public.stage_qualifications where id = q4) <> 'admitted' or (select respond_by from public.stage_qualifications where id = q4) is null then
    raise exception 'FAIL: резерв не выдвинут';
  end if;
  if exists (select 1 from public.group_slots where stage_id = st and team_id = '40000000-0000-0000-0000-000000000002') then raise exception 'FAIL: слот после отказа'; end if;

  -- Дедлайн: q3 не ответил → «не явилась», выдвинут резерв 5
  update public.stage_registration_windows set closes_at = now() - interval '1 second', opens_at = now() - interval '2 hours' where stage_id = st;
  r := public.process_registration_windows();
  if (select status from public.stage_qualifications where id = q3) <> 'no_show' then raise exception 'FAIL: дедлайн: %', r; end if;
  if (select status from public.stage_qualifications where team_id = '40000000-0000-0000-0000-000000000005' and stage_id = st) <> 'admitted' then raise exception 'FAIL: второй резерв'; end if;
  -- Резерв с личным сроком регистрируется после общего дедлайна
  r := public.register_stage_slot(q4, gb, 8004);
  if not (r->>'ok')::boolean then raise exception 'FAIL: резерв не смог записаться: %', r; end if;
  -- Истёк личный срок второго резерва
  update public.stage_qualifications set respond_by = now() - interval '1 second' where stage_id = st and team_id = '40000000-0000-0000-0000-000000000005';
  perform public.process_registration_windows();
  if (select status from public.stage_qualifications where team_id = '40000000-0000-0000-0000-000000000005' and stage_id = st) <> 'no_show' then raise exception 'FAIL: личный срок резерва'; end if;

  -- Откат регистрации q1: слот освобождён, статус «допущена»
  select id into v_log from public.advancement_log where qualification_id = q1 and action = 'registered';
  r := public.rollback_advancement(v_log, null);
  if not (r->>'ok')::boolean or (select status from public.stage_qualifications where id = q1) <> 'admitted' then raise exception 'FAIL: откат: %', r; end if;
  if public.rollback_advancement(v_log, null)->>'error' <> 'already_rolled_back' then raise exception 'FAIL: двойной откат'; end if;
  -- Откат расчёта невозможен, пока кто-то зарегистрирован (q4)
  select id into v_log from public.advancement_log where stage_id = st and action = 'computed';
  if public.rollback_advancement(v_log, null)->>'error' <> 'has_registered' then raise exception 'FAIL: откат расчёта при зарегистрированных'; end if;

  -- Ручное добавление и удаление с откатом
  r := public.add_stage_qualification(st, '40000000-0000-0000-0000-000000000006', false, null);
  if not (r->>'ok')::boolean then raise exception 'FAIL: ручное добавление: %', r; end if;
  if public.remove_stage_qualification((r->>'id')::uuid, null)->>'ok' <> 'true' then raise exception 'FAIL: удаление'; end if;
  select id into v_log from public.advancement_log where stage_id = st and action = 'removed' order by id desc limit 1;
  if not (public.rollback_advancement(v_log, null)->>'ok')::boolean then raise exception 'FAIL: откат удаления'; end if;
  if not exists (select 1 from public.stage_qualifications where stage_id = st and team_id = '40000000-0000-0000-0000-000000000006') then raise exception 'FAIL: команда не вернулась'; end if;
  if (select count(*) from public.stage_groups_occupancy(st)) <> 2 then raise exception 'FAIL: занятость групп'; end if;
  delete from public.bot_outbox;
end $$;

-- Капитан по @username получает ID при первом контакте; чужой ID не перезаписывается
insert into public.team_captains (team_id, username) values ('40000000-0000-0000-0000-000000000006', 'Late_Captain');
insert into public.team_captains (team_id, telegram_user_id, username) values ('40000000-0000-0000-0000-000000000007', 8100, 'late_captain');
insert into public.tg_users (telegram_user_id, last_username, started_bot) values (8200, 'late_CAPTAIN', true);
do $$
begin
  if (select telegram_user_id from public.team_captains where team_id = '40000000-0000-0000-0000-000000000006' and username = 'Late_Captain') is distinct from 8200 then
    raise exception 'FAIL: ID капитана по @username не связан';
  end if;
  if (select telegram_user_id from public.team_captains where team_id = '40000000-0000-0000-0000-000000000007' and username = 'late_captain') <> 8100 then
    raise exception 'FAIL: записанный ID перезаписан';
  end if;
end $$;

-- Шаблоны времени: формат начала, интервал, длительность игры у стадии
do $$
declare v_owner uuid := (select id from public.app_users order by created_at limit 1);
begin
  insert into public.schedule_templates (owner_id, name, start_time, games_count, game_minutes, break_minutes)
  values (v_owner, 'Полуфинал', '15:00', 4, 30, 10);
  begin
    insert into public.schedule_templates (owner_id, name, start_time, games_count, game_minutes, break_minutes)
    values (v_owner, 'Плохой', '25:00', 4, 30, 10);
    raise exception 'FAIL: время 25:00 принято';
  exception when check_violation then null;
  end;
  begin
    insert into public.schedule_templates (owner_id, name, start_time, games_count, game_minutes, break_minutes)
    values (v_owner, 'полуфинал', '16:00', 4, 30, 10);
    raise exception 'FAIL: дубль названия без учёта регистра';
  exception when unique_violation then null;
  end;
  begin
    update public.stages set game_minutes = 50, game_interval_minutes = 40 where id = 'c4000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: игра длиннее интервала';
  exception when check_violation then null;
  end;
  update public.stages set game_minutes = 30, game_interval_minutes = 40 where id = 'c4000000-0000-0000-0000-000000000001';
end $$;

-- Новости: формат адреса, опубликованная — только с датой, адрес уникален
do $$
begin
  insert into public.news_posts (slug, title) values ('final-perenos-a1b2', 'Финал переносится');
  begin
    insert into public.news_posts (slug, title) values ('Bad Slug!', 'Заголовок');
    raise exception 'FAIL: неверный адрес новости принят';
  exception when check_violation then null;
  end;
  begin
    insert into public.news_posts (slug, title, status) values ('no-date-news', 'Без даты', 'published');
    raise exception 'FAIL: опубликованная новость без даты';
  exception when check_violation then null;
  end;
  begin
    insert into public.news_posts (slug, title) values ('final-perenos-a1b2', 'Дубль');
    raise exception 'FAIL: дубль адреса';
  exception when unique_violation then null;
  end;
end $$;

-- Бан-лист: бан организатора действует в его турнирах, истёкший не действует, бан по PUBG ID из профиля
do $$
declare
  v_t uuid := '60000000-0000-0000-0000-000000000001';
  v_owner uuid := (select owner_id from public.tournaments where id = '60000000-0000-0000-0000-000000000001');
begin
  insert into public.tg_users (telegram_user_id) values (8300), (8301), (8302) on conflict do nothing;
  insert into public.player_bans (owner_id, telegram_user_id, reason) values (v_owner, 8300, 'Подставной игрок');
  insert into public.player_bans (owner_id, telegram_user_id, reason, expires_at) values (null, 8301, 'Истёкший бан', now() - interval '1 day');
  insert into public.player_profiles (telegram_user_id, pubg_id) values (8302, '5123456789') on conflict (telegram_user_id) do update set pubg_id = excluded.pubg_id;
  insert into public.player_bans (owner_id, pubg_id, reason) values (null, '5123456789', 'Бан площадки по PUBG ID');
  if not public.player_banned(v_t, 8300) then raise exception 'FAIL: бан организатора не сработал'; end if;
  if public.player_banned(v_t, 8301) then raise exception 'FAIL: истёкший бан сработал'; end if;
  if not public.player_banned(v_t, 8302) then raise exception 'FAIL: бан по PUBG ID не сработал'; end if;
  if public.player_banned(v_t, 8001) then raise exception 'FAIL: бан без причины'; end if;
  begin
    insert into public.player_bans (reason) values ('Без цели');
    raise exception 'FAIL: бан без игрока принят';
  exception when check_violation then null;
  end;
end $$;

select 'stage4c2 integration: all checks passed' as result;
