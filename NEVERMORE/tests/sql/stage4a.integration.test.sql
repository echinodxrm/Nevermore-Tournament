-- Интеграционные проверки Этапа 4А: вход через бота, адвент (окно дней, догоняющие дни,
-- подписка, «жирный» день, единственность открытия, пул промокодов, значки, напоминания).
-- Выполняется после проверок этапов 1–3 (использует их команды и опубликованные игры).
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- 1. Вход через бота: подтверждение один раз, забрать один раз, чужой не перехватит
do $$
declare
  h text := encode(sha256('nonce-1'::bytea), 'hex');
  h2 text := encode(sha256('nonce-2'::bytea), 'hex');
begin
  insert into public.tg_login_requests (nonce_hash, expires_at) values (h, now() + interval '10 minutes');
  if public.consume_tg_login(h) is not null then raise exception 'FAIL: вход забран до подтверждения'; end if;
  if public.confirm_tg_login(h, 111) <> 'confirmed' then raise exception 'FAIL: подтверждение'; end if;
  if public.confirm_tg_login(h, 111) <> 'already' then raise exception 'FAIL: повторное подтверждение тем же'; end if;
  if public.confirm_tg_login(h, 222) <> 'expired' then raise exception 'FAIL: другой человек перехватил вход'; end if;
  if public.consume_tg_login(h) <> 111 then raise exception 'FAIL: вход не забран'; end if;
  if public.consume_tg_login(h) is not null then raise exception 'FAIL: вход забран дважды'; end if;
  insert into public.tg_login_requests (nonce_hash, expires_at) values (h2, now() - interval '1 second');
  if public.confirm_tg_login(h2, 111) <> 'expired' then raise exception 'FAIL: просроченный вход подтверждён'; end if;
  if public.confirm_tg_login('zz', 111) <> 'not_found' then raise exception 'FAIL: мусорный nonce'; end if;
end $$;

-- 2. Сезон: старт 3 дня назад по МСК, 5 дней, догонять можно 1 день, одна обязательная подписка
insert into public.badges (id, code, title, emoji) values ('a0000000-0000-0000-0000-000000000001', 'snowflake', 'Снежинка', '❄️');
insert into public.advent_seasons (id, year, starts_on, days_count, is_enabled, catch_up_days, required_chats)
values ('a1000000-0000-0000-0000-000000000001', 2099, (now() at time zone 'Europe/Moscow')::date - 2, 5, true, 1,
        '[{"chat_id": -1001, "title": "Канал", "url": "https://t.me/example"}]');
