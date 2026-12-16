-- Этап 9: оформление, реклама, перенос турниров, приветствие капитану, бэкапы
insert into public.stages (id, tournament_id, name, games_count, status) values
  ('c9100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Квала 9', 4, 'registration');
insert into public.groups (id, stage_id, tournament_id, name, position, capacity) values
  ('c9200000-0000-0000-0000-000000000001', 'c9100000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'A9', 1, 18);

do $$
declare
  t uuid := '60000000-0000-0000-0000-000000000001';
  g uuid := 'c9200000-0000-0000-0000-000000000001';
  team uuid := 'c9400000-0000-0000-0000-000000000001';
  ad uuid;
  r jsonb;
  link text;
  n int;
begin
  -- Настройки сайта: одна строка, расписание тем по умолчанию
  if (select count(*) from public.site_settings) <> 1 then raise exception 'FAIL: site_settings — одна строка'; end if;
  if jsonb_array_length((select theme_schedule from public.site_settings)) <> 5 then raise exception 'FAIL: расписание тем по умолчанию'; end if;
  begin
    insert into public.site_settings (id) values (2);
    raise exception 'FAIL: вторая строка настроек';
  exception when check_violation then null;
  end;
  begin
    update public.site_settings set manual_theme = 'christmas';
    raise exception 'FAIL: неизвестная тема';
  exception when check_violation then null;
  end;
  begin
    insert into public.site_mascots (theme, path) values ('newyear', '../etc/passwd.png');
    raise exception 'FAIL: путь маскота';
  exception when check_violation then null;
  end;

  -- Реклама: только https; клик считает и отдаёт ссылку; выключенная — нет
  begin
    insert into public.ad_placements (slot, title, link_url) values ('home_top', 'X', 'javascript:alert(1)');
    raise exception 'FAIL: ссылка не https';
  exception when check_violation then null;
  end;
  begin
    insert into public.ad_placements (slot, title, link_url) values ('popup', 'X', 'https://t.me/x');
    raise exception 'FAIL: неизвестное место';
  exception when check_violation then null;
  end;
  insert into public.ad_placements (slot, title, link_url) values ('tma_home', 'UC Shop', 'https://t.me/ucshop') returning id into ad;
  link := public.ad_click(ad);
  if link <> 'https://t.me/ucshop' or (select clicks from public.ad_placements where id = ad) <> 1 then raise exception 'FAIL: клик по рекламе'; end if;
  update public.ad_placements set is_active = false where id = ad;
  if public.ad_click(ad) is not null then raise exception 'FAIL: клик по выключенной рекламе'; end if;
  update public.ad_placements set is_active = true, ends_at = now() - interval '1 minute', starts_at = now() - interval '1 day' where id = ad;
  if public.ad_click(ad) is not null then raise exception 'FAIL: клик после окончания показа'; end if;

  -- Перенос: отпечаток уникален, ссылки только t.me
  update public.tournaments set external_key = 'tg:moon:moon-light:20261204', organizer_url = 'https://t.me/MOON_LIGHT_TOURNAMENT' where id = t;
  begin
    insert into public.tournaments (owner_id, slug, title, external_key) select owner_id, 'moon-dupe-9', 'Дубль', 'tg:moon:moon-light:20261204' from public.tournaments where id = t;
    raise exception 'FAIL: второй турнир с тем же отпечатком';
  exception when unique_violation then null;
  end;
  begin
    update public.tournaments set organizer_url = 'https://evil.example/x' where id = t;
    raise exception 'FAIL: ссылка организатора не t.me';
  exception when check_violation then null;
  end;
  update public.tournaments set external_key = null where id = t;

  -- Приветствие капитану: слот занят → задача reg_welcome капитану (с Telegram ID); дубль не создаётся
  insert into public.teams (id, slug, name, name_normalized, tag, tag_normalized) values (team, 'welcome-team-9', 'Welcome Team', 'welcome team', 'WT', 'wt');
  insert into public.team_captains (team_id, telegram_user_id, username, is_primary) values (team, 990001, 'welcome_cap', true);
  r := public.claim_slot(g, team, 'manual', false, null, 3);
  select count(*) into n from public.bot_outbox where kind = 'reg_welcome' and recipient_telegram_id = 990001 and payload->>'slot_id' = r->>'slot_id';
  if n <> 1 then raise exception 'FAIL: приветствие капитану: %', n; end if;
  update public.group_slots set confirmed_at = now() where id = (r->>'slot_id')::uuid;
  select count(*) into n from public.bot_outbox where kind = 'reg_welcome' and recipient_telegram_id = 990001;
  if n <> 1 then raise exception 'FAIL: подтверждение не шлёт второе приветствие'; end if;
  begin
    update public.tg_users set delivery_pref = 'email';
    raise exception 'FAIL: неизвестный способ доставки';
  exception when check_violation then null;
  end;

  -- Бэкап: секреты сессий и очередь не выгружаются; таблица турниров — да
  if 'app_sessions' = any (public.backup_tables()) or 'lobby_credentials' = any (public.backup_tables()) then raise exception 'FAIL: бэкап выгружает сессии/пароли лобби'; end if;
  if not ('tournaments' = any (public.backup_tables())) then raise exception 'FAIL: бэкап без турниров'; end if;
  if jsonb_array_length(public.backup_table('site_settings')) <> 1 then raise exception 'FAIL: выгрузка таблицы'; end if;
  begin
    perform public.backup_table('app_sessions');
    raise exception 'FAIL: выгрузка запрещённой таблицы';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;
