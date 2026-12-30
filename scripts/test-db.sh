#!/usr/bin/env bash
# The database tests without Docker: a throwaway Postgres on this machine with every migration, then the tests in
# supabase/tests and apps/api/tests. CI runs the same tests on Supabase's own image.
#   pnpm db:test
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT=54322
source "$ROOT/scripts/local-postgres.sh"

DIR=$(mktemp -d)
trap '"$PG_BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
pg_new "$DIR"
for file in $(migrations "$ROOT"); do sql -U postgres -1 -f "$file"; done

failed=0
for file in "$ROOT"/supabase/tests/*.sql; do
  result=$(sql -U postgres -A -t -f "$file" 2>&1) || failed=1
  planned=$(grep -oP '^1\.\.\K\d+' <<<"$result" || echo 0)
  passed=$(grep -c '^ok ' <<<"$result" || true)
  echo "$(basename "$file"): $passed of $planned"
  [[ $passed -eq $planned && $planned -gt 0 && $result != *'not ok '* ]] || { grep -vE '^(ok |1\.\.|$)' <<<"$result"; failed=1; }
done
[[ $failed -eq 0 ]] || exit 1

cd "$ROOT/apps/api"
TEST_ADMIN_DATABASE_URL="postgresql://postgres@127.0.0.1:$PORT/postgres" uv run --locked pytest -q
