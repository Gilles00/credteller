-- Counting requests, and the same request sent twice: who may use the functions, and what they answer. What happens at
-- the same moment needs real connections: apps/api/tests, with the code that uses these functions.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(47);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker to postgres with set true;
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
create function pg_temp.i_am(p_actor text, p_company text) returns void
language sql as $$
  select set_config('ct.actor_id', p_actor, true), set_config('ct.company_id', p_company, true);
$$;

-- A caller's own type with a well-known name is never used with the function's rights. First of all, because
-- Postgres remembers the types of a function that was already used on this connection. Outside this test they can't even
-- make one.
grant temporary on database postgres to ct_public, ct_lender;
create function pg_temp.with_own_types(p_role pg_catalog.text, p_sql pg_catalog.text) returns pg_catalog.text
language plpgsql as $$
declare
  v_type pg_catalog.text;
  v_answer pg_catalog.text;
begin
  set local client_min_messages = warning;
  execute pg_catalog.format('set local role %I', p_role);
  create function pg_temp.mine(pg_catalog.anyelement) returns pg_catalog.bool language plpgsql as
    'begin raise exception using errcode = ''XX999''; end';
  foreach v_type in array array['uuid', 'timestamptz', 'int4', 'int2', 'text'] loop
    execute pg_catalog.format('create domain pg_temp.%I as pg_catalog.%I check (pg_temp.mine(value))', v_type, v_type);
  end loop;
  reset role;
  v_answer := pg_temp.as_role(p_role, p_sql);
  drop function pg_temp.mine(pg_catalog.anyelement) cascade;
  drop domain pg_temp.uuid, pg_temp.timestamptz, pg_temp.int4, pg_temp.int2, pg_temp.text;
  return v_answer;
end;
$$;
select is(pg_temp.with_own_types('ct_public', $$select private.count_request('own', 'address', 1, 60, 'a')$$), '0',
  'a visitor''s own types are not used');
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000e', '6f1e1c1e-0000-4000-8000-000000000001');
select is(pg_temp.with_own_types('ct_lender', $$select state from private.remember_request(
  '6f1e1c1e-0000-4000-8000-0000000000fe', '\x0000000000000000000000000000000000000000000000000000000000000000')$$), 'new', 'nor a lender''s');
revoke temporary on database postgres from ct_public, ct_lender;

-- Nobody opens the tables.
select is(pg_temp.as_role(r, 'select count(*) from private.rate_limit'), '42501', r || ' cannot read the counts')
from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker']) r;
select is(pg_temp.as_role(r, 'select count(*) from private.idempotency_key'), '42501', r || ' cannot read answers')
from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker']) r;

-- Counting by address.
select pg_temp.i_am('', '');
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60, 'a')$$), '0', 'the first');
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60, 'a')$$), '0', 'the last');
select ok(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60, 'a')$$)::int
  between 1 and 60, 'one too many is told how long to wait');
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60, 'b')$$), '0',
  'another address has its own count');
select is(pg_temp.as_role('ct_public', $$select private.count_request('u', 'address', 2, 60, 'a')$$), '0',
  'another limit has its own count');
do $$ begin
  for i in 1..5 loop perform private.count_request('t', 'address', 2, 60, 'a'); end loop;
end $$;
select is((select hits from private.rate_limit where name = 't' and subject = 'a'), 3, 'the count does not grow on');
update private.rate_limit set ends_at = clock_timestamp() + interval '30 seconds' where name = 't' and subject = 'a';
select ok(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60, 'a')$$)::int
  between 28 and 30, 'the wait is what is left of the period');
select ok((select ends_at < clock_timestamp() + interval '31 seconds' from private.rate_limit
  where name = 't' and subject = 'a'), 'asking again does not make the wait longer');
update private.rate_limit set ends_at = now() - interval '1 second' where name = 't' and subject = 'a';
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60, 'a')$$), '0',
  'after the period it starts again');

-- Counting by user and lender: only the session says who that is.
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'user', 2, 60, 'x')$$), '22023',
  'a visitor is not a user, whatever they send');
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60)$$), '22023',
  'no address is an error, not a free pass');
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60, '')$$), '22023',
  'and so is an empty one');
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-000000000001');
select is(pg_temp.as_role('ct_lender', $$select private.count_request('t', 'lender', 1, 60, 'someone-else')$$), '0',
  'a lender is counted');
