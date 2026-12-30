-- Changing a lender's user, turning access off and signing out one phone: who may, on whom, and what must not work.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(115);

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
create function pg_temp.role(p text) returns uuid language sql as $$ select id from app.role where name = p $$;

insert into app.company (id, legal_name) values (pg_temp.id('01'), 'Kato Quick Loans'), (pg_temp.id('02'), 'Ntinda Small Loans');
insert into app.branch (id, company_id, name) values (pg_temp.id('b1'), pg_temp.id('01'), 'Mbarara'),
  (pg_temp.id('b2'), pg_temp.id('01'), 'Ishaka'), (pg_temp.id('b3'), pg_temp.id('02'), 'Kampala');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  (pg_temp.id('0a'), pg_temp.id('01'), true, true, 'active', 'Brian Kato', 'brian@example.com'),
  (pg_temp.id('0d'), pg_temp.id('02'), true, true, 'active', 'Ritah Nankya', 'ritah@example.com');
insert into app.user (id, company_id, role_id, status, name, email) values
  (pg_temp.id('0b'), pg_temp.id('01'), pg_temp.role('Branch manager'), 'active', 'Grace Ainebyona', 'grace@example.com'),
  (pg_temp.id('0c'), pg_temp.id('01'), pg_temp.role('Loan officer'), 'active', 'Moses Tugume', 'moses@example.com'),
  (pg_temp.id('0e'), pg_temp.id('01'), pg_temp.role('Cashier'), 'invited', 'Patience Atuhaire', 'patience@example.com');
insert into app.user_branch (company_id, user_id, branch_id) values (pg_temp.id('01'), pg_temp.id('0b'), pg_temp.id('b2')),
  (pg_temp.id('01'), pg_temp.id('0c'), pg_temp.id('b1')), (pg_temp.id('01'), pg_temp.id('0e'), pg_temp.id('b1'));
insert into app.role (id, company_id, kind, name) values (pg_temp.id('c2'), pg_temp.id('02'), 'loans_and_network', 'Theirs');
insert into private.session (id, token_hash, user_id, device) values
  (pg_temp.id('f1'), sha256('moses phone'), pg_temp.id('0c'), 'Chrome on Android'), (pg_temp.id('f2'), sha256('moses laptop'), pg_temp.id('0c'), null),
  (pg_temp.id('f3'), sha256('grace'), pg_temp.id('0b'), 'Safari on iPhone'), (pg_temp.id('f4'), sha256('brian'), pg_temp.id('0a'), null);

create function pg_temp.changing(p_user text, p_role text, p_branches text default '{b1}') returns text language sql as $$
  select format('select private.change_user(%L, %L, %L)', pg_temp.id(p_user), pg_temp.role(p_role), (select array_agg(pg_temp.id(b)) from unnest(p_branches::text[]) b)) $$;
create function pg_temp.turning_off(p_user text) returns text language sql as $$ select format('select private.turn_off_user(%L)', pg_temp.id(p_user)) $$;
create function pg_temp.turning_on(p_user text) returns text language sql as $$ select format('select private.turn_on_user(%L)', pg_temp.id(p_user)) $$;
create function pg_temp.signing_out(p_user text, p_session text) returns text language sql as $$
  select format('select private.sign_out_phone(%L, %L)', pg_temp.id(p_user), pg_temp.id(p_session)) $$;
create function pg_temp.sees(p_user text) returns text language sql as $$
  select format('select concat_ws('', '', name, email, role, array_to_string(branches, ''+''), cardinality(branch_ids), status, levels ->> ''loans'') from private.my_user(%L)', pg_temp.id(p_user)) $$;
create function pg_temp.phones(p_user text) returns text language sql as $$
  select format('select string_agg(right(id::text, 2) || '' '' || coalesce(device, ''-''), '', '' order by id) from private.phones_of(%L)', pg_temp.id(p_user)) $$;
create function pg_temp.sessions() returns text language sql as $$ select string_agg(right(id::text, 2), ' ' order by id) from private.session $$;
create function pg_temp.is_in(p_token text) returns text language sql as $$
  select pg_temp.as_person('ct_public', null, null, format('select levels ->> ''loans'' from private.who_is_it(''lender'', sha256(%L))', p_token)) $$;
create function pg_temp.lines() returns bigint language sql as $$ select count(*) from audit.entry $$;

