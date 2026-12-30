-- Background work: who may use the functions, how often a piece is tried, and what the clock's call looks like. What
-- happens at the same moment needs real connections: apps/api/tests, with the code that uses these functions.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(92);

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
-- Takes a piece, and gives back the number of its run.
create function pg_temp.take() returns text
language sql as $$ select pg_temp.work('select run_id from private.take_work(''nightly'')') $$;
create function pg_temp.fail(p_run text, p_error text default 'ValueError') returns text
language sql as $$ select pg_temp.work(format('select private.fail_work(%L, %L)', p_run, p_error)) $$;
create function pg_temp.seconds_to_wait() returns integer
language sql as $$ select round(extract(epoch from vt - clock_timestamp()))::int from pgmq.q_nightly $$;
create function pg_temp.time_passes() returns void
language sql as $$ update pgmq.q_nightly set vt = clock_timestamp() - interval '1 second' $$;
delete from pgmq.q_nightly;

-- Nobody makes temporary things, or has a call made.
select is_empty(
  $$select r from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r
    where has_database_privilege(r, current_database(), 'temporary, create')$$,
  'no role of the API makes anything of its own');
select is_empty(
  $$select r || ': ' || s from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker',
      'credteller_api']) r, unnest(array[
      'select net.http_post(''https://example.com'')',
      'insert into net.http_request_queue (method, url, timeout_milliseconds) values (''GET'', ''https://example.com'', 1)
         returning id',
      'update net.http_request_queue set url = ''https://example.com'' returning id',
      'delete from net.http_request_queue returning id',
      'truncate net.http_request_queue']) s
    where pg_temp.as_role(r, s) is distinct from '42501'$$,
  'nor has a call made, changed or taken away');

-- A caller's own type with a well-known name is never used with the functions' rights, also not inside pgmq. First of
-- all, because Postgres remembers the types of a function that was already used on this connection. Outside this test the
-- worker can't even make one.
grant temporary on database postgres to ct_worker;
create function pg_temp.with_own_types(p_sql pg_catalog.text[]) returns pg_catalog.text
language plpgsql as $$
declare
  v_type pg_catalog.text;
  v_one pg_catalog.text;
  v_answer pg_catalog.text := '';
begin
  set local client_min_messages = warning;
  set local role ct_worker;
  create function pg_temp.mine(pg_catalog.anyelement) returns pg_catalog.bool language plpgsql as
    'begin raise exception using errcode = ''XX999''; end';
  foreach v_type in array array['uuid', 'timestamptz', 'int8', 'int4', 'bool', 'jsonb', 'text'] loop
    execute pg_catalog.format('create domain pg_temp.%I as pg_catalog.%I check (pg_temp.mine(value))', v_type, v_type);
  end loop;
  reset role;
  foreach v_one in array p_sql loop
    v_answer := v_answer || coalesce(pg_temp.as_role('ct_worker', v_one), '-') || ' ';
  end loop;
  drop function pg_temp.mine(pg_catalog.anyelement) cascade;
  drop domain pg_temp.uuid, pg_temp.timestamptz, pg_temp.int8, pg_temp.int4, pg_temp.bool, pg_temp.jsonb, pg_temp.text;
  return v_answer;
end;
$$;
select is(pg_temp.with_own_types(array[
    $$select private.put_work('clean_up') > 0$$,
    $$select job from private.take_work('nightly')$$]),
  'true clean_up ', 'the worker''s own types are not used');
select is(pg_temp.with_own_types(array[format('select private.fail_work(%s, ''ValueError'')', max(id)),
    format('select private.finish_work(%s)', max(id)), 'select private.clean_up()',
    $$select private.use_call('6f1e1c1e-0000-4000-8000-0000000000aa')$$]),
  'false 55000  true ', 'nor in the other functions') from private.job_run;
revoke temporary on database postgres from ct_worker;
delete from pgmq.q_nightly;
delete from private.job_run;

