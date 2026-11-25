#!/usr/bin/env bash
# Roda migrations + testes SQL num Postgres local descartável (um banco novo por arquivo de teste).
# Uso: PGHOST=/tmp PGPORT=54329 PGUSER=postgres scripts/test-db.sh
set -euo pipefail
for t in supabase/tests/*.test.sql; do
  DB=chatflow_test_$$_$RANDOM
  createdb "$DB"
  run() { psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$1" >/dev/null; }
  run supabase/tests/supabase-stub.sql
  for f in supabase/migrations/*.sql; do run "$f"; done
  if ! psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$t"; then dropdb "$DB"; exit 1; fi
  dropdb "$DB"
done
