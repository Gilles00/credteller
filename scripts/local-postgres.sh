# Shared by dev-db.sh and test-db.sh: Postgres on this machine, made to look like Supabase. Not run by itself.

PG_BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1 || true)
[[ -n $PG_BIN ]] || { echo "Postgres isn't on this machine. Use the Codespace, or push the branch and let CI run it." >&2; exit 1; }
[[ $(id -u) -ne 0 ]] || { echo "Run this as a normal user: Postgres refuses to start as root." >&2; exit 1; }

sql() { psql -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -d "${DB:-postgres}" "$@"; }

pg_start() { "$PG_BIN/pg_ctl" -D "$1/data" -o "-p $PORT -k $1 -c listen_addresses=127.0.0.1" -l "$1/log" -w start >/dev/null; }

# A new, empty one. It has no passwords, because only programs on this machine reach it, and it holds made-up data only.
pg_new() {
  "$PG_BIN/initdb" -D "$1/data" -A trust -U supabase_admin >/dev/null
  pg_start "$1"
  # On Supabase, `postgres` is not a superuser. The same here, so that a migration can't pass here and fail there.
  DB=template1 sql -U supabase_admin <<'SQL'
create role postgres login createrole createdb bypassrls replication;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant anon, authenticated, service_role to postgres with admin option;
drop database postgres;
create database postgres owner postgres;
SQL
  sql -U supabase_admin -c "create schema extensions" -c "grant usage on schema extensions to public" \
    -c "grant create on schema extensions to postgres" -c "create extension pgtap with schema extensions"
}

# Every migration but the one with Supabase's own extensions, which aren't on this machine (M0.8 looks at the queue).
migrations() { ls "$1"/supabase/migrations/*.sql | grep -v '_extensions\.sql$'; }
