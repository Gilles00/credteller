-- M0: schemas, the API's roles and the helpers that every later table uses. docs/architecture/database.md.

-- Four schemas. None is reachable through Supabase's own Data API, and nobody gets anything on them by default.
create schema app;      -- a lender's own business: borrowers, loans, repayments, users, plans
create schema register; -- the shared register. Lenders never read it; only its functions do
create schema private;  -- helpers and background work
create schema audit;    -- what was done, by whom. Rows are only ever added
revoke all on schema app, register, private, audit from public;

-- Postgres lets everyone run a new function. From here on nobody can until a migration says who.
alter default privileges for role postgres revoke execute on functions from public;

-- Schema public stays empty. If something lands there by mistake, it reaches nobody.
revoke all on schema public from public;
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role;

-- Roles belong to the whole server and survive a reset, so they are made only when missing. credteller_api is the
-- API's sign-in: it owns nothing and has no rights until it switches to one of the five roles below, for one
-- transaction. Its password is set once for each environment by the owner, never in a file.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker'] loop
    if not exists (select 1 from pg_catalog.pg_roles where rolname = v_role) then
      execute pg_catalog.format('create role %I nologin', v_role);
    end if;
  end loop;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'credteller_api') then
    create role credteller_api login noinherit;
  end if;
end
$$;

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker to credteller_api with inherit false, set true;

-- A role that existed before keeps what it had. Stop here unless all six are exactly as described.
do $$
declare
  v_set text[];
begin
  if exists (
    select 1 from pg_catalog.pg_roles
    where rolname in ('credteller_api', 'ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker')
      and (rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls
           or (rolcanlogin and rolname <> 'credteller_api'))
  ) then
    raise exception 'a CredTeller role has more rights than it should';
  end if;
  select pg_catalog.array_agg(rolname::text order by rolname::text collate "C") into v_set
  from pg_catalog.pg_roles where pg_catalog.pg_has_role('credteller_api', oid, 'SET');
  if v_set is distinct from
     array['credteller_api', 'ct_borrower', 'ct_lender', 'ct_public', 'ct_staff', 'ct_worker'] then
    raise exception 'credteller_api can switch to %', v_set;
  end if;
  if exists (
    select 1 from pg_catalog.pg_roles
    where rolname <> 'credteller_api' and pg_catalog.pg_has_role('credteller_api', oid, 'USAGE')
  ) or exists (
    select 1 from pg_catalog.pg_auth_members where member = 'credteller_api'::regrole and admin_option
  ) then
    raise exception 'credteller_api holds rights of its own';
  end if;
end
$$;

-- Who sent this request. The API sets these for one transaction, from a session it checked (credteller/core/db.py).
-- Access rules compare every row with them. Nobody signed in, or a wrong value: null, which matches no row.
create function private.actor_id() returns uuid
language sql stable set search_path = ''
as $$ select nullif(pg_catalog.current_setting('ct.actor_id', true), '')::pg_catalog.uuid $$;

create function private.company_id() returns uuid
language sql stable set search_path = ''
as $$ select nullif(pg_catalog.current_setting('ct.company_id', true), '')::pg_catalog.uuid $$;

create function private.session_id() returns uuid
language sql stable set search_path = ''
as $$ select nullif(pg_catalog.current_setting('ct.session_id', true), '')::pg_catalog.uuid $$;

grant usage on schema private to ct_lender, ct_borrower, ct_staff;
grant execute on function private.actor_id(), private.session_id() to ct_lender, ct_borrower, ct_staff;
grant execute on function private.company_id() to ct_lender;

-- For a table's updated_at column.
create function private.set_updated_at() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

-- For tables whose rows are never changed or deleted: repayments, network reports, the audit log (D49).
create function private.forbid_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception using
    errcode = 'P0001',
    message = 'NOT_ALLOWED',
    detail = pg_catalog.format('%s on %I.%I is not allowed', tg_op, tg_table_schema, tg_table_name);
end;
$$;

-- Every table in app, register, private and audit must have row-level security on and forced. The test
-- supabase/tests/001_every_table.test.sql fails when one doesn't.
create function private.tables_without_rls() returns setof text
language sql stable set search_path = ''
as $$
  select pg_catalog.format('%I.%I', n.nspname, c.relname)
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('app', 'register', 'private', 'audit')
    and c.relkind in ('r', 'p')
    and not (c.relrowsecurity and c.relforcerowsecurity)
$$;
