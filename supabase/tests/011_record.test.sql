-- The record: who reads it, that it only grows, what can't get in, and that no change goes without it.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(106);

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

insert into app.company (id, legal_name) values (pg_temp.id('01'), 'Kato Quick Loans'), (pg_temp.id('02'), 'Ntinda Small Loans');
insert into app.branch (id, company_id, name) values (pg_temp.id('b1'), pg_temp.id('01'), 'Mbarara'), (pg_temp.id('b3'), pg_temp.id('02'), 'Kampala');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  (pg_temp.id('0a'), pg_temp.id('01'), true, true, 'active', 'Brian Kato', 'brian@example.com'),
  (pg_temp.id('0d'), pg_temp.id('02'), true, true, 'active', 'Ritah Nankya', 'ritah@example.com');
insert into app.user (id, company_id, role_id, status, name, email)
select pg_temp.id('0b'), pg_temp.id('01'), id, 'active', 'Patience Atuhaire', 'patience@example.com' from app.role where name = 'Cashier';
insert into app.staff_user (id, role_id, status, name, email)
select pg_temp.id(p.id), r.id, p.status, p.name, p.name || '@example.com'
from (values ('e1', 'Main admin', 'active', 'sarah'), ('e2', 'Finance officer', 'active', 'peace'), ('e3', 'Viewer', 'active', 'joel'),
  ('e4', 'Support', 'invited', 'isaac')) p (id, role, status, name) join app.staff_role r on r.name = p.role;
insert into audit.kind (action, about, fields) values ('sample_changed', 'company', '{name,amount,branches}');

create function pg_temp.owner(p_sql text) returns text language sql as $$
  select pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0a'), p_sql) $$;
create function pg_temp.cashier(p_sql text) returns text language sql as $$
  select pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0b'), p_sql) $$;
create function pg_temp.other(p_sql text) returns text language sql as $$
  select pg_temp.as_person('ct_lender', pg_temp.id('02'), pg_temp.id('0d'), p_sql) $$;
create function pg_temp.staff(p_who text, p_sql text) returns text language sql as $$
  select pg_temp.as_person('ct_staff', null, pg_temp.id(p_who), p_sql) $$;
create function pg_temp.writes(p_values text) returns text language sql as $$
  select format($q$select private.write_down('sample_changed', '6f1e1c1e-0000-4000-8000-000000000001', %s)$q$, p_values) $$;

-- Writing.
select is(pg_temp.cashier(pg_temp.writes($$'{"name": "A", "amount": 500000}', '{"name": "B", "amount": 400000}', 'wrong amount',
  '6f1e1c1e-0000-4000-8000-0000000000b1'$$)), '', 'a user writes a line');
select results_eq(
  'select company_id, branch_id, user_id, staff_user_id, action, about_id, old, new, reason, at from audit.entry',
  $$select pg_temp.id('01'), pg_temp.id('b1'), pg_temp.id('0b'), null::uuid, 'sample_changed', pg_temp.id('01'),
    '{"name": "A", "amount": 500000}'::jsonb, '{"name": "B", "amount": 400000}'::jsonb, 'wrong amount', now()$$,
  'with who, when, what, before, after and why');
select is(pg_temp.staff('e2', pg_temp.writes($$null, '{"branches": ["x", "y"]}'$$)), '', 'and staff write theirs');
select is((select company_id is null and user_id is null and staff_user_id = pg_temp.id('e2') from audit.entry where staff_user_id is not null), true, 'with their name');
select is(pg_temp.as_person('ct_lender', null, null, pg_temp.writes('null')), 'NOBODY_IS_SIGNED_IN', 'nobody without a name');
select matches(pg_temp.as_person('ct_lender', pg_temp.id('02'), pg_temp.id('0a'), pg_temp.writes('null')), 'foreign key', 'nor in another lender''s name');
select matches(pg_temp.owner(pg_temp.writes($$null, null, null, '6f1e1c1e-0000-4000-8000-0000000000b3'$$)), 'foreign key', 'nor for another lender''s branch');
select is_empty(
  $$select r from unnest(array['ct_public', 'ct_borrower', 'ct_worker', 'credteller_api']) r
    where has_function_privilege(r, 'private.write_down(text,uuid,jsonb,jsonb,text,uuid)', 'execute')$$, 'nobody else writes');
select is_empty(
  $$select r from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r
    where has_function_privilege(r, 'private.put_entry(uuid,uuid,uuid,text,uuid,jsonb,jsonb,text,uuid)', 'execute')$$, 'and nobody in a name that they choose');

-- Where it came from.
select is((select count(ip) from audit.entry), 0::bigint, 'without an address the line is written all the same');
select set_config('ct.visitor', a, true), pg_temp.other(pg_temp.writes('null')) from unnest(array['203.0.113.9', '2001:db8:1:2::/64']) a;
select results_eq($$select ip from audit.entry where company_id = pg_temp.id('02') order by ip$$,
  array['203.0.113.9', '2001:db8:1:2::/64']::inet[], 'the internet address of the request is in it');
