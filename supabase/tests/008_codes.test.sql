-- Codes, tries, passwords and the start of a session: what lets someone in, and everything that must not.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(128);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker, credteller_api to postgres with set true;
create function pg_temp.as_visitor(p_sql text) returns text language plpgsql as $$
declare
  v_answer pg_catalog.text;
begin
  set local role ct_public;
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
create function pg_temp.subject(p text) returns text language sql immutable as $$ select encode(pg_temp.hash(p), 'hex') $$;

-- Two lenders. Ruth is a cashier at both, and Brian the owner of one and a cashier at the other.
insert into app.company (id, legal_name) values ('6f1e1c1e-0000-4000-8000-000000000001', 'Kato Quick Loans'),
  ('6f1e1c1e-0000-4000-8000-000000000002', 'Ntinda Small Loans');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  ('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-000000000001', true, true, 'active', 'Brian Kato', 'brian@example.com');
insert into app.user (id, company_id, role_id, status, name, email)
select ('6f1e1c1e-0000-4000-8000-0000000000' || p.id)::uuid, ('6f1e1c1e-0000-4000-8000-00000000000' || p.lender)::uuid, r.id, p.status, p.name, p.email
from (values ('0b', 1, 'active', 'Patience Atuhaire', 'patience@example.com'), ('0c', 1, 'active', 'Ruth Namara', 'ruth@example.com'),
  ('0d', 2, 'active', 'Ruth Namara', 'ruth@example.com'), ('0e', 2, 'active', 'Brian Kato', 'brian@example.com'),
  ('0f', 2, 'off', 'Moses Okello', 'moses@example.com'), ('10', 2, 'invited', 'Joan Apio', 'joan@example.com')) p (id, lender, status, name, email)
join app.role r on r.name = 'Cashier';
insert into app.staff_user (id, role_id, status, name, email)
select ('6f1e1c1e-0000-4000-8000-0000000000' || p.id)::uuid, r.id, 'active', p.name, p.email
from (values ('e1', 'Main admin', 'Sarah Nambi', 'sarah@example.com'), ('e2', 'Finance officer', 'Peace Akello', 'peace@example.com')) p (id, role, name, email)
join app.staff_role r on r.name = p.role;
insert into private.password (id, user_id, staff_user_id, hash) values
  ('6f1e1c1e-0000-4000-8000-0000000000f1', '6f1e1c1e-0000-4000-8000-00000000000a', null, 'argon2$argon2id$brian'), ('6f1e1c1e-0000-4000-8000-0000000000f2', null, '6f1e1c1e-0000-4000-8000-0000000000e1', 'argon2$argon2id$sarah'),
  ('6f1e1c1e-0000-4000-8000-0000000000f3', null, '6f1e1c1e-0000-4000-8000-0000000000e2', 'argon2$argon2id$peace');
insert into private.authenticator (staff_user_id, secret_id, challenge_id, proven_at) values ('6f1e1c1e-0000-4000-8000-0000000000e1', gen_random_uuid(), gen_random_uuid(), now());

-- What the API asks, as a visitor. p_browser is what the cookie of a browser holds.
create function pg_temp.start(p_email text, p_browser text, p_old text default null, p_passed text default '{}', p_kind text default 'lender',
  p_purpose text default 'sign_in', p_visitor text default 'aa') returns text language sql as $$
  select pg_temp.as_visitor(format('select private.password_was_right(%L, %L)', p_kind, pg_temp.subject(p_email))) where p_passed <> '{}';
  select pg_temp.as_visitor(format('select concat_ws('' '', state, wait) from private.start_challenge(%L, %L, %L, %L, %L, %L, %L, %L)',
    p_kind, p_purpose, p_email, pg_temp.subject(p_email), p_passed, pg_temp.hash(p_browser), pg_temp.hash(p_old), repeat(p_visitor, 32)))
$$;
create function pg_temp.try(p_browser text, p_typed boolean default true, p_kind text default 'lender') returns text language sql as $$
  select pg_temp.as_visitor(format('select concat_ws('' '', state, words, can_be_right) from private.try_code(%L, %L, %L)', p_kind, pg_temp.hash(p_browser), p_typed))
