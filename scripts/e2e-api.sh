#!/usr/bin/env bash
# The real API for the browser tests that need it (apps/*/playwright.with-the-api.config.ts, which starts and stops it):
# on port 8000, with made-up people. Emails go nowhere, and are shown on http://127.0.0.1:8000/dev/email.
# The database is a new one that is gone afterwards. CI has one ready, and gives its address in TEST_ADMIN_DATABASE_URL.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ADMIN=${TEST_ADMIN_DATABASE_URL:-}
API=
DIR=
stop() {
  [[ -z $API ]] || kill "$API" 2>/dev/null || true
  [[ -z $DIR ]] || { "$PG_BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
}
trap stop EXIT
trap 'exit 0' TERM INT

if [[ -z $ADMIN ]]; then
  PORT=54323
  source "$ROOT/scripts/local-postgres.sh"
  DIR=$(mktemp -d)
  pg_new "$DIR"
  for file in $(migrations "$ROOT"); do sql -U postgres -1 -f "$file"; done
  ADMIN="postgresql://postgres@127.0.0.1:$PORT/postgres"
fi
[[ $ADMIN =~ @(127\.0\.0\.1|localhost): ]] || { echo "Only a database on this machine." >&2; exit 1; }

cd "$ROOT/apps/api"
export DJANGO_SETTINGS_MODULE=credteller.settings.dev
password=$(uv run --locked python -c 'import secrets; print(secrets.token_hex(32))')
psql -X -q -v ON_ERROR_STOP=1 -d "$ADMIN" -v password="$password" <<<"alter role credteller_api password :'password'"
hash=$(uv run --locked python -c 'import django; django.setup()
from credteller.accounts.passwords import hash_of; print(hash_of("horse battery 9"))')
psql -X -q -v ON_ERROR_STOP=1 -d "$ADMIN" -v hash="$hash" -f "$ROOT/scripts/e2e-people.sql"

DATABASE_URL="postgresql://credteller_api:$password@${ADMIN#*@}" \
  uv run --locked python manage.py runserver --noreload 127.0.0.1:8000 &
API=$!
wait "$API"
