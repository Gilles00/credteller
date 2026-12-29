-- Counting requests, and the same request sent twice: who may use the functions, and what they answer. What happens at
-- the same moment is tested with real connections in apps/api/tests.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(32);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker to postgres with set true;
create function pg_temp.as_role(p_role text, p_sql text) returns text
language plpgsql as $$
declare
  v_answer text;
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
update private.rate_limit set ends_at = now() - interval '1 second' where name = 't' and subject = 'a';
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60, 'a')$$), '0',
  'after the period it starts again');

-- Counting by user and lender: only the session says who that is.
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'user', 2, 60, 'x')$$), '22023',
  'a visitor is not a user, whatever they send');
select is(pg_temp.as_role('ct_public', $$select private.count_request('t', 'address', 2, 60)$$), '22023',
  'no address is an error, not a free pass');
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-000000000001');
select is(pg_temp.as_role('ct_lender', $$select private.count_request('t', 'lender', 1, 60, 'someone-else')$$), '0',
  'a lender is counted');
select is(
  (select subject from private.rate_limit where counted_by = 'lender'), '6f1e1c1e-0000-4000-8000-000000000001',
  'under their own id, not the one in the call');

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
select is(pg_temp.ask('ct_lender', 'pay 5000'), 'new', 'the first time it is new');
select is(pg_temp.ask('ct_lender', 'pay 5000'), '55000', 'without an answer it is never taken as done');
select is(pg_temp.answer('ct_lender', 'receipt 1'), '', 'the answer is kept');
select is(pg_temp.answer('ct_lender', 'receipt 2'), '55000', 'and cannot be changed');
select is(pg_temp.ask('ct_lender', 'pay 5000'), 'same 201 receipt 1', 'the second time gives the same answer');
select is(pg_temp.ask('ct_lender', 'pay 9000'), 'other', 'the same key with another body is refused');

-- Someone else with the same key gets nothing of it.
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000b', '6f1e1c1e-0000-4000-8000-000000000002');
select is(pg_temp.ask('ct_lender', 'pay 5000'), 'new', 'another lender''s user starts anew');
select pg_temp.i_am('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-000000000002');
select is(pg_temp.ask('ct_lender', 'pay 5000'), 'other', 'the same person at another lender does not see the answer');
select pg_temp.i_am('', '');
select is(pg_temp.ask('ct_lender', 'pay 5000'), '42501', 'without a person there is no answer');
select is(pg_temp.ask('ct_public', 'pay 5000'), '42501', 'a visitor cannot ask');
select is(pg_temp.answer('ct_public', 'x'), '42501', 'a visitor cannot answer');

select * from finish();
rollback;
