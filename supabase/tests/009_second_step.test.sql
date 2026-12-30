-- The authenticator app of a main admin, and asking again before something important.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(108);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker, credteller_api to postgres with set true;
create function pg_temp.as_role(p_role text, p_sql text) returns text language plpgsql as $$
declare
  v_answer pg_catalog.text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v_answer;
  exception when others then
    v_answer := sqlstate;
  end;
  reset role;
  return v_answer;
end;
$$;
create function pg_temp.hash(p text) returns bytea language sql immutable as $$ select sha256(convert_to(p, 'UTF8')) $$;
create function pg_temp.later(p_time interval) returns void language sql as $$
  update private.login_challenge set created_at = created_at - p_time, good_until = good_until - p_time;
  update private.sign_in_try set last_at = last_at - p_time, locked_until = locked_until - p_time;
  update private.session set confirmed_at = confirmed_at - p_time;
$$;

insert into app.company (id, legal_name) values ('6f1e1c1e-0000-4000-8000-000000000001', 'Kato Quick Loans');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  ('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-000000000001', true, true, 'active', 'Brian Kato', 'brian@example.com');
insert into app.user (id, company_id, role_id, status, name, email)
select '6f1e1c1e-0000-4000-8000-00000000000b', '6f1e1c1e-0000-4000-8000-000000000001', id, 'active', 'Patience Atuhaire', 'patience@example.com'
from app.role where name = 'Cashier';
insert into app.staff_user (id, role_id, status, name, email)
select ('6f1e1c1e-0000-4000-8000-0000000000' || p.id)::uuid, r.id, 'active', p.name, p.email
from (values ('e1', 'Main admin', 'Sarah Nambi', 'sarah@example.com'), ('e2', 'Finance officer', 'Peace Akello', 'peace@example.com'),
  ('e3', 'Main admin', 'David Ssali', 'david@example.com')) p (id, role, name, email) join app.staff_role r on r.name = p.role;
insert into private.password (id, user_id, staff_user_id, hash) values
  ('6f1e1c1e-0000-4000-8000-0000000000f0', '6f1e1c1e-0000-4000-8000-00000000000a', null, 'argon2$argon2id$brian'),
  ('6f1e1c1e-0000-4000-8000-0000000000f1', null, '6f1e1c1e-0000-4000-8000-0000000000e1', 'argon2$argon2id$sarah'),
  ('6f1e1c1e-0000-4000-8000-0000000000f2', null, '6f1e1c1e-0000-4000-8000-0000000000e2', 'argon2$argon2id$peace'),
  ('6f1e1c1e-0000-4000-8000-0000000000f3', null, '6f1e1c1e-0000-4000-8000-0000000000e3', 'argon2$argon2id$david');

-- The examples of RFC 6238, appendix B, of which an app shows the last six digits.
select is((select string_agg(private.app_code('12345678901234567890', t / 30), ' ' order by t)
  from unnest(array[59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000]) t),
  '287082 081804 050471 005924 279037 353130', 'codes as the standard has them');

-- What a visitor asks.
create function pg_temp.start(p_who text, p_browser text) returns text language sql as $$
  select pg_temp.as_role('ct_public', format('select state from private.start_challenge(''staff'', ''sign_in'', %L, %L, %L, %L, null)', p_who || '@example.com',
    encode(pg_temp.hash(p_who), 'hex'), array(select p.id from private.password p join app.staff_user u on u.id = p.staff_user_id where u.email = p_who || '@example.com'), pg_temp.hash(p_browser)))
$$;
create function pg_temp.right(p_browser text) returns text language sql as $$
  update private.message set tried_at = now() where tried_at is null;
  select pg_temp.as_role('ct_public', format('select next_step from private.code_was_right(''staff'', %L, %L, true, %L)', pg_temp.hash(p_browser),
    (select id from private.login_challenge where browser_hash = pg_temp.hash(p_browser)), pg_temp.hash('session of ' || p_browser)))
$$;
create function pg_temp.set_up(p_browser text) returns text language sql as $$
  select coalesce(pg_temp.as_role('ct_public', format('select concat_ws('' '', encode(secret, ''hex''), email) from private.set_up_app(%L)', pg_temp.hash(p_browser))), 'nothing')
$$;
create function pg_temp.app(p_browser text, p_typed text) returns text language sql as $$
  select pg_temp.as_role('ct_public', format('select concat_ws('' '', state, cardinality(spare_codes)) from private.try_app(%L, %L, %L)', pg_temp.hash(p_browser), p_typed,
    pg_temp.hash('session of ' || p_browser)))