$$;
create function pg_temp.right(p_browser text, p_token text default 'token', p_kind text default 'lender', p_typed boolean default true) returns text language sql as $$
  select pg_temp.as_visitor(format('select concat_ws('' '', next_step, businesses) from private.code_was_right(%L, %L, %L, %L, %L)', p_kind, pg_temp.hash(p_browser),
    (select id from private.login_challenge where browser_hash = pg_temp.hash(p_browser)), p_typed, pg_temp.hash(p_token)))
$$;
create function pg_temp.new_password(p_browser text, p_token text default 'token', p_kind text default 'lender') returns text language sql as $$
  select pg_temp.as_visitor(format('select concat_ws('' '', next_step, businesses) from private.set_new_password(%L, %L, %L, %L)', p_kind, pg_temp.hash(p_browser),
    'argon2$argon2id$new', pg_temp.hash(p_token)))
$$;
create function pg_temp.password(p_email text, p_kind text default 'lender') returns text language sql as $$
  select pg_temp.as_visitor(format('select concat_ws('' '', wait, passwords, hashes) from private.try_password(%L, %L, %L)', p_kind, p_email, pg_temp.subject(p_email)))
$$;
create function pg_temp.session(p_token text default 'token') returns text language sql as $$
  select right(coalesce(user_id, staff_user_id)::text, 2) from private.session where token_hash = pg_temp.hash(p_token)
$$;
create function pg_temp.wrong(p_email text) returns text language sql as $$
  select concat_ws(' ', wrong, case when locked_until > clock_timestamp() then 'locked' end) from private.sign_in_try where subject = pg_temp.subject(p_email)
$$;
-- The worker sends what waits.
create function pg_temp.post() returns bigint language sql as $$
  select count(*) from private.message m, private.message_to_send(m.id, 100, 1000) where m.state = 'waiting'
$$;
create function pg_temp.later(p_time interval) returns void language sql as $$
  update private.login_challenge set created_at = created_at - p_time, good_until = good_until - p_time;
  update private.sign_in_try set last_at = last_at - p_time, locked_until = locked_until - p_time;
$$;
create function pg_temp.trail() returns text language sql as $$
  select concat_ws(' ', (select count(*) from private.message), (select count(*) from pgmq.q_codes), (select count(*) from net.http_request_queue),
    (select count(*) from private.login_challenge), (select count(*) from private.failed_work))
$$;
do $$ begin
  perform vault.create_secret('https://api.example.com', 'api_origin');
  perform vault.create_secret(repeat('k', 40), 'job_signing_key');
end $$;

-- The same for everyone.
select is(pg_temp.start('patience@example.com', 'p'), 'code 0', 'a user asks for a code');
select is(pg_temp.trail(), '1 1 1 1 0', 'which leaves a message, a piece of work, a call and a challenge');
select is(pg_temp.start('nobody@example.com', 'n'), 'code 0', 'an address that nobody has gets the same answer');
select is(pg_temp.trail(), '2 2 2 2 0', 'and leaves as much');
select is(pg_temp.start('brian@example.com', 'b', p_kind => 'staff'), 'code 0', 'a lender''s user on the page of staff too');
select is(pg_temp.start('moses@example.com', 'm'), 'code 0', 'and someone who is turned off');
select is(pg_temp.start('joan@example.com', 'j'), 'code 0', 'and someone who was invited and hasn''t joined');
select is(pg_temp.start('peace@example.com', 'c', p_kind => 'staff'), 'code 0', 'and staff who left the password out');
select is((select string_agg(sent_to, ' ' order by sent_to) from private.message where sent_to not like 'nobody@%'), 'patience@example.com', 'only the first gets one');
select is((select string_agg(distinct sent_to, ' ') from private.message where sent_to like 'nobody@%'), 'nobody@credteller.invalid', 'the others'' go nowhere');
select is((select string_agg(email, ' ') from private.login_challenge), 'patience@example.com', 'and what they typed isn''t kept');
select is((select count(*) from private.message m join private.login_challenge c on c.id = m.secret_id and c.message_id = m.id), 6::bigint, 'a code belongs to one challenge');
select is(pg_temp.try('n'), 'try sign_in_code f', 'a code for nobody is never right');
select is(pg_temp.try('p'), 'try sign_in_code f', 'nor one that hasn''t gone out yet');
select is(pg_temp.right('p'), 'ended', 'whatever the API says');
select is(pg_temp.post(), 1::bigint, '(the worker has it)');
select is((select string_agg(distinct concat_ws(' ', state, reason, tried_at), ',') from private.message where sent_to like 'nobody@%'), 'not_sent nobody',
  'one for nobody is never sent, and doesn''t count for the day');
