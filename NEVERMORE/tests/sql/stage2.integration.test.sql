-- Интеграционные проверки Этапа 2 на настоящем PostgreSQL: слоты (claim/release/replace/move),
-- перевес 19/18 только для организатора, результаты игр с ревизиями и откатом, поиск команд.
-- Выполняется после stage1.integration.test.sql (использует его аккаунты и команды 40000000-…).
\set ON_ERROR_STOP on
set client_min_messages = warning;

insert into public.tournaments (id, owner_id, slug, title) values
  ('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'cup-stage2', 'Cup Stage 2');
insert into public.stages (id, tournament_id, name, games_count) values
  ('51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'QUALIFICATIONS', 3),
  ('51000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', 'FINAL', 6);
insert into public.groups (id, stage_id, tournament_id, name, capacity) values
  ('52000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'G1', 2),
  ('52000000-0000-0000-0000-000000000002', '51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'G2', 2),
  ('52000000-0000-0000-0000-000000000003', '51000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', 'F', 16);

-- 1. claim_slot: вместимость строго для капитана, перевес — только организатору
do $$
declare
  r jsonb;
  g1 uuid := '52000000-0000-0000-0000-000000000001';
  g2 uuid := '52000000-0000-0000-0000-000000000002';
  g3 uuid := '52000000-0000-0000-0000-000000000003';
  t1 uuid := '40000000-0000-0000-0000-000000000001';
  t2 uuid := '40000000-0000-0000-0000-000000000002';
  t3 uuid := '40000000-0000-0000-0000-000000000003';
begin
  r := public.claim_slot(g1, t1, 'qualified', false);
  if not (r->>'ok')::boolean or (r->>'slot_number')::int <> 1 then raise exception 'FAIL: первый слот: %', r; end if;
  r := public.claim_slot(g1, t2, 'qualified', false);
  if (r->>'slot_number')::int <> 2 or (r->>'overflow')::boolean then raise exception 'FAIL: второй слот: %', r; end if;
  r := public.claim_slot(g1, t3, 'qualified', false);
  if r->>'error' <> 'group_full' then raise exception 'FAIL: капитан занял слот сверх вместимости: %', r; end if;
  r := public.claim_slot(g1, t3, 'manual', true, '00000000-0000-0000-0000-00000000000a');
  if not (r->>'ok')::boolean or (r->>'slot_number')::int <> 3 or not (r->>'overflow')::boolean
  then raise exception 'FAIL: перевес для организатора: %', r; end if;
  if (select added_by from public.group_slots where group_id = g1 and slot_number = 3) <> '00000000-0000-0000-0000-00000000000a'
  then raise exception 'FAIL: added_by не записан'; end if;
  r := public.claim_slot(g2, t1, 'manual', true);
  if r->>'error' <> 'team_already_in_stage' or r->>'group_name' <> 'G1' then raise exception 'FAIL: команда дважды в стадии: %', r; end if;
  r := public.claim_slot(g3, t1, 'qualified', false);
  if not (r->>'ok')::boolean then raise exception 'FAIL: команда не прошла в другую стадию: %', r; end if;
  r := public.claim_slot(g1, gen_random_uuid(), 'manual', true);
  if r->>'error' <> 'team_not_found' then raise exception 'FAIL: несуществующая команда: %', r; end if;
  r := public.claim_slot(gen_random_uuid(), t1, 'manual', true);
  if r->>'error' <> 'group_not_found' then raise exception 'FAIL: несуществующая группа: %', r; end if;
  r := public.claim_slot(g2, '40000000-0000-0000-0000-000000000009', 'manual', false, null, 5);
  if r->>'error' <> 'slot_out_of_range' then raise exception 'FAIL: капитан выбрал номер сверх вместимости: %', r; end if;
end $$;

-- 2. release_slot: слот сверх вместимости удаляется, обычный очищается с новым билетом
do $$
declare
  r jsonb;
  g1 uuid := '52000000-0000-0000-0000-000000000001';
  v_slot3 uuid;
  v_slot1 uuid;
  v_ticket text;
begin
  select id into v_slot3 from public.group_slots where group_id = g1 and slot_number = 3;
  r := public.release_slot(g1, v_slot3);
  if (r->>'team_id')::uuid <> '40000000-0000-0000-0000-000000000003' then raise exception 'FAIL: release перевеса: %', r; end if;
  if exists (select 1 from public.group_slots where id = v_slot3) then raise exception 'FAIL: строка перевеса не удалена'; end if;

  select id, ticket_token into v_slot1, v_ticket from public.group_slots where group_id = g1 and slot_number = 1;
  r := public.release_slot(g1, v_slot1);
  if not exists (select 1 from public.group_slots where id = v_slot1 and team_id is null and ticket_token <> v_ticket)
  then raise exception 'FAIL: слот не очищен или билет не перевыпущен'; end if;
  -- чужая группа в запросе: слот не найден (защита от подмены id)
  r := public.release_slot('52000000-0000-0000-0000-000000000002', v_slot1);
  if r->>'error' <> 'slot_not_found' then raise exception 'FAIL: release через чужую группу: %', r; end if;
  -- освобождённый номер занимается первым
  r := public.claim_slot(g1, '40000000-0000-0000-0000-000000000004', 'qualified', false);
  if (r->>'slot_number')::int <> 1 then raise exception 'FAIL: не занят освободившийся слот 1: %', r; end if;
end $$;

-- 3. replace_slot_team
do $$
declare
  r jsonb;
  g1 uuid := '52000000-0000-0000-0000-000000000001';
  v_slot2 uuid;
begin
  select id into v_slot2 from public.group_slots where group_id = g1 and slot_number = 2;
  r := public.replace_slot_team(g1, v_slot2, '40000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-00000000000a');
  if (r->>'old_team_id')::uuid <> '40000000-0000-0000-0000-000000000002' then raise exception 'FAIL: замена: %', r; end if;
  if (select source from public.group_slots where id = v_slot2) <> 'replacement' then raise exception 'FAIL: источник не «замена»'; end if;
  r := public.replace_slot_team(g1, v_slot2, '40000000-0000-0000-0000-000000000004', null);
  if r->>'error' <> 'team_already_in_stage' then raise exception 'FAIL: замена на команду из этой же стадии: %', r; end if;
end $$;

-- 4. move_slot: перенос в другую группу, обмен, запрет переноса между стадиями
do $$
declare
  r jsonb;
  g1 uuid := '52000000-0000-0000-0000-000000000001';
  g2 uuid := '52000000-0000-0000-0000-000000000002';
  g3 uuid := '52000000-0000-0000-0000-000000000003';
  v_slot uuid;
begin
  select id into v_slot from public.group_slots where group_id = g1 and slot_number = 1; -- t4
  r := public.move_slot(g1, v_slot, g2, null);
  if not (r->>'ok')::boolean or (r->>'slot_number')::int <> 1 then raise exception 'FAIL: перенос в G2: %', r; end if;
  if (select team_id from public.group_slots where group_id = g2 and slot_number = 1) <> '40000000-0000-0000-0000-000000000004'
  then raise exception 'FAIL: команда не в G2'; end if;
  if exists (select 1 from public.group_slots where group_id = g1 and slot_number = 1 and team_id is not null)
  then raise exception 'FAIL: исходный слот не освобождён'; end if;

  select id into v_slot from public.group_slots where group_id = g1 and slot_number = 2; -- t5
  r := public.move_slot(g1, v_slot, g2, 1);
  if not (r->>'swapped')::boolean then raise exception 'FAIL: обмен не выполнен: %', r; end if;
  if (select team_id from public.group_slots where group_id = g2 and slot_number = 1) <> '40000000-0000-0000-0000-000000000005'
     or (select team_id from public.group_slots where group_id = g1 and slot_number = 2) <> '40000000-0000-0000-0000-000000000004'
  then raise exception 'FAIL: после обмена команды не на местах'; end if;

  r := public.move_slot(g1, v_slot, g3, null);
  if r->>'error' <> 'different_stage' then raise exception 'FAIL: перенос между стадиями: %', r; end if;
end $$;

-- 5. Результаты игр: валидация, ревизии, конфликт версий, откат
insert into public.matches (id, tournament_id, stage_id, group_id, game_number, starts_at) values
  ('53000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001',
   '52000000-0000-0000-0000-000000000001', 1, now());
do $$
declare
  r jsonb;
  g1 uuid := '52000000-0000-0000-0000-000000000001';
  m uuid := '53000000-0000-0000-0000-000000000001';
  t4 text := '40000000-0000-0000-0000-000000000004';
  t6 text := '40000000-0000-0000-0000-000000000006';
  t7 text := '40000000-0000-0000-0000-000000000007';
  t8 text := '40000000-0000-0000-0000-000000000008';
  v_slot uuid;
begin
  perform public.claim_slot(g1, t6::uuid, 'manual', true);
  perform public.claim_slot(g1, t7::uuid, 'manual', true);  -- G1: t4, t6, t7 (3/2 — перевес)

  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', 5),
         jsonb_build_object('team_id', t6, 'place', 2, 'kills', 3)), 0, null, null);
  if r->>'error' <> 'missing_teams' then raise exception 'FAIL: пропущена команда группы: %', r; end if;
  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', 5),
         jsonb_build_object('team_id', t6, 'place', 1, 'kills', 3),
         jsonb_build_object('team_id', t7, 'place', 2, 'kills', 0)), 0, null, null);
  if r->>'error' <> 'duplicate_place' then raise exception 'FAIL: одинаковые места: %', r; end if;
  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', 41),
         jsonb_build_object('team_id', t6, 'place', 2, 'kills', 3),
         jsonb_build_object('team_id', t7, 'place', 3, 'kills', 0)), 0, null, null);
  if r->>'error' <> 'invalid_kills' or (r->>'max_kills')::int <> 40 then raise exception 'FAIL: киллы сверх максимума: %', r; end if;
  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', -1),
         jsonb_build_object('team_id', t6, 'place', 2, 'kills', 3),
         jsonb_build_object('team_id', t7, 'place', 3, 'kills', 0)), 0, null, null);
  if r->>'error' <> 'invalid_kills' then raise exception 'FAIL: отрицательные киллы: %', r; end if;
  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', 1),
         jsonb_build_object('team_id', t6, 'place', 4, 'kills', 3),
         jsonb_build_object('team_id', t7, 'place', 3, 'kills', 0)), 0, null, null);
  if r->>'error' <> 'invalid_place' then raise exception 'FAIL: место больше числа сыгравших: %', r; end if;
  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', 1),
         jsonb_build_object('team_id', t6, 'place', 2, 'kills', 3),
         jsonb_build_object('team_id', t7, 'place', 3, 'kills', 0),
         jsonb_build_object('team_id', '40000000-0000-0000-0000-000000000009', 'place', 4, 'kills', 0)), 0, null, null);
  if r->>'error' <> 'unknown_team' then raise exception 'FAIL: команда не из группы: %', r; end if;
  r := public.save_game_results(m, '[{"team_id":"not-a-uuid","place":1,"kills":0}]'::jsonb, 0, null, null);
  if r->>'error' <> 'invalid_input' then raise exception 'FAIL: мусорный ввод: %', r; end if;
  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', 5),
         jsonb_build_object('team_id', t6, 'place', 2, 'kills', 3),
         jsonb_build_object('team_id', t7, 'absent', true)), 1, null, null);
  if r->>'error' <> 'revision_conflict' then raise exception 'FAIL: устаревшая ревизия принята: %', r; end if;

  -- корректное сохранение: t7 не играла (место освобождается, киллы 0)
  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', 5),
         jsonb_build_object('team_id', t6, 'place', 2, 'kills', 3),
         jsonb_build_object('team_id', t7, 'place', 3, 'kills', 7, 'absent', true)), 0, 'Игра 1', '00000000-0000-0000-0000-00000000000a');
  if not (r->>'ok')::boolean or (r->>'revision')::int <> 1 then raise exception 'FAIL: сохранение: %', r; end if;
  if (select count(*) from public.game_results where match_id = m) <> 3 then raise exception 'FAIL: строк результатов не 3'; end if;
  if exists (select 1 from public.game_results where match_id = m and team_id = t7::uuid and (place is not null or kills <> 0))
  then raise exception 'FAIL: «не играла» сохранено с местом/киллами'; end if;
  if (select status from public.matches where id = m) <> 'finished' then raise exception 'FAIL: статус игры не «завершён»'; end if;
  if (select results_note from public.matches where id = m) <> 'Игра 1' then raise exception 'FAIL: заметка не сохранена'; end if;

  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 2, 'kills', 5),
         jsonb_build_object('team_id', t6, 'place', 1, 'kills', 3),
         jsonb_build_object('team_id', t7, 'absent', true)), 1, null, null);
  if (r->>'revision')::int <> 2 then raise exception 'FAIL: вторая ревизия: %', r; end if;
  r := public.save_game_results(m, (select rows from public.result_revisions where match_id = m and revision = 1), 2, null, null, 'rollback', 1);
  if (r->>'revision')::int <> 3 then raise exception 'FAIL: откат: %', r; end if;
  if (select place from public.game_results where match_id = m and team_id = t4::uuid) <> 1 then raise exception 'FAIL: откат не вернул места'; end if;
  if (select rolled_back_to from public.result_revisions where match_id = m and revision = 3) <> 1 then raise exception 'FAIL: rolled_back_to'; end if;

  -- публикация: правки после неё помечаются after_final
  update public.matches set finalized_revision = 3, finalized_at = now(), finalize_count = 1 where id = m;
  -- замена после игры: прежний участник t7 допустим в пересохранении, новый t8 обязан быть в списке
  select id into v_slot from public.group_slots where group_id = g1 and team_id = t7::uuid;
  perform public.replace_slot_team(g1, v_slot, t8::uuid, null);
  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', 6),
         jsonb_build_object('team_id', t6, 'place', 2, 'kills', 3),
         jsonb_build_object('team_id', t7, 'absent', true)), 3, null, null);
  if r->>'error' <> 'missing_teams' then raise exception 'FAIL: новая команда слота не потребована: %', r; end if;
  r := public.save_game_results(m, jsonb_build_array(
         jsonb_build_object('team_id', t4, 'place', 1, 'kills', 6),
         jsonb_build_object('team_id', t6, 'place', 2, 'kills', 3),
         jsonb_build_object('team_id', t7, 'absent', true),
         jsonb_build_object('team_id', t8, 'absent', true)), 3, null, null);
  if not (r->>'ok')::boolean or not (r->>'after_final')::boolean then raise exception 'FAIL: правка после публикации: %', r; end if;
  if not (select after_final from public.result_revisions where match_id = m and revision = 4) then raise exception 'FAIL: after_final'; end if;
  if (select finalized_revision from public.matches where id = m) <> 3 then raise exception 'FAIL: публичная ревизия сдвинулась без публикации'; end if;