$$;
-- What the phone of this person shows, p_steps of 30 seconds from now.
create function pg_temp.phone(p_who text, p_steps int default 0) returns text language sql as $$
  select private.app_code(decode(s.decrypted_secret, 'hex'), floor(extract(epoch from clock_timestamp()) / 30)::bigint + p_steps)
  from vault.decrypted_secrets s join private.authenticator a on a.secret_id = s.id join app.staff_user u on u.id = a.staff_user_id where u.email = p_who || '@example.com'
$$;
create function pg_temp.other(p_code text) returns text language sql immutable as $$ select lpad(((p_code::int + 1) % 1000000)::text, 6, '0') $$;
create function pg_temp.sessions(p_who text) returns bigint language sql as $$
  select count(*) from private.session s join app.staff_user u on u.id = s.staff_user_id where u.email = p_who || '@example.com'
$$;
create function pg_temp.forget_step() returns void language sql as $$ update private.authenticator set last_step = 0 $$;

-- The first time: a code by email, and then the app.
select is(pg_temp.start('sarah', 's1'), 'code', 'a main admin without an app gets a code by email');
select is(pg_temp.set_up('s1'), 'nothing', 'before that code there is nothing to scan');
select is(pg_temp.app('s1', '123456'), 'ended', 'and nothing to type');
select is(pg_temp.right('s1'), 'set_up_app', 'after it the app is set up');
select is(pg_temp.sessions('sarah'), 0::bigint, 'and nobody is in yet');
select is(pg_temp.app('s1', '123456'), 'ended', 'without a secret there is nothing to prove');
create temp table shown as select pg_temp.set_up('s1') as secret;
select ok((select secret from shown) ~ '^[0-9a-f]{40} sarah@example.com$', 'a secret of 160 bits, to scan');
select is(pg_temp.set_up('s1'), (select secret from shown), 'opening the page again shows the same');
select is((select count(*) from private.authenticator a, unnest(array[a::text]) t where t like '%' || left((select secret from shown), 40) || '%'), 0::bigint, 'the table doesn''t have it');
select is(pg_temp.set_up('another browser'), 'nothing', 'nor does another browser see it');
select is(private.has_app('6f1e1c1e-0000-4000-8000-0000000000e1'), false, 'it lets nobody in yet');
select is(pg_temp.start('sarah', 's2') || ' ' || pg_temp.right('s2'), 'code set_up_app', 'from another browser it starts again');
select isnt(pg_temp.set_up('s2'), (select secret from shown), 'with another secret');
select is((select count(*) from vault.secrets where name like 'authenticator %'), 1::bigint, 'and the first is gone from the vault');
select is((select pg_temp.app('s1', pg_temp.phone('sarah')) || ' ' || count(*) from private.sign_in_try where wrong > 0), 'ended 0', 'whose browser starts again too, and that is no wrong try');
select is(pg_temp.app('s2', pg_temp.other(pg_temp.phone('sarah'))), 'wrong', 'a wrong code doesn''t prove it');
select is(pg_temp.app('s2', pg_temp.phone('sarah')), 'right 8', 'a right one does, and gives eight codes to write down');
select is(pg_temp.sessions('sarah'), 1::bigint, 'and they are in');
select is(pg_temp.set_up('s1'), 'nothing', 'the secret is never shown again');
select is(pg_temp.app('s1', pg_temp.phone('sarah', 1)), 'ended', 'also not to who was setting it up at the same time');

