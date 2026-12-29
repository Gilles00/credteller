-- Rules that every table must follow, now and later. A new table that forgets one fails here.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(10);

select is_empty('select private.tables_without_rls()', 'row-level security is on and forced on every table');

create table app.forgotten (id uuid primary key);
select results_eq('select private.tables_without_rls()', array['app.forgotten'], 'a table without it is found');

select is_empty(
  $$select table_schema || '.' || table_name from information_schema.role_table_grants
    where table_schema in ('app', 'register', 'private', 'audit')
      and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role', 'ct_public', 'credteller_api')$$,
  'nothing is granted to everyone, to visitors or to Supabase''s own API roles');
select is_empty(
  $$select table_schema || '.' || table_name from information_schema.role_table_grants
    where table_schema = 'register' and grantee in ('ct_lender', 'ct_borrower', 'ct_staff')$$,
  'nobody reads the register directly');
select is_empty(
  $$select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'S')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')$$,
  'schema public is empty');
select is_empty(
  $$select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('app', 'register', 'private', 'audit')
      and not coalesce(p.proconfig, '{}') @> array['search_path=""']$$,
  'every function fixes its search_path');

-- A type without its schema is looked up among the caller's own temporary types first, so it needs its schema too.
create function pg_temp.short_types() returns setof text language sql as $$
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('app', 'register', 'private', 'audit') and p.prosecdef
    and p.prosrc ~ '(::|\mv_\w+ )\s*(text|uuid|bytea|timestamptz|date|jsonb?|int[248])\M'
$$;
select is_empty('select pg_temp.short_types()', 'every function with more rights names its types in full');
create function private.careless(p text) returns uuid language sql security definer set search_path = ''
as $$ select p::uuid $$;
select results_eq('select pg_temp.short_types()', array['private.careless(text)'], 'one that does not is found');

-- The guard for rows that never change.
create table audit.sample (id int);
insert into audit.sample values (1);
create trigger no_change before update or delete on audit.sample
  for each row execute function private.forbid_change();
select throws_ok('delete from audit.sample', 'P0001', 'NOT_ALLOWED', 'a protected row cannot be deleted');

select is_empty(
  $$select r || ' ' || p.proname from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
    where p.pronamespace in ('private'::regnamespace, 'app'::regnamespace) and has_function_privilege(r, p.oid, 'execute')$$,
  'Supabase''s own roles can run none of our functions');

select * from finish();
rollback;