end $$;

do $$ begin
  begin
    update public.matches set finalized_revision = 99 where id = '53000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: опубликована несуществующая ревизия';
  exception when check_violation then null; end;
  begin
    insert into public.game_results (match_id, group_id, team_id, place, kills)
    values ('53000000-0000-0000-0000-000000000001', '52000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000010', 9, 0);
    raise exception 'FAIL: результат игры записан в чужую группу';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.game_results (match_id, group_id, team_id, place, kills, absent)
    values ('53000000-0000-0000-0000-000000000001', '52000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000010', 5, 3, true);
    raise exception 'FAIL: «не играла» с местом';
  exception when check_violation then null; end;
  begin
    delete from public.teams where id = '40000000-0000-0000-0000-000000000004';
    raise exception 'FAIL: удалена команда с результатами';
  exception when foreign_key_violation then null; end;
end $$;

-- 6. Настройки очков и тай-брейков проверяются БД
do $$ begin
  begin
    update public.tournaments set tiebreak_order = array['wwcd'] where id = '50000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: тай-брейк без TOTAL первым';
  exception when check_violation then null; end;
  begin
    update public.tournaments set tiebreak_order = array['total', 'drop_table'] where id = '50000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: неизвестный критерий';
  exception when check_violation then null; end;
  begin
    update public.tournaments set placement_points = array[10, -1] where id = '50000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: отрицательные очки за место';
  exception when check_violation then null; end;
  begin
    update public.tournaments set placement_points = array[10, null] where id = '50000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: пустое значение в очках';
  exception when check_violation then null; end;
  update public.tournaments set placement_points = array[15, 12, 10], kill_points = 1.5,
         tiebreak_order = array['total', 'kills', 'wwcd'] where id = '50000000-0000-0000-0000-000000000001';
