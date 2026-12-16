-- Интеграционные проверки Этапа 1 на настоящем PostgreSQL.
-- Запуск: scripts/db-test.script.sh (поднимает БД, применяет миграцию дважды и выполняет этот файл).
-- Любая неудачная проверка прерывает выполнение (ON_ERROR_STOP) с текстом FAIL.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- 1. Прототипная схема заменена новой
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='tournaments' and column_name='slug')
  then raise exception 'FAIL: tournaments без slug — прототипная таблица не заменена'; end if;
  if (select count(*) from public.tournaments) <> 0 then raise exception 'FAIL: прототипные турниры остались'; end if;
  if (select count(*) from public.teams) <> 0 then raise exception 'FAIL: прототипные команды остались'; end if;
  if (select count(*) from public.app_users) <> 0 then raise exception 'FAIL: прототипные аккаунты остались'; end if;
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='groups' and column_name='slots_count')
  then raise exception 'FAIL: прототипная таблица groups осталась'; end if;
end $$;

-- 2. Повторное применение миграции не дублирует данные
do $$ begin
  if (select count(*) from public.points_templates where is_global_default) <> 1
  then raise exception 'FAIL: глобальный шаблон очков должен быть ровно один'; end if;
  if (select count(*) from pg_trigger where tgname = 'tournaments_set_updated_at') <> 1
  then raise exception 'FAIL: триггер updated_at задублирован'; end if;
  if (select count(*) from storage.buckets where id in ('public-media','private-media')) <> 2
  then raise exception 'FAIL: бакеты не созданы'; end if;
  if (select public from storage.buckets where id = 'private-media')
  then raise exception 'FAIL: приватный бакет стал публичным'; end if;
end $$;

-- 3. RLS включён на всех таблицах public
do $$ declare v text; begin
  select string_agg(c.relname, ', ') into v
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if v is not null then raise exception 'FAIL: RLS выключен: %', v; end if;
end $$;

-- 4. SECURITY DEFINER функции имеют пустой search_path
do $$ declare v text; begin
  select string_agg(p.proname, ', ') into v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and not coalesce(p.proconfig @> array['search_path=""'], false);
  if v is not null then raise exception 'FAIL: security definer без search_path: %', v; end if;
end $$;

-- 5. Тестовые данные
insert into public.app_users (id, username, password_hash, role, subscription_expires_at)
values
  ('00000000-0000-0000-0000-000000000001', 'owner', repeat('a', 32) || ':' || repeat('b', 128), 'owner', null),
  ('00000000-0000-0000-0000-00000000000a', 'org_a', repeat('a', 32) || ':' || repeat('b', 128), 'organizer', now() + interval '30 days'),
  ('00000000-0000-0000-0000-00000000000b', 'org_b', repeat('a', 32) || ':' || repeat('b', 128), 'organizer', now() - interval '1 day');

-- 6. Логин уникален без учёта регистра; формат логина проверяется
do $$ begin
  begin
    insert into public.app_users (username, password_hash, role) values ('ORG_A', repeat('a',32)||':'||repeat('b',128), 'organizer');
    raise exception 'FAIL: дубликат логина в другом регистре прошёл';
  exception when unique_violation or check_violation then null; end;
  begin
    insert into public.app_users (username, password_hash, role) values ('bad name', repeat('a',32)||':'||repeat('b',128), 'organizer');
    raise exception 'FAIL: логин с пробелом прошёл';
  exception when check_violation then null; end;
  begin
    insert into public.app_users (username, password_hash, role) values ('plain', 'password', 'organizer');
    raise exception 'FAIL: пароль в открытом виде прошёл';
  exception when check_violation then null; end;
end $$;

-- 7. Подписка
do $$ begin
  if not public.is_subscription_active('00000000-0000-0000-0000-000000000001') then raise exception 'FAIL: owner без подписки должен быть активен'; end if;
  if not public.is_subscription_active('00000000-0000-0000-0000-00000000000a') then raise exception 'FAIL: org_a активен'; end if;
  if public.is_subscription_active('00000000-0000-0000-0000-00000000000b') then raise exception 'FAIL: у org_b подписка истекла'; end if;
  if public.is_subscription_active(gen_random_uuid()) then raise exception 'FAIL: несуществующий пользователь'; end if;