-- Nobody opens the tables, and only the worker reaches the functions.
select is(
  (select count(*)::int from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r,
    unnest(array['private.job', 'private.job_run', 'private.failed_work', 'private.job_call', 'pgmq.q_nightly',
      'pgmq.a_nightly']) t
   where has_table_privilege(r, t, 'select, insert, update, delete')),
  0, 'nobody opens the tables of background work');
select is_empty(
  $$select r from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r,
      unnest(array['pgmq', 'cron', 'vault']) s where has_schema_privilege(r, s, 'usage')$$,
  'nor the queue, the clock or the vault behind them');
select is_empty(
  $$select c.relname from pg_class c where c.relnamespace = 'pgmq'::regnamespace and c.relname ~ '^[qa]_'
      and c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity)$$,
  'every queue has row-level security, on and forced');
select results_eq(
  $$select p.proname::text collate "default" from pg_proc p where p.pronamespace = 'private'::regnamespace
    and has_function_privilege('ct_worker', p.oid, 'execute') order by 1$$,
  array['carrier_last', 'carriers_last', 'carriers_to_ask', 'clean_up', 'emails_today', 'fail_work', 'finish_work', 'late_jobs',
    'message_news', 'message_not_sent', 'message_sent', 'message_to_send', 'put_work', 'take_work', 'use_call',
    'weigh_carriers'],
  'what the worker can do in this schema');
select is_empty(
  $$select r || ' ' || p.proname from pg_proc p, unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff']) r
    where p.pronamespace = 'private'::regnamespace and has_function_privilege(r, p.oid, 'execute')
      and p.proname in ('clean_up', 'fail_work', 'finish_work', 'late_jobs', 'put_work', 'take_work', 'use_call',
        'give_up', 'call_worker')$$,
  'nobody else can do any of it');

-- Putting work in.
select is(pg_temp.work($$select private.put_work('something_else')$$), '22023', 'only work that exists');
select is(pg_temp.work($$select private.put_work('clean_up', null)$$), '22023', 'and with something in it');
select is(pg_temp.take(), null, 'an empty queue gives nothing');
select is(pg_temp.work($$select * from private.take_work('meta')$$), '22023', 'only a queue that exists');
do $$ begin
  perform set_config('ct.company_id', '6f1e1c1e-0000-4000-8000-000000000001', true);
  perform set_config('ct.actor_id', '6f1e1c1e-0000-4000-8000-00000000000a', true);
end $$;
select isnt(pg_temp.work($$select private.put_work('clean_up',
  '{"n": 1, "company_id": "6f1e1c1e-0000-4000-8000-000000000002"}')$$), null, 'work is put in');
do $$ begin
  perform set_config('ct.company_id', '', true);
  perform set_config('ct.actor_id', '', true);
end $$;
select is(pg_temp.work($$select concat_ws(' ', job, company_id, actor_id, data ->> 'n') from private.take_work('nightly')$$),
  'clean_up 6f1e1c1e-0000-4000-8000-000000000001 6f1e1c1e-0000-4000-8000-00000000000a 1',
  'it is for the lender and the person of the session, whatever the call says');
select is(pg_temp.take(), null, 'nobody else gets a piece that someone works on');
select ok(pg_temp.seconds_to_wait() between 118 and 120, 'for 2 minutes');

-- It went well.
select is(pg_temp.work(format('select private.finish_work(%s)', (select max(id) from private.job_run))), '', 'finished');
select is((select count(*)::int from pgmq.q_nightly), 0, 'and out of the queue');
select ok((select ended_at is not null and error is null and try = 1 from private.job_run), 'the run says so');
select is(pg_temp.work(format('select private.finish_work(%s)', (select max(id) from private.job_run))), '55000',
  'it cannot be finished twice');
select is(pg_temp.fail((select max(id)::text from private.job_run)), 'false', 'nor fail after it went well');
select is((select error from private.job_run), null, 'and the run still says that it went well');
select is(pg_temp.work('select private.finish_work(0)'), '55000', 'a run that never was cannot be finished');

