#!/usr/bin/env bash
# Интеграционные проверки миграции на настоящем PostgreSQL (не на моках).
# Использование: DATABASE_URL=postgres://postgres@localhost:5432/postgres scripts/db-test.script.sh
# ВНИМАНИЕ: запускать только на пустой тестовой базе — скрипт создаёт и удаляет nevermore_test.
set -euo pipefail
: "${DATABASE_URL:?Задайте DATABASE_URL тестового сервера PostgreSQL}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
DB=nevermore_test
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB" -c "create database $DB"
TEST_URL="$(printf "%s" "$DATABASE_URL" | sed -E "s#/([^/?]*)(\?|$)#/$DB\2#")"
export PGOPTIONS="-c client_min_messages=warning"
run() { psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -X "$@"; }
run -f "$DIR/tests/sql/supabase-shim.test.sql"
run -f "$DIR/tests/sql/legacy-prototype.test.sql"
echo "→ миграция, проход 1"; run -f "$DIR/supabase/supabase_migration.sql"
echo "→ миграция, проход 2 (идемпотентность)"; run -f "$DIR/supabase/supabase_migration.sql"
echo "→ проверки этапа 1"; run -f "$DIR/tests/sql/stage1.integration.test.sql"
echo "→ проверки этапа 2"; run -f "$DIR/tests/sql/stage2.integration.test.sql"

# Гонки на настоящих параллельных соединениях: первая сессия держит транзакцию открытой,
# вторая приходит в это время. Успех должна получить ровно одна.
race() {
  local name="$1" a_sql="$2" b_sql="$3" expect_b="$4"
  local a_out b_out
  a_out="$(mktemp)"; b_out="$(mktemp)"
  run -At > "$a_out" <<SQL &
begin;
select coalesce(($a_sql)->>'error', 'ok');
select pg_sleep(1.5);
commit;
SQL
  local pid=$!
  sleep 0.5
  run -At -c "select coalesce(($b_sql)->>'error', 'ok')" > "$b_out"
  wait "$pid"
  local a b
  a="$(grep -v '^$' "$a_out" | head -1)"; b="$(grep -v '^$' "$b_out" | head -1)"
  rm -f "$a_out" "$b_out"
  if [ "$a" != "ok" ] || [ "$b" != "$expect_b" ]; then
    echo "FAIL: $name (первая: $a, вторая: $b, ожидалось ok / $expect_b)"; exit 1
  fi
  echo "  ✓ $name: первая — ok, вторая — $b"
}
echo "→ гонки"
run -f "$DIR/tests/sql/stage2-race-setup.test.sql" > /dev/null
race "две команды за последний слот" \
  "public.claim_slot('52000000-0000-0000-0000-000000000009', '40000000-0000-0000-0000-000000000012', 'qualified', false)" \
  "public.claim_slot('52000000-0000-0000-0000-000000000009', '40000000-0000-0000-0000-000000000013', 'qualified', false)" \
  "group_full"
race "одна команда в две группы стадии одновременно" \
  "public.claim_slot('52000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-000000000015', 'qualified', false)" \
  "public.claim_slot('52000000-0000-0000-0000-00000000000b', '40000000-0000-0000-0000-000000000015', 'qualified', false)" \
  "team_already_in_stage"
