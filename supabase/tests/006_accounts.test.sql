-- Accounts: who sees which business, branch, person and role, and what can't be in these tables.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(49);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker, credteller_api to postgres with set true;
-- Runs a query as one person, and gives back its answer or the error's code.
create function pg_temp.as_person(p_role text, p_company uuid, p_actor uuid, p_sql text) returns text
language plpgsql as $$
declare
  v_answer pg_catalog.text;
begin
  perform pg_catalog.set_config('ct.company_id', coalesce(p_company::text, ''), true);
  perform pg_catalog.set_config('ct.actor_id', coalesce(p_actor::text, ''), true);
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

-- Two lenders. Kato has two branches, an owner, and a cashier who works in one of them.
insert into app.company (id, legal_name) values
  ('6f1e1c1e-0000-4000-8000-000000000001', 'Kato Quick Loans'), ('6f1e1c1e-0000-4000-8000-000000000002', 'Ntinda Small Loans');
insert into app.branch (id, company_id, name) values
  ('6f1e1c1e-0000-4000-8000-0000000000b1', '6f1e1c1e-0000-4000-8000-000000000001', 'Mbarara'),
  ('6f1e1c1e-0000-4000-8000-0000000000b2', '6f1e1c1e-0000-4000-8000-000000000001', 'Ishaka'),
  ('6f1e1c1e-0000-4000-8000-0000000000b3', '6f1e1c1e-0000-4000-8000-000000000002', 'Kampala');
insert into app.role (id, company_id, kind, name) values
  ('6f1e1c1e-0000-4000-8000-0000000000c1', '6f1e1c1e-0000-4000-8000-000000000001', 'loans_and_network', 'Field team'),
  ('6f1e1c1e-0000-4000-8000-0000000000c2', '6f1e1c1e-0000-4000-8000-000000000002', 'network_only', 'Helper');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  ('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-000000000001', true, true, 'active', 'Brian Kato', 'brian@example.com'),
  ('6f1e1c1e-0000-4000-8000-00000000000d', '6f1e1c1e-0000-4000-8000-000000000002', true, true, 'active', 'Ritah Nankya', 'ritah@example.com');
insert into app.user (id, company_id, role_id, status, name, email)
select '6f1e1c1e-0000-4000-8000-00000000000b', '6f1e1c1e-0000-4000-8000-000000000001', id, 'active', 'Patience Atuhaire', 'patience@example.com'
from app.role where name = 'Cashier';
insert into app.user_branch (company_id, user_id, branch_id) values
  ('6f1e1c1e-0000-4000-8000-000000000001', '6f1e1c1e-0000-4000-8000-00000000000b', '6f1e1c1e-0000-4000-8000-0000000000b1');
insert into app.staff_user (id, role_id, status, name, email)
select ('6f1e1c1e-0000-4000-8000-0000000000' || p.id)::uuid, r.id, 'active', p.name, p.email
from (values ('e1', 'Main admin', 'Sarah Nambi', 'sarah@example.com'), ('e2', 'Finance officer', 'Peace Akello', 'peace@example.com'),
  ('e3', 'Sales rep', 'Esther Nakimuli', 'esther@example.com')) p (id, role, name, email)
join app.staff_role r on r.name = p.role;

create function pg_temp.owner(p_sql text) returns text language sql as $$
  select pg_temp.as_person('ct_lender', '6f1e1c1e-0000-4000-8000-000000000001', '6f1e1c1e-0000-4000-8000-00000000000a', p_sql) $$;
create function pg_temp.cashier(p_sql text) returns text language sql as $$
  select pg_temp.as_person('ct_lender', '6f1e1c1e-0000-4000-8000-000000000001', '6f1e1c1e-0000-4000-8000-00000000000b', p_sql) $$;
create function pg_temp.other(p_sql text) returns text language sql as $$
  select pg_temp.as_person('ct_lender', '6f1e1c1e-0000-4000-8000-000000000002', '6f1e1c1e-0000-4000-8000-00000000000d', p_sql) $$;
create function pg_temp.staff(p_sql text) returns text language sql as $$
  select pg_temp.as_person('ct_staff', null, '6f1e1c1e-0000-4000-8000-0000000000e2', p_sql) $$;