select is(pg_temp.try('p'), 'try sign_in_code t', 'then it can be');
select is(pg_temp.try('n'), 'try sign_in_code f', 'and for nobody still not');
select is(pg_temp.right('n'), 'ended', 'also when the API says so');
select is((select count(*) from private.session), 0::bigint, 'so nobody is in');
update private.message set state = 'not_sent', reason = 'refused' where sent_to = 'patience@example.com';
select is(pg_temp.try('p'), 'try sign_in_code f', 'one that no company took can''t be right either');
update private.message set state = 'waiting', reason = null where sent_to = 'patience@example.com';

-- Only in that browser, only for that kind, only for 15 minutes.
select is(pg_temp.try('someone else'), 'ended', 'another browser has nothing');
select is(pg_temp.try('p', p_kind => 'staff'), 'ended', 'nor has the other app');
select is(pg_temp.try(null), 'ended', 'nor one without a cookie');
select is(pg_temp.right('p', p_kind => 'staff'), 'ended', 'also when the code is right');
select is(pg_temp.start('patience@example.com', 'p2', 'p'), 'too_soon 45', 'a new one takes 45 seconds');
select is(pg_temp.start('patience@example.com', 'p3', 'none'), 'code 0', 'not in another browser');
select is(pg_temp.start('ruth@example.com', 'p3 ruth', 'p3'), 'code 0', 'nor for another address');
select is(pg_temp.try('p3'), 'ended', 'which stops what waited in this browser');
select is(pg_temp.start('ruth@example.com', 'p3 new', 'p3 ruth', p_purpose => 'new_password'), 'code 0', 'nor for something else');
select pg_temp.later('44 seconds');
select is(pg_temp.start('patience@example.com', 'p2', 'p'), 'too_soon 1', 'one second before');
select pg_temp.later('1 second');
select is(pg_temp.start('patience@example.com', 'p2', 'p'), 'code 0', 'then it comes');
select is(pg_temp.try('p'), 'ended', 'and the older one stops');
select pg_temp.post();
create temp table before as select pg_temp.wrong('patience@example.com') as wrong;
select is(pg_temp.try('p2', false), 'try sign_in_code t', 'a link');
select is(pg_temp.wrong('patience@example.com'), (select wrong from before), 'is no try, because nobody can guess one');
select pg_temp.later('14 minutes 59 seconds');
select is(pg_temp.try('p2', false), 'try sign_in_code t', 'works for 15 minutes');
select pg_temp.later('1 second');
select is(pg_temp.try('p2', false), 'ended', 'and no longer');
select is(pg_temp.right('p2'), 'ended', 'also when it is right');

-- Getting in, once.
delete from private.sign_in_try;
select pg_temp.start('patience@example.com', 'p4');
select pg_temp.post();
select is(pg_temp.try('p4') || pg_temp.wrong('patience@example.com'), 'try sign_in_code t1', 'a try counts before anyone looks');
select is(pg_temp.as_visitor(format('select next_step from private.code_was_right(''lender'', %L, %L, true, %L)', pg_temp.hash('p4'), gen_random_uuid(), pg_temp.hash('token'))),
  'ended', 'the code of another challenge is not this one''s');