insert into public.advent_promo_pools (id, season_id, title) values ('a2000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'UC');
insert into public.advent_promo_codes (pool_id, code) values ('a2000000-0000-0000-0000-000000000001', 'CODE-1');
insert into public.advent_days (season_id, day_number, title, points, tickets, badge_id, promo_pool_id, is_fat, fat_condition) values
  ('a1000000-0000-0000-0000-000000000001', 1, 'Первый', 10, 1, null, null, false, 'none'),
  ('a1000000-0000-0000-0000-000000000001', 2, 'Второй', 20, 1, 'a0000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', false, 'none'),
  ('a1000000-0000-0000-0000-000000000001', 3, 'Жирный', 50, 3, null, null, true, 'played_match'),
  ('a1000000-0000-0000-0000-000000000001', 4, 'Завтра', 5, 0, null, null, false, 'none');

do $$
declare
  s uuid := 'a1000000-0000-0000-0000-000000000001';
  r jsonb;
  v_team uuid;
begin
  if public.advent_current_season(now()) <> s then raise exception 'FAIL: активный сезон'; end if;
  if public.advent_today(s, now()) <> 3 then raise exception 'FAIL: сегодня должен быть день 3, а не %', public.advent_today(s, now()); end if;
  -- Неверная проверка жирного дня в ограничении
  begin
    insert into public.advent_days (season_id, day_number, is_fat, fat_condition) values (s, 9, true, 'none');
    raise exception 'FAIL: жирный день без условия принят';
  exception when check_violation then null; end;

  r := public.advent_open_day(1001, 4, 'bot', true);
  if r->>'error' <> 'day_locked' then raise exception 'FAIL: будущий день открыт: %', r; end if;
  r := public.advent_open_day(1001, 1, 'bot', true);
  if r->>'error' <> 'day_missed' then raise exception 'FAIL: день 1 за пределами догоняющих: %', r; end if;
  r := public.advent_open_day(1001, 2, 'bot', false);
  if r->>'error' <> 'not_subscribed' then raise exception 'FAIL: без подписки открыто: %', r; end if;
  r := public.advent_open_day(1001, 5, 'bot', true);
  if r->>'error' <> 'day_locked' then raise exception 'FAIL: день 5: %', r; end if;
  r := public.advent_open_day(1001, 9, 'bot', true);
  if r->>'error' <> 'invalid_day' then raise exception 'FAIL: день 9: %', r; end if;

  -- День 2 (догоняющий): промокод, значок
  r := public.advent_open_day(1001, 2, 'site', true);
  if not (r->>'ok')::boolean or r->>'promo_code' <> 'CODE-1' or r->'badge'->>'title' <> 'Снежинка' then raise exception 'FAIL: день 2: %', r; end if;
  r := public.advent_open_day(1001, 2, 'bot', true);
  if r->>'error' <> 'already_opened' then raise exception 'FAIL: повторное открытие: %', r; end if;
  -- Второй человек: промокоды кончились, но день открывается с пометкой
  r := public.advent_open_day(1002, 2, 'bot', true);
  if not (r->>'ok')::boolean or r->>'promo_code' is not null or not (r->>'promo_missing')::boolean then raise exception 'FAIL: пустой пул: %', r; end if;
  if (select count(*) from public.advent_promo_codes where claimed_by is not null) <> 1 then raise exception 'FAIL: код выдан дважды'; end if;

  -- Жирный день: без сыгранного матча — отказ; капитан команды с опубликованной игрой — можно
  r := public.advent_open_day(1001, 3, 'bot', true);
  if r->>'error' <> 'condition_failed' then raise exception 'FAIL: жирный день без матча: %', r; end if;
  select gr.team_id into v_team from public.game_results gr join public.matches m on m.id = gr.match_id
   where m.finalized_revision is not null and not gr.absent limit 1;
  if v_team is null then raise exception 'FAIL: в данных этапа 2 нет опубликованной игры'; end if;
  update public.matches set finalized_at = now() where id in (select match_id from public.game_results where team_id = v_team);
  insert into public.team_captains (team_id, telegram_user_id) values (v_team, 1003);
  r := public.advent_open_day(1003, 3, 'bot', true);
  if not (r->>'ok')::boolean or (r->>'tickets')::int <> 3 then raise exception 'FAIL: жирный день капитана: %', r; end if;

  -- Состояние: награды неоткрытых дней скрыты, итоги посчитаны
  r := public.advent_state(1001);
  if not (r->>'active')::boolean or (r->>'today')::int <> 3 or jsonb_array_length(r->'days') <> 5 then raise exception 'FAIL: состояние: %', r; end if;
  if (r->'days'->1->>'opened')::boolean is not true or r->'days'->1->>'promo_code' <> 'CODE-1' then raise exception 'FAIL: открытый день в состоянии'; end if;
  if r->'days'->3->>'title' is not null then raise exception 'FAIL: название неоткрытого дня раскрыто'; end if;
  if (r->'days'->2->>'is_fat')::boolean is not true then raise exception 'FAIL: жирный день не отмечен'; end if;
  if (r->'totals'->>'points')::int <> 20 or jsonb_array_length(r->'badges') <> 1 then raise exception 'FAIL: итоги: %', r->'totals'; end if;
  if (select count(*) from public.advent_ticket_totals(s)) <> 3 then raise exception 'FAIL: билеты'; end if;
end $$;

-- 3. Напоминания: один раз в день, только тем, кто запустил бота, не открыл сегодня и не отключил
do $$
declare
  s uuid := 'a1000000-0000-0000-0000-000000000001';
  n integer;
begin
  delete from public.bot_outbox;
  insert into public.tg_users (telegram_user_id, started_bot) values (1001, true), (1002, true), (1003, true)
  on conflict (telegram_user_id) do update set started_bot = true, blocked_bot = false;
  update public.tg_users set blocked_bot = true where telegram_user_id = 1002;
  perform public.advent_set_notify(1001, true);
  n := public.advent_announce_due((date_trunc('day', now() at time zone 'Europe/Moscow') + interval '10 hours') at time zone 'Europe/Moscow');
  -- 1001 — да; 1002 заблокировал бота; 1003 уже открыл сегодняшний день 3
  if n <> 1 then raise exception 'FAIL: напоминаний %, ожидалось 1', n; end if;
  if public.advent_announce_due((date_trunc('day', now() at time zone 'Europe/Moscow') + interval '11 hours') at time zone 'Europe/Moscow') <> 0 then
    raise exception 'FAIL: напоминание отправлено дважды';
  end if;
  if (select kind || ':' || priority from public.bot_outbox) <> 'advent_daily:10' then raise exception 'FAIL: вид задачи напоминания'; end if;
  perform public.advent_set_notify(1001, false);
  if (select notify from public.advent_participants where season_id = s and telegram_user_id = 1001) then raise exception 'FAIL: напоминания не выключены'; end if;
  delete from public.bot_outbox;
end $$;

-- 4. Права: anon не читает адвент и не вызывает функции
set role anon;
do $$ begin
  begin perform 1 from public.advent_promo_codes; raise exception 'FAIL: anon читает промокоды';
  exception when insufficient_privilege then null; end;
  begin perform public.advent_open_day(1, 1, 'bot', true); raise exception 'FAIL: anon открывает день';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select 'stage4a integration: all checks passed' as result;