-- Who may.
select is(pg_temp.manager(s), 'ONLY_THE_OWNER', 'a manager can''t: ' || s) from unnest(array[pg_temp.changing('0c', 'Cashier'), pg_temp.changing('0b', 'Cashier'),
  pg_temp.turning_off('0c'), pg_temp.turning_off('0b'), pg_temp.turning_off('0a'), pg_temp.signing_out('0c', 'f1')]) s;
select is(pg_temp.manager(pg_temp.sees('0c')), null, 'nor sees a user');
select is(pg_temp.manager(pg_temp.phones('0c')), null, 'nor their phones');
select is(pg_temp.as_person(r, null, null, s), 'permission denied for function ' || substring(s from 'private[.]([a-z_]+)'), r || ' can''t even ask')
from unnest(array['ct_public', 'ct_borrower', 'ct_staff', 'ct_worker']) r,
  unnest(array[pg_temp.changing('0c', 'Cashier'), pg_temp.turning_off('0c'), pg_temp.signing_out('0c', 'f1'), pg_temp.sees('0c'), pg_temp.phones('0c')]) s;
select is(pg_temp.ntinda(pg_temp.sees('0c')), null, 'another lender sees nobody');
select is(pg_temp.ntinda(pg_temp.phones('0c')), null, 'and no phone');
select is(pg_temp.ntinda(pg_temp.changing('0c', 'Cashier', '{b3}')), 'not_there', 'changes nobody');
select is(pg_temp.ntinda(pg_temp.turning_off('0c')), 'false', 'turns nobody off');
select is(pg_temp.ntinda(pg_temp.signing_out('0c', 'f1')), 'false', 'and signs nobody out');
select is(pg_temp.kato(pg_temp.changing('0a', 'Cashier')), 'not_there', 'the owner keeps their own role');
select is(pg_temp.kato(pg_temp.turning_off('0a')), 'false', 'can''t turn themselves off');
select is(pg_temp.kato(pg_temp.signing_out('0a', 'f4')), 'false', 'and has their own phones elsewhere');
select is(pg_temp.kato(pg_temp.sees('0a')), null, 'where they see themselves too');
select is(pg_temp.kato(pg_temp.changing('0e', 'Accountant')), 'not_there', 'who is invited isn''t changed');
select is(pg_temp.kato(pg_temp.turning_off('0e')), 'false', 'but cancelled');
select is(pg_temp.kato(pg_temp.sees('0e')), null, 'and has no page');
select is(pg_temp.sessions() || ' ' || pg_temp.lines(), 'f1 f2 f3 f4 0', 'none of this did anything');

-- One user.
select is(pg_temp.kato(pg_temp.sees('0c')), 'Moses Tugume, moses@example.com, Loan officer, Mbarara, 1, active, see', 'the owner sees who it is and what they can do');
select is(pg_temp.kato(pg_temp.phones('0c')), 'f1 Chrome on Android, f2 -', 'and where they are signed in');
update private.session set last_used_at = now() - interval '13 hours' where id = pg_temp.id('f2');
select is(pg_temp.kato(pg_temp.phones('0c')), 'f1 Chrome on Android', 'not where that ended by itself');
update private.session set last_used_at = now() where id = pg_temp.id('f2');

-- Another role or branch.
select is(pg_temp.is_in('moses phone'), 'see', 'a loan officer sees the loans');
select is(pg_temp.kato(pg_temp.changing('0c', 'Theirs')), 'no_such_role', 'not a role of another lender');
select is(pg_temp.kato(pg_temp.changing('0c', 'Checker')), 'no_such_role', 'nor of the other kind of plan');
select is(pg_temp.kato(pg_temp.changing('0c', 'Nothing')), 'no_such_role', 'nor none');
select is(pg_temp.kato(pg_temp.changing('0c', 'Cashier', b)), 'no_such_branch', 'not at ' || b) from unnest(array['{b3}', '{b1,b3}', '{}']) b;
select is(pg_temp.lines(), 0::bigint, 'and then nothing changed');
select is(pg_temp.kato(pg_temp.changing('0c', 'Loan officer')), 'changed', 'what they had already');
select is(pg_temp.lines(), 0::bigint, 'is no change');
select is(pg_temp.kato(pg_temp.changing('0c', 'Branch manager')), 'changed', 'another role');
select is(pg_temp.is_in('moses phone'), 'change', 'works on the next request, with the same token');
select results_eq('select user_id, about_id, action, old, new from audit.entry',
  $$values (pg_temp.id('0a'), pg_temp.id('0c'), 'user_changed', '{"role": "Loan officer"}'::jsonb, '{"role": "Branch manager"}'::jsonb)$$, 'and is written down, only what changed');