-- From then on.
select is(pg_temp.start('sarah', 's3'), 'app', 'the app, and no email');
select is(pg_temp.right('s3'), 'ended', 'so a code by email is never right');
select is(pg_temp.set_up('s3'), 'nothing', 'and nothing is set up');
select is(pg_temp.app('s3', pg_temp.phone('sarah')), 'wrong', 'the code that was used doesn''t work twice');
select is(pg_temp.app('s3', pg_temp.phone('sarah', 2)), 'wrong', 'nor one of a minute ahead');
select is(pg_temp.app('someone else', pg_temp.phone('sarah', 1)), 'ended', 'nor another browser');
select is(pg_temp.app('s3', overlay(pg_temp.phone('sarah', 1) placing ' ' from 4 for 0)), 'right', 'the next one does, with a space too');
select is(pg_temp.app('s3', pg_temp.phone('sarah', 1)), 'ended', 'once');
select pg_temp.forget_step();
delete from private.sign_in_try;
select is(pg_temp.start('sarah', 's4') || ' ' || pg_temp.app('s4', pg_temp.phone('sarah', -2)), 'app wrong', 'one of a minute ago is too old');
select is(pg_temp.app('s4', pg_temp.phone('sarah', -1)), 'right', 'one of half a minute ago is not');
select pg_temp.forget_step();
select is(pg_temp.start('david', 'd1') || ' ' || pg_temp.right('d1'), 'code set_up_app', 'David is a main admin too');
select isnt(pg_temp.set_up('d1'), 'nothing', 'with an app of his own');
select is(pg_temp.app('d1', pg_temp.phone('sarah')), 'wrong', 'hers opens nothing of his');
select is(pg_temp.start('peace', 'p1') || ' ' || pg_temp.right('p1'), 'code signed_in', 'other staff have no app');

-- The codes that were written down.
delete from private.sign_in_try;
create temp table written as select private.new_spare_codes('6f1e1c1e-0000-4000-8000-0000000000e1') as codes;
grant select on written to ct_public;
select ok((select bool_and(c ~ '^([0-9a-f]{4}-){4}[0-9a-f]{4}$') and count(distinct c) = 8 from written, unnest(codes) c), 'eight, of 80 bits each');
select is((select count(*) from private.spare_code s, written, unnest(codes) c where s::text like '%' || replace(c, '-', '') || '%'), 0::bigint, 'the table has only their hashes');
select is(pg_temp.start('sarah', 's5') || ' ' || pg_temp.app('s5', (select upper(replace(codes[3], '-', ' ')) from written)), 'app right', 'one lets in, however it is typed');
select is(pg_temp.start('sarah', 's6') || ' ' || pg_temp.app('s6', (select codes[3] from written)), 'app wrong', 'once');
create temp table his as select private.new_spare_codes('6f1e1c1e-0000-4000-8000-0000000000e3') as codes;
select is(pg_temp.app('d1', (select codes[1] from his)), 'wrong', 'never to prove a new app');
insert into private.rate_limit (name, counted_by, subject, ends_at, hits)
select 'sign_in_for_one', 'address', encode(pg_temp.hash(who), 'hex'), now() + interval '1 hour', 3 from unnest(array['david', 'sarah']) who;
select is(pg_temp.app('d1', pg_temp.phone('david')), 'right 8', 'which David does now');
select is((select string_agg(hits::text, ' ' order by subject = encode(pg_temp.hash('david'), 'hex')) from private.rate_limit where name = 'sign_in_for_one'), '3 3',
  'what was asked for this address was taken back with the email''s code, and not twice');
select is(pg_temp.start('sarah', 's0') || ' ' || pg_temp.app('s0', (select codes[5] from written)), 'app right', 'who needs no email');
select is((select hits from private.rate_limit where name = 'sign_in_for_one' and subject = encode(pg_temp.hash('sarah'), 'hex')), 2, 'takes it back with the app');
select is(pg_temp.start('david', 'd2') || ' ' || pg_temp.app('d2', (select codes[4] from written)), 'app wrong', 'hers are not his');
update written set codes = codes where private.new_spare_codes('6f1e1c1e-0000-4000-8000-0000000000e1') is not null;
select is(pg_temp.app('s6', (select codes[4] from written)), 'wrong', 'new ones stop the old ones');
delete from private.sign_in_try;

-- Five wrong ones.
create function pg_temp.wrongs(p_browser text, p_times int) returns text language sql as $$
  select string_agg(pg_temp.app(p_browser, 'nothing'), ' ') from generate_series(1, p_times)
$$;
select is(pg_temp.wrongs('s6', 6), 'wrong wrong wrong wrong wrong locked', 'the sixth isn''t looked at');
select is(pg_temp.app('s6', pg_temp.phone('sarah')), 'locked', 'also when it is right');
select is(split_part(pg_temp.as_role('ct_public', format('select wait from private.try_password(''staff'', ''sarah@example.com'', %L)', encode(pg_temp.hash('sarah'), 'hex'))), ' ', 1)::int > 890,
  true, 'and a password has to wait too');
