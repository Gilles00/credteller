-- Messages: who may put one in, who may read one, what stops one, and that a code doesn't wait for the clock.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(52);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker, credteller_api to postgres with set true;
create function pg_temp.as_role(p_role text, p_sql text) returns text
language plpgsql as $$
declare
  v_answer pg_catalog.text;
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
create function pg_temp.work(p_sql text) returns text language sql as $$ select pg_temp.as_role('ct_worker', p_sql) $$;
create function pg_temp.put(p_to text, p_job text default 'send_notice', p_lasts interval default '15 minutes')
returns uuid language sql as $$
  select private.put_message(p_job, 'test', p_to, '{"person": "Nakato Grace"}', p_lasts,
    '6f1e1c1e-0000-4000-8000-0000000000cc')
$$;
create function pg_temp.to_send(p_id uuid, p_one int default 10, p_day int default 100) returns text
language sql as $$
  select pg_temp.work(format('select concat_ws('' '', kind, sent_to, names ->> ''person'', secret_id)
    from private.message_to_send(%L, %s, %s)', p_id, p_one, p_day))
$$;
create function pg_temp.sent(p_id uuid) returns text
language sql as $$ select pg_temp.work(format('select private.message_sent(%L, ''brevo'', ''<1@x>'')', p_id)) $$;
create function pg_temp.what(p_id uuid) returns text
language sql as $$ select concat_ws(' ', state, reason, carrier, carrier_ref) from private.message where id = p_id $$;

-- Who may do what.
select is(
  (select count(*)::int from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r,
    unnest(array['private.message', 'private.call_permit', 'pgmq.q_codes', 'pgmq.a_codes', 'pgmq.q_notices',
      'pgmq.a_notices']) t
   where has_table_privilege(r, t, 'select, insert, update, delete')),
  0, 'nobody opens the messages or their queues');
select is_empty(
  $$select r || ' ' || p.proname from pg_proc p,
      unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r
    where p.pronamespace = 'private'::regnamespace and p.proname in ('put_message', 'call_queue', 'call_worker')
      and has_function_privilege(r, p.oid, 'execute')$$,
  'none of the API''s roles sends what it likes in our name, or has the API called');
select is_empty(
  $$select r || ' ' || p.proname from pg_proc p, unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff']) r
    where p.pronamespace = 'private'::regnamespace and p.proname like 'message%'
      and has_function_privilege(r, p.oid, 'execute')$$,
  'and only the worker learns what is in one');

-- Putting one in.
select throws_ok($$select private.put_message('clean_up', 'test', 'a@example.com', '{}', '1 hour')$$, '22023',
  'NO_SUCH_JOB', 'only the work that sends');
select throws_ok($$select private.put_message(null, 'test', 'a@example.com', '{}', '1 hour')$$, '22023', 'NO_SUCH_JOB',
  'and never none');
select throws_ok(format('select private.put_message(''send_notice'', ''test'', %L, ''{}'', ''1 hour'')', bad), '23514', null,
  format('"%s" is no address', replace(bad, E'\n', '\n')))
from unnest(array['nakato', 'nakato@', 'a@b@c', E'a@example.com\nBcc: b@example.com', 'a b@example.com']) bad;
do $$ begin
  perform set_config('ct.company_id', '6f1e1c1e-0000-4000-8000-000000000001', true);
  perform set_config('ct.actor_id', '6f1e1c1e-0000-4000-8000-00000000000a', true);
end $$;
create temporary table one as select pg_temp.put('nakato@example.com') as id;
do $$ begin
  perform set_config('ct.company_id', '', true);
  perform set_config('ct.actor_id', '', true);
end $$;
select is((select concat_ws(' ', state, company_id, actor_id) from private.message),
  'waiting 6f1e1c1e-0000-4000-8000-000000000001 6f1e1c1e-0000-4000-8000-00000000000a',
  'it knows the lender and the person of the session');
select is((select message -> 'data' from pgmq.q_notices), (select jsonb_build_object('message', id) from one),
  'the queue holds its number and nothing else');

-- Sending it.
select is((select pg_temp.to_send(id) from one),
  'test nakato@example.com Nakato Grace 6f1e1c1e-0000-4000-8000-0000000000cc', 'the worker gets what it needs');
select is((select pg_temp.what(id) from one), 'waiting', 'which changes nothing yet: a try can fail');
select is((select pg_temp.sent(id) from one), null, 'a company took it');
select is((select pg_temp.what(id) from one), 'sent brevo <1@x>', 'and it says which');
select is((select pg_temp.to_send(id) from one), null, 'then nobody sends it again');
select is((select pg_temp.work(format('select private.message_not_sent(%L, ''no_carrier'')', id)) from one), null,
  'nor says that it was not sent');
select is((select pg_temp.what(id) from one), 'sent brevo <1@x>', 'because it was');
select is(pg_temp.to_send(gen_random_uuid()), null, 'a message that never was gives nothing');

-- What stops one.
create temporary table late as select pg_temp.put('late@example.com', p_lasts => '0 seconds') as id;
select is((select pg_temp.to_send(id) from late), null, 'a code that is no good any more is not sent');
select is((select pg_temp.what(id) from late), 'not_sent too_late', 'and it says why');
create temporary table again as select pg_temp.put('NAKATO@example.com') as id;
select is((select pg_temp.to_send(id, 1) from again), null, 'one address gets only so many in an hour, however it is written');
select is((select pg_temp.what(id) from again), 'not_sent too_many', 'and it says why');
create temporary table other as select pg_temp.put('other@example.com') as id;
select isnt((select pg_temp.to_send(id, 1) from other), null, 'which stops nobody else');
select is((select pg_temp.to_send(id, 1, 1) from other), null, 'all addresses together get only so many in a day');
select is((select pg_temp.what(id) from other), 'not_sent too_many_today', 'and it says why');
update private.message set tried_at = now() - interval '61 minutes' where state = 'sent';
create temporary table later as select pg_temp.put('nakato@example.com') as id;
select isnt((select pg_temp.to_send(id, 1) from later), null, 'after an hour the address gets one again');
select is((select pg_temp.work(format('select private.message_not_sent(%L, ''Not a Reason'')', id)) from later), '23514',
  'a reason is one of our own words');

-- Two workers at once: the second one sees what the first one is still sending.
create temporary table first as select pg_temp.put('two@example.com') as id;
create temporary table second as select pg_temp.put('two@example.com') as id;
select isnt((select pg_temp.to_send(id, 1) from first), null, 'one worker has it');
select isnt((select pg_temp.to_send(id, 1) from first), null, 'and gets it again when its try broke off');
select is((select pg_temp.to_send(id, 1) from second), null, 'another worker sends no second one meanwhile');
create temporary table third as select pg_temp.put('two@example.com') as id;
select is((select pg_temp.work(format('select private.message_not_sent(%L, ''refused'')', id)) from first), null, 'when no company takes it');
select isnt((select pg_temp.to_send(id, 1) from third), null, 'it does not count');

-- Given up after five tries.
delete from pgmq.q_notices;
create temporary table lost as select pg_temp.put('lost@example.com') as id;
do $$
declare
  v_run bigint;
begin
  for n in 1..5 loop
    update pgmq.q_notices set vt = now();
    select run_id into v_run from private.take_work('notices');
    perform private.fail_work(v_run, 'TimeoutError');
  end loop;
end $$;
select is((select pg_temp.what(id) from lost), 'not_sent gave_up', 'a message that is given up says so');
select is((select data ->> 'message' from private.failed_work), (select id::text from lost), 'and we are told');

-- A code doesn't wait for the clock.
delete from net.http_request_queue;
select isnt(pg_temp.put('code@example.com', 'send_code'), null, 'without settings a code is put in all the same');
select is((select count(*)::int from net.http_request_queue), 0, 'and waits for the clock');
do $$ begin
  perform vault.create_secret('https://api.credteller.example', 'api_origin');
  perform vault.create_secret('a-key-for-this-test-only-0123456789', 'job_signing_key');
end $$;
select isnt(pg_temp.put('notice@example.com'), null, 'a notice');
select is((select count(*)::int from net.http_request_queue), 0, 'can wait a minute');

-- As it really happens: a function with more rights, called for a visitor who has none.
create function private.ask_for_test() returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  perform private.put_message('send_code', 'test', 'visitor@example.com', '{}', '15 minutes');
  return (select count(*) from net.http_request_queue);
end;
$$;
grant execute on function private.ask_for_test() to ct_public;
select is(pg_temp.as_role('ct_public', 'select private.ask_for_test()'), '1', 'the API is called for a code at once');
select is((select url || ' ' || convert_from(body, 'UTF8') from net.http_request_queue),
  'https://api.credteller.example/internal/jobs/codes {"queue": "codes"}', 'for the queue of the codes, and nothing else');
select is((select count(*)::int from private.call_permit), 0, 'the permit is gone after that one call');
select is(pg_temp.as_role('ct_public', 'select net.http_post(''https://example.com'')'), '42501',
  'so a visitor still can''t have one made, in the same transaction');
select is(pg_temp.as_role('ct_worker', 'select net.http_post(''https://example.com'')'), '42501', 'nor can the worker');
insert into private.call_permit values (pg_current_xact_id());
select is(pg_temp.as_role('ct_public', 'delete from net.http_request_queue returning id'), '42501',
  'a permit is for making a call, not for taking one away');
delete from private.call_permit;
insert into private.call_permit values ('1');
select is(pg_temp.as_role('ct_public', 'select net.http_post(''https://example.com'')'), '42501',
  'nor does the permit of another transaction help');
delete from private.call_permit;
delete from net.http_request_queue;
select is(private.call_worker(), 2, 'the clock still calls for every queue in which work waits');

-- Someone who isn't signed in can't fill the queue without end.
do $$ begin
  perform pgmq.send('codes', '{}') from generate_series(1, 500 - (select count(*)::int from pgmq.q_codes));
end $$;
select throws_ok($$select pg_temp.put('more@example.com', 'send_code')$$, '53400', 'TOO_MANY_WAIT', 'enough codes wait');
select isnt(pg_temp.put('more@example.com'), null, 'which does not stop a notice');

-- Cleaning up.
update private.message set created_at = now() - interval '31 days' where sent_to = 'late@example.com';
update private.message set created_at = now() - interval '29 days' where sent_to = 'other@example.com';
select is(pg_temp.work('select private.clean_up()'), '', 'the nightly work');
select is((select string_agg(sent_to, ' ' order by sent_to) from private.message where sent_to ~ '^(late|other)@'),
  'other@example.com', 'takes messages out after 30 days');

select * from finish();
rollback;