select is(pg_temp.right('p4'), 'signed_in', 'the right code');
select is(pg_temp.session(), '0b', 'starts a session');
select is(pg_temp.wrong('patience@example.com'), '0', 'and was no wrong one');
select is(pg_temp.try('p4'), 'ended', 'it works once');
select is(pg_temp.right('p4', 'again'), 'ended', 'also at the same moment');
select is(pg_temp.as_visitor(format('select private.end_old_session(%L)', pg_temp.hash('token'))), null, 'the session before it');
select is(pg_temp.session(), null, 'stops');
select pg_temp.start('patience@example.com', 'p5');
select pg_temp.post();
update app.user set status = 'off' where email = 'patience@example.com';
select is(pg_temp.right('p5'), 'ended', 'someone who was turned off meanwhile stays out');
select is(private.start_session('lender', '6f1e1c1e-0000-4000-8000-00000000000b', pg_temp.hash('x')), false, 'whoever asks');
select is(private.start_session('staff', '6f1e1c1e-0000-4000-8000-00000000000a', pg_temp.hash('x')), false, 'and nobody is of another kind');
update app.user set status = 'active' where email = 'patience@example.com';
update app.staff_user set status = 'off' where email = 'peace@example.com';
select is(pg_temp.password('peace@example.com', 'staff'), '0', 'staff who are turned off have no password to compare with');
select pg_temp.start('peace@example.com', 'c2', p_kind => 'staff', p_passed => '{6f1e1c1e-0000-4000-8000-0000000000f3}');
select is((select email from private.login_challenge where browser_hash = pg_temp.hash('c2')), null, 'get no code');
select is(private.start_session('staff', '6f1e1c1e-0000-4000-8000-0000000000e2', pg_temp.hash('x')), false, 'and no session');
update app.staff_user set status = 'active' where email = 'peace@example.com';

-- Five wrong ones.
create function pg_temp.tries(p_browser text, p_times int) returns text language sql as $$
  select string_agg(split_part(pg_temp.try(p_browser), ' ', 1), ' ') from generate_series(1, p_times)
$$;
select pg_temp.start('patience@example.com', 'p6'), pg_temp.start('patience@example.com', 'p7'), pg_temp.start('nobody@example.com', 'n6');
select pg_temp.post();
select is(pg_temp.tries('p6', 3), 'try try try', 'three wrong codes');
select is(pg_temp.tries('p7', 1) || pg_temp.wrong('patience@example.com'), 'try4', 'and one in another browser are four');
select is(pg_temp.tries('p7', 1) || pg_temp.wrong('patience@example.com'), 'try5 locked', 'the fifth locks the address');
select is(pg_temp.tries('p7', 2), 'locked locked', 'so nobody looks at the next');
select is(pg_temp.wrong('patience@example.com'), '7 locked', 'every one counts');
select is(pg_temp.try('p6', false), 'locked sign_in_code t', 'a link has to wait too');
select ok(pg_temp.start('patience@example.com', 'p8') ~ '^locked (899|900)$', 'and a new code');
select ok(pg_temp.password('patience@example.com') ~ '^(899|900)$', 'and a password');
select is(pg_temp.start('patience@example.com', 'p8 on the console', p_kind => 'staff'), 'code 0', 'but nobody of the other kind');
select is(pg_temp.tries('n6', 6), 'try try try try try locked', 'an address that nobody has is locked in the same way');
select pg_temp.later('14 minutes');
select is(pg_temp.try('p6', true), 'locked sign_in_code t', 'fourteen minutes later still');
select pg_temp.later('59 seconds');
select is(split_part(pg_temp.start('patience@example.com', 'p8'), ' ', 1), 'locked', 'trying on makes it no shorter');
select pg_temp.later('1 second');
select is(pg_temp.start('patience@example.com', 'p8'), 'code 0', 'and no longer');
select pg_temp.post();
select is(pg_temp.tries('p8', 5), 'try try try try try', 'five new tries');
select is(pg_temp.right('p8', 'fifth'), 'signed_in', 'of which the fifth may be right');
select is(pg_temp.wrong('patience@example.com'), '4', 'then nothing is locked, and four were wrong');

