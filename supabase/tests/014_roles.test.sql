-- Making, changing and taking away a role of a lender: who may, what it does to others, and what must not work.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(108);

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
create function pg_temp.manager(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0b'), p_sql) $$;
create function pg_temp.ready(p text) returns uuid language sql as $$ select id from app.role where name = p and company_id is null $$;
create function pg_temp.own(p text, p_company text default '01') returns uuid language sql as $$ select id from app.role where name = p and company_id = pg_temp.id(p_company) $$;

insert into app.company (id, legal_name) values (pg_temp.id('01'), 'Kato Quick Loans'), (pg_temp.id('02'), 'Ntinda Small Loans');
insert into app.branch (id, company_id, name) values (pg_temp.id('b1'), pg_temp.id('01'), 'Mbarara');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  (pg_temp.id('0a'), pg_temp.id('01'), true, true, 'active', 'Brian Kato', 'brian@example.com'),
  (pg_temp.id('0d'), pg_temp.id('02'), true, true, 'active', 'Ritah Nankya', 'ritah@example.com');
insert into app.user (id, company_id, role_id, status, name, email) values
  (pg_temp.id('0b'), pg_temp.id('01'), pg_temp.ready('Branch manager'), 'active', 'Grace Ainebyona', 'grace@example.com'),
  (pg_temp.id('0c'), pg_temp.id('01'), pg_temp.ready('Cashier'), 'active', 'Norah Atwine', 'norah@example.com'),
  (pg_temp.id('0e'), pg_temp.id('01'), pg_temp.ready('Cashier'), 'off', 'Moses Tugume', 'moses@example.com'),
  (pg_temp.id('0f'), pg_temp.id('02'), pg_temp.ready('Cashier'), 'active', 'Allen Birungi', 'allen@example.com');
insert into private.session (token_hash, user_id) values (sha256('norah'), pg_temp.id('0c')), (sha256('allen'), pg_temp.id('0f'));

create function pg_temp.saving(p_role uuid, p_name text, p_levels jsonb) returns text language sql as $$
  select format('select state from private.save_role(%L, %L, %L)', p_role, p_name, p_levels) $$;
create function pg_temp.taking(p_role uuid) returns text language sql as $$ select format('select private.take_role_away(%L)', p_role) $$;
create function pg_temp.roles() returns text language sql as $$
  select $q$select string_agg(concat_ws(' ', name, users, users_off, case when ready_made then 'ready' else 'own' end, 'from ' || made_from), ', ') from private.my_roles()$q$ $$;
create function pg_temp.can(p_token text, p_feature text) returns text language sql as $$
  select pg_temp.as_person('ct_public', null, null, format('select levels ->> %L from private.who_is_it(''lender'', sha256(%L))', p_feature, p_token)) $$;
create function pg_temp.lines() returns bigint language sql as $$ select count(*) from audit.entry $$;

-- Who may.
select is(pg_temp.manager(s), 'ONLY_THE_OWNER', 'a manager can''t: ' || s) from unnest(array[pg_temp.saving(null, 'Mine', '{"billing": "change"}'),
  pg_temp.saving(pg_temp.ready('Branch manager'), 'Branch manager', '{"billing": "change"}'), pg_temp.taking(pg_temp.ready('Cashier'))]) s;
select is(pg_temp.manager(pg_temp.roles()), null, 'nor sees the roles');
select is(pg_temp.manager('select private.my_features()'), '{}', 'or the features of the plan');
select is(cardinality(pg_temp.kato('select private.my_features()')::text[]), 11, 'which the owner does');
select is(pg_temp.as_person(r, null, null, s), 'permission denied for function ' || substring(s from 'private[.]([a-z_]+)'), r || ' can''t even ask')
from unnest(array['ct_public', 'ct_borrower', 'ct_staff', 'ct_worker']) r,
  unnest(array[pg_temp.saving(null, 'Mine', '{}'), pg_temp.taking(pg_temp.ready('Cashier')), pg_temp.roles(), 'select private.my_features()']) s;

-- The list.
select is(pg_temp.kato(pg_temp.roles()), 'Branch manager 1 0 ready, Loan officer 0 0 ready, Cashier 1 1 ready, Accountant 0 0 ready',
  'the owner sees the roles of the plan, and how many of their own users have each');

-- What isn't a role.
select is(pg_temp.kato(pg_temp.saving(null, n, '{}')), 'name_taken', 'a name that there is: ' || n) from unnest(array['Cashier', 'cashier', 'Owner', 'OWNER']) n;
select is(pg_temp.kato(pg_temp.saving(null, 'Teller', l::jsonb)), 'not_in_plan', 'not a feature: ' || l)
from unnest(array['{"users": "change"}', '{"users_and_roles": "change"}', '{"loans": "see", "is_owner": "change"}']) l;
select is(pg_temp.kato(pg_temp.saving(null, 'Teller', l::jsonb)), 'NOT_A_ROLE', 'not a level: ' || l)
from unnest(array['{"loans": "all"}', '{"loans": true}', '{"loans": null}', '{"loans": {"a": 1}}', '[]', '"change"', '{"reports": "change"}', '{"approve": "see"}', '{"checks": "see"}']) l;
select is(pg_temp.kato(pg_temp.saving(null, n, '{}')), 'NOT_A_ROLE', 'not a name: ' || quote_literal(n)) from unnest(array['', ' Teller', E'Tel\nler', repeat('a', 201)]) n;
select is(pg_temp.kato('select state from private.save_role(null, null, ''{}'')'), 'NOT_A_ROLE', 'nor without a name');
select is(pg_temp.kato('select state from private.save_role(null, ''Teller'', null)'), 'NOT_A_ROLE', 'or levels');
select is(pg_temp.kato(pg_temp.saving(pg_temp.id('99'), 'Teller', '{}')), 'not_there', 'nor one that isn''t there');
select is(pg_temp.kato(pg_temp.saving(pg_temp.ready('Checker'), 'Checker', '{}')), 'not_there', 'or is for the other kind of plan');
select throws_ok(format('insert into app.role_permission (role_id, feature, level) values (%L, %L, %L)', pg_temp.ready('Checker'), f, l), '23514', null, 'the table refuses it too: ' || f)
from (values ('reports', 'change'), ('approve', 'see')) v (f, l);
select is(pg_temp.lines() || ' ' || (select count(*) from app.role where company_id is not null), '0 0', 'none of this did anything');

-- A new one.
select is(pg_temp.kato(pg_temp.saving(null, 'Field officer', '{"applications": "change", "loans": "see", "reports": "no"}')), 'saved', 'the owner makes a role');
select is(private.levels_of(pg_temp.own('Field officer')) - array['applications', 'loans'],
  '{"collections": "no", "borrowers": "no", "approve": "no", "late_loans": "no", "checks": "no", "network": "no", "reports": "no", "loan_settings": "no", "billing": "no"}', 'what wasn''t named is a no');
select results_eq('select user_id, about_id, action, old, new ->> ''name'', new ->> ''applications'', new ->> ''billing'' from audit.entry',
  $$values (pg_temp.id('0a'), pg_temp.own('Field officer'), 'role_made', null::jsonb, 'Field officer', 'change', 'no')$$, 'it is written down');
select is(pg_temp.kato(pg_temp.saving(null, 'FIELD officer', '{}')), 'name_taken', 'once');
select is(pg_temp.ntinda(pg_temp.saving(null, 'Field officer', '{}')), 'saved', 'another lender can have the same name');
select is(pg_temp.ntinda(pg_temp.saving(pg_temp.own('Field officer'), 'Theirs', '{}')), 'not_there', 'but not touch this one');
select is(pg_temp.ntinda(pg_temp.taking(pg_temp.own('Field officer'))), 'not_there', 'nor take it away');
select is(pg_temp.ntinda(pg_temp.taking(pg_temp.own('Field officer', '02'))), 'gone', 'only their own');

-- A ready-made one.
select is(pg_temp.kato(pg_temp.saving(pg_temp.ready('Cashier'), 'Cashier', '{"collections": "change", "borrowers": "see", "loans": "see"}')), 'saved', 'saving what it was');
select is(pg_temp.own('Cashier'), null, 'makes no copy');
select is(pg_temp.kato(pg_temp.saving(pg_temp.ready('Cashier'), 'Cashier', '{"collections": "change", "borrowers": "change", "loans": "see"}')), 'saved', 'another level');
select isnt(pg_temp.own('Cashier'), null, 'makes one');
select is(private.levels_of(pg_temp.ready('Cashier')), '{"collections": "change", "borrowers": "see", "loans": "see"}', 'and leaves the ready-made one');
select is(pg_temp.can('norah', 'borrowers'), 'change', 'who has it can do more on the next request, with the same token');
select is(pg_temp.can('allen', 'borrowers'), 'see', 'and at another lender nothing changes');
select is((select role_id from app.user where id = pg_temp.id('0f')), pg_temp.ready('Cashier'), 'where they have the ready-made one');
select is((select role_id from app.user where id = pg_temp.id('0e')), pg_temp.own('Cashier'), 'who is off gets the copy too');
select results_eq($$select about_id, old, new from audit.entry where action = 'role_changed'$$,
  $$values (pg_temp.own('Cashier'), '{"borrowers": "see"}'::jsonb, '{"name": "Cashier", "borrowers": "change"}'::jsonb)$$, 'only what changed is written down, with the name that the role has');
select is(pg_temp.kato(pg_temp.roles()), 'Branch manager 1 0 ready, Loan officer 0 0 ready, Cashier 1 1 own from Cashier, Accountant 0 0 ready, Field officer 0 0 own',
  'the copy is in its place');
select is(pg_temp.ntinda(pg_temp.roles()), 'Branch manager 0 0 ready, Loan officer 0 0 ready, Cashier 1 0 ready, Accountant 0 0 ready', 'and another lender sees nothing of it');
select is(pg_temp.kato(pg_temp.saving(pg_temp.ready('Cashier'), 'Cashier', '{}')), 'not_there', 'the ready-made one can''t be changed again');
select is(pg_temp.kato(format('select private.change_user(%L, %L, array[%L]::uuid[])', pg_temp.id('0b'), pg_temp.ready('Cashier'), pg_temp.id('b1'))), 'no_such_role', 'or given');
select is(pg_temp.ntinda(pg_temp.saving(pg_temp.ready('Cashier'), 'Cashier', '{"billing": "change"}')), 'saved', 'the other lender has a change of their own');
select is(pg_temp.can('allen', 'billing') || ' ' || pg_temp.can('norah', 'billing'), 'change no', 'and each only theirs');

-- Another name.
select is(pg_temp.kato(pg_temp.saving(pg_temp.own('Cashier'), 'Teller', '{"collections": "change", "borrowers": "change", "loans": "see"}')), 'saved', 'the copy gets another name');
select results_eq($$select old, new from audit.entry where old ? 'name' and action = 'role_changed'$$, $$values ('{"name": "Cashier"}'::jsonb, '{"name": "Teller"}'::jsonb)$$, 'which is written down');
select is(pg_temp.kato(pg_temp.saving(null, 'Cashier', '{}')), 'name_taken', 'the old one stays taken');
select is(pg_temp.kato(pg_temp.saving(pg_temp.own('Field officer'), 'teller', '{}')), 'name_taken', 'two never have the same');
select is(pg_temp.kato(pg_temp.saving(pg_temp.own('Teller'), 'cashier', '{"collections": "change", "borrowers": "change", "loans": "see"}')), 'saved', 'only the copy can have it back');

-- The other kind of plan.
create or replace function private.plan_of(p_company uuid) returns table (kind text, users_each_branch integer)
language sql stable set search_path = '' as $$ select 'network_only'::pg_catalog.text, 2 $$;
select is(pg_temp.ntinda(pg_temp.roles()), 'Records officer 0 0 ready, Checker 0 0 ready', 'Network only has roles of its own');
select is(pg_temp.ntinda('select private.my_features()'), '{borrowers,checks,network,billing}', 'and four features');
select is(pg_temp.ntinda(pg_temp.saving(null, 'Clerk', jsonb_build_object(f, 'no'))), 'not_in_plan', 'without ' || f)
from unnest(array['collections', 'applications', 'approve', 'loans', 'late_loans', 'reports', 'loan_settings']) f;
select is(pg_temp.ntinda(pg_temp.saving(pg_temp.ready('Checker'), 'Checker', '{"borrowers": "see", "checks": "change", "network": "see", "billing": "see"}')), 'saved', 'and with the other four');
select is(pg_temp.ntinda(pg_temp.saving(pg_temp.ready('Loan officer'), 'Loan officer', '{}')), 'not_there', 'a role for loans isn''t there');
create or replace function private.plan_of(p_company uuid) returns table (kind text, users_each_branch integer)
language sql stable set search_path = '' as $$ select 'loans_and_network'::pg_catalog.text, 3 $$;

-- What the plan lost.
create or replace function private.features_of(p_company uuid) returns text[] language sql stable set search_path = '' as $$ select array['collections', 'borrowers'] $$;
select is(pg_temp.kato(pg_temp.saving(pg_temp.own('cashier'), 'cashier', '{"loans": "change"}')), 'not_in_plan', 'a role can''t get what the plan doesn''t have');
select is(pg_temp.kato(pg_temp.saving(null, 'Another', '{"loans": "no"}')), 'not_in_plan', 'not even as a no');
select is(pg_temp.kato(pg_temp.saving(pg_temp.own('cashier'), 'cashier', '{"collections": "see"}')), 'saved', 'the rest can change');
select is(private.levels_of(pg_temp.own('cashier')) ->> 'loans', 'see', 'and what the plan lost keeps its level');

-- Taking one away.
select is(pg_temp.kato(pg_temp.taking(pg_temp.ready('Accountant'))), 'not_there', 'a ready-made role stays');
select is(pg_temp.kato(pg_temp.taking(pg_temp.own('cashier'))), 'in_use', 'so does one that someone has');
update app.user set role_id = pg_temp.ready('Accountant') where id = pg_temp.id('0c');
select is(pg_temp.kato(pg_temp.taking(pg_temp.own('cashier'))), 'in_use', 'also someone who is off');
select is(pg_temp.kato(format('select private.change_user(%L, %L, array[%L]::uuid[])', pg_temp.id('0e'), pg_temp.ready('Accountant'), pg_temp.id('b1'))), 'changed', 'who gets another role');
select is((select status from app.user where id = pg_temp.id('0e')), 'off', 'and stays off');
select is(pg_temp.kato(pg_temp.taking(pg_temp.own('cashier'))), 'gone', 'then it goes');
select is(pg_temp.kato(pg_temp.taking(pg_temp.own('Field officer'))), 'gone', 'and so does one of their own');
select is(pg_temp.kato(pg_temp.roles()), 'Branch manager 1 0 ready, Loan officer 0 0 ready, Cashier 0 0 ready, Accountant 1 1 ready', 'the ready-made one is there again');
select is((select old ->> 'name' from audit.entry where action = 'role_taken_away' and old ->> 'name' = 'cashier'), 'cashier', 'the record knows which it was');

-- Not without end.
insert into app.role (company_id, kind, name) select pg_temp.id('01'), 'loans_and_network', 'Role ' || n from generate_series(1, 49) n;
select is(pg_temp.kato(pg_temp.saving(null, 'The last', '{}')), 'saved', 'a lender has at most fifty of their own');
select is(pg_temp.kato(pg_temp.saving(null, 'Too many', '{}')), 'too_many', 'and not one more');
select is(pg_temp.kato(pg_temp.saving(pg_temp.own('The last'), 'Another name', '{}')), 'saved', 'but can still change them');

-- A NIN in the name of a role, by accident.
select is(pg_temp.kato(pg_temp.saving(pg_temp.own('Another name'), 'Clerk CF12345678ABCD', '{}')) || ' '
  || pg_temp.kato(pg_temp.saving(pg_temp.own('Clerk CF12345678ABCD'), 'Clerk CF12345678ABCD', '{"borrowers": "see"}')), 'saved saved', 'a role has any name');
select is((select string_agg(new ->> 'name', ', ') from audit.entry where about_id = pg_temp.own('Clerk CF12345678ABCD') and action = 'role_changed' and new ? 'borrowers'),
  'Clerk (NIN)', 'but its lines never keep a NIN');

select * from finish();
rollback;
