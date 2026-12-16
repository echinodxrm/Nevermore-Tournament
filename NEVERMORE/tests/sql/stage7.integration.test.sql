-- Этап 7: слоты из чата, VIP, авторегистрация по пруфу (диапазон слотов), команда из чата, шаблоны
\set ON_ERROR_STOP on
set client_min_messages = warning;

insert into public.stages (id, tournament_id, name, position, status) values
  ('c7100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Квала 7', 11, 'registration');
insert into public.groups (id, stage_id, tournament_id, name, position, capacity, auto_slot_from) values
  ('c7200000-0000-0000-0000-000000000001', 'c7100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'A7', 1, 4, 3);

do $$
declare
  g uuid := 'c7200000-0000-0000-0000-000000000001';
  r jsonb;
  t1 uuid; t2 uuid; t3 uuid; t_again uuid;
  n int;
begin
  -- Команда из чата: создаётся, капитан становится основным; повтор по похожему названию — та же команда
  r := public.bot_team_upsert('Hyper Power', 'hyper power', 'HP', 'hp', 'hyper-power-a1b2', 'iamx_o', null);
  if not (r->>'ok')::boolean or not (r->>'created')::boolean then raise exception 'FAIL: создание команды: %', r; end if;
  t1 := (r->>'team_id')::uuid;
  r := public.bot_team_upsert('HYPER  POWER', 'hyper power', 'HP', 'hp', 'hyper-power-c3d4', 'new_cap1', 777001);
  if (r->>'team_id')::uuid <> t1 or (r->>'created')::boolean then raise exception 'FAIL: повтор команды: %', r; end if;
  select count(*) into n from public.team_captains where team_id = t1 and is_primary and username = 'new_cap1' and telegram_user_id = 777001;
  if n <> 1 or (select count(*) from public.team_captains where team_id = t1) <> 1 then raise exception 'FAIL: основной капитан заменяется, а не дублируется'; end if;
  if public.bot_team_upsert('', '', 'X', 'x', 'x-1', null, null)->>'error' <> 'invalid_input' then raise exception 'FAIL: пустое название'; end if;
  if public.bot_team_upsert('Ok', 'ok', 'X', 'x', 'BAD SLUG', null, null)->>'error' <> 'invalid_input' then raise exception 'FAIL: slug'; end if;

  t2 := (public.bot_team_upsert('Beta Seven', 'beta seven', 'B7', 'b7', 'beta-seven-0001', null, null)->>'team_id')::uuid;
  t3 := (public.bot_team_upsert('Gamma Seven', 'gamma seven', 'G7', 'g7', 'gamma-seven-0001', null, null)->>'team_id')::uuid;

  -- Авторегистрация: слоты 1–2 не трогает, занимает с 3-го до вместимости (4)
  r := public.bot_autoreg_slot(g, t1);
  if not (r->>'ok')::boolean or (r->>'slot_number')::int <> 3 then raise exception 'FAIL: авторега в слот 3: %', r; end if;
  r := public.bot_autoreg_slot(g, t1);
  if not (r->>'existing')::boolean or (r->>'slot_number')::int <> 3 then raise exception 'FAIL: повторная заявка той же команды: %', r; end if;
  if (public.bot_autoreg_slot(g, t2)->>'slot_number')::int <> 4 then raise exception 'FAIL: второй — слот 4'; end if;
  r := public.bot_autoreg_slot(g, t3);
  if r->>'error' <> 'group_full' then raise exception 'FAIL: слоты 3–4 заняты, 1–2 резерв: %', r; end if;
  if exists (select 1 from public.group_slots where group_id = g and slot_number in (1, 2) and team_id is not null) then raise exception 'FAIL: авторега заняла резервный слот'; end if;

  -- Вручную из чата: «1 Gamma | G7» — резервный слот можно занять руками
  r := public.claim_slot(g, t3, 'manual', true, null, 1);
  if not (r->>'ok')::boolean then raise exception 'FAIL: ручной слот 1: %', r; end if;

  -- VIP: ставится, снимается, пустой слот — ошибка, освобождение слота сбрасывает VIP
  if not (public.bot_slot_set_vip(g, 3, true)->>'ok')::boolean then raise exception 'FAIL: +v 3'; end if;
  if not (select is_vip from public.group_slots where group_id = g and slot_number = 3) then raise exception 'FAIL: VIP не записан'; end if;
  if public.bot_slot_set_vip(g, 2, true)->>'error' <> 'slot_empty' then raise exception 'FAIL: VIP пустого слота'; end if;
  r := public.bot_slot_release_number(g, 3);
  if not (r->>'ok')::boolean or r->>'team_name' <> 'Hyper Power' then raise exception 'FAIL: -3: %', r; end if;
  if exists (select 1 from public.group_slots where group_id = g and slot_number = 3 and (team_id is not null or is_vip)) then raise exception 'FAIL: слот 3 не очищен'; end if;
  if public.bot_slot_release_number(g, 3)->>'error' <> 'slot_empty' then raise exception 'FAIL: -3 повторно'; end if;
  -- Освобождённый слот снова доступен авторегистрации
  if (public.bot_autoreg_slot(g, t1)->>'slot_number')::int <> 3 then raise exception 'FAIL: авторега в освободившийся слот'; end if;

  -- Группа уже играет — авторегистрация закрыта
  update public.groups set status = 'running' where id = g;
  if public.bot_autoreg_slot(g, '40000000-0000-0000-0000-000000000005')->>'error' <> 'group_closed' then raise exception 'FAIL: группа играет'; end if;

  -- Шаблоны: один на вид у организатора, неизвестный вид отклоняется
  insert into public.bot_templates (user_id, kind, html) select owner_id, 'teamlist', '{slots}' from public.tournaments where id = '60000000-0000-0000-0000-000000000001';
  begin
    insert into public.bot_templates (user_id, kind, html) select owner_id, 'teamlist', 'x' from public.tournaments where id = '60000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: второй шаблон того же вида';
  exception when unique_violation then null;
  end;
  begin
    insert into public.bot_templates (user_id, kind, html) select owner_id, 'evil', 'x' from public.tournaments where id = '60000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: неизвестный вид шаблона';
  exception when check_violation then null;
  end;

  -- Известные чаты и темы
  insert into public.tg_known_chats (chat_id, title, is_forum, bot_status) values (-1001, 'cap-chat', true, 'administrator');
  insert into public.tg_known_topics (chat_id, thread_id, name) values (-1001, 6, 'team list');
  begin
    insert into public.tg_known_chats (chat_id, bot_status) values (-1002, 'owner');
    raise exception 'FAIL: статус бота';
  exception when check_violation then null;
  end;
end $$;