-- Who counts along sees no difference between an address that let someone in, or whose password was right, and one of nobody.
create function pg_temp.passwords(p_email text, p_times int) returns void language sql as $$
  select pg_temp.password(p_email) from generate_series(1, p_times)
$$;
delete from private.sign_in_try;
select pg_temp.passwords(email, 4) from unnest(array['patience@example.com', 'brian@example.com', 'nobody@example.com']) email;
select pg_temp.later('14 minutes');
select pg_temp.start('patience@example.com', 'p10');
select pg_temp.post();
select is(pg_temp.try('p10') || ' ' || pg_temp.right('p10', 'counted'), 'try sign_in_code t signed_in', 'four wrong passwords, and then someone gets in');
select ok(pg_temp.password('brian@example.com') like '0 %' and pg_temp.start('brian@example.com', 'b0', p_passed => '{6f1e1c1e-0000-4000-8000-0000000000f1}') = 'code 0', 'or has it right');
select pg_temp.later('2 minutes');
select is((select string_agg(pg_temp.password(email) ~ '^0' || ' ' || pg_temp.wrong(email), ', ') from unnest(array['patience@example.com', 'brian@example.com', 'nobody@example.com']) email),
  'true 1, true 1, true 1', 'fifteen minutes after the four it starts again, for all three');
select pg_temp.passwords(email, 3) from unnest(array['patience@example.com', 'brian@example.com', 'nobody@example.com']) email;
select pg_temp.later('14 minutes');
select is((select string_agg(pg_temp.password(email) ~ '^0' || ' ' || pg_temp.wrong(email), ', ') from unnest(array['patience@example.com', 'brian@example.com', 'nobody@example.com']) email),
  'true 5 locked, true 5 locked, true 5 locked', 'and within them it goes on');
select ok(pg_temp.password('brian@example.com') ~ '^(899|900)$', 'while it is locked there is nothing to compare a password with');
select private.take_back_try('lender', pg_temp.subject('brian@example.com'));
select is(pg_temp.wrong('brian@example.com'), '5 locked', 'and one that was right after five wrong ones doesn''t open it');
delete from private.sign_in_try;

-- With a password.
select is(pg_temp.password('brian@example.com'), '0 {6f1e1c1e-0000-4000-8000-0000000000f1} {argon2$argon2id$brian}', 'what to compare a password with');
select is(pg_temp.password('nobody@example.com'), '0', 'nothing for nobody');
select is(pg_temp.password('patience@example.com'), '0', 'nor for someone without a password');
select is(pg_temp.password('peace@example.com'), '0', 'nor for staff on the page of lenders');
select is(pg_temp.password('peace@example.com', 'staff'), '0 {6f1e1c1e-0000-4000-8000-0000000000f3} {argon2$argon2id$peace}', 'they have a page of their own');
select pg_temp.password('brian@example.com') from generate_series(1, 2);
select is(pg_temp.start('brian@example.com', 'b2', p_passed => '{6f1e1c1e-0000-4000-8000-0000000000f1}') || pg_temp.wrong('brian@example.com'), 'code 02',
  'a right password doesn''t count, and the wrong ones before it still do');
select pg_temp.post();
select pg_temp.later('14 minutes');
select pg_temp.try('b2');
select is(pg_temp.right('b2'), 'choose [{"id": "6f1e1c1e-0000-4000-8000-00000000000a", "name": "Kato Quick Loans"}, {"id": "6f1e1c1e-0000-4000-8000-00000000000e", "name": "Ntinda Small Loans"}]',
  'who has two lenders chooses');
select is(pg_temp.wrong('brian@example.com'), '2', 'a right code doesn''t count either');
select is(pg_temp.session(), null, 'and isn''t in yet');
select is(pg_temp.right('b2'), 'ended', 'the code is used');
select is(pg_temp.new_password('b2'), 'ended', 'and wasn''t for a new password');
create function pg_temp.choose(p_browser text, p_person text) returns text language sql as $$
  select pg_temp.as_visitor(format('select private.choose_business(%L, %L, %L)', pg_temp.hash(p_browser), '6f1e1c1e-0000-4000-8000-0000000000' || p_person, pg_temp.hash('chosen')))
