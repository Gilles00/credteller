-- Accounts: who sees which business, branch, person and role, and what can't be in these tables.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(41);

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

-- A lender sees their own branches, a cashier the one they work in, and another lender none of them.
select is(pg_temp.owner('select string_agg(name, '','' order by name) from app.branch'), 'Ishaka,Mbarara', 'an owner sees every branch of theirs');
select is(pg_temp.cashier('select string_agg(name, '','') from app.branch'), 'Mbarara', 'a cashier the one they work in');
select is(pg_temp.cashier('select count(*) from private.my_branches()'), '1', 'which is the only one that is theirs');
select is(pg_temp.other('select string_agg(name, '','') from app.branch'), 'Kampala', 'another lender only their own');
select is(pg_temp.as_person('ct_lender', null, null, q), '0', 'someone who isn''t signed in none')
from unnest(array['select count(*) from app.branch', 'select count(*) from private.my_branches()']) q;
select is(
  pg_temp.as_person('ct_lender', '6f1e1c1e-0000-4000-8000-000000000002', '6f1e1c1e-0000-4000-8000-00000000000a', q), '0',
  'nor someone of another lender, whatever the request says')
from unnest(array['select count(*) from app.branch', 'select count(*) from private.my_branches()']) q;
create function pg_temp.cashier_who_is(p_status text) returns text language sql as $$
  update app.user set status = p_status where name = 'Patience Atuhaire';
  select pg_temp.cashier('select count(*) from app.branch') $$;
select is(pg_temp.cashier_who_is(s), '0', format('nor someone who is %s', s)) from unnest(array['invited', 'paused', 'off']) s;
select is(pg_temp.cashier_who_is('active'), '1', '(and back)');

-- The rest is for functions: who has which role is the owner's to know, and staff and lenders know nothing of each other.
select is(pg_temp.owner('select created_at from app.branch limit 1'), '42501', 'not even the rest of a branch');
select results_eq(
  $$select format('%s %s %s', r, t.table_name, c.column_name) collate "default" from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name), unnest(array['ct_lender', 'ct_staff']) r
    where c.table_schema = 'app' and has_column_privilege(r, format('app.%I', c.table_name), c.column_name, 'select') order by 1$$,
  array['ct_lender branch company_id', 'ct_lender branch id', 'ct_lender branch name'], 'this is all that anyone reads');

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
select throws_ok(
  $$update app.role set company_id = '6f1e1c1e-0000-4000-8000-000000000002' where name = 'Field team'$$,
  'P0001', 'NOT_ALLOWED', 'a role that moves to another lender, with its users');
select throws_ok(
  $$update app.role set company_id = '6f1e1c1e-0000-4000-8000-000000000002' where name = 'Cashier'$$,
  'P0001', 'NOT_ALLOWED', 'or a ready-made one that becomes a lender''s');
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
select throws_ok(format('update app.company set legal_name = %L', bad), '23514', null, format('the name "%s"', replace(replace(bad, E'\r', '\r'), E'\n', '\n')))
from unnest(array['', ' ', E'\t\n', E'Kato\r\nBcc: someone@example.com', ' Kato', repeat('x', 201)]) bad;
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