select pg_temp.later('15 minutes');
select is(pg_temp.app('s6', pg_temp.phone('sarah')), 'ended', 'fifteen minutes later the browser starts again');
select is(pg_temp.start('sarah', 's7') || ' ' || pg_temp.wrongs('s7', 4) || ' ' || pg_temp.app('s7', pg_temp.phone('sarah')), 'app wrong wrong wrong wrong right', 'the fifth may be right');
select is((select wrong || coalesce(' locked ' || locked_until, '') from private.sign_in_try where subject = encode(pg_temp.hash('sarah'), 'hex')), '4', 'and leaves four');
select pg_temp.forget_step();
delete from private.sign_in_try;
create temp table app_of_david as select * from private.authenticator where staff_user_id = '6f1e1c1e-0000-4000-8000-0000000000e3';
delete from private.authenticator where staff_user_id = '6f1e1c1e-0000-4000-8000-0000000000e3';
select pg_temp.start('david', 'd3');
select pg_temp.later('14 minutes');
select is(pg_temp.right('d3'), 'set_up_app', 'who has no app any more sets one up again');
select pg_temp.later('14 minutes');
select isnt(pg_temp.set_up('d3'), 'nothing', 'and has all the time for it');
select pg_temp.later('1 minute');
select is(pg_temp.set_up('d3') || ' ' || pg_temp.app('d3', '123456'), 'nothing ended', 'in 15 minutes');
select pg_temp.start('sarah', 's9');
select ok(pg_temp.sessions('sarah') > 0, 'Sarah is signed in');
update app.staff_user set role_id = (select id from app.staff_role where name = 'Finance officer') where email = 'sarah@example.com';
select is(pg_temp.app('s9', pg_temp.phone('sarah')), 'ended', 'someone who is no main admin any more starts again');
select is(pg_temp.sessions('sarah'), 0::bigint, 'and is signed out');
select is(pg_temp.start('sarah', 's10'), 'code', 'with a code by email');
update app.staff_user set role_id = (select id from app.staff_role where name = 'Main admin') where email = 'sarah@example.com';
select is(pg_temp.sessions('sarah'), 0::bigint, 'who becomes one doesn''t go on without the app');
select pg_temp.start('sarah', 's8');
update app.staff_user set status = 'off' where email = 'sarah@example.com';
select is(pg_temp.app('s8', pg_temp.phone('sarah')), 'ended', 'someone who was turned off meanwhile stays out');
update app.staff_user set status = 'active' where email = 'sarah@example.com';
update private.password set id = '6f1e1c1e-0000-4000-8000-0000000000ff' where staff_user_id = '6f1e1c1e-0000-4000-8000-0000000000e1';
select is(pg_temp.app('s8', pg_temp.phone('sarah')), 'ended', 'and so does the browser that knew the password before the last one');

-- Asking again. Each person in a session of their own.
insert into private.session (id, token_hash, user_id, staff_user_id)
select ('6f1e1c1e-0000-4000-8000-0000000001' || p)::uuid, pg_temp.hash('token of ' || p), case when p < 'e' then ('6f1e1c1e-0000-4000-8000-0000000000' || p)::uuid end,
  case when p > 'e' then ('6f1e1c1e-0000-4000-8000-0000000000' || p)::uuid end from unnest(array['0a', '0b', 'e1', 'e2']) p;
create function pg_temp.i_am(p text) returns void language sql as $$
  select set_config('ct.actor_id', '6f1e1c1e-0000-4000-8000-0000000000' || p, true), set_config('ct.session_id', '6f1e1c1e-0000-4000-8000-0000000001' || p, true),
    set_config('ct.company_id', case when p < 'e' then '6f1e1c1e-0000-4000-8000-000000000001' else '' end, true), set_config('test.role', case when p < 'e' then 'ct_lender' else 'ct_staff' end, true)
$$;
create function pg_temp.mine(p_sql text) returns text language sql as $$ select pg_temp.as_role(current_setting('test.role'), p_sql) $$;
create function pg_temp.confirmed() returns text language sql as $$ select pg_temp.mine('select private.is_confirmed()') $$;
create function pg_temp.asked() returns text language sql as $$ select pg_temp.mine('select concat_ws('' '', state, wait) from private.ask_again()') $$;
create function pg_temp.again(p_typed text default 'x') returns text language sql as $$
  select pg_temp.mine(format('select concat_ws('' '', state, right(id::text, 2), hash, words, can_be_right) from private.try_again(%L)', p_typed))