$$;
select is(pg_temp.choose('b2', '0b'), 'ended', 'not someone else');
select pg_temp.later('14 minutes');
select is(pg_temp.choose('b2', '0a') || pg_temp.session('chosen'), 'signed_in0a', 'one of the two, in 15 minutes');
select is(pg_temp.choose('b2', '0e'), 'ended', 'once');
delete from private.session;
select pg_temp.start('brian@example.com', 'b3');
select pg_temp.post();
select is(pg_temp.right('b3') || pg_temp.session(), 'signed_in0e', 'without the password only where Brian is no owner');
select pg_temp.start('ruth@example.com', 'r1');
select pg_temp.post();
select is(pg_temp.choose('r1', '0c'), 'ended', 'before the code there is nothing to choose');
select ok(pg_temp.right('r1') like 'choose %', 'Ruth can choose too');
select pg_temp.later('15 minutes');
select is(pg_temp.choose('r1', '0c'), 'ended', 'but not after 15 minutes');
select pg_temp.start('sarah@example.com', 's1', p_kind => 'staff', p_passed => '{6f1e1c1e-0000-4000-8000-0000000000f2}');
select is((select step || coalesce(message_id::text, ' without an email') from private.login_challenge where browser_hash = pg_temp.hash('s1')), 'app without an email', 'a main admin gets no code by email');
select is(pg_temp.try('s1', p_kind => 'staff'), 'ended', 'so none is right');
select is(pg_temp.start('sarah@example.com', 's1 again', 's1', p_kind => 'staff', p_passed => '{6f1e1c1e-0000-4000-8000-0000000000f2}'), 'app 0', 'and can start again at once');

-- A new password.
select pg_temp.later('16 minutes');
insert into private.session (token_hash, user_id) values (pg_temp.hash('phone'), '6f1e1c1e-0000-4000-8000-00000000000a'), (pg_temp.hash('other lender'), '6f1e1c1e-0000-4000-8000-00000000000e');
select pg_temp.start('brian@example.com', 'half way', p_passed => '{6f1e1c1e-0000-4000-8000-0000000000f1}');
select pg_temp.start('brian@example.com', 'b4', p_purpose => 'new_password'), pg_temp.start('patience@example.com', 'p9', p_purpose => 'new_password'),
  pg_temp.start('sarah@example.com', 's0', p_purpose => 'new_password', p_kind => 'staff');
select pg_temp.post();
select is((select string_agg(kind, ' ' order by kind) from private.message where secret_id in (select id from private.login_challenge where browser_hash in (pg_temp.hash('half way'),
  pg_temp.hash('b4'), pg_temp.hash('s0')))), 'new_password_code sign_in_code staff_new_password_code', 'each email has its own words');
select is(pg_temp.try('p9'), 'try new_password_code f', 'someone without a password gets no code for one');
select is(pg_temp.new_password('b4'), 'ended', 'before the code nothing is changed');
select is(pg_temp.right('b4'), 'new_password', 'after it');
select is(pg_temp.choose('b4', '0a'), 'ended', 'only that can be done');
insert into app.staff_user (id, role_id, status, name, email) select '6f1e1c1e-0000-4000-8000-0000000000e3', id, 'active', 'Brian Kato', 'brian@example.com' from app.staff_role where name = 'Finance officer';
select is(pg_temp.new_password('b4', p_kind => 'staff'), 'ended', 'and only for that kind, also with an account of both');
delete from app.staff_user where id = '6f1e1c1e-0000-4000-8000-0000000000e3';
select ok(pg_temp.new_password('b4') like 'choose %', 'the new password, and in');
select is((select hash from private.password where user_id = '6f1e1c1e-0000-4000-8000-00000000000a'), 'argon2$argon2id$new', 'is there');
select is((select count(*) from private.session where user_id in ('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-00000000000e')), 0::bigint,
  'everyone who was in is out, also at the lender where Brian has none');
