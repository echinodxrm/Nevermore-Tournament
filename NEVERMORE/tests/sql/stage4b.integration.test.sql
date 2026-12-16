-- Этап 4Б: ограничения шаблонов таблиц и шрифтов
\set ON_ERROR_STOP on
set client_min_messages = warning;
do $$
declare
  owner uuid := '00000000-0000-0000-0000-00000000000a';
  t uuid;
begin
  insert into public.table_templates (owner_id, title, mode, width, height, layout) values (owner, 'Готовый', 'preset', 1080, 1350, '{"version":1}') returning id into t;
  begin
    insert into public.table_templates (owner_id, title, mode, width, height, layout) values (owner, 'Без фона', 'grid', 1080, 1350, '{}');
    raise exception 'FAIL: свой дизайн без фона принят';
  exception when check_violation then null; end;
  begin
    insert into public.table_templates (owner_id, title, mode, background_path, width, height, layout) values (owner, 'Путь', 'grid', '../etc/passwd', 1080, 1350, '{}');
    raise exception 'FAIL: произвольный путь фона принят';
  exception when check_violation then null; end;
  begin
    insert into public.template_fonts (owner_id, family, label, path, bytes) values (owner, 'X', 'X', 'fonts/evil.woff2', 10);
    raise exception 'FAIL: путь шрифта не по формату принят';
  exception when check_violation then null; end;
  update public.tournaments set results_template_id = t where id = (select id from public.tournaments limit 1);
  delete from public.table_templates where id = t;
  if exists (select 1 from public.tournaments where results_template_id = t) then raise exception 'FAIL: ссылка на удалённый шаблон осталась'; end if;
end $$;
set role anon;
do $$ begin
  begin perform 1 from public.template_fonts; raise exception 'FAIL: anon читает шрифты';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'stage4b integration: all checks passed' as result;
