-- A main admin whose phone is lost, another phone, and new codes to write down: who may, and what ends with the app.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(132);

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
  perform pg_catalog.set_config('ct.session_id', coalesce((select min(s.id::text) from private.session s where s.staff_user_id = p_actor), ''), true);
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
create function pg_temp.staff(p_who text, p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_staff', null, pg_temp.id(p_who), p_sql) $$;
create function pg_temp.visitor(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_public', null, null, p_sql) $$;

insert into app.staff_user (id, role_id, status, name, email)
select pg_temp.id(p.id), r.id, p.status, p.name, p.email from (values
  ('a1', 'Main admin', 'active', 'Sarah Nambi', 'sarah@example.com'), ('a2', 'Main admin', 'active', 'Gloria Atim', 'gloria@example.com'),
  ('a3', 'Finance officer', 'active', 'Peace Akello', 'peace@example.com'), ('a4', 'Main admin', 'off', 'David Ssali', 'david@example.com'),
  ('a5', 'Main admin', 'invited', 'Isaac Opio', 'isaac@example.com')) p (id, role, status, name, email) join app.staff_role r on r.name = p.role;
insert into app.company (id, legal_name) values (pg_temp.id('01'), 'Kato Quick Loans');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  (pg_temp.id('0a'), pg_temp.id('01'), true, true, 'active', 'Brian Kato', 'brian@example.com');
insert into private.password (id, staff_user_id, hash) values (pg_temp.id('f2'), pg_temp.id('a2'), 'argon2$argon2id$gloria');
-- She used it with her app since.
update private.password set set_at = now() - interval '9 days';
insert into private.last_staff_sign_in (staff_user_id, at) values (pg_temp.id('a2'), now() - interval '1 day');

-- Each has an app that works, eight codes and two sessions.
create function pg_temp.new_app(p_who text) returns void language sql as $$
  insert into private.authenticator (staff_user_id, secret_id, challenge_id, proven_at)
  values (pg_temp.id(p_who), vault.create_secret(encode('12345678901234567890', 'hex'), 'authenticator ' || p_who), pg_temp.id(p_who), now());
  select private.new_spare_codes(pg_temp.id(p_who));
  insert into private.session (token_hash, staff_user_id) values (sha256(convert_to(p_who || ' 1 ' || random(), 'UTF8')), pg_temp.id(p_who)),
    (sha256(convert_to(p_who || ' 2 ' || random(), 'UTF8')), pg_temp.id(p_who)) $$;
select pg_temp.new_app(p) from unnest(array['a1', 'a2', 'a4']) p;
-- "app codes sessions secrets"
create function pg_temp.has(p_who text) returns text language sql as $$
  select concat_ws(' ', (select count(*) from private.authenticator where staff_user_id = pg_temp.id(p_who)), (select count(*) from private.spare_code where staff_user_id = pg_temp.id(p_who)),
    (select count(*) from private.session where staff_user_id = pg_temp.id(p_who)), (select count(*) from vault.secrets where name = 'authenticator ' || p_who)) $$;
create function pg_temp.taking(p_who text, p_reason text default 'The phone was stolen.') returns text language sql as $$
  select format('select private.take_app_away(%L, %L)', pg_temp.id(p_who), p_reason) $$;
create function pg_temp.told() returns text language sql as $$ select string_agg(kind || ' ' || sent_to, ', ' order by kind, sent_to) from private.message $$;
-- Without the line of the made-up password.
create function pg_temp.lines() returns bigint language sql as $$ select count(*) from audit.entry where action <> 'staff_new_password' $$;
create function pg_temp.start(p_browser text) returns text language sql as $$
  select pg_temp.visitor(format('select state from private.start_challenge(''staff'', ''sign_in'', ''gloria@example.com'', repeat(''a'', 64), array[%L]::uuid[], %L, null)', pg_temp.id('f2'),
    sha256(convert_to(p_browser, 'UTF8')))) $$;
-- Someone who only reads that email: what comes after a code for a new password, and after the new password.
create function pg_temp.forgot(p_browser text, p_email text) returns text language plpgsql as $$
declare
  v_browser bytea := sha256(convert_to(p_browser, 'UTF8'));
begin
  perform pg_temp.visitor(format('select state from private.start_challenge(''staff'', ''new_password'', %L, repeat(''b'', 64), ''{}'', %L, null)', p_email, v_browser));
  update private.login_challenge set step = 'proven', created_at = clock_timestamp() where browser_hash = v_browser; -- the code was right
  return pg_temp.visitor(format('select next_step from private.set_new_password(''staff'', %L, ''argon2$argon2id$new'', %L)', v_browser, sha256(convert_to('new ' || p_browser, 'UTF8'))));
end;
$$;
create function pg_temp.typing(p_browser text, p_typed text) returns text language sql as $$
  select pg_temp.visitor(format('select state from private.try_app(%L, %L, %L)', sha256(convert_to(p_browser, 'UTF8')), p_typed, sha256(convert_to('session ' || p_browser, 'UTF8')))) $$;

-- Who may.
select is(pg_temp.staff(w, s), 'ONLY_A_MAIN_ADMIN', w || ' can''t: ' || s) from unnest(array['a3', 'a4', 'a5', '99']) w,
  unnest(array[pg_temp.taking('a1'), 'select private.other_phone()', 'select private.my_new_codes()', 'select private.saw_my_codes(''x'')']) s;
select is(pg_temp.as_person('ct_staff', null, null, s), 'ONLY_A_MAIN_ADMIN', 'nor who is signed out: ' || s)
from unnest(array[pg_temp.taking('a1'), 'select private.other_phone()', 'select private.my_new_codes()', 'select private.saw_my_codes(''x'')']) s;
select is(pg_temp.staff('a3', 'select codes_left from private.my_app()'), null, 'nor is anyone else told anything');
select is(pg_temp.as_person(r, c, a, s), 'permission denied for function ' || substring(s from 'private[.]([a-z_]+)'), r || ' can''t even ask: ' || s)
from (values ('ct_public', null::uuid, null::uuid), ('ct_borrower', null, null), ('ct_worker', null, null), ('ct_lender', pg_temp.id('01'), pg_temp.id('0a'))) p (r, c, a),
  unnest(array[pg_temp.taking('a1'), 'select private.other_phone()', 'select private.my_new_codes()', 'select private.saw_my_codes(''x'')', 'select codes_left from private.my_app()']) s;
select ok(not has_function_privilege(r, f, 'execute'), r || ' can''t run ' || f)
from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r, unnest(array['private.drop_app(uuid)', 'private.app_is_lost(text, text)', 'private.may_choose_password(text, text)']) f;

-- What isn't done.
select is(pg_temp.staff('a1', pg_temp.taking('a2', r)), 'NO_REASON', 'taking it away needs a reason') from unnest(array[null, ' ']) r;
select is(pg_temp.staff('a1', pg_temp.taking(w)), 'not_there', 'not of ' || w) from unnest(array['a1', 'a3', 'a5', '99']) w;
select is(pg_temp.staff('a1', 'select private.take_app_away(null, ''Lost.'')'), 'not_there', 'nor of nobody');
select is(pg_temp.has('a1') || ', ' || pg_temp.has('a2') || ', ' || pg_temp.lines(), '1 8 2 1, 1 8 2 1, 0', 'none of this did anything');

-- Another main admin takes it away, while someone is half way in with that app.
select is(pg_temp.start('b1'), 'app', 'Gloria''s phone is asked for');
create temp table written as select (private.new_spare_codes(pg_temp.id('a2')))[1] as code;
select is(pg_temp.staff('a1', 'select concat_ws('' '', name, has_app) from private.staff_member(' || quote_literal(pg_temp.id('a2')) || ')'), 'Gloria Atim t', 'her page says that she has an app');
select is(pg_temp.staff('a1', pg_temp.taking('a2')), 'gone', 'another main admin takes it away');
select is(pg_temp.has('a2'), '0 0 0 0', 'with her codes, her sessions, and the secret in the vault');
select is(pg_temp.has('a1'), '1 8 2 1', 'and nothing of anyone else');
select is(pg_temp.typing('b1', (select code from written)), 'ended', 'who was half way in starts again');
select is(pg_temp.start('b2'), 'code', 'from now on there is a code by email after the password');
select is(pg_temp.typing('b2', c), 'ended', 'and no code of an app or from paper gets anyone in') from (select code from written union all select '123456') v (c);
select results_eq('select staff_user_id, about_id, action, reason from audit.entry where action <> ''staff_new_password''', $$values (pg_temp.id('a1'), pg_temp.id('a2'), 'staff_app_taken_away', 'The phone was stolen.')$$, 'it is written down');
select results_eq($$select kind, sent_to, names from private.message where kind <> 'staff_sign_in_code'$$,
  $$values ('staff_app_taken_away', 'gloria@example.com', '{"person": "Gloria Atim", "role": "Main admin"}'::jsonb)$$, 'she gets an email, without the reason');
select is(pg_temp.staff('a1', pg_temp.taking('a2')), 'not_there', 'a second time there is none');
select is(pg_temp.staff('a1', 'select concat_ws('' '', name, has_app) from private.staff_member(' || quote_literal(pg_temp.id('a2')) || ')'), 'Gloria Atim f', 'and her page says so');
select is(pg_temp.forgot('b3', 'gloria@example.com'), 'ended', 'whoever only reads her email can''t choose a password');
select is((select id from private.password where staff_user_id = pg_temp.id('a2')), pg_temp.id('f2'), 'hers is still the one that it was');
select is(pg_temp.start('b4'), 'code', 'and lets her go on to a code by email');
delete from private.message;
select is(pg_temp.staff('a1', pg_temp.taking('a4')) || ' ' || pg_temp.has('a4'), 'gone 0 0 0 0', 'also of who is off');
select is(pg_temp.told(), null, 'who gets no email');

-- Oneself.
select is(pg_temp.staff('a1', 'select concat_ws('' '', codes_left, main_admins) from private.my_app()'), '8 2', 'Sarah has eight codes, and two main admins can sign in');
select is(pg_temp.staff('a1', 'select codes_seen from private.my_app()'), 'false', 'nobody knows yet whether she saw them');
select is(pg_temp.staff('a1', 'select private.saw_my_codes(''x'')'), 'false', 'that doesn''t count without one of them');
create temp table hers as select unnest(private.new_spare_codes(pg_temp.id('a1'))) as code;
select is(pg_temp.staff('a1', format('select private.saw_my_codes(%L)', (select code from hers limit 1))), 'true', 'she says so');
select is(pg_temp.has('a1'), '1 8 2 1', 'and it isn''t used up');
select is(pg_temp.staff('a1', 'select codes_seen from private.my_app()'), 'true', 'and it is known');
create temp table old_codes as select code_hash from private.spare_code where staff_user_id = pg_temp.id('a1');
select is(pg_temp.staff('a1', 'select cardinality(private.my_new_codes())'), '8', 'she makes new ones');
select is((select count(*) from private.spare_code where staff_user_id = pg_temp.id('a1') and code_hash not in (select code_hash from old_codes)) || ' ' || pg_temp.has('a1'), '8 1 8 2 1', 'and the old ones are gone');
select is(pg_temp.staff('a1', 'select codes_seen from private.my_app()'), 'false', 'whether she saw these isn''t known');
select is(pg_temp.staff('a1', format('select private.saw_my_codes(%L)', (select code from hers limit 1))), 'false', 'and the ones of before don''t count for them');
select is(pg_temp.staff('a1', 'select cardinality(private.my_new_codes())'), '8', 'she makes others again');
select is(pg_temp.told(), 'staff_new_codes sarah@example.com', 'one email in an hour says so, in case it wasn''t her');
delete from private.message;
delete from private.spare_code where staff_user_id = pg_temp.id('a1');
select is(pg_temp.staff('a1', 'select codes_left from private.my_app()'), '0', 'when none are left it says so');
update private.session set confirmed_at = now() - interval '11 minutes' where staff_user_id = pg_temp.id('a1');
select is(pg_temp.staff('a1', 'select private.other_phone()') || ' ' || pg_temp.has('a1'), 'not_there 1 0 2 1', 'nothing ends for a session that has to show who it is first');
update private.session set confirmed_at = now();
select is(pg_temp.staff('a1', 'select private.other_phone()'), 'gone', 'she takes another phone');
select is(pg_temp.has('a1'), '0 0 0 0', 'and is signed out until it is set up');
select is(pg_temp.told(), 'staff_other_phone sarah@example.com', 'an email says so, in case it wasn''t her');
select is(pg_temp.staff('a1', 'select coalesce(cardinality(private.my_new_codes())::text, ''none'')'), 'none', 'without an app there are no codes');
select is(pg_temp.staff('a1', 'select private.saw_my_codes(''x'')'), 'false', 'nor were any seen');
insert into private.authenticator (staff_user_id, secret_id, challenge_id) values (pg_temp.id('a1'), gen_random_uuid(), gen_random_uuid());
select is(pg_temp.staff('a1', s), 'none', 'nor with one that isn''t set up yet: ' || s) from unnest(array[
  'select coalesce(cardinality(private.my_new_codes())::text, ''none'')', 'select case when private.saw_my_codes(''x'') then ''seen'' else ''none'' end']) s;
delete from private.authenticator where staff_user_id = pg_temp.id('a1');
select is(pg_temp.staff('a1', 'select private.other_phone()'), 'not_there', 'and nothing to change');
select is((select string_agg(action, ' ' order by action) from audit.entry where staff_user_id = pg_temp.id('a1') and about_id = pg_temp.id('a1')), 'staff_new_codes staff_new_codes staff_other_phone', 'each is written down');

-- When nobody else can. Whoever keeps the database is nobody here.
select set_config('ct.actor_id', '', true), set_config('ct.session_id', '', true);
select pg_temp.new_app(p) from unnest(array['a1', 'a3', 'a4']) p;
delete from private.message;
select is(private.app_is_lost(e, 'Lost the phone and the codes.'), false, 'not for ' || e) from unnest(array['peace@example.com', 'david@example.com', 'brian@example.com', 'nobody@example.com']) e;
select is(pg_temp.has(w), '1 8 2 1', 'and nothing of ' || w || ' ended') from unnest(array['a3', 'a4']) w;
select throws_ok('select private.app_is_lost(''sarah@example.com'', '' '')', '22023', 'NO_REASON', 'nor without a reason');
select is(private.app_is_lost(' Sarah@example.com', 'Lost the phone and the codes.'), true, 'whoever keeps the database ends an app');
select is(pg_temp.has('a1') || ' ' || pg_temp.told(), '0 0 0 0 staff_app_taken_away sarah@example.com', 'as another main admin would');
select is((select count(*) from audit.entry where action = 'staff_app_taken_away' and staff_user_id = about_id and reason = 'Lost the phone and the codes.'), 1::bigint, 'with a line in the record');
select throws_ok('select private.may_choose_password(''gloria@example.com'', '' '')', '22023', 'NO_REASON', 'a new password needs a reason too');
select is(private.may_choose_password(e, 'Forgot it too.'), false, 'nothing to allow for ' || e) from unnest(array['peace@example.com', 'david@example.com', 'nobody@example.com']) e;
select is(private.may_choose_password('Gloria@example.com', 'Forgot it too.'), true, 'for who forgot the password too');
select is(pg_temp.forgot('b5', 'gloria@example.com'), 'set_up_app', 'who then chooses one, and sets up an app');
select is((select count(*) from audit.entry where action = 'staff_may_choose_password' and staff_user_id = about_id and about_id = pg_temp.id('a2')), 1::bigint, 'with a line in the record');
update private.app_gone set may_choose_until = now() where staff_user_id = pg_temp.id('a2');
select is(pg_temp.forgot('b6', 'gloria@example.com'), 'ended', 'an hour later it is over');
select pg_temp.new_app('a2');
select is(private.may_choose_password('gloria@example.com', 'Forgot it.'), false, 'who has an app again needs none of this');
select is(pg_temp.forgot('b7', 'gloria@example.com'), 'app', 'a forgotten password is as before then');

-- Someone who only reads her email chose that one just now, and her app stopped them. Then her phone is lost.
select is((select hash from private.password where staff_user_id = pg_temp.id('a2')), 'argon2$argon2id$new', 'the password of someone else');
select is(private.app_is_lost('gloria@example.com', 'Lost again.'), true, 'the app is taken away');
select is((select count(*) from private.password where staff_user_id = pg_temp.id('a2')), 0::bigint, 'and a password that was never used with it goes too');
select is(pg_temp.forgot('b8', 'gloria@example.com'), 'ended', 'nor can they choose another: the hour of before is over');

select * from finish();
rollback;