select set_config('ct.visitor', '', true);
select is(pg_temp.owner(format('select count(*) from audit.entry where company_id = %L', pg_temp.id('02'))), '0', 'and another lender doesn''t see that line');

-- What can't get in.
select is(pg_temp.owner(pg_temp.writes(format('%L', bad))), 'NOT_A_NAMED_FIELD', format('not %s', bad))
from unnest(array['{"password": "x"}', '{"name": "A", "code": "123456"}', '{"name": {"token": "x"}}', '{"branches": [{"nin": "x"}]}',
  '{"branches": [["x"]]}', format('{"name": "%s"}', repeat('x', 2001))]) bad;
select is(pg_temp.owner(pg_temp.writes($$null, '{"password": "x"}'$$)), 'NOT_A_NAMED_FIELD', 'nor as the new value');
select is(pg_temp.owner(pg_temp.writes($$'["x"]'$$)), 'NOT_FIELDS', 'nor without the name of a field');
select is(pg_temp.owner($$select private.write_down('made_up', '6f1e1c1e-0000-4000-8000-000000000001')$$), 'NO_SUCH_KIND', 'nor a kind that nobody made');
select throws_ok(format('insert into audit.kind values (''x'', ''y'', array[''name'', %L])', bad), '23514', null, format('and no kind names "%s"', bad))
from unnest(array['password', 'code', 'sign_in_code', 'token_hash', 'nin', 'NIN', 'secret', 'pin', 'api_key', 'passphrase', 'pass', 'passwordHash', 'new-password',
  'cookie', 'totp', 'pins', 'nins', 'national_id', 'id_number', 'hashed', 'x,password', 'a b', '', null]) bad;
select lives_ok($$insert into audit.kind values ('fine', 'y', '{opening_hours,evening,shipping}')$$, 'a word that only looks like it is fine');
select is(pg_temp.owner(pg_temp.writes($$'{"name": "CM12345678ABCD"}', '{"name": "x\ncf 1234 5678 abcd y"}', 'For cm12345678abcd.'$$)), '', 'a NIN in the text');
select results_eq($$select old ->> 'name', new ->> 'name', reason from audit.entry where reason like 'For%'$$,
  $$values ('(NIN)', E'x\n(NIN) y', 'For (NIN).')$$, 'isn''t kept');
select is(private.without_nin(t), '(NIN)', format('nor typed as %L', t))
from unnest(array['CM  12345678ABCD', 'CM 1234.5678.ABCD', 'cm1234/5678/abcd', E'CM\u00a012345678ABCD', E'CM1234\n5678ABCD', 'CM12A45678ABCD', 'C M 12345678ABCD',
  'PM12345678ABCD', 'PF9001234567AB', 'CM9001A23456BC', 'cfa012345678ab']) t;
select is(pg_temp.owner(pg_temp.writes(format('%L', jsonb_build_object('name', E'\x1cF12345678ABCD', 'branches',
  jsonb_build_array('cf123456-7890-4abc-8def-001122334455', 'CM12345678ABCD', 5))))), '', 'a list, and a character that JSON writes in another way');
select results_eq($$select old from audit.entry where old ? 'branches'$$,
  $$select jsonb_build_object('name', E'\x1cF12345678ABCD', 'branches', jsonb_build_array('cf123456-7890-4abc-8def-001122334455', '(NIN)', 5))$$,
  'each value by itself, in its order, and ids stay');
select is(pg_temp.owner(pg_temp.writes(format('null, null, %L', bad))), 'NOT_A_LINE', 'a reason of ' || length(bad)) from unnest(array['', '  ', repeat('x', 501)]) bad;
select is(private.without_nin(t), t, 'and this stays: ' || t)
from unnest(array['UGX 1,500,000 for 12345678', '6f1e1c1e-0000-4000-8000-cf1234567890', 'cf123456-7890-4abc-8def-001122334455', 'abcf1234-5678-4abc-8def-001122334455', 'cm long words stay here']) t;