select is(pg_temp.kato(pg_temp.changing('0c', 'Branch manager', '{b2,b1,b2}')), 'changed', 'a second branch');
select results_eq($$select old, new from audit.entry where new ? 'branches'$$,
  $$values ('{"branches": ["Mbarara"]}'::jsonb, '{"branches": ["Ishaka", "Mbarara"]}'::jsonb)$$, 'with both lists in the record');
select is(pg_temp.kato(pg_temp.changing('0c', 'Branch manager', '{b2}')), 'changed', 'or another one instead');
select is(pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0c'), 'select string_agg(name, '' '') from app.branch'), 'Ishaka', 'they see only that branch from then on');
update app.user set all_branches = true where id = pg_temp.id('0c');
select is(pg_temp.kato(pg_temp.changing('0c', 'Branch manager', '{b1}')), 'changed', 'who had all of them');
select results_eq($$select old, new from audit.entry where old ->> 'branches' = 'all'$$,
  $$values ('{"branches": "all"}'::jsonb, '{"branches": ["Mbarara"]}'::jsonb)$$, 'which the record says');
select is(private.branches_of(pg_temp.id('0c')), array['Mbarara'], 'has only this one then');

update app.user set all_branches = true where id = pg_temp.id('0c');
select is(pg_temp.kato(pg_temp.changing('0c', 'Branch manager', '{b1,b2}')), 'changed', 'who has all of them and gets the same ones');
select is(private.branches_of(pg_temp.id('0c')), null, 'keeps all, also later ones');
update app.user set all_branches = false, role_id = pg_temp.role('Checker') where id = pg_temp.id('0c');
select is(pg_temp.kato(pg_temp.changing('0c', 'Checker', '{b2}')), 'changed', 'who has a role that the plan lost can still change branch');
update app.user set role_id = pg_temp.role('Branch manager') where id = pg_temp.id('0c');
select pg_temp.kato(pg_temp.changing('0c', 'Branch manager', '{b1}'));

-- Paused.
update app.user set status = 'paused' where id = pg_temp.id('0b');
select is(pg_temp.kato(pg_temp.changing('0b', 'Cashier', '{b2}')), 'changed', 'who is paused can be changed');
select is(pg_temp.kato(pg_temp.turning_off('0b')), 'true', 'and turned off');
select is((select status from app.user where id = pg_temp.id('0b')), 'off', 'for good');
update app.user set status = 'active' where id = pg_temp.id('0b');
insert into private.session (id, token_hash, user_id, device) values (pg_temp.id('f3'), sha256('grace'), pg_temp.id('0b'), 'Safari on iPhone');

-- One phone.
select is(pg_temp.kato(pg_temp.signing_out('0c', 'f3')), 'false', 'a phone of someone else stays');
select is(pg_temp.kato(pg_temp.signing_out('0c', 'f1')), 'true', 'one of theirs');
select is(pg_temp.is_in('moses phone'), null, 'is out');
select is(pg_temp.is_in('moses laptop'), 'change', 'and the other one isn''t');
select is(pg_temp.kato(pg_temp.signing_out('0c', 'f1')), 'false', 'the second time there is none');
select results_eq($$select about_id, old from audit.entry where action = 'user_phone_signed_out'$$, $$values (pg_temp.id('0c'), '{"device": "Chrome on Android"}'::jsonb)$$, 'it is written down once');

-- Access off.
insert into private.session (token_hash, user_id) values (sha256('moses new phone'), pg_temp.id('0c'));
create function pg_temp.places() returns text language sql as $$ select pg_temp.kato('select used from private.my_places()') $$;
select is(pg_temp.places(), '4', 'four places are taken');
select is(pg_temp.kato(pg_temp.turning_off('0c')), 'true', 'the owner turns someone off');
select is(pg_temp.is_in(t), null, 'who is out: ' || t) from unnest(array['moses laptop', 'moses new phone']) t;
select is(pg_temp.sessions(), 'f3 f4', 'nobody else is');
select is(pg_temp.places(), '3', 'the place is free');
select is(private.start_session('lender', pg_temp.id('0c'), sha256('back')), false, 'and they don''t get in again');
select results_eq($$select user_id, about_id from audit.entry where action = 'user_turned_off' and about_id = pg_temp.id('0c')$$, $$values (pg_temp.id('0a'), pg_temp.id('0c'))$$, 'it is written down');
select is(pg_temp.kato(pg_temp.sees('0c')), 'Moses Tugume, moses@example.com, Branch manager, Mbarara, 1, off, change', 'their name stays');
select is(pg_temp.kato(pg_temp.turning_off('0c')), 'false', 'a second time there is nothing to do');
select is(pg_temp.kato(pg_temp.changing('0c', 'Cashier')), 'changed', 'but they can get another role');
select is(pg_temp.kato(pg_temp.sees('0c')), 'Moses Tugume, moses@example.com, Cashier, Mbarara, 1, off, see', 'and stay off');
select is(pg_temp.sessions() || ' ' || pg_temp.places(), 'f3 f4 3', 'without a session or a place');
select is(pg_temp.kato(pg_temp.changing('0c', 'Branch manager')), 'changed', 'and have it back');

-- Access on again.
select is(pg_temp.manager(pg_temp.turning_on('0c')), 'ONLY_THE_OWNER', 'a manager turns nobody on');
select is(pg_temp.as_person(r, null, null, pg_temp.turning_on('0c')), 'permission denied for function turn_on_user', r || ' can''t even ask')
from unnest(array['ct_public', 'ct_borrower', 'ct_staff', 'ct_worker']) r;
select is(pg_temp.ntinda(pg_temp.turning_on('0c')), 'not_there', 'nor another lender');
select is(pg_temp.kato(pg_temp.turning_on(u)), 'not_there', 'who isn''t off stays as they are: ' || u) from unnest(array['0a', '0b', '0e']) u;
update app.user set status = 'paused' where id = pg_temp.id('0b');
select is(pg_temp.kato(pg_temp.turning_on('0b')), 'not_there', 'also who is paused');
update app.user set status = 'active' where id = pg_temp.id('0b');
insert into app.user (company_id, role_id, status, name, email)
select pg_temp.id('01'), pg_temp.role('Cashier'), 'invited', 'Someone', 'someone' || n || '@example.com' from generate_series(1, 3) n;
select is(pg_temp.kato(pg_temp.turning_on('0c')), 'full', 'without a free place it isn''t done');
select is((select status from app.user where id = pg_temp.id('0c')), 'off', 'and they stay off');
select is((select count(*) from audit.entry where action = 'user_turned_on'), 0::bigint, 'none of this is in the record');
delete from app.user where name = 'Someone' and email <> 'someone1@example.com' and email <> 'someone2@example.com';
select is(pg_temp.kato(pg_temp.turning_on('0c')), 'on', 'the last place is enough');
select is(pg_temp.places(), '6', 'and is taken');
select is(pg_temp.kato(pg_temp.sees('0c')), 'Moses Tugume, moses@example.com, Branch manager, Mbarara, 1, active, change', 'they have what they had');
select is(pg_temp.is_in(t), null, 'no session comes back: ' || t) from unnest(array['moses laptop', 'moses new phone']) t;
select results_eq($$select user_id, about_id from audit.entry where action = 'user_turned_on'$$, $$values (pg_temp.id('0a'), pg_temp.id('0c'))$$, 'it is written down once');
select is(pg_temp.kato(pg_temp.turning_on('0c')), 'not_there', 'a second time there is nothing to do');
select is(private.start_session('lender', pg_temp.id('0c'), sha256('moses again')), true, 'they get in again');
select is(pg_temp.is_in('moses again'), 'change', 'and work');

-- What a session was made with.
select set_config('ct.device', 'Firefox on Windows', true);
select is(private.start_session('lender', pg_temp.id('0b'), sha256('grace laptop')), true, 'a new session');
select is((select device from private.session where token_hash = sha256('grace laptop')), 'Firefox on Windows', 'says on what');
select throws_ok($$update private.session set device = 'Mozilla/5.0 (X11)'$$, '23514', null, 'and never what a browser says of itself');

select * from finish();
rollback;
