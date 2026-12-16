-- Этап 8: роль менеджера в боте, журнал слотов (триггер), оплаты слотов, стрим
\set ON_ERROR_STOP on
set client_min_messages = warning;

insert into public.stages (id, tournament_id, name, position, status) values
  ('c8100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Квала 8', 12, 'registration');
insert into public.groups (id, stage_id, tournament_id, name, position, capacity) values
  ('c8200000-0000-0000-0000-000000000001', 'c8100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'A8', 1, 4),
  ('c8200000-0000-0000-0000-000000000002', 'c8100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'B8', 2, 4);

do $$
declare
  t uuid := '60000000-0000-0000-0000-000000000001';
  g uuid := 'c8200000-0000-0000-0000-000000000001';
  team1 uuid := '40000000-0000-0000-0000-000000000001';
  team2 uuid := '40000000-0000-0000-0000-000000000002';
  m uuid;
  r jsonb;
  n int;
  v_owner uuid;
begin
  select owner_id into v_owner from public.tournaments where id = t;

  -- Менеджер: слоты и Telegram — да, результаты и выплаты — нет
  insert into public.app_users (id, username, password_hash, role) values ('c8000000-0000-0000-0000-0000000000aa', 'manager8', repeat('a',32)||':'||repeat('b',128), 'manager') returning id into m;
  insert into public.tournament_staff (tournament_id, user_id, role) values (t, m, 'manager');
  insert into public.tg_organizers (user_id, telegram_user_id) values (m, 880001);
  if not (public.bot_actor_access(880001, t, 'slots.edit')->>'ok')::boolean then raise exception 'FAIL: менеджер — слоты'; end if;
  if not (public.bot_actor_access(880001, t, 'telegram.broadcast')->>'ok')::boolean then raise exception 'FAIL: менеджер — рассылки'; end if;
  if public.bot_actor_access(880001, t, 'results.edit')->>'error' <> 'forbidden' then raise exception 'FAIL: менеджер — результаты'; end if;
  if public.bot_actor_access(880001, t, 'payouts.manage')->>'error' <> 'forbidden' then raise exception 'FAIL: менеджер — выплаты'; end if;

  -- Журнал слотов: вписали, подтвердили, VIP, заменили, освободили
  r := public.claim_slot(g, team1, 'manual', false, null, 3);
  update public.group_slots set confirmed_at = now() where group_id = g and slot_number = 3;
  update public.group_slots set is_vip = true where group_id = g and slot_number = 3;
  perform public.replace_slot_team(g, (r->>'slot_id')::uuid, team2, null);
  perform public.bot_slot_release_number(g, 3);
  if (select string_agg(kind, ',' order by id) from public.slot_events where group_id = g) <> 'registered,confirmed,vip_on,replaced,removed' then
    raise exception 'FAIL: журнал слотов: %', (select string_agg(kind, ',' order by id) from public.slot_events where group_id = g);
  end if;
  if (select team_name from public.slot_events where group_id = g and kind = 'registered') is null then raise exception 'FAIL: снимок названия'; end if;

  -- Удаление группы со слотами: каскад не пишет журнал и не падает
  perform public.claim_slot('c8200000-0000-0000-0000-000000000002', team1, 'manual', false, null, 1);
  select count(*) into n from public.slot_events where group_id = 'c8200000-0000-0000-0000-000000000002';
  delete from public.groups where id = 'c8200000-0000-0000-0000-000000000002';
  if (select count(*) from public.slot_events where kind = 'removed' and team_id = team1 and group_id is null and created_at > now() - interval '1 minute') > 0 then
    raise exception 'FAIL: каскад записал «снята»';
  end if;

  -- Оплаты слотов: повтор строки из чата не дублируется, из панели — можно; отметка «лист пересобрать»
  insert into public.slot_payments (tournament_id, stage_id, team_name, amount, currency, source, source_chat_id, source_message_id)
  values (t, 'c8100000-0000-0000-0000-000000000001', 'HyperPower', 500, 'RUB', 'telegram', -100, 55);
  insert into public.slot_payments (tournament_id, team_name, amount, currency, source, source_chat_id, source_message_id)
  values (t, 'HyperPower', 500, 'RUB', 'telegram', -100, 55) on conflict (source_chat_id, source_message_id, team_name, amount) do nothing;
  if (select count(*) from public.slot_payments where source_message_id = 55) <> 1 then raise exception 'FAIL: повтор строки из чата'; end if;
  insert into public.slot_payments (tournament_id, team_name, amount) values (t, 'Panel A', 100), (t, 'Panel A', 100);
  if (select count(*) from public.slot_payments where team_name = 'Panel A') <> 2 then raise exception 'FAIL: из панели повторы разрешены'; end if;
  if (select count(distinct receipt_token) from public.slot_payments where tournament_id = t) <> 3 then raise exception 'FAIL: токены чеков уникальны'; end if;
  begin
    insert into public.slot_payments (tournament_id, team_name, amount) values (t, 'X', 0);
    raise exception 'FAIL: нулевая сумма';
  exception when check_violation then null;
  end;
  begin
    insert into public.slot_payments (tournament_id, team_name, amount, currency) values (t, 'X', 1, 'BTC');
    raise exception 'FAIL: неизвестная валюта';
  exception when check_violation then null;
  end;
  begin
    insert into public.slot_payments (tournament_id, team_name, amount, receipt_path) values (t, 'X', 1, '../etc/passwd');
    raise exception 'FAIL: путь чека';
  exception when check_violation then null;
  end;
  update public.payment_sheet_state set synced_at = now(), attempts = 3 where tournament_id = t;
  perform public.payment_sheet_failed(t, 'нет доступа');
  if (select attempts from public.payment_sheet_state where tournament_id = t) <> 4 then raise exception 'FAIL: счётчик попыток листа'; end if;
  delete from public.slot_payments where team_name = 'Panel A';
  if (select attempts from public.payment_sheet_state where tournament_id = t) <> 0
     or (select dirty_at from public.payment_sheet_state where tournament_id = t) < (select synced_at from public.payment_sheet_state where tournament_id = t) then
    raise exception 'FAIL: удаление оплаты — лист пересобрать';
  end if;
  begin
    insert into public.payment_settings (user_id, spreadsheet_id, enabled) values (v_owner, 'bad id', true);
    raise exception 'FAIL: формат ID таблицы';
  exception when check_violation then null;
  end;

  -- Стрим: только https
  update public.stages set stream_url = 'https://twitch.tv/nevermore', stream_enabled = true where id = 'c8100000-0000-0000-0000-000000000001';
  begin
    update public.stages set stream_url = 'http://evil' where id = 'c8100000-0000-0000-0000-000000000001';
    raise exception 'FAIL: стрим по http';
  exception when check_violation then null;
  end;

  -- Обложка стадии: только файл из папки шапок
  update public.stages set cover_path = 'tournaments/0b6f5d1c-7a43-4c39-9f0e-2a6c1c1f9a11.webp' where id = 'c8100000-0000-0000-0000-000000000001';
  begin
    update public.stages set cover_path = '../avatars/x.png' where id = 'c8100000-0000-0000-0000-000000000001';
    raise exception 'FAIL: путь обложки стадии';
  exception when check_violation then null;
  end;
  update public.stages set cover_path = null where id = 'c8100000-0000-0000-0000-000000000001';
end $$;
