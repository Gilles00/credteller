-- Who reads the record of what was done: the owner, a branch manager, and staff. And the names in it.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(48);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker, credteller_api to postgres with set true;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('6f1e1c1e-0000-4000-8000-0000000000' || p)::uuid $$;
-- Runs something as one person, up to and with what is checked at the end of a transaction. An error undoes it.
create function pg_temp.as_person(p_role text, p_company uuid, p_actor uuid, p_sql text) returns text
language plpgsql as $$
declare
  v_answer pg_catalog.text;
begin
  perform pg_catalog.set_config('ct.company_id', coalesce(p_company::text, ''), true);
  perform pg_catalog.set_config('ct.actor_id', coalesce(p_actor::text, ''), true);
  perform pg_catalog.set_config('ct.written_down', '', true); -- each is a transaction of its own
  begin
    execute pg_catalog.format('set local role %I', p_role);
    execute p_sql into v_answer;
    set constraints all immediate;
    set constraints all deferred;
  exception when others then
    v_answer := sqlerrm;
  end;
  reset role;
  return v_answer;
end;
$$;
create function pg_temp.kato(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0a'), p_sql) $$;
create function pg_temp.ntinda(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_lender', pg_temp.id('02'), pg_temp.id('0d'), p_sql) $$;
create function pg_temp.at_kato(p_who text, p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id(p_who), p_sql) $$;
create function pg_temp.staff(p_who text, p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_staff', null, pg_temp.id(p_who), p_sql) $$;

insert into app.company (id, legal_name) values (pg_temp.id('01'), 'Kato Quick Loans'), (pg_temp.id('02'), 'Ntinda Small Loans');
insert into app.branch (id, company_id, name) values (pg_temp.id('b1'), pg_temp.id('01'), 'Mbarara'), (pg_temp.id('b2'), pg_temp.id('01'), 'Ishaka'),
  (pg_temp.id('b3'), pg_temp.id('02'), 'Kampala');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  (pg_temp.id('0a'), pg_temp.id('01'), true, true, 'active', 'Brian Kato', 'brian@example.com'),
  (pg_temp.id('0d'), pg_temp.id('02'), true, true, 'active', 'Ritah Nankya', 'ritah@example.com');
-- 1a works at Mbarara, 1b at every branch, 1c is a loan officer at Mbarara, 1d is invited.
insert into app.user (id, company_id, role_id, all_branches, status, name, email)
select pg_temp.id(p.id), pg_temp.id('01'), r.id, p.everywhere, p.status, p.name, p.email
from (values ('1a', 'Branch manager', false, 'active', 'Grace Ainebyona', 'grace@example.com'),
  ('1b', 'Branch manager', true, 'active', 'Moses Tugume', 'moses@example.com'),
  ('1c', 'Loan officer', false, 'active', 'Patience Atuhaire', 'patience@example.com'),
  ('1d', 'Cashier', false, 'invited', 'Ruth Kemigisha', 'ruth@example.com')) p (id, role, everywhere, status, name, email)
  join app.role r on r.name = p.role and r.company_id is null;
insert into app.user_branch (company_id, user_id, branch_id) select pg_temp.id('01'), pg_temp.id(w), pg_temp.id('b1') from unnest(array['1a', '1c', '1d']) w;
insert into app.role (id, company_id, kind, name) values (pg_temp.id('c1'), pg_temp.id('01'), 'loans_and_network', 'Field officer'),
  (pg_temp.id('c2'), pg_temp.id('02'), 'loans_and_network', 'Collector');
insert into app.staff_user (id, role_id, status, name, email)
select pg_temp.id(p.id), r.id, p.status, p.name, p.name || '@example.com'
from (values ('e1', 'Main admin', 'active', 'sarah'), ('e2', 'Finance officer', 'active', 'peace'), ('e3', 'Viewer', 'active', 'joel'),
  ('e4', 'Support', 'invited', 'isaac')) p (id, role, status, name) join app.staff_role r on r.name = p.role;

insert into audit.kind (action, about) values ('sample_changed', 'company');
insert into audit.entry (company_id, branch_id, user_id, staff_user_id, action, about_id, reason)
select pg_temp.id(company), pg_temp.id(branch), pg_temp.id(who), pg_temp.id(staff), 'sample_changed', pg_temp.id('01'), line
from (values ('01', 'b1', '1c', null, 'Mbarara'), ('01', 'b2', '0a', null, 'Ishaka'), ('01', null, '0a', null, 'business'),
  ('02', 'b3', '0d', null, 'Kampala'), ('02', null, '0d', null, 'other'), (null, null, null, 'e1', 'staff')) l (company, branch, who, staff, line);
create function pg_temp.lines(p_where text default 'true') returns text language sql as $$
  select format('select coalesce(string_agg(reason, '','' order by reason), ''-'') from audit.entry where %s', p_where) $$;

-- The lines.
select is(pg_temp.at_kato('0a', pg_temp.lines()), 'business,Ishaka,Mbarara', 'the owner sees every line of their business');
select is(pg_temp.at_kato('1a', pg_temp.lines()), 'Mbarara', 'a branch manager those of their branch, whoever did it');
select is(pg_temp.at_kato('1b', pg_temp.lines()), 'Ishaka,Mbarara', 'and who works at all branches those of all, but none about the business');
select is(pg_temp.at_kato('1a', pg_temp.lines(format('branch_id = %L', pg_temp.id(b)))), '-', 'nothing of branch ' || b || ', also by its id')
from unnest(array['b2', 'b3']) b;
select is(pg_temp.at_kato('1a', pg_temp.lines('branch_id is null')), '-', 'nor what has no branch');
select is(pg_temp.at_kato(w, pg_temp.lines()), '-', 'nothing for ' || w) from unnest(array['1c', '1d', '0d', 'e1']) w;
select is(pg_temp.ntinda(pg_temp.lines()), 'Kampala,other', 'another lender only their own');
select is(pg_temp.as_person('ct_lender', pg_temp.id('02'), pg_temp.id('1a'), pg_temp.lines()), '-', 'a manager nothing of another lender');
update app.user set status = 'off' where id = pg_temp.id('1a');
select is(pg_temp.at_kato('1a', pg_temp.lines()), '-', 'nor a manager whose access is off');
update app.user set status = 'active' where id = pg_temp.id('1a');
insert into app.role_permission (role_id, feature, level) values (pg_temp.id('c1'), 'approve', 'no'), (pg_temp.id('c1'), 'reports', 'see');
update app.user set role_id = pg_temp.id('c1') where id = pg_temp.id('1a');
select is(pg_temp.at_kato('1a', pg_temp.lines()), '-', 'nor someone whose role doesn''t approve loans');
update app.role_permission set level = 'change' where role_id = pg_temp.id('c1') and feature = 'approve';
select is(pg_temp.at_kato('1a', pg_temp.lines()), 'Mbarara', 'a role that the owner made and that approves does');
create or replace function private.plan_of(p_company uuid) returns table (kind text, users_each_branch integer)
language sql stable set search_path = '' as $$ select 'network_only'::pg_catalog.text, 3 $$;
select is(pg_temp.at_kato('1a', pg_temp.lines()), '-', 'not in a plan without approving');
select is(pg_temp.at_kato('0a', pg_temp.lines()), 'business,Ishaka,Mbarara', 'where the owner still sees all');
create or replace function private.plan_of(p_company uuid) returns table (kind text, users_each_branch integer)
language sql stable set search_path = '' as $$ select 'loans_and_network'::pg_catalog.text, 3 $$;
select is(pg_temp.staff(w, pg_temp.lines()), sees, 'staff ' || w || ' see ' || sees)
from (values ('e1', 'staff'), ('e3', 'staff'), ('e2', '-'), ('e4', '-')) s (w, sees);

-- What can't be read, and what can't be written.
select matches(pg_temp.at_kato('0a', 'select count(ip) from audit.entry'), 'permission denied', 'no owner asks for the internet address');
select matches(pg_temp.staff('e1', 'select count(ip) from audit.entry'), 'permission denied', 'nor a main admin');
select is(pg_temp.at_kato('0a', format('select private.write_down(%L, %L, null, null, null, %L)', k, pg_temp.id('1c'), pg_temp.id('b1'))), 'NOT_ABOUT_A_BRANCH',
  'a line without a branch stays without: ' || k) from unnest(array['user_turned_off', 'role_made']) k;

-- The names.
insert into audit.entry (company_id, user_id, action, about_id) select pg_temp.id('01'), pg_temp.id('0a'), 'user_invited', pg_temp.id(i) from unnest(array['1a', '1d', '99']) i;
insert into audit.entry (company_id, user_id, action, about_id) values (pg_temp.id('01'), pg_temp.id('0a'), 'role_made', pg_temp.id('c1')),
  (pg_temp.id('02'), pg_temp.id('0d'), 'role_made', pg_temp.id('c2'));
create function pg_temp.names() returns text language sql as $$
  select format('select coalesce(string_agg(name || case when can_open then ''+'' else '''' end, '','' order by name), ''-'') from private.names_in_record(%L)',
    (select array_agg(id) from audit.entry)) $$;
select is(pg_temp.at_kato('0a', pg_temp.names()), 'Brian Kato,Field officer+,Grace Ainebyona+,Patience Atuhaire+,Ruth Kemigisha',
  'the owner gets the names in the lines of their business, and opens all but who is invited and themselves');
select is(pg_temp.at_kato('1a', pg_temp.names()), 'Patience Atuhaire', 'a branch manager only who is in a line of their branch, and opens nobody');
select is(pg_temp.at_kato('1b', pg_temp.names()), 'Brian Kato,Patience Atuhaire', 'and who works at all branches those of all');
select is(pg_temp.ntinda(pg_temp.names()), 'Collector+,Ritah Nankya', 'another lender only their own');
select is(pg_temp.at_kato(w, pg_temp.names()), '-', 'nobody else: ' || w) from unnest(array['1c', '1d', '0d', 'e1']) w;
select is(pg_temp.as_person('ct_lender', pg_temp.id(c), pg_temp.id(w), pg_temp.names()), '-', 'nor ' || coalesce(w, 'nobody') || ' at ' || coalesce(c, 'no lender'))
from (values ('01', null), ('02', '1a'), ('02', '0a'), (null, '1a')) t (c, w);
update app.user set status = 'off' where id = pg_temp.id('1a');
select is(pg_temp.at_kato('1a', pg_temp.names()), '-', 'nor a manager whose access is off');
update app.user set status = 'paused' where id = pg_temp.id('1a');
select is(pg_temp.at_kato('1a', pg_temp.names()), '-', 'nor one who is paused');
update app.user set status = 'active' where id = pg_temp.id('1a');
create function pg_temp.staff_names() returns text language sql as $$
  select $q$select coalesce(string_agg(name || case when can_open then '+' else '' end, ',' order by name), '-') from private.staff_names_in_record() where is_person$q$ $$;
select is(pg_temp.staff('e1', pg_temp.staff_names()), 'isaac,joel+,peace+,sarah+', 'a main admin gets everyone of the staff');
select is(pg_temp.staff('e3', pg_temp.staff_names()), 'isaac,joel,peace,sarah', 'a viewer too, and opens nobody');
select is(pg_temp.staff(w, pg_temp.staff_names()), '-', 'nobody else: ' || w) from unnest(array['e2', 'e4', '0a']) w;
select is(pg_temp.staff('e3', 'select count(*) from private.staff_names_in_record() where not is_person and not can_open'), '7', 'with the roles');
select is(pg_temp.staff('e1', 'select count(*) from private.staff_names_in_record() where not is_person and can_open'), '7', 'which a main admin opens');
select is(pg_temp.as_person('ct_staff', null, null, pg_temp.staff_names()), '-', 'and nobody who is signed out');
select is_empty(
  $$select r || ' ' || f from unnest(array['ct_public', 'ct_borrower', 'ct_worker', 'credteller_api', 'ct_staff', 'ct_lender']) r,
      unnest(array['private.names_in_record(uuid[])', 'private.sees_branch_record()', 'private.staff_names_in_record()']) f
    where has_function_privilege(r, f, 'execute') and (r, f = 'private.staff_names_in_record()') not in (('ct_lender', false), ('ct_staff', true))$$,
  'nobody else may ask');

select * from finish();
rollback;