end $$;

-- 8. Ограничение попыток входа
do $$ declare r integer; i integer; begin
  for i in 1..4 loop r := public.register_login_attempt('Org_A', '10.0.0.1', false); end loop;
  if r <> 0 then raise exception 'FAIL: блокировка после 4 неудач'; end if;
  r := public.register_login_attempt('org_a', '10.0.0.1', false);
  if r <= 0 or r > 900 then raise exception 'FAIL: нет блокировки после 5 неудач (r=%)', r; end if;
  if public.login_lock_status('org_a', '10.0.0.2') <> 0 then raise exception 'FAIL: другой IP заблокирован'; end if;
  if public.login_lock_status('owner', '10.0.0.1') <> 0 then raise exception 'FAIL: другой логин с того же IP заблокирован'; end if;
  -- успешный вход обнуляет счётчик пары
  delete from public.login_attempts;
  for i in 1..4 loop r := public.register_login_attempt('org_a', '10.0.0.3', false); end loop;
  r := public.register_login_attempt('org_a', '10.0.0.3', true);
  for i in 1..4 loop r := public.register_login_attempt('org_a', '10.0.0.3', false); end loop;
  if r <> 0 then raise exception 'FAIL: счётчик не сбросился после успешного входа'; end if;
  -- массовый перебор логинов с одного IP
  delete from public.login_attempts;
  for i in 1..30 loop r := public.register_login_attempt('user' || i, '10.0.0.9', false); end loop;
  if public.login_lock_status('someone_new', '10.0.0.9') <= 0 then raise exception 'FAIL: нет блокировки IP при переборе'; end if;
end $$;

-- 8а. Разлогин везде
insert into public.app_sessions (user_id, token_hash, session_version, expires_at)
values ('00000000-0000-0000-0000-00000000000a', repeat('c', 64), 1, now() + interval '1 day'),
       ('00000000-0000-0000-0000-00000000000a', repeat('d', 64), 1, now() + interval '1 day');
do $$ declare v integer; begin
  v := public.revoke_user_sessions('00000000-0000-0000-0000-00000000000a');
  if v <> 2 then raise exception 'FAIL: session_version не увеличен (%)', v; end if;
  if exists (select 1 from public.app_sessions where user_id = '00000000-0000-0000-0000-00000000000a' and revoked_at is null)
  then raise exception 'FAIL: сессии не отозваны'; end if;
  begin
    perform public.revoke_user_sessions(gen_random_uuid());
    raise exception 'FAIL: несуществующий пользователь';
  exception when no_data_found then null; end;
end $$;

-- 9. Одноразовый код привязки Telegram
insert into public.tg_link_codes (user_id, code_hash, expires_at) values
  ('00000000-0000-0000-0000-00000000000a', repeat('1', 64), now() + interval '10 minutes'),
  ('00000000-0000-0000-0000-00000000000b', repeat('2', 64), now() - interval '1 minute'),
  ('00000000-0000-0000-0000-000000000001', repeat('3', 64), now() + interval '10 minutes');
do $$ declare r jsonb; begin
  r := public.consume_link_code(repeat('1', 64), 111111, 'org_a_tg');
  if not (r->>'ok')::boolean then raise exception 'FAIL: валидный код отклонён: %', r; end if;
  r := public.consume_link_code(repeat('1', 64), 111111, 'org_a_tg');
  if (r->>'ok')::boolean then raise exception 'FAIL: код использован повторно'; end if;
  r := public.consume_link_code(repeat('2', 64), 222222, null);
  if (r->>'error') <> 'code_invalid_or_expired' then raise exception 'FAIL: просроченный код: %', r; end if;
  r := public.consume_link_code(repeat('3', 64), 111111, null);
  if (r->>'error') <> 'telegram_linked_to_other_account' then raise exception 'FAIL: один TG на два аккаунта: %', r; end if;
  r := public.consume_link_code('not-a-hash', 1, null);
  if (r->>'error') <> 'invalid_input' then raise exception 'FAIL: мусорный ввод: %', r; end if;
  if (select count(*) from public.audit_log where action = 'telegram.link') <> 1 then raise exception 'FAIL: привязка не попала в аудит'; end if;
end $$;