filled="$(run -At -c "select count(*) from public.group_slots where group_id = '52000000-0000-0000-0000-000000000009' and team_id is not null")"
[ "$filled" = "2" ] || { echo "FAIL: в группе R занято $filled слотов вместо 2"; exit 1; }
dup="$(run -At -c "select count(*) from public.group_slots where stage_id = '51000000-0000-0000-0000-000000000009' and team_id = '40000000-0000-0000-0000-000000000015'")"
[ "$dup" = "1" ] || { echo "FAIL: команда 15 занимает $dup слотов в стадии 1/4"; exit 1; }
echo "  ✓ после гонок: R = 2/2, команда 15 — в одном слоте стадии"
echo "→ проверки этапа 3"; run -f "$DIR/tests/sql/stage3.integration.test.sql"
echo "→ проверки этапа 4А"; run -f "$DIR/tests/sql/stage4a.integration.test.sql"
echo "→ проверки этапа 4Б"; run -f "$DIR/tests/sql/stage4b.integration.test.sql"
echo "→ проверки этапа 4В-1"; run -f "$DIR/tests/sql/stage4c1.integration.test.sql"
echo "→ проверки этапа 4В-2"; run -f "$DIR/tests/sql/stage4c2.integration.test.sql"
echo "→ проверки этапа 5"; run -f "$DIR/tests/sql/stage5.integration.test.sql"
echo "→ проверки этапа 7"; run -f "$DIR/tests/sql/stage7.integration.test.sql"
echo "→ проверки этапа 8"; run -f "$DIR/tests/sql/stage8.integration.test.sql"
echo "→ проверки этапа 9"; run -f "$DIR/tests/sql/stage9.integration.test.sql"
race "один аккаунт в двух заявках разных команд одновременно" \
  "public.evaluate_proof_submission('60000000-0000-0000-0000-000000000001', null, 'submit', 1, null, 1, 901, 'Echo', 'name:echo', null, 'none', '[{\"username\":\"zz1\",\"telegram_user_id\":9001,\"missing\":[]}]', 1) || jsonb_build_object('error', null)" \
  "jsonb_build_object('error', (public.evaluate_proof_submission('60000000-0000-0000-0000-000000000001', null, 'submit', 1, null, 2, 902, 'Foxtrot', 'name:foxtrot', null, 'none', '[{\"username\":\"zz1\",\"telegram_user_id\":9001,\"missing\":[]}]', 1))->'players'->0->>'status')" \
  "duplicate"
race "один человек открывает день в боте и на сайте одновременно" \
  "public.advent_open_day(1004, 2, 'bot', true)" \
  "public.advent_open_day(1004, 2, 'site', true)" \
  "already_opened"

# Два воркера очереди одновременно: первый держит транзакцию со взятыми задачами,
# второй в это время берёт свои. Ни одна задача не должна достаться обоим.
run -q -c "delete from public.bot_outbox; delete from public.tg_chat_throttle; delete from public.bot_queue_controls;
  insert into public.bot_outbox (kind, chat_id, payload) select 'send_text', 7000 + g, '{}' from generate_series(1, 6) g;"
w1="$(mktemp)"; w2="$(mktemp)"
run -At > "$w1" <<SQL &
begin;
select id from public.claim_outbox_jobs('worker-1', 3, 60);
select pg_sleep(1.5);
commit;
SQL
pid=$!
sleep 0.5
run -At -c "select id from public.claim_outbox_jobs('worker-2', 10, 60)" > "$w2"
wait "$pid"
both="$(cat "$w1" "$w2" | grep -E '^[0-9]+$' | sort | uniq -d | wc -l)"
total="$(cat "$w1" "$w2" | grep -E '^[0-9]+$' | sort -u | wc -l)"
rm -f "$w1" "$w2"
[ "$both" = "0" ] || { echo "FAIL: $both задач взяты двумя воркерами"; exit 1; }
[ "$total" = "6" ] || { echo "FAIL: взято $total задач из 6"; exit 1; }
claimed="$(run -At -c "select count(*) from public.bot_outbox_events where event = 'claimed'")"
[ "$claimed" = "6" ] || { echo "FAIL: в журнале $claimed взятий вместо 6"; exit 1; }
echo "  ✓ два воркера: 6 задач, у каждой ровно одно взятие"
echo "→ миграция, проход 3 (поверх данных)"; run -f "$DIR/supabase/supabase_migration.sql"
run -c "select count(*) as users_after_rerun from public.app_users"
psql "$DATABASE_URL" -q -c "drop database if exists $DB"