select is(pg_temp.try('half way'), 'ended', 'and who was half way in with the old one starts again');
select pg_temp.start('brian@example.com', 'too late', p_passed => '{6f1e1c1e-0000-4000-8000-0000000000f1}');
select pg_temp.post();
select is(pg_temp.right('too late', 'late') || pg_temp.session('late'), 'signed_in0e', 'one that was still being compared is an old one too');
select pg_temp.start('brian@example.com', 'b5', p_purpose => 'new_password');
select pg_temp.post();
select is(pg_temp.right('b5'), 'new_password', 'another new one');
select pg_temp.later('15 minutes');
select is(pg_temp.new_password('b5'), 'ended', 'has to be there in 15 minutes');
select pg_temp.start('sarah@example.com', 's2', p_purpose => 'new_password', p_kind => 'staff');
select pg_temp.post();
select is(pg_temp.right('s2', p_kind => 'staff') || pg_temp.new_password('s2', p_kind => 'staff'), 'new_passwordapp', 'a main admin still needs the app');
select is((select count(*) from private.session where staff_user_id is not null), 0::bigint, 'and isn''t in');

-- What the endpoints need besides: how often one address is asked for, from where, and whether a new password can be set.
create function pg_temp.asked(p_email text) returns text language sql as $$
  select coalesce(max(hits), 0)::text from private.rate_limit where name = 'sign_in_for_one' and subject = pg_temp.subject(p_email)
$$;
create function pg_temp.ask(p_email text) returns text language sql as $$
  select pg_temp.as_visitor(format('select private.count_request(''sign_in_for_one'', ''address'', 10, 3600, %L)', pg_temp.subject(p_email)))
$$;
create function pg_temp.may(p_browser text, p_kind text default 'lender') returns text language sql as $$
  select pg_temp.as_visitor(format('select private.may_set_password(%L, %L)', p_kind, pg_temp.hash(p_browser)))
$$;
create function pg_temp.what(p_email text) returns text language sql as $$
  select string_agg(concat_ws(' ', state, reason), ', ' order by created_at, reason nulls first) from private.message where sent_to = p_email
$$;
delete from private.login_challenge;
delete from private.message;
select pg_temp.ask('patience@example.com'), pg_temp.ask('patience@example.com'), pg_temp.ask('ruth@example.com'), pg_temp.ask('ruth@example.com'), pg_temp.ask('nobody@example.com');
select pg_temp.start('patience@example.com', 'q1');
select pg_temp.start('patience@example.com', 'q2');
select pg_temp.start('nobody@example.com', 'q3');
select pg_temp.post();
select pg_temp.right('q3');
select is(pg_temp.asked('patience@example.com') || pg_temp.asked('nobody@example.com'), '21', 'what was asked for an address is counted, whoever has it');
select pg_temp.right('q1', 'q1');
select is(pg_temp.asked('patience@example.com') || pg_temp.asked('ruth@example.com'), '12', 'and taken back for who got in');
select pg_temp.right('q2', 'q2', p_typed => false);
select is(pg_temp.asked('patience@example.com') || pg_temp.asked('ruth@example.com') || pg_temp.asked('nobody@example.com'), '021', 'also with the link, down to nothing');

select pg_temp.start('brian@example.com', 'n1', p_purpose => 'new_password');
select pg_temp.start('ruth@example.com', 'n2');
select pg_temp.post();
select is(pg_temp.may('n1') || pg_temp.may('nothing'), 'falsefalse', 'nobody sets a password before the code');
select pg_temp.right('n1'), pg_temp.right('n2');
select is(pg_temp.may('n1') || pg_temp.may('n1', 'staff') || pg_temp.may('n2'), 'truefalsefalse', 'after it this browser may, on its own side');
select pg_temp.later('15 minutes');
select is(pg_temp.may('n1'), 'false', 'for 15 minutes');

