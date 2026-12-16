-- Этап 5: лимит распознаваний, рассылки (получатели, лимиты, очередь), закрытие месяца рейтинга
\set ON_ERROR_STOP on
set client_min_messages = warning;

insert into public.stages (id, tournament_id, name, position, status) values
  ('c5100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Финал 5', 9, 'running');
insert into public.groups (id, stage_id, tournament_id, name, position, capacity) values
  ('c5200000-0000-0000-0000-000000000001', 'c5100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Z', 1, 4);
insert into public.group_slots (group_id, stage_id, slot_number, team_id)
select 'c5200000-0000-0000-0000-000000000001', 'c5100000-0000-0000-0000-000000000001', i, ('40000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid from generate_series(1, 3) i;
insert into public.matches (id, tournament_id, stage_id, group_id, game_number, starts_at) values
  ('c5000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'c5100000-0000-0000-0000-000000000001', 'c5200000-0000-0000-0000-000000000001', 1, now());

do $$
declare
  t uuid := '60000000-0000-0000-0000-000000000001';
  m uuid := 'c5000000-0000-0000-0000-000000000001';
  v_owner uuid;
  r jsonb;
  n int;
begin
  select owner_id into v_owner from public.tournaments where id = t;

  -- Скриншоты: у организатора лимит 0 → выключено; лимит 2 → третья попытка отклоняется
  update public.app_users set ocr_monthly_limit = 0 where id = v_owner and role <> 'owner';
  if (select role from public.app_users where id = v_owner) <> 'owner' then
    r := public.start_screenshot_import(t, m, v_owner);
    if r->>'error' <> 'disabled' then raise exception 'FAIL: распознавание без лимита: %', r; end if;
    update public.app_users set ocr_monthly_limit = 2 where id = v_owner;
    if not (public.start_screenshot_import(t, m, v_owner)->>'ok')::boolean then raise exception 'FAIL: первая попытка'; end if;
    if not (public.start_screenshot_import(t, m, v_owner)->>'ok')::boolean then raise exception 'FAIL: вторая попытка'; end if;
    r := public.start_screenshot_import(t, m, v_owner);
    if r->>'error' <> 'quota' or (r->>'used')::int <> 2 then raise exception 'FAIL: лимит месяца: %', r; end if;
    -- Прошлый месяц не считается
    update public.result_imports set created_at = now() - interval '40 days' where match_id = m;
    if not (public.start_screenshot_import(t, m, v_owner)->>'ok')::boolean then raise exception 'FAIL: новый месяц'; end if;
  end if;
  if public.start_screenshot_import(t, '00000000-0000-0000-0000-0000000000ff', v_owner)->>'error' <> 'not_found' then raise exception 'FAIL: чужая игра'; end if;

  -- Получатели рассылки: капитаны команд из слотов группы, нажавшие /start, без выключенных уведомлений
  select count(*) into n from public.broadcast_recipients('group', t, 'c5200000-0000-0000-0000-000000000001');
  if n <> 3 then raise exception 'FAIL: нет получателей в группе'; end if;
  insert into public.player_profiles (telegram_user_id, notifications_enabled) values (8001, false)
    on conflict (telegram_user_id) do update set notifications_enabled = false;
  if (select count(*) from public.broadcast_recipients('group', t, 'c5200000-0000-0000-0000-000000000001') where telegram_user_id = 8001) <> 0 then
    raise exception 'FAIL: отписавшийся в получателях';
  end if;
  if (select count(*) from public.broadcast_recipients('stage', t, 'c5200000-0000-0000-0000-000000000001')) <> 0 or (select count(*) from public.broadcast_recipients('stage', t, 'c5100000-0000-0000-0000-000000000001')) <> 2 then raise exception 'FAIL: группа вместо стадии'; end if;

  -- Лимиты и очередь
  delete from public.bot_outbox;
  delete from public.broadcasts;
  update public.player_profiles set notifications_enabled = true where telegram_user_id = 8001;
  select count(*) into n from public.broadcast_recipients('tournament', t, null);
  r := public.create_broadcast(v_owner, 'tournament', t, null, 'Привет, капитаны', '[[{"text":"x","callback_data":"bc:off"}]]', n - 1, 1000, 5);
  if n > 1 and r->>'error' <> 'too_many_recipients' then raise exception 'FAIL: лимит одной рассылки: %', r; end if;
  r := public.create_broadcast(v_owner, 'tournament', t, null, 'Привет, капитаны', '[[{"text":"x","callback_data":"bc:off"}]]', 1000, 1000, 1);
  if not (r->>'ok')::boolean or (r->>'recipients')::int <> n then raise exception 'FAIL: рассылка: %', r; end if;
  if (select count(*) from public.bot_outbox where kind = 'send_text' and dedupe_key like 'bc:%' and priority = 10 and recipient_telegram_id is not null) <> n then
    raise exception 'FAIL: задачи рассылки в очереди';
  end if;
  if (select count(*) from public.bot_outbox where payload ? 'keyboard') <> n then raise exception 'FAIL: кнопка отписки'; end if;
  r := public.create_broadcast(v_owner, 'tournament', t, null, 'Ещё раз', null, 1000, 1000, 1);
  if r->>'error' <> 'daily_broadcasts' then raise exception 'FAIL: лимит рассылок в сутки: %', r; end if;
  r := public.create_broadcast(v_owner, 'tournament', t, null, 'Ещё раз', null, 1000, n, 5);
  if r->>'error' <> 'daily_recipients' then raise exception 'FAIL: лимит получателей в сутки: %', r; end if;
  begin
    insert into public.broadcasts (tournament_id, author_id, audience, text) values (null, v_owner, 'tournament', 'abcdef');
    raise exception 'FAIL: рассылка турнира без турнира';
  exception when check_violation then null; end;

  -- Рейтинг: месяц закрывается один раз, текущий — нельзя
  r := public.close_rating_period((date_trunc('month', now() at time zone 'Europe/Moscow') - interval '1 month')::date,
    '[{"rank":1,"team_name":"A","team_tag":"A","points":50,"kills":20,"games":4,"wwcd":2},{"rank":1,"team_name":"B","team_tag":"B","points":50,"kills":20,"games":4,"wwcd":2}]');
  if not (r->>'ok')::boolean or (r->>'rows')::int <> 2 then raise exception 'FAIL: закрытие месяца: %', r; end if;
  r := public.close_rating_period((date_trunc('month', now() at time zone 'Europe/Moscow') - interval '1 month')::date, '[]');
  if not (r->>'already')::boolean or (select count(*) from public.rating_snapshots) <> 2 then raise exception 'FAIL: повторное закрытие: %', r; end if;
  if public.close_rating_period(date_trunc('month', now() at time zone 'Europe/Moscow')::date, '[]')->>'error' <> 'month_not_finished' then raise exception 'FAIL: текущий месяц'; end if;
  if public.close_rating_period('2026-01-15', '[]')->>'error' <> 'bad_month' then raise exception 'FAIL: не первое число'; end if;

  -- Discord: только адреса вебхуков Discord
  begin
    insert into public.tournament_discord (tournament_id, webhook_url) values (t, 'https://evil.example/api/webhooks/123456/abcdefghijklmnopqrstuvwxyz');
    raise exception 'FAIL: чужой адрес вебхука';
  exception when check_violation then null; end;
  insert into public.tournament_discord (tournament_id, webhook_url) values (t, 'https://discord.com/api/webhooks/123456789/abcdefghijklmnopqrstuvwxyz_-01');

  -- Рекорды: только известные метрики
  begin
    insert into public.stage_records (tournament_id, stage_id, metric, value) values (t, 'c5100000-0000-0000-0000-000000000001', 'evil', 1);
    raise exception 'FAIL: неизвестная метрика рекорда';
  exception when check_violation then null; end;
end $$;

-- Права: всё новое закрыто от anon/authenticated (RLS и отзыв прав)
do $$
begin
  if exists (select 1 from pg_tables where schemaname = 'public' and tablename in ('result_imports', 'stage_records', 'match_autoposts', 'rating_periods', 'rating_snapshots', 'broadcasts', 'tournament_discord') and not rowsecurity) then
    raise exception 'FAIL: RLS выключен на новой таблице';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') and has_function_privilege('anon', 'public.create_broadcast(uuid,text,uuid,uuid,text,jsonb,integer,integer,integer)', 'execute') then
    raise exception 'FAIL: anon может рассылать';
  end if;
end $$;

-- Жалобы на результаты: только капитан команды из игры, только опубликованная игра, окно, одна открытая
do $$
declare
  m uuid := 'c5000000-0000-0000-0000-000000000001';
  r jsonb;
  v_id uuid;
begin
  r := public.file_dispute(m, 8001, 'Мы заняли третье место, а не пятое', 30);
  if r->>'error' <> 'not_published' then raise exception 'FAIL: жалоба на неопубликованную игру: %', r; end if;
  update public.matches set results_revision = 1, finalized_revision = 1, finalized_at = now() where id = m;
  r := public.file_dispute(m, 8009, 'Мы заняли третье место, а не пятое', 30);
  if r->>'error' <> 'not_captain' then raise exception 'FAIL: чужой человек: %', r; end if;
  r := public.file_dispute(m, 8001, 'Мы заняли третье место, а не пятое', 30);
  if not (r->>'ok')::boolean then raise exception 'FAIL: жалоба капитана: %', r; end if;
  v_id := (r->>'id')::uuid;
  if public.file_dispute(m, 8001, 'Повторная жалоба на ту же игру', 30)->>'error' <> 'already_open' then raise exception 'FAIL: вторая открытая'; end if;
  begin
    update public.disputes set status = 'accepted' where id = v_id;
    raise exception 'FAIL: решение без времени';
  exception when check_violation then null; end;
  update public.disputes set status = 'rejected', resolution = 'Скриншот подтверждает 5 место', resolved_at = now() where id = v_id;
  update public.matches set finalized_at = now() - interval '31 minutes' where id = m;
  if public.file_dispute(m, 8001, 'Поздняя жалоба после окна', 30)->>'error' <> 'window_closed' then raise exception 'FAIL: окно подачи'; end if;
  begin
    insert into public.disputes (tournament_id, match_id, team_id, filed_by, reason) values ('60000000-0000-0000-0000-000000000001', m, '40000000-0000-0000-0000-000000000001', 8001, 'коротко');
    raise exception 'FAIL: слишком короткая причина';
  exception when check_violation then null; end;
end $$;

-- Комьюнити: лимиты, отклики, жалобы и автоскрытие, бан площадки
do $$
declare
  r jsonb;
  v_post uuid;
  i int;
begin
  insert into public.tg_users (telegram_user_id, started_bot) values (9101, true), (9102, true), (9103, true), (9104, true), (9105, true) on conflict do nothing;
  r := public.lfg_create(9101, 'team', 'Ищем снайпера на финалы', '', array['sniper'], 'Ravens', 1, 'phone', 'ru');
  if not (r->>'ok')::boolean then raise exception 'FAIL: объявление: %', r; end if;
  v_post := (r->>'id')::uuid;
  perform public.lfg_create(9101, 'team', 'Второе объявление команды', '', '{}', null, 2, null, 'ru');
  perform public.lfg_create(9101, 'team', 'Третье объявление команды', '', '{}', null, 2, null, 'ru');
  if public.lfg_create(9101, 'team', 'Четвёртое объявление', '', '{}', null, 2, null, 'ru')->>'error' <> 'too_many_active' then raise exception 'FAIL: лимит активных'; end if;
  begin
    perform public.lfg_create(9102, 'player', 'Ищу команду для турниров', '', array['god'], null, null, null, 'ru');
    raise exception 'FAIL: неизвестная роль';
  exception when check_violation then null; end;

  if public.lfg_respond(v_post, 9101, '')->>'error' <> 'own_post' then raise exception 'FAIL: отклик на своё'; end if;
  r := public.lfg_respond(v_post, 9102, 'Играю снайпером 3 года');
  if not (r->>'ok')::boolean or (r->>'author')::bigint <> 9101 then raise exception 'FAIL: отклик: %', r; end if;
  if public.lfg_respond(v_post, 9102, 'ещё раз')->>'error' <> 'already_responded' then raise exception 'FAIL: повторный отклик'; end if;

  perform public.lfg_report(v_post, 9102, 'spam', null);
  if (public.lfg_report(v_post, 9102, 'spam', null)->>'already')::boolean is not true then raise exception 'FAIL: повторная жалоба'; end if;
  perform public.lfg_report(v_post, 9103, 'scam', 'просит деньги');
  if (select status from public.lfg_posts where id = v_post) <> 'active' then raise exception 'FAIL: скрыто раньше трёх жалоб'; end if;
  perform public.lfg_report(v_post, 9104, 'offensive', null);
  if (select status from public.lfg_posts where id = v_post) <> 'hidden' then raise exception 'FAIL: три жалобы не скрыли'; end if;
  if public.lfg_respond(v_post, 9105, '')->>'error' <> 'not_found' then raise exception 'FAIL: отклик на скрытое'; end if;

  insert into public.player_bans (owner_id, telegram_user_id, reason) values (null, 9105, 'мошенничество');
  if public.lfg_create(9105, 'player', 'Ищу команду для турниров', '', '{}', null, null, null, 'ru')->>'error' <> 'banned' then raise exception 'FAIL: бан площадки'; end if;
end $$;

do $$
begin
  if exists (select 1 from pg_tables where schemaname = 'public' and tablename in ('disputes', 'lfg_posts', 'lfg_responses', 'lfg_reports') and not rowsecurity) then
    raise exception 'FAIL: RLS выключен на жалобах или комьюнити';
  end if;
end $$;