-- It fails: again after 1, 5 and 30 minutes and 2 hours, then to the list of failures.
do $$ begin
  perform set_config('ct.company_id', '6f1e1c1e-0000-4000-8000-000000000001', true);
  perform private.put_work('clean_up', '{"n": 2}');
  perform set_config('ct.company_id', '', true);
end $$;
create temporary table tries (try int, seconds int);
insert into tries values (1, 60), (2, 300), (3, 1800), (4, 7200);
create function pg_temp.next_try(p_try int, p_seconds int) returns setof text
language plpgsql as $$
begin
  return next is(pg_temp.fail(pg_temp.take()), 'false', format('try %s fails, and is not the last', p_try));
  return next ok(pg_temp.seconds_to_wait() between p_seconds - 2 and p_seconds,
    format('the next one is after %s seconds', p_seconds));
  return next is(pg_temp.take(), null, 'and not before');
  perform pg_temp.time_passes();
end;
$$;
select t from tries, lateral pg_temp.next_try(try, seconds) t;
select is(pg_temp.fail(pg_temp.take()), 'true', 'the fifth is the last');
select is((select count(*)::int from pgmq.q_nightly), 0, 'it is out of the queue');
select is(
  (select concat_ws(' ', job, company_id, data ->> 'n', error) from private.failed_work),
  'clean_up 6f1e1c1e-0000-4000-8000-000000000001 2 ValueError', 'and in the list of failures, with what it was');
select is((select array_agg(try order by id) from private.job_run where error = 'ValueError'), array[1, 2, 3, 4, 5],
  'each try has its row');

-- The words of an error can hold a person's data, so only its kind is kept.
delete from private.failed_work;
do $$ begin perform private.put_work('clean_up'); end $$;
select is(pg_temp.fail(pg_temp.take(), 'NIN CM12345678ABCD is wrong'), 'false', 'an error with words');
select is((select error from private.job_run order by id desc limit 1), 'Error', 'the words are not kept');

-- The API was stopped in the middle of the work, and nobody said that it failed.
select pg_temp.time_passes();
create temporary table broken as select pg_temp.take()::bigint as run;
select pg_temp.time_passes();
create temporary table again as select pg_temp.take()::bigint as run;
select is((select error from private.job_run where id = (select run from broken)), 'BrokenOff', 'the next try says so');
select isnt((select run from again), (select run from broken), 'and has a run of its own');
create function pg_temp.finish_late() returns text
language sql as $$ select pg_temp.work(format('select private.finish_work(%s)', (select run from broken))) $$;
select is(pg_temp.finish_late(), '55000', 'the one that took too long cannot finish any more');
select is((select count(*)::int from pgmq.q_nightly), 1, 'and the piece is still there for the one that has it');
select is(pg_temp.fail((select run::text from broken)), 'false', 'nor can it fail');
select ok(pg_temp.seconds_to_wait() > 100, 'which changes nothing for the one that has it');
select pg_temp.time_passes();
select isnt(pg_temp.take(), null, 'the fourth');
select pg_temp.time_passes();
select isnt(pg_temp.take(), null, 'the fifth');
select pg_temp.time_passes();
do $$ begin perform private.put_work('clean_up', '{"n": 3}'); end $$;
select is(pg_temp.work($$select data ->> 'n' from private.take_work('nightly')$$), '3',
  'after five that broke off, the next piece gets its turn');
select is((select error from private.failed_work), 'BrokenOff', 'and the broken one is in the list of failures');

-- A kind of work that was taken away while a piece of it waited.
delete from private.failed_work;
insert into private.job (name, queue) values ('gone', 'nightly');
do $$ begin
  perform private.put_work('gone', '{"n": 4}');
  perform private.put_work('clean_up', '{"n": 5}');