end $$;

-- 7. Поиск команд: точное совпадение выше, алиасы, экранирование LIKE
insert into public.team_aliases (team_id, alias, alias_normalized) values ('40000000-0000-0000-0000-000000000003', 'Dragons', 'dragons');
do $$
declare
  v_first text;
  v_count integer;
begin
  select slug into v_first from public.search_teams('team 1', 10) limit 1;
  if v_first <> 'team-1' then raise exception 'FAIL: точное совпадение не первое: %', v_first; end if;
  select count(*) into v_count from public.search_teams('team 1', 10);
  if v_count < 2 then raise exception 'FAIL: префиксный поиск (team 10..)'; end if;
  select slug into v_first from public.search_teams('drag', 10) limit 1;
  if v_first <> 'team-3' then raise exception 'FAIL: поиск по алиасу: %', v_first; end if;
  select count(*) into v_count from public.search_teams('%', 10);
  if v_count <> 0 then raise exception 'FAIL: %% в запросе не экранирован'; end if;
  select count(*) into v_count from public.search_teams('', 10);
  if v_count <> 0 then raise exception 'FAIL: пустой запрос'; end if;
  select count(*) into v_count from public.search_teams('team', 500);
  if v_count > 50 then raise exception 'FAIL: лимит выдачи'; end if;