-- Reading.
select is(pg_temp.owner('select count(*) from audit.entry'), '3', 'the owner sees what was done in their business');
select is(pg_temp.cashier('select count(*) from audit.entry'), '0', 'a cashier nothing, not even their own');
select is(pg_temp.other('select count(*) from audit.entry'), '2', 'another lender only their own');
select is(pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0d'), 'select count(*) from audit.entry'), '0', 'whatever the request says');
select is(pg_temp.as_person('ct_lender', pg_temp.id('01'), null, 'select count(*) from audit.entry'), '0', 'nor who isn''t signed in');
select is(pg_temp.staff(who, 'select count(*) from audit.entry'), sees, 'staff ' || who || ' see ' || sees)
from (values ('e1', '1'), ('e2', '0'), ('e3', '1'), ('e4', '0'), ('0a', '0')) t (who, sees);
update app.user set status = 'invited' where id = pg_temp.id('0a');
select is(pg_temp.owner('select count(*) from audit.entry'), '0', 'nor an owner who isn''t active');
update app.user set status = 'active' where id = pg_temp.id('0a');
update app.staff_user set status = 'off' where id = pg_temp.id('e1');
select is(pg_temp.staff('e1', 'select count(*) from audit.entry'), '0', 'nor a main admin who was turned off');
update app.staff_user set status = 'active' where id = pg_temp.id('e1');
select matches(pg_temp.as_person(r, null, null, 'select count(*) from audit.entry'), 'permission denied', r || ' can''t ask')
from unnest(array['ct_public', 'ct_borrower', 'ct_worker', 'credteller_api']) r;
select matches(pg_temp.owner('select count(*) from audit.kind'), 'permission denied', 'and nobody reads the kinds');

-- It only grows.
select is_empty(
  $$select r || ' ' || t || ' ' || p from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r,
      unnest(array['audit.entry', 'audit.kind']) t, unnest(array['insert', 'update', 'delete', 'truncate', 'trigger']) p
    where has_table_privilege(r, t, p) or (p in ('insert', 'update') and has_any_column_privilege(r, t, p))$$,
  'nobody writes in the table itself');
select throws_ok(q, 'P0001', 'NOT_ALLOWED', 'not even who keeps the database: ' || q)
from unnest(array['update audit.entry set reason = null', 'delete from audit.entry', 'truncate audit.entry']) q;

-- No change without it.
create function private.sample_change(p_name text) returns void language sql security definer set search_path = ''
as $$ update app.company set legal_name = p_name where id = private.company_id() $$;
grant execute on function private.sample_change(text) to ct_lender;
select is(pg_temp.owner($$select private.sample_change('Forgotten')$$), 'NOT_WRITTEN_DOWN', 'a change that isn''t written down is refused');
select is((select legal_name::text from app.company where id = pg_temp.id('01')), 'Kato Quick Loans', 'and undone');
select is(pg_temp.owner($$select private.write_down('sample_changed', private.company_id()), private.sample_change('Written')$$), '', 'with its line it stays');
select is((select legal_name::text from app.company where id = pg_temp.id('01')), 'Written', 'as it was asked');

create function private.sample_half() returns void language plpgsql set search_path = ''
as $$
begin
  perform private.sample_change('Half');
  begin
    perform private.write_down('sample_changed', private.company_id());
    raise exception 'x';
  exception when raise_exception then null;
  end;
end;
$$;
grant execute on function private.sample_half() to ct_lender;
select is(pg_temp.owner('select private.sample_half()'), 'NOT_WRITTEN_DOWN', 'a line that was undone doesn''t count');

create function private.sample_password() returns void language sql security definer set search_path = ''
as $$ insert into private.password (staff_user_id, hash) select u.id, 'argon2$argon2id$x' from app.staff_user u where u.status = 'invited' $$;
grant execute on function private.sample_password() to ct_staff;
select is(pg_temp.staff('e1', 'select private.sample_password()'), 'NOT_WRITTEN_DOWN', 'also a password that writes no line by itself');

-- What people do to their own account.
create function pg_temp.last_did(p_who text) returns text language sql as $$
  select string_agg(action, ',' order by action) from audit.entry
  where about_id = pg_temp.id(p_who) and coalesce(user_id, staff_user_id) = about_id $$;
insert into private.password (user_id, hash) values (pg_temp.id('0b'), 'argon2$argon2id$x');
select is(pg_temp.last_did('0b'), 'user_new_password', 'a new password of a user');
insert into private.password (staff_user_id, hash) values (pg_temp.id('e2'), 'argon2$argon2id$x'), (pg_temp.id('e4'), 'argon2$argon2id$x');
select is(pg_temp.last_did('e2'), 'staff_new_password', 'and of staff');
select is(pg_temp.last_did('e4'), null, 'the first one is a part of joining');
update app.staff_user set status = 'active' where id = pg_temp.id('e4');
select is(pg_temp.last_did('e4'), 'staff_joined', 'which has its own line');
update app.staff_user set status = 'off' where id = pg_temp.id('e4');
update app.staff_user set status = 'active' where id = pg_temp.id('e4');
select is(pg_temp.last_did('e4'), 'staff_joined', 'and being turned on again isn''t joining');
insert into private.authenticator (staff_user_id, secret_id, challenge_id) values (pg_temp.id('e1'), gen_random_uuid(), gen_random_uuid());
select is(pg_temp.last_did('e1'), null, 'an app that nobody proved is nothing yet');
update private.authenticator set proven_at = now() where staff_user_id = pg_temp.id('e1');
select is(pg_temp.last_did('e1'), 'staff_new_app', 'and then it is');
create function private.sample_removal() returns void language sql security definer set search_path = '' as $$ delete from private.authenticator $$;
grant execute on function private.sample_removal() to ct_staff;
select is(pg_temp.staff('e1', 'select private.sample_removal()'), 'NOT_WRITTEN_DOWN', 'nobody takes it away without a line');
update app.staff_user set status = 'off' where id = pg_temp.id('e2');
update private.password set hash = 'argon2$argon2id$y' where staff_user_id = pg_temp.id('e2');
select is(pg_temp.last_did('e2'), 'staff_new_password,staff_new_password', 'a new password at the moment of being turned off has a line too');
select is_empty($$select 1 from audit.entry where row_to_json(entry)::text like '%argon2%'$$, 'no password is in it');

select * from finish();
rollback;