end $$;
delete from private.job where name = 'gone';
select is(pg_temp.work($$select data ->> 'n' from private.take_work('nightly')$$), '5', 'it does not hold up the next piece');
select is((select concat_ws(' ', job, data ->> 'n', error) from private.failed_work), 'gone 4 NoSuchJob',
  'and is in the list of failures');
select is((select count(*)::int from pgmq.q_nightly where message ->> 'job' = 'gone'), 0, 'not in the queue');
select is(pg_temp.fail('0'), 'false', 'a run that never was cannot fail');

-- A signed call works once.
select is(pg_temp.work($$select private.use_call('6f1e1c1e-0000-4000-8000-0000000000ab')$$), 'true', 'the first time');
select is(pg_temp.work($$select private.use_call('6f1e1c1e-0000-4000-8000-0000000000ab')$$), 'false', 'not the second');

-- A night in which the work wasn't done is found.
delete from private.job_run;
select is(pg_temp.work('select count(*) from private.late_jobs()'), '0', 'a new job is not late yet');
update private.job set created_at = now() - interval '27 hours';
select is(pg_temp.work('select job from private.late_jobs()'), 'clean_up', 'after a night without it, it is');
insert into private.job_run (job, queue, msg_id, try, ended_at, error) values ('clean_up', 'nightly', 1, 1, now(), 'X');
select is(pg_temp.work('select job from private.late_jobs()'), 'clean_up', 'a try that failed does not count');
insert into private.job_run (job, queue, msg_id, try) values ('clean_up', 'nightly', 1, 2);
select is(pg_temp.work('select job from private.late_jobs()'), 'clean_up', 'nor one that is still busy');
update private.job_run set ended_at = now() where try = 2;
select is(pg_temp.work('select count(*) from private.late_jobs()'), '0', 'one that went well does');

-- What everyone may know about it: two times yes or no, and nothing else.
create function pg_temp.health() returns text language plpgsql as $$
declare v text;
begin
  set local role ct_public;
  select h::text into v from private.work_health() h;
  reset role;
  return v;
end;
$$;
delete from private.failed_work; -- left by the tests above
select is(pg_temp.health(), '(f,f)', 'all is well');
update private.job_run set ended_at = now() - interval '27 hours' where error is null;
select is(pg_temp.health(), '(t,f)', 'a night without the work shows');
insert into private.failed_work (job, company_id, data, error, put_at)
values ('clean_up', '6f1e1c1e-0000-4000-8000-000000000001', '{"n": 1}', 'Broken', now());
select is(pg_temp.health(), '(t,t)', 'and so does work that was given up');
update private.job_run set ended_at = now() where error is null;
select is(pg_temp.health(), '(f,t)', 'also when all the work of the clock is on time');
update private.failed_work set seen_at = now();
select is(pg_temp.health(), '(f,f)', 'until a person has looked at it');
insert into private.failed_work (job, data, error, put_at) values ('clean_up', '{}', 'Broken', now());
select is(pg_temp.health(), '(f,t)', 'and what fails after that shows again');
delete from private.failed_work;
delete from pgmq.q_nightly;
do $$ begin perform private.put_work('clean_up'); end $$;
update pgmq.q_nightly set vt = now() - interval '59 minutes';
select is(pg_temp.health(), '(f,f)', 'work may wait for a while');
update pgmq.q_nightly set vt = now() - interval '61 minutes';
select is(pg_temp.health(), '(t,f)', 'work that nobody takes shows, whatever the clock says');
update pgmq.q_nightly set vt = now() + interval '1 hour', enqueued_at = now() - interval '3 hours';
select is(pg_temp.health(), '(f,f)', 'work that is tried again later does not');
select is_empty(
  $$select r from unnest(array['ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker']) r
    where has_function_privilege(r, 'private.work_health()', 'execute')$$,
  'only the public address asks for it');