delete from private.message;
select pg_temp.start(e, e) from unnest(array['patience@example.com', 'ruth@example.com']) e;
select count(*) from private.message m, private.message_to_send(m.id, 100, 9);
select pg_temp.start('brian@example.com', 'v3', p_purpose => 'new_password');
select pg_temp.start('brian@example.com', 'v4', p_purpose => 'new_password', p_visitor => 'bb');
update private.message set created_at = created_at + interval '1 second' where visitor like 'b%';
select count(*) from private.message m, private.message_to_send(m.id, 100, 9) where m.state = 'waiting' and m.tried_at is null;
select is(pg_temp.what('brian@example.com'), 'not_sent too_many_from_there, waiting', 'one internet address gets a quarter of the day, and another one its own');
select is((select string_agg(distinct left(visitor, 2), ' ') from private.message), 'aa bb', 'because each message says from where');
insert into private.message (kind, sent_to, good_until, state, reason, tried_at) values ('test', 'refused@example.com', now(), 'not_sent', 'refused', now());
set local role ct_worker;
select set_config('test.today', private.emails_today()::text, true);
reset role;
select is(current_setting('test.today'), '3', 'the worker sees how many went out today');
update private.message set tried_at = tried_at - interval '1 day' where visitor like 'a%';
select is(private.emails_today(), 1, 'and only those');

-- Who may do what, and the nightly work.
select is_empty(
  $$select r || ' ' || t from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r, unnest(string_to_array('login_challenge sign_in_try password', ' ')) t
    where has_any_column_privilege(r, 'private.' || t, 'select, insert, update, references') or has_table_privilege(r, 'private.' || t, 'delete')$$, 'nobody opens these tables');
select results_eq(
  $$select (p.proname || ' ' || r) collate "default" from pg_proc p, unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r
    where p.pronamespace = 'private'::regnamespace and has_function_privilege(r, p.oid, 'execute') and p.proname in ('count_try', 'take_back_try', 'locked_for', 'who_signs_in',
      'words_for_code', 'went_out', 'try_password', 'start_challenge', 'try_code', 'start_session', 'go_on', 'code_was_right', 'choose_business', 'set_new_password', 'end_old_session', 'password_was_right', 'take_back_request', 'may_set_password', 'emails_today') order by 1$$,
  array['choose_business ct_public', 'code_was_right ct_public', 'emails_today ct_worker', 'end_old_session ct_public', 'may_set_password ct_public',
    'password_was_right ct_public', 'set_new_password ct_public', 'start_challenge ct_public', 'try_code ct_public', 'try_password ct_public'],
  'and only a visitor''s request gets in');
delete from private.message;
delete from private.job_run;
insert into private.message (kind, sent_to, good_until, state, reason, created_at)
select 'test', reason || age || '@example.com', now(), 'not_sent', reason, now() - make_interval(hours => age) from unnest(array['nobody', 'too_late']) reason, unnest(array[23, 25]) age;
insert into private.job_run (job, queue, msg_id, try, started_at, ended_at, error)
select job, 'codes', age, 1, now() - make_interval(hours => age), now() - make_interval(hours => age), error
from (values ('send_code', 23, null), ('send_code', 25, null), ('send_code', 26, 'Broken'), ('clean_up', 27, null)) x (job, age, error);
select pg_temp.later('2 hours');
select pg_temp.start('patience@example.com', 'alive');
select pg_temp.try('alive');
select private.clean_up();
select is((select count(*) from private.login_challenge) || ' ' || (select count(*) from private.sign_in_try), '1 1', 'what is still good stays');
select is((select string_agg(split_part(sent_to, '@', 1), ' ' order by sent_to) from private.message where kind = 'test'), 'nobody23 too_late23 too_late25', 'a message for nobody goes after a day');
select is((select string_agg(msg_id::text, ' ' order by msg_id) from private.job_run), '23 26 27', 'and a run that sent a code well');
select pg_temp.later('2 hours');
select private.clean_up();
select is((select count(*) from private.login_challenge) + (select count(*) from private.sign_in_try), 0::bigint, 'what ended is taken out');

select * from finish();
rollback;