end $$;

-- 8. Новые таблицы и функции недоступны anon/authenticated
set role anon;
do $$ begin
  begin
    perform 1 from public.game_results limit 1;
    raise exception 'FAIL: anon читает game_results';
  exception when insufficient_privilege then null; end;
  begin
    perform public.claim_slot('52000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000011', 'manual', true);
    raise exception 'FAIL: anon вызывает claim_slot';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
do $$ begin
  begin
    perform 1 from public.result_revisions limit 1;
    raise exception 'FAIL: authenticated читает result_revisions';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_game_results('53000000-0000-0000-0000-000000000001', '[]'::jsonb, 0, null, null);
    raise exception 'FAIL: authenticated вызывает save_game_results';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role service_role;
do $$ declare r jsonb; begin
  r := public.claim_slot('52000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000012', 'manual', true);
  if not (r->>'ok')::boolean then raise exception 'FAIL: service_role не может занять слот: %', r; end if;
  perform 1 from public.search_teams('team', 5);
end $$;
reset role;

do $$ declare v text; begin
  select string_agg(c.relname, ', ') into v
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if v is not null then raise exception 'FAIL: RLS выключен: %', v; end if;
end $$;

-- 9. Имена внешних ключей, на которые опираются вложенные выборки PostgREST в коде сайта
do $$ declare v text; begin
  select string_agg(n, ', ') into v
    from unnest(array['tournaments_owner_id_fkey', 'teams_created_by_fkey', 'tournament_staff_user_id_fkey',
                      'groups_stage_fk', 'group_slots_group_fk', 'matches_group_fk', 'game_results_match_fk']) as n
   where not exists (select 1 from pg_constraint where conname = n);
  if v is not null then raise exception 'FAIL: нет ограничений, нужных выборкам сайта: %', v; end if;
end $$;

select 'stage2 integration: all checks passed' as result;
