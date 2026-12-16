-- Этап 4В-1: /proof — квота «минимум N из M», «1 турнир = 1 аккаунт», замена ростера,
-- ожидание неизвестных ID, перепроверка без снятия аккаунтов
\set ON_ERROR_STOP on
set client_min_messages = warning;

insert into public.tg_chat_bindings (id, chat_id, thread_id, purpose, tournament_id)
values ('b4000000-0000-0000-0000-000000000001', -100777, 5, 'proof', '60000000-0000-0000-0000-000000000001');
insert into public.proof_settings (binding_id, tournament_id, channels, min_valid_players, max_players)
values ('b4000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '[{"chat_id": -1001, "title": "@main"}]', 4, 10);

do $$
declare
  t uuid := '60000000-0000-0000-0000-000000000001';
  b uuid := 'b4000000-0000-0000-0000-000000000001';
  r jsonb;
  ok5 jsonb := '[{"username":"p1","telegram_user_id":501,"missing":[]},{"username":"p2","telegram_user_id":502,"missing":[]},{"username":"p3","telegram_user_id":503,"missing":[]},{"username":"p4","telegram_user_id":504,"missing":[]},{"username":"p5","telegram_user_id":505,"missing":["@main"]}]';
begin
  -- 4/5 → проход, ростер из 4 валидных
  r := public.evaluate_proof_submission(t, b, 'submit', -100777, 5, 10, 501, 'Alpha', 'name:alpha', null, 'none', ok5, 4);
  if r->>'status' <> 'accepted' or (r->>'valid')::int <> 4 then raise exception 'FAIL: 4/5: %', r; end if;
  if (select count(*) from public.roster_members where tournament_id = t) <> 4 then raise exception 'FAIL: ростер не из 4'; end if;
  -- Другая команда с тремя чужими аккаунтами: дубли, 2/5 → нет прохода
  r := public.evaluate_proof_submission(t, b, 'submit', -100777, 5, 11, 601, 'Beta', 'name:beta', null, 'none',
    '[{"username":"p1","telegram_user_id":501,"missing":[]},{"username":"p2","telegram_user_id":502,"missing":[]},{"username":"p3","telegram_user_id":503,"missing":[]},{"username":"q1","telegram_user_id":601,"missing":[]},{"username":"q2","telegram_user_id":602,"missing":[]}]', 4);
  if r->>'status' <> 'rejected' or r->'players'->0->>'status' <> 'duplicate' then raise exception 'FAIL: дубли: %', r; end if;
  if exists (select 1 from public.rosters where team_key = 'name:beta') then raise exception 'FAIL: ростер при отказе'; end if;
  -- 3 валидных + 2 неизвестных ID → ожидание
  r := public.evaluate_proof_submission(t, b, 'submit', -100777, 5, 12, 701, 'Gamma', 'name:gamma', null, 'none',
    '[{"username":"g1","telegram_user_id":701,"missing":[]},{"username":"g2","telegram_user_id":702,"missing":[]},{"username":"g3","telegram_user_id":703,"missing":[]},{"username":"g_four","telegram_user_id":null,"missing":[]},{"username":"g_five","telegram_user_id":null,"missing":[]}]', 4);
  if r->>'status' <> 'pending' then raise exception 'FAIL: ожидание: %', r; end if;
  if (select count(*) from public.pending_proofs_for_username('G_FOUR')) <> 1 then raise exception 'FAIL: ожидающая заявка не найдена по @username'; end if;
  -- Повторная заявка Alpha: ростер заменяется, свои аккаунты не конфликтуют
  r := public.evaluate_proof_submission(t, b, 'submit', -100777, 5, 13, 501, 'Alpha', 'name:alpha', null, 'none',
    '[{"username":"p1","telegram_user_id":501,"missing":[]},{"username":"p2","telegram_user_id":502,"missing":[]},{"username":"p3","telegram_user_id":503,"missing":[]},{"username":"p6","telegram_user_id":506,"missing":[]}]', 4);
  if r->>'status' <> 'accepted' then raise exception 'FAIL: повторная заявка: %', r; end if;
  if exists (select 1 from public.roster_members where telegram_user_id = 504) then raise exception 'FAIL: старый игрок остался в ростере'; end if;
  -- Перепроверка: подписка отвалилась у двоих → проблема, но аккаунты на месте
  r := public.evaluate_proof_submission(t, b, 'recheck', -100777, 5, null, 501, 'Alpha', 'name:alpha', null, 'none',
    '[{"username":"p1","telegram_user_id":501,"missing":[]},{"username":"p2","telegram_user_id":502,"missing":["@main"]},{"username":"p3","telegram_user_id":503,"missing":["@main"]},{"username":"p6","telegram_user_id":506,"missing":[]}]', 4);
  if r->>'status' <> 'rejected' then raise exception 'FAIL: перепроверка: %', r; end if;
  if (select status from public.rosters where team_key = 'name:alpha') <> 'problem' then raise exception 'FAIL: статус проблем'; end if;
  if (select count(*) from public.roster_members m join public.rosters x on x.id = m.roster_id where x.team_key = 'name:alpha') <> 4 then
    raise exception 'FAIL: перепроверка сняла аккаунты';
  end if;
  if (select count(*) from public.proof_attempts where tournament_id = t) <> 5 then raise exception 'FAIL: журнал попыток'; end if;
  if (select count(*) from public.proof_player_checks where status = 'unknown_id') <> 2 then raise exception 'FAIL: проверки игроков'; end if;
  -- Мусор отклоняется
  r := public.evaluate_proof_submission(t, b, 'hack', null, null, null, 1, 'X', 'name:x', null, 'none', '[{"username":"a","telegram_user_id":1}]', 4);
  if r->>'error' <> 'invalid_input' then raise exception 'FAIL: неверный вид'; end if;
  if (public.match_team_exact('nothing-like-this'))->>'match' <> 'none' then raise exception 'FAIL: поиск команды'; end if;
end $$;

-- Аккаунт в двух ростерах одного турнира невозможен даже в обход RPC
do $$ begin
  insert into public.rosters (id, tournament_id, team_key, team_name, captain_telegram_id) values ('b4100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'name:delta', 'Delta', 1);
  begin
    insert into public.roster_members (roster_id, tournament_id, telegram_user_id) values ('b4100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 501);
    raise exception 'FAIL: аккаунт в двух ростерах';
  exception when unique_violation then null; end;
  delete from public.rosters where id = 'b4100000-0000-0000-0000-000000000001';
end $$;

select 'stage4c1 integration: all checks passed' as result;