-- A lender sees their own.
select is(pg_temp.owner('select string_agg(legal_name, '','') from app.company'), 'Kato Quick Loans', 'an owner sees their business');
select is(pg_temp.owner('select string_agg(name, '','' order by name) from app.branch'), 'Ishaka,Mbarara', 'and all its branches');
select is(pg_temp.owner('select string_agg(name, '','' order by name) from app.user'), 'Brian Kato,Patience Atuhaire', 'and its people');
select is(pg_temp.owner('select string_agg(name, '','') from app.role where company_id is not null'), 'Field team', 'and its own roles');
select is(pg_temp.owner('select count(*) from app.role where company_id is null'), '6', 'next to the ready-made ones');

-- Another branch.
select is(pg_temp.cashier('select string_agg(name, '','') from app.branch'), 'Mbarara', 'a cashier sees the branch they work in, and no other');
update app.user set status = 'off' where name = 'Patience Atuhaire';
select is(pg_temp.cashier('select string_agg(name, '','') from app.branch'), null, 'and none once they are turned off');
update app.user set status = 'active' where name = 'Patience Atuhaire';
select is(
  pg_temp.as_person('ct_lender', '6f1e1c1e-0000-4000-8000-000000000002', '6f1e1c1e-0000-4000-8000-00000000000a',
    'select string_agg(name, '','') from app.branch'),
  null, 'someone of another lender has no branch here, whatever the request says');

-- Another lender.
select is(pg_temp.other('select string_agg(legal_name, '','') from app.company'), 'Ntinda Small Loans', 'another lender sees only theirs');
select is(pg_temp.other('select string_agg(name, '','') from app.branch'), 'Kampala', 'their branches');
select is(pg_temp.other('select string_agg(name, '','') from app.user'), 'Ritah Nankya', 'their people');
select is(pg_temp.other('select string_agg(name, '','') from app.role where company_id is not null'), 'Helper', 'and their roles');
select is(pg_temp.as_person('ct_lender', null, null, format('select count(*) from app.%I', t)), '0', format('nobody signed in: no %s', t))
from unnest(array['company', 'branch', 'user']) t;

-- An address to sign in with, and what each role may do, are for functions only.
select is(pg_temp.owner('select email from app.user limit 1'), '42501', 'no request reads an address of a user');
select is(pg_temp.owner('select count(*) from app.role_permission'), '42501', 'nor the levels');
select is(pg_temp.owner('select count(*) from app.user_branch'), '42501', 'nor who works where');
select is(pg_temp.staff('select email from app.staff_user limit 1'), '42501', 'nor an address of staff');

-- Staff.
select is(pg_temp.staff('select string_agg(name, '','' order by name) from app.staff_user'), 'Peace Akello,Sarah Nambi',
  'staff see themselves and the main admins');
select is(pg_temp.staff('select count(*) from app.staff_role'), '7', 'and the names of the roles');
select is(pg_temp.staff(format('select count(*) from app.%I', t)), '42501', format('staff read nothing of a lender yet: %s', t))
from unnest(array['company', 'branch', 'role', 'role_permission', 'user', 'user_branch']) t;
select is(pg_temp.owner(format('select count(*) from app.%I', t)), '42501', format('a lender reads nothing of staff: %s', t))
from unnest(array['staff_role', 'staff_role_permission', 'staff_user']) t;

-- Everyone else, and writing.
select is_empty(
  $$select r || ' ' || t.table_name || ' ' || p from information_schema.tables t,
      unnest(array['ct_public', 'ct_borrower', 'ct_worker', 'credteller_api']) r, unnest(array['select', 'insert', 'update', 'references']) p
    where t.table_schema = 'app' and has_any_column_privilege(r, format('app.%I', t.table_name), p)$$,
  'visitors, borrowers, background work and the API before it switches have nothing');
select is_empty(
  $$select r || ' ' || t.table_name || ' ' || p from information_schema.tables t,
      unnest(array['ct_lender', 'ct_staff']) r, unnest(array['insert', 'update']) p
    where t.table_schema = 'app' and has_any_column_privilege(r, format('app.%I', t.table_name), p)$$,
  'nobody writes');
select is_empty(
  $$select r || ' ' || t.table_name from information_schema.tables t, unnest(array['ct_lender', 'ct_staff']) r
    where t.table_schema = 'app' and has_table_privilege(r, format('app.%I', t.table_name), 'delete, truncate')$$,
  'or takes anything away');