$$;
create function pg_temp.was_right(p_id uuid) returns text language sql as $$ select pg_temp.mine(format('select private.was_right_again(%L)', p_id)) $$;
create function pg_temp.waiting() returns uuid language sql as $$
  select c.id from private.login_challenge c join private.session s on c.browser_hash = sha256(s.token_hash) where s.id = current_setting('ct.session_id')::uuid
$$;

select pg_temp.i_am('0a');
select is(pg_temp.confirmed(), 'true', 'who just signed in isn''t asked again');
select pg_temp.later('10 minutes');
select is(pg_temp.confirmed(), 'false', 'after ten minutes they are');
select is(pg_temp.asked(), 'password 0', 'an owner for the password');
select is(pg_temp.again(), 'try f0 argon2$argon2id$brian', 'the API compares it');
select is(pg_temp.was_right('6f1e1c1e-0000-4000-8000-0000000000f2'), 'false', 'someone else''s is no good');
select is(pg_temp.confirmed(), 'false', 'and changes nothing');
select is(pg_temp.was_right('6f1e1c1e-0000-4000-8000-0000000000f0'), 'true', 'their own is');
select is(pg_temp.confirmed(), 'true', 'and then they are confirmed');
select is((select string_agg(wrong::text, ' ') from private.sign_in_try where kind = 'lender'), '0', 'and that was no wrong try');
select is((select string_agg(right(id::text, 2), ' ' order by id) from private.session where id::text like '%0001__' and confirmed_at > now() - interval '10 minutes'), '0a', 'in this session, and nobody else');
select pg_temp.later('10 minutes');
select pg_temp.again() from generate_series(1, 5);
select is(split_part(pg_temp.again(), ' ', 1), 'locked', 'the sixth try isn''t looked at');
select is(split_part(pg_temp.asked(), ' ', 1), 'locked', 'and says so before it');
select pg_temp.mine('select private.take_back_again()');
select is((select wrong from private.sign_in_try where kind = 'lender' and subject <> encode(pg_temp.hash('brian'), 'hex')), 5, 'one that nobody looked at is no try');
select is(pg_temp.as_role('ct_public', format('select wait from private.try_password(''lender'', ''brian@example.com'', %L)', encode(pg_temp.hash('brian'), 'hex'))), '0', 'signing in elsewhere has a count of its own');
select pg_temp.i_am('0b');
select is(pg_temp.asked(), 'code 0', 'and so has everyone else');
select is((select string_agg(coalesce(email, '-'), ' ') from private.login_challenge where purpose = 'confirm'), '-', 'a new password for the address doesn''t wait for it');
delete from private.login_challenge where purpose = 'confirm';
select pg_temp.i_am('0a');
select pg_temp.later('15 minutes');
select is(split_part(pg_temp.again(), ' ', 1), 'try', 'for fifteen minutes');

select pg_temp.i_am('0b');
select is(pg_temp.again(), 'ended', 'before a code is sent there is none');
select is(pg_temp.asked(), 'code 0', 'a cashier gets a code by email');
select is((select kind || ' ' || sent_to || ' ' || names from private.message where secret_id = pg_temp.waiting()), 'confirm_code patience@example.com {"person": "Patience Atuhaire"}', 'with its own words');
select is(pg_temp.asked(), 'too_soon 45', 'and a new one after 45 seconds');
select is(pg_temp.again(), 'try ' || right(pg_temp.waiting()::text, 2) || ' confirm_code f', 'one that didn''t go out is guessed');
select is(pg_temp.was_right(pg_temp.waiting()), 'false', 'and isn''t right');
update private.message set tried_at = now() where tried_at is null;
select is(pg_temp.again(), 'try ' || right(pg_temp.waiting()::text, 2) || ' confirm_code t', 'then it can be');
select is(pg_temp.as_role('ct_public', format('select state from private.try_code(''lender'', %L, true)', pg_temp.hash('token of 0b'))), 'ended', 'it lets nobody in');
create temp table hers as select pg_temp.waiting() as id;
select pg_temp.i_am('0a');
select is(pg_temp.was_right((select id from hers)), 'false', 'nor is it someone else''s');
select pg_temp.i_am('0b');
select pg_temp.later('45 seconds');
select is(pg_temp.asked(), 'code 0', 'a new one');
update private.message set tried_at = now() where tried_at is null;
select is(pg_temp.was_right((select id from hers)), 'false', 'stops the old one');
select pg_temp.later('14 minutes');
update hers set id = pg_temp.waiting();
select is(pg_temp.confirmed(), 'false', 'not yet');
select is(pg_temp.was_right((select id from hers)) || pg_temp.confirmed(), 'truetrue', 'the right one confirms');
select is(pg_temp.was_right((select id from hers)), 'false', 'once');
select pg_temp.asked();
update private.message set tried_at = now() where tried_at is null;
update hers set id = pg_temp.waiting();
select pg_temp.later('15 minutes');
select is(pg_temp.again() || ' ' || pg_temp.was_right((select id from hers)), 'ended false', 'and for 15 minutes');

