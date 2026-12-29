# Shared by dev-db.sh and test-db.sh: Postgres on this machine, made to look like Supabase. Not run by itself.

PG_BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1 || true)
[[ -n $PG_BIN ]] || { echo "Postgres isn't on this machine. Use the Codespace, or push the branch and let CI run it." >&2; exit 1; }
[[ $(id -u) -ne 0 ]] || { echo "Run this as a normal user: Postgres refuses to start as root." >&2; exit 1; }
PG_MAJOR=$(basename "$(dirname "$PG_BIN")")

# The queue has no package, so it comes from its makers: one fixed commit, the version that Supabase has, and only when it
# is exactly the file that we read.
PGMQ=https://raw.githubusercontent.com/pgmq/pgmq/7fd411d8ffd53b5313039f59167124c861d46430/pgmq-extension/sql/pgmq.sql
PGMQ_SHA256=65b9302faa660539584769a572b57f2df76ccf1b3a2153c37cefc57b8db633e9

sql() { psql -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -d "${DB:-postgres}" "$@"; }

# The clock (pg_cron), the queue (pgmq) and a stand-in for the calls (pg_net). Installs only what is missing.
pg_extensions() {
  local to="/usr/share/postgresql/$PG_MAJOR/extension" file new
  if [[ ! -f $to/pg_cron.control ]]; then
    sudo apt-get update -qq
    sudo apt-get install -y -qq --no-install-recommends "postgresql-$PG_MAJOR-cron" >/dev/null
  fi
  if ! sha256sum --status -c <<<"$PGMQ_SHA256  $to/pgmq--1.5.1.sql" 2>/dev/null; then
    new=$(mktemp)
    curl -fsSL "$PGMQ" -o "$new"
    sha256sum --quiet -c <<<"$PGMQ_SHA256  $new"
    sudo install -m 644 "$new" "$to/pgmq--1.5.1.sql"
    rm "$new"
  fi
  for file in "$ROOT"/scripts/local-extensions/*; do
    cmp -s "$file" "$to/$(basename "$file")" || sudo install -m 644 "$file" "$to/"
  done
}

# The clock's list is there, but it starts nothing: no work may begin in the middle of a test.
pg_start() {
  pg_extensions
  "$PG_BIN/pg_ctl" -D "$1/data" -l "$1/log" -w start >/dev/null -o "-p $PORT -k $1 -c listen_addresses=127.0.0.1 \
    -c shared_preload_libraries=pg_cron -c cron.launch_active_jobs=off"
}

# What Supabase has ready before our first migration, and only its superuser can make. Safe to run again.
pg_prepare() {
  sql -U supabase_admin <<'SQL'
set client_min_messages = warning;
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all on all tables in schema cron to postgres;
create schema if not exists vault;
create table if not exists vault.secrets (
  id uuid primary key default gen_random_uuid(), name text unique, secret text not null
);
create or replace view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
create or replace function vault.create_secret(new_secret text, new_name text) returns uuid language sql as
  'insert into vault.secrets (secret, name) values (new_secret, new_name) returning id';
grant usage on schema vault to postgres;
grant select, insert, delete on vault.secrets to postgres;
grant select on vault.decrypted_secrets to postgres;
SQL
}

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
alter database postgres owner to postgres;
SQL
  sql -U supabase_admin -c "create schema extensions" -c "grant usage on schema extensions to public" \
    -c "grant create on schema extensions to postgres" -c "create extension pgtap with schema extensions"
  pg_prepare
}

migrations() { ls "$1"/supabase/migrations/*.sql; }