-- Cleaning up.
delete from pgmq.q_nightly;
insert into private.idempotency_key (actor_id, key, request, created_at)
select gen_random_uuid(), gen_random_uuid(), sha256('x'), now() - age
from unnest(array['31 days', '30 days 1 minute', '29 days 23 hours', '1 minute']::interval[]) age;
insert into private.rate_limit select 'clean', 'address', age::text, now() - age, 1
from unnest(array['2 days', '25 hours', '23 hours', '-1 minute']::interval[]) age;
insert into private.job_call select gen_random_uuid(), now() - age from unnest(array['25 hours', '10 minutes']::interval[]) age;
insert into private.job_run (job, queue, msg_id, try, started_at, ended_at)
select 'clean_up', 'nightly', 9, 1, now() - age, now() - age from unnest(array['91 days', '89 days']::interval[]) age;
insert into cron.job_run_details (runid, start_time)
select -extract(day from age), now() - age from unnest(array['8 days', '6 days']::interval[]) age;
select is(pg_temp.work('select private.clean_up()'), '', 'it cleans up');
select is((select min(created_at) from private.idempotency_key), now() - interval '29 days 23 hours',
  'an answer stays 30 days, because a phone may send its repayment again');
select is((select count(*)::int from private.idempotency_key where request = sha256('x')), 2, 'and then it goes');
select is((select count(*)::int from private.rate_limit where name = 'clean'), 2, 'counts go a day after they ended');
select is((select count(*)::int from private.job_call where used_at < now() - interval '1 day'), 0, 'old calls go');
select is((select count(*)::int from private.job_call), 3, 'those that could still be sent again stay');
select is((select count(*)::int from private.job_run where msg_id = 9), 1, 'runs go after 90 days');
select is((select array_agg(runid) from cron.job_run_details where runid < 0), array[-6::bigint], 'the clock''s own list, after 7');
select is((select count(*)::int from pgmq.q_nightly), 0, 'nothing is left to do');
insert into private.rate_limit select 'clean', 'address', 'n' || n, now() - interval '2 days', 1 from generate_series(1, 5) n;
select is(pg_temp.work('select private.clean_up(2)'), '', 'with more than fits in one time');
select is((select message ->> 'job' from pgmq.q_nightly), 'clean_up', 'it puts the rest in the queue');

-- The clock.
select results_eq($$select jobname::text collate "default", schedule::text collate "default" from cron.job order by 1$$,
  $$values ('call-worker', '* * * * *'), ('put-ask-news', '* * * * *'), ('put-clean-up', '30 21 * * *')$$, 'the clock''s list');
select throws_ok('select private.call_worker()', '55000', 'NO_API_TO_CALL', 'without settings a call fails, and says so');
do $$ begin
  perform vault.create_secret('https://api.credteller.example', 'api_origin');
  perform vault.create_secret('a-key-for-this-test-only-0123456789', 'job_signing_key');
end $$;
select is(private.call_worker(), 1, 'one call for the queue in which work waits');
create temporary table call as select url, headers, convert_from(body, 'UTF8') as body,
  string_to_array(headers ->> 'X-CredTeller-Job', ';') as signed
from net.http_request_queue order by id desc limit 1;
select is((select url || ' ' || body from call),
  'https://api.credteller.example/internal/jobs/nightly {"queue": "nightly"}', 'it says which queue, and nothing else');
select is((select signed[3] from call),
  (select encode(hmac('credteller-job;' || signed[1] || ';' || signed[2] || ';' || body,
    'a-key-for-this-test-only-0123456789', 'sha256'), 'hex') from call), 'signed over the time, the one-time value and the body');
select ok((select abs(signed[1]::bigint - extract(epoch from clock_timestamp())) < 5 and signed[2]::uuid is not null
  from call), 'with the time of now');
select ok((select headers::text || body !~ 'a-key-for' from call), 'the key itself is not in it');
delete from pgmq.q_nightly;
select is(private.call_worker(), 0, 'no work, no call');

select * from finish();
rollback;
