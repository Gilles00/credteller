-- Rules that every table must follow, now and later. A new table that forgets one fails here.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(13);

select is_empty('select private.tables_without_rls()', 'row-level security is on and forced on every table');

create table app.forgotten (id uuid primary key);
select results_eq('select private.tables_without_rls()', array['app.forgotten'], 'a table without it is found');

-- A change that nobody wrote down is refused at the end of the transaction, on every table of app.
create function pg_temp.unwatched() returns setof text language sql as $$
  select c.relname::text from pg_class c where c.relnamespace = 'app'::regnamespace and c.relkind in ('r', 'p') and not exists (
    select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgenabled = 'O' and pg_get_triggerdef(t.oid) = format(
      'CREATE CONSTRAINT TRIGGER must_be_written_down AFTER INSERT OR DELETE OR UPDATE ON %s DEFERRABLE INITIALLY DEFERRED '
      'FOR EACH ROW WHEN ((current_setting(''role''::text) ~~ ''ct\_%%''::text)) EXECUTE FUNCTION private.must_be_written_down()',
      c.oid::regclass))
$$;
select results_eq('select pg_temp.unwatched()', array['forgotten'], 'a table that forgets the record is found');
drop table app.forgotten;
select is_empty('select pg_temp.unwatched()', 'and no other does');

-- Also a right on one column only.
create function pg_temp.reached(p_schemas text[], p_roles text[]) returns setof text language sql as $$
  select format('%s %I.%I', r, n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(p_roles) r
  where n.nspname = any (p_schemas) and c.relkind in ('r', 'p', 'v', 'm')
    and (has_any_column_privilege(r, c.oid, 'select, insert, update, references')
      or has_table_privilege(r, c.oid, 'delete, truncate, trigger'))
$$;
select is_empty(
  $$select pg_temp.reached(array['app', 'register', 'private', 'audit'],
    array['public', 'anon', 'authenticated', 'service_role', 'ct_public', 'credteller_api'])$$,
  'nothing is granted to everyone, to visitors or to Supabase''s own API roles');
select is_empty(
  $$select pg_temp.reached(array['register', 'private'], array['ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker'])$$,
  'nobody reads the register directly, nor sessions, codes and background work');
create table private.careless (id int, secret text);
grant select (id) on private.careless to ct_staff;
select results_eq(
  $$select pg_temp.reached(array['private'], array['ct_lender', 'ct_staff'])$$, array['ct_staff private.careless'], 'a right on one column is found');
drop table private.careless;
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
