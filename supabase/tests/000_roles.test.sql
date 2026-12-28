-- The API's roles can do what docs/architecture/database.md says, and nothing more.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(18);

select ok((select rolcanlogin and not rolinherit from pg_roles where rolname = 'credteller_api'),
  'credteller_api signs in and inherits nothing');
select is(
  (select count(*)::int from pg_roles
   where rolname in ('ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker') and not rolcanlogin),
  5, 'the five working roles cannot sign in');
select is(
  (select count(*)::int from pg_roles
   where (rolname like 'ct\_%' or rolname = 'credteller_api')
     and (rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls)),
  0, 'none of them can go around the access rules');
select ok(not pg_has_role('credteller_api', 'ct_lender', 'USAGE'), 'credteller_api has no rights before it switches');
select ok(not pg_has_role('credteller_api', 'postgres', 'SET'), 'credteller_api cannot become postgres');
select ok(not pg_has_role('credteller_api', 'service_role', 'SET'), 'credteller_api cannot become service_role');
select ok(not pg_has_role('ct_lender', 'ct_staff', 'SET'), 'a lender cannot become staff');

select schema_privs_are('app', 'ct_public', array[]::text[], 'public visitors have nothing on app');
select schema_privs_are('register', 'ct_lender', array[]::text[], 'lenders have nothing on the register');
select schema_privs_are('register', 'ct_staff', array[]::text[], 'staff have nothing on the register');
select schema_privs_are('register', 'authenticated', array[]::text[], 'Supabase''s signed-in role has nothing');
select schema_privs_are('app', 'anon', array[]::text[], 'Supabase''s public role has nothing on app');
select schema_privs_are('public', 'ct_lender', array[]::text[], 'schema public is closed');

-- Runs a query as one of the working roles and gives back its answer, or the error's code. (postgres may switch to
-- them only inside this test, which is rolled back.)
grant ct_public, ct_lender, ct_staff to postgres with set true;
create function pg_temp.as_role(p_role text, p_sql text) returns text
language plpgsql as $$
declare
  v_answer text;
begin
  execute pg_catalog.format('set local role %I', p_role);
  begin
    execute p_sql into v_answer;
  exception when others then
    v_answer := sqlstate;
  end;
  reset role;
  return v_answer;
end;
$$;

do $$ begin perform set_config('ct.company_id', '6f1e1c1e-0000-4000-8000-000000000001', true); end $$;
select is(pg_temp.as_role('ct_lender', 'select private.company_id()'), '6f1e1c1e-0000-4000-8000-000000000001',
  'the lender of this request');
do $$ begin perform set_config('ct.company_id', '', true); end $$;
select is(pg_temp.as_role('ct_lender', 'select private.company_id()'), null, 'nobody signed in matches no row');
select is(pg_temp.as_role('ct_staff', 'select private.company_id()'), '42501', 'staff have no lender');
select is(pg_temp.as_role('ct_public', 'select private.actor_id()'), '42501', 'a visitor cannot use the helpers');
select is(pg_temp.as_role('ct_public', 'create table app.x (id int)'), '42501', 'a request cannot make a table');

select * from finish();
rollback;