select pg_temp.i_am('e2');
select is(pg_temp.asked() || ' ' || pg_temp.again(), 'password 0 try f2 argon2$argon2id$peace', 'staff for the password');
select pg_temp.i_am('e1');
select is(pg_temp.asked(), 'app 0', 'a main admin for the app');
select is(pg_temp.was_right('6f1e1c1e-0000-4000-8000-0000000000ff'), 'false', 'the password is not enough');
select is(pg_temp.again(pg_temp.other(pg_temp.phone('sarah'))) || ' ' || pg_temp.confirmed(), 'wrong false', 'a wrong code');
select is(pg_temp.again(pg_temp.phone('sarah')) || ' ' || pg_temp.confirmed(), 'right true', 'a right one');
select is(pg_temp.again(pg_temp.phone('sarah')), 'wrong', 'once');
select pg_temp.forget_step();
update private.authenticator set proven_at = null;
select is(pg_temp.again(pg_temp.phone('sarah')), 'wrong', 'an app that isn''t proven yet confirms nothing');
delete from private.authenticator where staff_user_id = '6f1e1c1e-0000-4000-8000-0000000000e1';
select is(pg_temp.asked() || ' ' || pg_temp.again('argon2$argon2id$sarah'), 'app 0 wrong', 'without an app the password is no way out');

-- Ten codes in an hour for one address, and for asking again ten more.
create function pg_temp.sent(p_kind text) returns text language plpgsql as $$
declare
  v_id uuid := private.put_message('send_code', p_kind, 'david@example.com', '{}', interval '15 minutes', gen_random_uuid());
begin
  return pg_temp.as_role('ct_worker', format('select count(*) from private.message_to_send(%L, 10, 1000)', v_id));
end;
$$;
delete from private.message;
select is((select string_agg(pg_temp.sent(case when n % 2 = 0 then 'staff_sign_in_code' else 'new_password_code' end), '' order by n) from generate_series(1, 11) n), '11111111110',
  'after ten codes to sign in with, an address gets no more this hour');
select is((select string_agg(pg_temp.sent(case when n % 2 = 0 then 'confirm_code' else 'staff_confirm_code' end), '' order by n) from generate_series(1, 11) n), '11111111110',
  'and that takes nothing from the ten for asking again');select pg_temp.i_am('0c');
select is(pg_temp.confirmed(), 'false', 'nobody is never confirmed');
select is(pg_temp.asked() || ' ' || pg_temp.again(), 'P0002 P0002', 'and isn''t asked');

-- Who may do what.
select is_empty(
  $$select r || ' ' || t from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r, unnest(array['authenticator', 'spare_code']) t
    where has_any_column_privilege(r, 'private.' || t, 'select, insert, update, references') or has_table_privilege(r, 'private.' || t, 'delete')$$, 'nobody opens these tables');
select results_eq(
  $$select (p.proname || ' ' || r) collate "default" from pg_proc p, unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r
    where p.pronamespace = 'private'::regnamespace and has_function_privilege(r, p.oid, 'execute') and p.proname in ('has_app', 'app_lock', 'app_code', 'use_app_code', 'new_spare_codes', 'main_admin_of',
      'set_up_app', 'try_app', 'how_to_confirm', 'confirming', 'is_confirmed', 'ask_again', 'try_again', 'take_back_again', 'was_right_again') order by 1$$,
  array['ask_again ct_lender', 'ask_again ct_staff', 'is_confirmed ct_lender', 'is_confirmed ct_staff', 'set_up_app ct_public', 'take_back_again ct_lender', 'take_back_again ct_staff', 'try_again ct_lender', 'try_again ct_staff', 'try_app ct_public',
    'was_right_again ct_lender', 'was_right_again ct_staff'], 'a visitor gets in, and who is signed in is asked again');

select * from finish();
rollback;