-- 10. Защита от повторов внутреннего API
do $$ begin
  if not public.register_internal_nonce('nonce_abcdefghijklmnop') then raise exception 'FAIL: новый nonce отклонён'; end if;
  if public.register_internal_nonce('nonce_abcdefghijklmnop') then raise exception 'FAIL: повтор nonce принят'; end if;
end $$;

-- 11. Турнир → стадия → группа → слоты: согласованность и перевес
insert into public.tournaments (id, owner_id, slug, title) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'cup-a', 'Cup A'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', 'cup-b', 'Cup B');
insert into public.stages (id, tournament_id, name) values
  ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'QUALIFICATIONS'),
  ('20000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000b', 'QUALIFICATIONS');
insert into public.groups (id, stage_id, tournament_id, name, capacity) values
  ('30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'A', 18),
  ('30000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'B', 18);
insert into public.teams (id, slug, name, name_normalized, tag, tag_normalized)
select ('40000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, 'team-' || i, 'Team ' || i, 'team ' || i, 'T' || i, 't' || i
  from generate_series(1, 20) i;
do $$ begin
  -- группа со стадией из чужого турнира
  begin
    insert into public.groups (stage_id, tournament_id, name) values ('20000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000a', 'X');
    raise exception 'FAIL: группа привязана к стадии чужого турнира';
  exception when foreign_key_violation then null; end;
  -- слот с несогласованной стадией
  begin
    insert into public.group_slots (group_id, stage_id, slot_number) values ('30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000b', 1);
    raise exception 'FAIL: слот с чужой стадией';
  exception when foreign_key_violation then null; end;
end $$;
insert into public.group_slots (group_id, stage_id, slot_number, team_id)
select '30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', i,
       ('40000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid
  from generate_series(1, 19) i;  -- 19/18: перевес разрешён
do $$ begin
  if (select count(*) from public.group_slots where group_id = '30000000-0000-0000-0000-00000000000a') <> 19
  then raise exception 'FAIL: перевес 19/18 не записан'; end if;
  begin
    insert into public.group_slots (group_id, stage_id, slot_number) values ('30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 5);
    raise exception 'FAIL: два слота с одним номером';
  exception when unique_violation then null; end;
  begin
    insert into public.group_slots (group_id, stage_id, slot_number, team_id)
    values ('30000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-00000000000a', 1, '40000000-0000-0000-0000-000000000001');
    raise exception 'FAIL: команда заняла второй слот в стадии';
  exception when unique_violation then null; end;
  -- освобождённые слоты (team_id null) не конфликтуют
  insert into public.group_slots (group_id, stage_id, slot_number) values ('30000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-00000000000a', 1);
  insert into public.group_slots (group_id, stage_id, slot_number) values ('30000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-00000000000a', 2);
  if (select count(distinct ticket_token) from public.group_slots) <> (select count(*) from public.group_slots)
  then raise exception 'FAIL: токены билетов не уникальны'; end if;
  if exists (select 1 from public.group_slots where ticket_token !~ '^[0-9a-f]{32}$') then raise exception 'FAIL: формат токена'; end if;
end $$;

-- 12. Персонал турнира: только известные права
do $$ begin
  begin
    insert into public.tournament_staff (tournament_id, user_id, role, permissions)
    values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'assistant', array['drop.database']);
    raise exception 'FAIL: неизвестное право принято';
  exception when check_violation then null; end;
end $$;

-- 13. Права ролей Supabase: anon/authenticated не видят ничего, service_role работает
set role anon;
do $$ begin
  begin
    perform 1 from public.app_users limit 1;
    raise exception 'FAIL: anon читает app_users';
  exception when insufficient_privilege then null; end;
  begin
    perform public.register_login_attempt('x', 'y', false);
    raise exception 'FAIL: anon вызывает RPC';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
do $$ begin
  begin
    perform 1 from public.group_slots limit 1;
    raise exception 'FAIL: authenticated читает group_slots';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role service_role;
do $$ begin
  if (select count(*) from public.app_users) < 3 then raise exception 'FAIL: service_role не видит данные'; end if;
  perform public.register_login_attempt('svc', '127.0.0.1', true);
end $$;
reset role;

select 'stage1 integration: all checks passed' as result;
