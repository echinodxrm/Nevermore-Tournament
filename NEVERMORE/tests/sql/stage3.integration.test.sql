-- Интеграционные проверки Этапа 3 на настоящем PostgreSQL: очередь отправки (приоритеты, склейка,
-- jitter, паузы чатов, лимиты групп, ретраи 429, needs_start, reaper, выключатели), аренда бота,
-- права бота в турнире, привязки тем. Выполняется после проверок этапов 1–2.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Турнир этапа 3 у организатора A (подписка активна) и у B (истекла)
insert into public.tournaments (id, owner_id, slug, title) values
  ('60000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'cup-stage3', 'Cup Stage 3'),
  ('60000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'cup-stage3-b', 'Cup Stage 3 B');

-- 1. Jitter: детерминированный сдвиг турнира, потолок 2 с для критичных, шаг пакетов без потолка
do $$
declare
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb;
  t uuid := '60000000-0000-0000-0000-000000000001';
begin
  if public.outbox_tournament_offset_ms(t) <> public.outbox_tournament_offset_ms(t) then raise exception 'FAIL: сдвиг не детерминирован'; end if;
  if public.outbox_tournament_offset_ms(t) not between 0 and 5000 then raise exception 'FAIL: сдвиг вне 0..5000'; end if;
  if public.outbox_tournament_offset_ms(null) <> 0 then raise exception 'FAIL: сдвиг без турнира'; end if;
  r1 := public.enqueue_outbox_job('send_text', '{"text":"a"}', 50, null, 1001, t);
  r2 := public.enqueue_outbox_job('send_text', '{"text":"b"}', 50, null, 1002, t);
  if (r1->>'jitter_ms') <> (r2->>'jitter_ms') then raise exception 'FAIL: у одного турнира разный сдвиг'; end if;
  r3 := public.enqueue_outbox_job('lobby_publish', '{}', 100, 'must-not-merge', 1003, t);
  if (r3->>'jitter_ms')::int > 2000 then raise exception 'FAIL: критичная задача сдвинута больше 2 с'; end if;
  r4 := public.enqueue_outbox_job('send_text', '{}', 50, null, 1004, t, null, null, null, true, 3, 2000, 1000);
  if (r4->>'jitter_ms')::int < 6000 or (r4->>'jitter_ms')::int > 7000 then raise exception 'FAIL: шаг пакета (%)', r4; end if;
  if (select dedupe_key from public.bot_outbox where id = (r3->>'job_id')::bigint) is not null then raise exception 'FAIL: у критичной задачи склейка'; end if;
  delete from public.bot_outbox;
end $$;

-- 2. Склейка: вторая постановка с тем же ключом обновляет задачу, не дальше 15 с от первой
do $$
declare
  r1 jsonb; r2 jsonb; v_first timestamptz; v_run timestamptz;
begin
  r1 := public.enqueue_outbox_job('teamlist_publish', '{"group_id":"x","v":1}', 10, 'teamlist:g1', 2001, null, null, null, null, false);
  r2 := public.enqueue_outbox_job('teamlist_publish', '{"group_id":"x","v":2}', 10, 'teamlist:g1', 2001, null, null, null, null, false);
  if not (r2->>'merged')::boolean or r2->>'job_id' <> r1->>'job_id' then raise exception 'FAIL: склейка: %', r2; end if;
  if (select count(*) from public.bot_outbox where dedupe_key = 'teamlist:g1') <> 1 then raise exception 'FAIL: дубль задачи'; end if;
  if (select payload->>'v' from public.bot_outbox where dedupe_key = 'teamlist:g1') <> '2' then raise exception 'FAIL: payload не обновлён'; end if;
  -- верхняя граница: «первая постановка» 14 с назад → run_after не дальше first + 15 с
  update public.bot_outbox set first_enqueued_at = now() - interval '14 seconds' where dedupe_key = 'teamlist:g1';
  perform public.enqueue_outbox_job('teamlist_publish', '{"v":3}', 10, 'teamlist:g1', 2001, null, null, null, null, false);
  select first_enqueued_at, run_after into v_first, v_run from public.bot_outbox where dedupe_key = 'teamlist:g1';
  if v_run > v_first + interval '15 seconds' + interval '1 millisecond' then raise exception 'FAIL: склейка отложила задачу дальше 15 с'; end if;
  delete from public.bot_outbox;
end $$;

-- 3. Взятие: приоритет, защита от голодания, одна задача на чат, паузы чатов, выключатели
do $$
declare
  v_ids bigint[];
  v_kinds text[];
begin
  insert into public.bot_outbox (kind, priority, chat_id, run_after, created_at, payload) values
    ('bg_new', 10, 3001, now() - interval '1 second', now(), '{}'),
    ('normal', 50, 3002, now() - interval '1 second', now(), '{}'),
    ('critical', 100, 3003, now() - interval '1 second', now(), '{}'),
    ('bg_old', 10, 3004, now() - interval '10 minutes', now() - interval '10 minutes', '{}'),  -- 10 + 20 = 30 < 50
    ('same_chat_a', 50, 3005, now() - interval '2 seconds', now(), '{}'),
    ('same_chat_b', 50, 3005, now() - interval '1 second', now(), '{}'),
    ('paused_chat', 100, 3006, now() - interval '1 second', now(), '{}'),
    ('future', 100, 3007, now() + interval '1 hour', now(), '{}');
  insert into public.tg_chat_throttle (chat_id, next_allowed_at) values (3006, now() + interval '1 minute');

  select array_agg(kind order by ord) into v_kinds
    from (select kind, row_number() over () as ord from public.claim_outbox_jobs('worker-a', 10, 60)) s;
  if v_kinds is distinct from array['critical', 'same_chat_a', 'normal', 'bg_old', 'bg_new'] then
    raise exception 'FAIL: порядок взятия: %', v_kinds;
  end if;
  if exists (select 1 from public.bot_outbox where kind in ('same_chat_b', 'paused_chat', 'future') and status <> 'pending')
  then raise exception 'FAIL: взята задача чата на паузе / второго сообщения чата / будущая'; end if;
  if (select count(*) from public.bot_outbox_events where event = 'claimed') <> 5 then raise exception 'FAIL: журнал взятия'; end if;

  -- пока в чате идёт отправка, следующую задачу этого чата не берём
  select array_agg(id) into v_ids from public.claim_outbox_jobs('worker-a', 10, 60);
  if v_ids is not null then raise exception 'FAIL: взята задача при занятом чате: %', v_ids; end if;
  delete from public.bot_outbox;
  delete from public.tg_chat_throttle;

  -- выключатели: тип и турнир на паузе — задачи остаются pending; глобальная пауза — не берётся ничего
  insert into public.bot_outbox (kind, priority, chat_id, tournament_id, payload) values
    ('mass_dm', 50, 3101, null, '{}'),
    ('send_text', 50, 3102, '60000000-0000-0000-0000-000000000001', '{}'),
    ('send_text', 50, 3103, null, '{}');
  insert into public.bot_queue_controls (scope, paused) values ('kind:mass_dm', true), ('tournament:60000000-0000-0000-0000-000000000001', true);
  select array_agg(chat_id::text) into v_kinds from public.claim_outbox_jobs('worker-a', 10, 60);
  if v_kinds is distinct from array['3103'] then raise exception 'FAIL: выключатели типа/турнира: %', v_kinds; end if;
  update public.bot_outbox set status = 'pending' where status = 'processing';
  insert into public.bot_queue_controls (scope, paused) values ('global', true);
  if exists (select 1 from public.claim_outbox_jobs('worker-a', 10, 60)) then raise exception 'FAIL: глобальная пауза не сработала'; end if;
  delete from public.bot_queue_controls;
  delete from public.bot_outbox;

  -- просроченная задача не берётся и получает статус expired
  insert into public.bot_outbox (kind, chat_id, expires_at, payload) values ('reminder', 3201, now() - interval '1 second', '{}');
  if exists (select 1 from public.claim_outbox_jobs('worker-a', 10, 60)) then raise exception 'FAIL: взята просроченная задача'; end if;
  if (select status from public.bot_outbox where chat_id = 3201) <> 'expired' then raise exception 'FAIL: статус expired'; end if;
  delete from public.bot_outbox;
end $$;

-- 4. Отправлено: пауза чата и лимит сообщений в минуту для группы
do $$
declare
  v_id bigint;
  i integer;
begin
  insert into public.bot_outbox (kind, chat_id, payload) values ('send_text', -100500, '{}') returning id into v_id;
  perform public.claim_outbox_jobs('worker-a', 1, 60);
  if not public.complete_outbox_job(v_id, 'worker-a', 777, 1100, 20) then raise exception 'FAIL: complete'; end if;
  if (select status from public.bot_outbox where id = v_id) <> 'sent' or (select telegram_message_id from public.bot_outbox where id = v_id) <> 777
  then raise exception 'FAIL: статус sent / message_id'; end if;
  if (select next_allowed_at from public.tg_chat_throttle where chat_id = -100500) < now() + interval '1 second'
  then raise exception 'FAIL: интервал 1100 мс после отправки'; end if;
  if public.complete_outbox_job(v_id, 'worker-a', 1) then raise exception 'FAIL: повторное завершение'; end if;
  -- 20 сообщений за минуту в группу → пауза до конца окна
  update public.tg_chat_throttle set window_started_at = now() - interval '10 seconds', window_count = 18, next_allowed_at = now() where chat_id = -100500;
  perform public.touch_chat_throttle(-100500, 0, 20);
  if (select window_count from public.tg_chat_throttle where chat_id = -100500) <> 19 then raise exception 'FAIL: счётчик окна'; end if;
  perform public.touch_chat_throttle(-100500, 0, 20);
  if (select next_allowed_at from public.tg_chat_throttle where chat_id = -100500) < now() + interval '45 seconds'
  then raise exception 'FAIL: лимит 20/мин для группы не поставил паузу'; end if;
  -- личный чат (id > 0) лимитом группы не ограничивается
  perform public.touch_chat_throttle(4242, 0, 1);
  perform public.touch_chat_throttle(4242, 0, 1);
  if (select next_allowed_at from public.tg_chat_throttle where chat_id = 4242) > now() + interval '1 second'
  then raise exception 'FAIL: лимит группы применён к личному чату'; end if;
  delete from public.bot_outbox;
  delete from public.tg_chat_throttle;
end $$;

-- 5. Ошибки: 429 (retry_after + пауза чата), исчерпание попыток → dead, 403 → needs_start → /start
do $$
declare
  v_id bigint;
  v_res text;
begin
  insert into public.bot_outbox (kind, chat_id, payload, max_attempts) values ('send_text', 5001, '{}', 2) returning id into v_id;
  perform public.claim_outbox_jobs('worker-a', 1, 60);
  v_res := public.fail_outbox_job(v_id, 'worker-a', 'retry', 'Too Many Requests', 429, 7000, 7000);
  if v_res <> 'pending' then raise exception 'FAIL: 429 → %', v_res; end if;
  if (select run_after from public.bot_outbox where id = v_id) < now() + interval '6 seconds' then raise exception 'FAIL: retry_after не соблюдён'; end if;
  if (select next_allowed_at from public.tg_chat_throttle where chat_id = 5001) < now() + interval '6 seconds' then raise exception 'FAIL: чат не на паузе'; end if;
  if public.fail_outbox_job(v_id, 'worker-b', 'retry', 'x') <> 'lease_lost' then raise exception 'FAIL: чужой воркер изменил задачу'; end if;
  update public.bot_outbox set run_after = now() where id = v_id;
  delete from public.tg_chat_throttle;
  perform public.claim_outbox_jobs('worker-a', 1, 60);
  v_res := public.fail_outbox_job(v_id, 'worker-a', 'retry', 'Bad Gateway', 502, 1000);
  if v_res <> 'dead' then raise exception 'FAIL: после max_attempts не dead: %', v_res; end if;

  insert into public.bot_outbox (kind, chat_id, recipient_telegram_id, payload) values ('send_dm', 777001, 777001, '{}') returning id into v_id;
  perform public.claim_outbox_jobs('worker-a', 1, 60);
  if public.fail_outbox_job(v_id, 'worker-a', 'needs_start', 'Forbidden: bot can''t initiate conversation', 403) <> 'needs_start' then raise exception 'FAIL: 403'; end if;
  if public.requeue_needs_start(777001) <> 1 then raise exception 'FAIL: /start не вернул задачу'; end if;
  if (select status from public.bot_outbox where id = v_id) <> 'pending' then raise exception 'FAIL: статус после /start'; end if;

  -- повтор упавшей задачи при уже стоящей новой pending с тем же ключом → superseded, индекс цел
  delete from public.bot_outbox;
  insert into public.bot_outbox (kind, chat_id, dedupe_key, payload) values ('teamlist_publish', 5101, 'teamlist:g9', '{}') returning id into v_id;
  perform public.claim_outbox_jobs('worker-a', 1, 60);
  perform public.enqueue_outbox_job('teamlist_publish', '{}', 10, 'teamlist:g9', 5101, null, null, null, null, false);
  if public.fail_outbox_job(v_id, 'worker-a', 'retry', 'timeout', null, 1000, null, true) <> 'superseded' then raise exception 'FAIL: superseded'; end if;
  if not exists (select 1 from public.bot_outbox_events where job_id = v_id and event = 'possible_duplicate') then raise exception 'FAIL: possible_duplicate'; end if;
  delete from public.bot_outbox;
end $$;

-- 6. Reaper: аренда истекла → pending с пометкой о возможном дубле; лимит попыток → dead
do $$
declare
  v_id bigint;
begin
  insert into public.bot_outbox (kind, chat_id, payload) values ('send_text', 6001, '{}') returning id into v_id;
  perform public.claim_outbox_jobs('worker-a', 1, 60);
  update public.bot_outbox set locked_until = now() - interval '1 second' where id = v_id;
  if public.reap_stale_outbox_jobs() <> 1 then raise exception 'FAIL: reaper'; end if;
  if (select status from public.bot_outbox where id = v_id) <> 'pending' then raise exception 'FAIL: статус после reaper'; end if;
  if not exists (select 1 from public.bot_outbox_events where job_id = v_id and event = 'reaped') then raise exception 'FAIL: журнал reaper'; end if;
  if public.complete_outbox_job(v_id, 'worker-a', 1) then raise exception 'FAIL: завершена задача после потери аренды'; end if;
  update public.bot_outbox set status = 'processing', locked_by = 'w', attempts = 8, locked_until = now() - interval '1 second' where id = v_id;
  perform public.reap_stale_outbox_jobs();
  if (select status from public.bot_outbox where id = v_id) <> 'dead' then raise exception 'FAIL: reaper не перевёл в dead'; end if;
  delete from public.bot_outbox;
end $$;

-- 7. Аренда экземпляра бота
do $$ begin
  if not public.acquire_bot_lock('tgbot', 'holder-a', 30) then raise exception 'FAIL: первая аренда'; end if;
  if public.acquire_bot_lock('tgbot', 'holder-b', 30) then raise exception 'FAIL: второй экземпляр получил аренду'; end if;
  if not public.acquire_bot_lock('tgbot', 'holder-a', 30, '{"sent":1}') then raise exception 'FAIL: heartbeat'; end if;
  if (select status->>'sent' from public.bot_runtime_lock where name = 'tgbot') <> '1' then raise exception 'FAIL: метрики heartbeat'; end if;
  update public.bot_runtime_lock set expires_at = now() - interval '1 second' where name = 'tgbot';
  if not public.acquire_bot_lock('tgbot', 'holder-b', 30) then raise exception 'FAIL: аренда после истечения'; end if;
  if public.release_bot_lock('tgbot', 'holder-a') then raise exception 'FAIL: чужой освободил аренду'; end if;
  if not public.release_bot_lock('tgbot', 'holder-b') then raise exception 'FAIL: освобождение'; end if;
end $$;

-- 8. Права бота: привязанный организатор, чужой турнир, судья, помощник, не привязан
insert into public.app_users (id, username, password_hash, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'judge_s3', repeat('a', 32) || ':' || repeat('b', 128), 'judge'),
  ('00000000-0000-0000-0000-0000000000a2', 'asst_s3', repeat('a', 32) || ':' || repeat('b', 128), 'assistant');
insert into public.tg_organizers (user_id, telegram_user_id) values
  ('00000000-0000-0000-0000-0000000000a1', 900001),
  ('00000000-0000-0000-0000-0000000000a2', 900002);
insert into public.tournament_staff (tournament_id, user_id, role, permissions) values
  ('60000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'judge', '{}'),
  ('60000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'assistant', array['lobby.edit']);
do $$
declare
  t uuid := '60000000-0000-0000-0000-000000000001';
  tb uuid := '60000000-0000-0000-0000-000000000002';
begin
  -- org_a привязан к 111111 на этапе 1
  if not (public.bot_actor_access(111111, t, 'telegram.publish')->>'ok')::boolean then raise exception 'FAIL: организатор в своём турнире'; end if;
  if not (public.bot_actor_access(111111, t, 'telegram.publish')->>'subscription_active')::boolean then raise exception 'FAIL: подписка A'; end if;
  if public.bot_actor_access(111111, tb, 'telegram.publish')->>'error' <> 'not_found' then raise exception 'FAIL: IDOR — чужой турнир'; end if;
  if public.bot_actor_access(900001, t, 'telegram.publish')->>'error' <> 'forbidden' then raise exception 'FAIL: судья публикует'; end if;
  if not (public.bot_actor_access(900001, t, 'results.edit')->>'ok')::boolean then raise exception 'FAIL: судья и результаты'; end if;
  if not (public.bot_actor_access(900002, t, 'lobby.edit')->>'ok')::boolean then raise exception 'FAIL: помощник с lobby.edit'; end if;
  if public.bot_actor_access(900002, t, 'telegram.publish')->>'error' <> 'forbidden' then raise exception 'FAIL: помощник без права'; end if;
  if public.bot_actor_access(424242, t, 'telegram.publish')->>'error' <> 'not_linked' then raise exception 'FAIL: не привязан'; end if;
  if (select count(*) from public.bot_list_tournaments(111111, 'telegram.publish')) <> (select count(*) from public.tournaments where owner_id = '00000000-0000-0000-0000-00000000000a' and status <> 'finished')
  then raise exception 'FAIL: список турниров организатора'; end if;
  update public.app_users set is_active = false where id = '00000000-0000-0000-0000-0000000000a1';
  if public.bot_actor_access(900001, t, 'results.edit')->>'error' <> 'account_inactive' then raise exception 'FAIL: отключённый аккаунт'; end if;
end $$;

-- 9. Привязки тем: NULL-тема уникальна, повторная привязка реактивирует запись, миграция чата
do $$
declare
  v1 uuid; v2 uuid; v3 uuid;
  t uuid := '60000000-0000-0000-0000-000000000001';
begin
  v1 := public.upsert_chat_binding(-1001, null, 'teamlist', t, null, 'General', 'Nevermore Chat', null, 111111);
  v2 := public.upsert_chat_binding(-1001, null, 'teamlist', t, null, 'General', 'Nevermore Chat', null, 111111);
  if v1 <> v2 then raise exception 'FAIL: дубль привязки с NULL-темой'; end if;
  v3 := public.upsert_chat_binding(-1001, 42, 'teamlist', t, null, 'Team-list', null, null, 111111);
  if v3 = v1 then raise exception 'FAIL: тема 42 слилась с General'; end if;
  begin
    insert into public.tg_chat_bindings (chat_id, thread_id, purpose, tournament_id) values (-1001, null, 'teamlist', t);
    raise exception 'FAIL: уникальность с NULL';
  exception when unique_violation then null; end;
  begin
    insert into public.tg_chat_bindings (chat_id, purpose, tournament_id, group_id) values (-1001, 'teamlist', t, '52000000-0000-0000-0000-000000000001');
    raise exception 'FAIL: привязка к группе чужого турнира';
  exception when foreign_key_violation then null; end;
  update public.tg_chat_bindings set is_active = false, inactive_reason = 'chat not found' where id = v1;
  perform public.upsert_chat_binding(-1001, null, 'teamlist', t, null, null, null, null, 111111);
  if not (select is_active from public.tg_chat_bindings where id = v1) then raise exception 'FAIL: реактивация'; end if;
  if public.migrate_telegram_chat(-1001, -1009) <> 2 then raise exception 'FAIL: миграция чата'; end if;
  begin
    insert into public.bot_queue_controls (scope) values ('tournament:; drop table x');
    raise exception 'FAIL: мусорный scope выключателя';
  exception when check_violation then null; end;
end $$;

-- 10. Лобби и библиотека шапок: ограничения и доступ
do $$ begin
  begin
    insert into public.lobby_credentials (match_id, tournament_id, room_id) values ('53000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'bad id!');
    raise exception 'FAIL: неверный Room ID';
  exception when check_violation then null; end;
  insert into public.lobby_credentials (match_id, tournament_id, room_id, room_password) values ('53000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', '1234567', 'pass');
  begin
    insert into public.media_assets (path) values ('../etc/passwd');
    raise exception 'FAIL: путь вне папки шапок';
  exception when check_violation then null; end;
end $$;
set role anon;
do $$ begin
  begin
    perform 1 from public.lobby_credentials limit 1;
    raise exception 'FAIL: anon читает пароли лобби';
  exception when insufficient_privilege then null; end;
  begin
    perform public.claim_outbox_jobs('anon-worker', 1, 60);
    raise exception 'FAIL: anon берёт задачи очереди';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 11. Сводка очереди и повтор из dead-letter
do $$
declare
  v_id bigint;
  v jsonb;
begin
  delete from public.bot_outbox;
  insert into public.bot_outbox (kind, chat_id, payload, status) values ('send_text', 8001, '{}', 'dead') returning id into v_id;
  insert into public.bot_outbox (kind, chat_id, payload, run_after) values ('send_text', 8002, '{}', now() - interval '90 seconds');
  v := public.outbox_stats();
  if (v->'by_status'->>'dead')::int <> 1 or (v->'pending_by_kind'->>'send_text')::int <> 1 then raise exception 'FAIL: outbox_stats %', v; end if;
  if (v->>'oldest_pending_seconds')::int < 89 then raise exception 'FAIL: возраст старейшей задачи'; end if;
  if public.requeue_dead_job(v_id) <> 'pending' then raise exception 'FAIL: повтор dead'; end if;
  if public.requeue_dead_job(v_id) <> 'not_dead' then raise exception 'FAIL: повтор не-dead'; end if;
  delete from public.bot_outbox;
end $$;

select 'stage3 integration: all checks passed' as result;
