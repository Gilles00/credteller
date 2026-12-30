#!/usr/bin/env bash
# The development database: on the Codespace itself, free, and yours alone. It keeps its made-up data until you reset it.
#   pnpm db:start              start it, and apply new migrations (pnpm api:dev does this by itself)
#   pnpm db:reset              empty it, and apply every migration again
#   pnpm db:stop
#   pnpm db:query 'select 1'   read only
#   pnpm db:first-admin 'Sarah Nambi' sarah@example.com
#                              invite the first main admin. The email is on http://127.0.0.1:8000/dev/email (pnpm api:dev)
# Staging and production are on Supabase and change only through GitHub (.github/workflows/deploy.yml). Their addresses
# are on no developer's computer, so nothing here can reach them.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT=5433
source "$ROOT/scripts/local-postgres.sh"
DIR="$ROOT/.postgres"

running() { "$PG_BIN/pg_ctl" -D "$DIR/data" status >/dev/null 2>&1; }

start() {
  if [[ ! -d $DIR/data ]]; then
    mkdir -p "$DIR"
    pg_new "$DIR"
    sql -U supabase_admin -c "comment on database postgres is 'credteller-dev'" -c "create schema local_dev" \
      -c "create table local_dev.applied (name text primary key, checksum text not null)"
  elif ! running || [[ $(sql -U supabase_admin -At -c "show shared_preload_libraries") != *pg_cron* ]]; then
    stop # one that was started before the clock was part of it
    pg_start "$DIR"
    pg_prepare
  fi
  local file name now before
  for file in $(migrations "$ROOT"); do
    name=$(basename "$file")
    now=$(sha256sum "$file" | cut -d' ' -f1)
    before=$(sql -U supabase_admin -At -c "select checksum from local_dev.applied where name = '$name'")
    [[ $before != "$now" ]] || continue
    [[ -z $before ]] || { echo "$name changed after it was applied here. Run: pnpm db:reset" >&2; exit 1; }
    sql -U postgres -1 -f "$file"
    sql -U supabase_admin -c "insert into local_dev.applied values ('$name', '$now')"
    echo "applied $name"
  done
  echo "The development database is ready."
}

stop() { ! running || "$PG_BIN/pg_ctl" -D "$DIR/data" -m fast stop >/dev/null; }

case ${1:-} in
  start) start ;;
  stop) stop ;;
  reset) stop && rm -rf "$DIR" && start ;;
  query)
    [[ $# -eq 2 ]] || { echo "query takes one SQL text" >&2; exit 1; }
    PGOPTIONS='-c default_transaction_read_only=on' sql -U postgres -c "$2"
    ;;
  first-admin)
    [[ $# -eq 3 ]] || { echo "first-admin takes a name and an email address" >&2; exit 1; }
    sql -U postgres -v name="$2" -v email="$3" -o /dev/null <<<"select private.invite_first_main_admin(:'name', :'email')"
    ;;
  *) echo "use: start | stop | reset | query '<sql>' | first-admin '<name>' <email>" >&2 && exit 1 ;;
esac