select is(
  (select subject from private.rate_limit where counted_by = 'lender'), '6f1e1c1e-0000-4000-8000-000000000001',
  'under their own id, not the one in the call');
select is(pg_temp.as_role('ct_lender', $$select private.count_request('t', 'user', 1, 60)$$), '0', 'a user is counted');
select is((select subject from private.rate_limit where counted_by = 'user'), '6f1e1c1e-0000-4000-8000-00000000000a',
  'under their own id, not their lender''s');
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000c', '');
select is(pg_temp.as_role(r, format('select private.count_request(%L, %L, 1, 60)', r, 'user')), '0', r || ' is counted')
from unnest(array['ct_borrower', 'ct_staff']) r;
select is(pg_temp.as_role('ct_worker', $$select private.count_request('t', 'user', 1, 60)$$), '42501',
  'background work has nothing here');
select results_eq(
  $$select p.proname::text collate "default" from pg_proc p where p.pronamespace = 'private'::regnamespace
    and has_function_privilege('ct_public', p.oid, 'execute') order by 1$$,
  array['choose_business', 'code_was_right', 'count_request', 'end_old_session', 'invitation', 'join_staff', 'may_set_password', 'password_was_right', 'set_new_password',
    'set_up_app', 'staff_invitation', 'start_challenge', 'start_join', 'try_app', 'try_code', 'try_password',
    'who_is_it', 'work_health'],
  'counting, getting in, asking who has a token, and if background work goes well, is all that a visitor can do in this schema');

-- The same request twice.
create function pg_temp.ask(p_role text, p_body text) returns text
language sql as $$
  select pg_temp.as_role(p_role, format(
    'select concat_ws('' '', state, status, answer) from private.remember_request(%L, sha256(%L))',
    '6f1e1c1e-0000-4000-8000-0000000000ff', p_body));
$$;
create function pg_temp.answer(p_role text, p_answer text) returns text
language sql as $$
  select pg_temp.as_role(p_role, format('select private.remember_answer(%L, 201::smallint, %L)::text',
    '6f1e1c1e-0000-4000-8000-0000000000ff', p_answer));
$$;
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-000000000001');
select is(pg_temp.ask('ct_lender', 'pay 5000'), 'new', 'the first time it is new');
select is(pg_temp.ask('ct_lender', 'pay 5000'), '55000', 'without an answer it is never taken as done');
select is(pg_temp.answer('ct_lender', 'receipt 1'), '', 'the answer is kept');
select is(pg_temp.answer('ct_lender', 'receipt 2'), '55000', 'and cannot be changed');
select is(pg_temp.ask('ct_lender', 'pay 5000'), 'same 201 receipt 1', 'the second time gives the same answer');
select is(pg_temp.ask('ct_lender', 'pay 9000'), 'other', 'the same key with another body is refused');
select is(pg_temp.as_role('ct_lender', format('select private.remember_answer(%L, null, %L)',
  '6f1e1c1e-0000-4000-8000-0000000000ff', 'x')), '22023', 'an answer has a status');

-- Someone else with the same key gets nothing of it.
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000b', '6f1e1c1e-0000-4000-8000-000000000002');
select is(pg_temp.ask('ct_lender', 'pay 5000'), 'new', 'another lender''s user starts anew');
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-000000000002');
select is(pg_temp.ask('ct_lender', 'pay 5000'), 'other', 'the same person at another lender does not see the answer');
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000c', '');
select is(pg_temp.ask('ct_staff', 'x'), 'new', 'staff have keys too');
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000d', '');
select is(pg_temp.ask('ct_borrower', 'x'), 'new', 'and so have borrowers');
select is(pg_temp.ask('ct_worker', 'x'), '42501', 'background work has none');
select pg_temp.i_am('', '');
select is(pg_temp.ask('ct_lender', 'pay 5000'), '42501', 'without a person there is no answer');
select is(pg_temp.ask('ct_public', 'pay 5000'), '42501', 'a visitor cannot ask');
select is(pg_temp.answer('ct_public', 'x'), '42501', 'a visitor cannot answer');

select * from finish();
rollback;
