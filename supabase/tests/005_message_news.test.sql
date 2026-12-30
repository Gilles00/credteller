-- What became of a message, and which company comes first.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(28);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker, credteller_api to postgres with set true;
create function pg_temp.work(p_sql text) returns text
language plpgsql as $$
declare
  v_answer pg_catalog.text;
begin
  set local role ct_worker;
  begin
    execute p_sql into v_answer;
  exception when others then
    v_answer := sqlstate;
  end;
  reset role;
  return v_answer;
end;
$$;
create function pg_temp.sent(p_ref text, p_carrier text default 'mailjet', p_ago interval default '1 minute',
  p_to text default null) returns uuid
language sql as $$
  insert into private.message (kind, sent_to, good_until, state, carrier, carrier_ref, sent_at, tried_at)
  values ('test', coalesce(p_to, p_ref || '@example.com', 'a@example.com'), now(), 'sent', p_carrier, p_ref, now() - p_ago, now() - p_ago) returning id
$$;
create function pg_temp.news(p_carrier text, p_news text) returns text
language sql as $$ select pg_temp.work(format('select private.message_news(%L, %L)', p_carrier, p_news)) $$;
create function pg_temp.what(p_ref text) returns text
language sql as $$ select string_agg(concat_ws(' ', carrier, state, reason), ', ' order by carrier) from private.message where carrier_ref = p_ref $$;
create function pg_temp.weigh() returns text
language sql as $$ select pg_temp.work('select string_agg(w, '' '') from private.weigh_carriers(''{mailjet,brevo}'') w') $$;
create function pg_temp.last() returns text
language sql as $$ select pg_temp.work('select string_agg(carrier || '' '' || (until - now()), '', '') from private.carriers_last()') $$;

select is(
  (select count(*)::int from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r
   where has_table_privilege(r, 'private.carrier', 'select, insert, update, delete')), 0, 'nobody opens the companies');
select is_empty(
  $$select r || ' ' || p.proname from pg_proc p, unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff']) r
    where p.pronamespace = 'private'::regnamespace and (p.proname ~ 'carrier' or p.proname ~ 'news')
      and has_function_privilege(r, p.oid, 'execute')$$, 'only the worker hears the news');

-- The question.
select private.put_ask_news();
select is((select count(*)::int from pgmq.q_notices), 0, 'nothing was sent, so nobody asks');
do $$ begin perform pg_temp.sent(null); end $$;
select private.put_ask_news();
select is((select count(*)::int from pgmq.q_notices), 0, 'nor about a message of which the company gave no number');
do $$ begin perform pg_temp.sent('1'); end $$;
select private.put_ask_news();
select private.put_ask_news();
select is((select string_agg(message ->> 'job', ' ') from pgmq.q_notices), 'ask_news', 'one question at a time');
do $$ begin perform pg_temp.sent('old', 'brevo', '2 days'); end $$;
select is(pg_temp.work('select string_agg(carrier, '' '') from private.carriers_to_ask()'), 'mailjet',
  'nobody asks about what is older than a day');

-- The answer.
do $$ begin
  perform pg_temp.sent('1', 'brevo');
  perform pg_temp.sent('2');
  perform pg_temp.sent('3');
end $$;
select is(pg_temp.news('mailjet', '{"1": "arrived", "2": "no_such_address", "9": "arrived"}'), null, 'news');
select is(pg_temp.what('1'), 'brevo sent, mailjet arrived', 'each company speaks for its own messages only');
select is(pg_temp.what('2'), 'mailjet did_not_arrive no_such_address', 'with the reason');
select is(pg_temp.what('3'), 'mailjet sent', 'without news nothing is known');
select is(pg_temp.news('mailjet', '{"1": "bounced", "2": "arrived"}'), null, 'other news later');
select is(pg_temp.what('1'), 'brevo sent, mailjet arrived', 'what arrived stays so');
select is(pg_temp.what('2'), 'mailjet arrived', 'and a second try can still arrive');
select is(pg_temp.news('mailjet', '{"3": "Nakato <a@example.com>"}'), '23514', 'a reason is one of our own words');

-- Which company comes last. The people p1 to p9 got an email from us before.
do $$ begin
  for n in 1..9 loop perform pg_temp.sent('before' || n, 'brevo', '2 days', 'p' || n || '@example.com'); end loop;
end $$;
update private.message set state = 'arrived' where carrier_ref like 'before%';
create function pg_temp.round(p_carrier text, p_bad int[], p_good int[] default '{}') returns text
language plpgsql as $$
begin
  update private.message set sent_at = now() - interval '1 hour' where sent_at > now() - interval '10 minutes';
  update private.message set created_at = now() - interval '1 hour' where reason = 'nobody';
  perform pg_temp.sent('bad' || n, p_carrier, p_to => 'P' || n || '@example.com') from unnest(p_bad) n;
  perform pg_temp.sent('good' || n, p_carrier, p_to => 'p' || n || '@example.com') from unnest(p_good) n;
  update private.message set state = 'did_not_arrive', reason = 'bounced'
  where carrier_ref like 'bad%' and sent_at > now() - interval '10 minutes';
  return pg_temp.weigh();
end;
$$;
select is(pg_temp.round('mailjet', '{1,2}'), null, 'two people are too few');
select is(pg_temp.round('mailjet', '{1,1,1,1,1}'), null, 'and so is one, however often they ask');
select is(pg_temp.round('mailjet', '{11,12,13,14,15,16}'), null, 'people who never got an email from us don''t count');
select is(pg_temp.round('mailjet', '{1,2,3}', '{4,5,6}'), null, 'half is not most');
do $$ begin perform private.carrier_last('mailjet', '5 minutes'); end $$;
select is(pg_temp.round('mailjet', '{1,2,3,7}', '{4,5,6}'), 'mailjet', 'four of seven are, also when it is last for a moment');
select is(pg_temp.last(), 'mailjet 01:00:00', 'so it comes last for an hour');
select is(pg_temp.round('mailjet', '{1,2,3}'), null, 'and that is told once');
select is(pg_temp.work('select private.carrier_last(''mailjet'', ''5 minutes'')'), null, 'a shorter time');
select is(pg_temp.last(), 'mailjet 01:00:00', 'does not end a longer one');
select is(pg_temp.round('brevo', '{1,2,3}'), 'brevo', 'when the other one fails too, we are told');
select is(pg_temp.last(), 'mailjet 01:00:00', 'but the only one that is left stays where it is');
update private.carrier set last_until = now();
select is(pg_temp.last(), null, 'after an hour it has its place back');
create temporary table nobody as
  select pg_temp.round('mailjet', '{1,2,3}', '{4,5}') as before;
update private.carrier set last_until = now();
insert into private.message (kind, sent_to, good_until, state, reason) values ('test', 'nobody@example.com', now(), 'not_sent', 'nobody');
select is((select before || ' ' || coalesce(pg_temp.weigh(), 'none') from nobody), 'mailjet none',
  'a request for somebody we don''t know counts like an email that arrived');
select is((select schedule::text from cron.job where jobname = 'put-ask-news'), '* * * * *', 'the clock asks every minute');
select * from finish();
rollback;