select is_empty(
  $$select r from unnest(array['ct_public', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r
    where has_function_privilege(r, 'private.my_branches()', 'execute')$$,
  'only a lender''s user has branches');

-- What can't be.
create function pg_temp.add_user(p_more text) returns text language sql as $$
  select format('insert into app.user (company_id, name, email, %s)', p_more) $$;
select throws_ok(
  pg_temp.add_user($$role_id) values ('6f1e1c1e-0000-4000-8000-000000000001', 'X', 'x@example.com', '6f1e1c1e-0000-4000-8000-0000000000c2'$$),
  '23503', 'NO_SUCH_ROLE', 'a user with another lender''s role');
select throws_ok(
  $$update app.user set role_id = '6f1e1c1e-0000-4000-8000-0000000000c2' where name = 'Patience Atuhaire'$$,
  '23503', 'NO_SUCH_ROLE', 'nor by a change');
select throws_ok(
  pg_temp.add_user($$is_owner, all_branches) values ('6f1e1c1e-0000-4000-8000-000000000001', 'X', 'x@example.com', true, true$$),
  '23505', null, 'two owners');
select throws_ok(
  $$update app.user set role_id = '6f1e1c1e-0000-4000-8000-0000000000c1' where is_owner$$, '23514', null, 'an owner with a role');
select throws_ok($$update app.user set role_id = null where not is_owner$$, '23514', null, 'someone else without one');
select throws_ok($$update app.user set status = 'off' where is_owner$$, '23514', null, 'an owner who is turned off');
select throws_ok(
  pg_temp.add_user($$role_id) values ('6f1e1c1e-0000-4000-8000-000000000001', 'X', 'brian@example.com', '6f1e1c1e-0000-4000-8000-0000000000c1'$$),
  '23505', null, 'one address twice at a lender');
select lives_ok(
  pg_temp.add_user($$role_id) values ('6f1e1c1e-0000-4000-8000-000000000002', 'Brian Kato', 'brian@example.com', '6f1e1c1e-0000-4000-8000-0000000000c2'$$),
  'but the same person can work for another lender');
select throws_ok(
  pg_temp.add_user(format($$role_id) values ('6f1e1c1e-0000-4000-8000-000000000001', 'X', %L, '6f1e1c1e-0000-4000-8000-0000000000c1'$$, bad)),
  '23514', null, format('the address "%s"', bad))
from unnest(array['Brian@example.com', 'brian', 'a b@example.com']) bad;
select throws_ok(
  $$insert into app.user_branch values ('6f1e1c1e-0000-4000-8000-000000000001', '6f1e1c1e-0000-4000-8000-00000000000b', '6f1e1c1e-0000-4000-8000-0000000000b3')$$,
  '23503', null, 'a user in another lender''s branch');

-- The ready-made roles.
select results_eq(
  $$select r.name || ': ' || string_agg(p.feature || ' ' || p.level, ', ' order by p.feature)
    from app.role r join app.role_permission p on p.role_id = r.id where r.company_id is null group by r.id, r.name order by r.name$$,
  array[
    'Accountant: billing change, collections see, loans see, reports see',
    'Branch manager: applications change, approve change, borrowers change, checks change, collections change, late_loans change, loans change, network change, reports see',
    'Cashier: borrowers see, collections change, loans see',
    'Checker: borrowers see, checks change',
    'Loan officer: applications change, borrowers change, checks change, collections change, late_loans change, loans see, network see',
    'Records officer: borrowers change, checks change, network change'],
  'of a lender');
select results_eq(
  $$select r.name || ': ' || concat_ws(', ', string_agg(p.feature || ' ' || p.level, ', ' order by p.feature),
      case when is_main_admin then 'everything' end, case when can_see_full_nin then 'NIN' end, case when can_suspend_lender then 'suspend' end,
      case when can_turn_network_off then 'network off' end, case when can_work_as_sales_rep then 'sales' end)
    from app.staff_role r left join app.staff_role_permission p on p.role_id = r.id where r.name <> 'Viewer' group by r.id order by r.name$$,
  array[
    'Disputes and consent officer: consent_audit change, disputes change, flags change, lenders see, network see, NIN',
    'Finance officer: free_access change, lenders see, payments change, places see, plans change, sales_reps change',
    'Main admin: everything, NIN, suspend, network off',
    'Sales rep: sales',
    'Support: disputes see, lender_feedback change, lenders change, network see, payments see, places see, verification see',
    'Verification officer: lenders see, places see, verification change'],
  'and of staff');
select results_eq(
  $$select p.level, count(*)::int from app.staff_role r join app.staff_role_permission p on p.role_id = r.id where r.name = 'Viewer' group by p.level$$,
  $$values ('see', 14)$$, 'a viewer sees everything and changes nothing');

select * from finish();
rollback;
