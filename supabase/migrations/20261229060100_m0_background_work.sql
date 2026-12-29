-- M0.8: background work. docs/architecture/jobs-and-services.md.
-- The clock (pg_cron) puts the night's work in a queue (pgmq), and calls the API when work waits. The API takes a piece,
-- does it as ct_worker and takes it out of the queue, in one transaction. Nobody reads these tables; the API reaches
-- them only through the functions below.

-- The API's roles make no temporary tables, functions or types, so they get no place to make anything at all.
revoke temporary on database postgres from public;

-- Only the clock, which works as postgres, has calls made. pg_net gives everyone rights on its queue, and belongs to
-- Supabase, so that we can't take them back. This refuses instead. pg_net's own worker is postgres too. It asks who signed
-- in and which role they chose, and not current_user: in some versions net.http_post runs with the rights of its owner.
create function private.only_the_clock_calls() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if session_user <> 'postgres' or pg_catalog.current_setting('role') not in ('none', 'postgres') then
    raise exception using errcode = '42501', message = 'ONLY_THE_CLOCK_CALLS';
  end if;
  return null;
end;
$$;
create trigger only_the_clock_calls before insert or update or delete or truncate on net.http_request_queue
  for each statement execute function private.only_the_clock_calls();

-- Every kind of work there is. The API has one Python function for each (credteller/core/jobs.py), and a test compares.
create table private.job (
  name text primary key check (name ~ '^[a-z][a-z_]{0,39}$'),
  queue text not null check (queue ~ '^[a-z][a-z_]{0,29}$'),
  at_least_every interval, -- for work that the clock starts: longer without it is a problem
  created_at timestamptz not null default now()
);
alter table private.job enable row level security, force row level security;

-- One row for each try of each piece of work.
create table private.job_run (
  id bigint primary key generated always as identity,
  job text not null references private.job (name),
  queue text not null,
  msg_id bigint not null,
  try integer not null check (try > 0),
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  error text check (error ~ '^[A-Za-z][A-Za-z0-9_]{0,79}$') -- the kind of error, never its words. Null: it went well
);
create unique index on private.job_run (queue, msg_id) where ended_at is null; -- one at a time
create index on private.job_run (job, ended_at) where error is null;
create index on private.job_run (started_at);
alter table private.job_run enable row level security, force row level security;

-- What didn't work 5 times. It stays until a person has looked at it.
create table private.failed_work (
  id bigint primary key generated always as identity,
  job text not null, -- also one that no longer exists
  company_id uuid,
  actor_id uuid,
  data jsonb not null,
  error text not null,
  put_at timestamptz not null,
  failed_at timestamptz not null default clock_timestamp()
);
alter table private.failed_work enable row level security, force row level security;

-- The one-time values of the calls that the API accepted.
create table private.job_call (
  id uuid primary key,
  used_at timestamptz not null default clock_timestamp()
);
create index on private.job_call (used_at);
alter table private.job_call enable row level security, force row level security;

-- One queue for now. A later milestone makes its own, in the same way.
do $$ begin perform pgmq.create('nightly'); end $$;
alter table pgmq.q_nightly enable row level security, force row level security;
alter table pgmq.a_nightly enable row level security, force row level security;

-- Puts work in the queue, in the transaction of whoever calls it: if that fails, there is no work either. `p_data` holds
-- ids and numbers, never a name, a phone number or a NIN. Which lender and which person it is for comes from the session
-- that the API checked, never from the call.
-- The functions of pgmq name their types without a schema. The changed search_path, which ends with this function, makes
-- sure that those are Postgres's own, and not types that the caller made.
create function private.put_work(p_job text, p_data jsonb default '{}') returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_queue pg_catalog.text;
begin
  select j.queue into v_queue from private.job j where j.name = p_job;
  if v_queue is null or p_data is null then
    raise exception using errcode = '22023', message = 'NO_SUCH_JOB';
  end if;
  perform pg_catalog.set_config('search_path', 'pg_catalog, pg_temp', true);
  return (select s from pgmq.send(v_queue, pg_catalog.jsonb_build_object(
    'job', p_job, 'company_id', private.company_id(), 'actor_id', private.actor_id(), 'data', p_data)) s);
end;
$$;

-- Only for the two functions below.
create function private.give_up(p_queue text, p_msg_id bigint, p_error text) returns void
language plpgsql set search_path = ''
as $$
begin
  execute pg_catalog.format(
    'insert into private.failed_work (job, company_id, actor_id, data, error, put_at)
     select message ->> ''job'', (message ->> ''company_id'')::pg_catalog.uuid, (message ->> ''actor_id'')::pg_catalog.uuid,
       message -> ''data'', $2, enqueued_at
     from pgmq.%I where msg_id = $1', 'q_' || p_queue) using p_msg_id, p_error;
  perform pg_catalog.set_config('search_path', 'pg_catalog, pg_temp', true);
  perform pgmq.delete(p_queue, p_msg_id);
end;
$$;

-- Takes the next piece out of sight for 2 minutes, twice as long as the API may run, and writes down that a try began.
-- No row: nothing waits. Call it in a transaction of its own, before the work, so that a try that breaks off counts too.
create function private.take_work(p_queue text)
returns table (run_id bigint, job text, company_id uuid, actor_id uuid, data jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  v_message record;
  v_run pg_catalog.int8;
begin
  if not exists (select 1 from private.job j where j.queue = p_queue) then
    raise exception using errcode = '22023', message = 'NO_SUCH_QUEUE';
  end if;
  perform pg_catalog.set_config('search_path', 'pg_catalog, pg_temp', true);
  loop
    select * into v_message from pgmq.read(p_queue, 120, 1);
    if not found then
      return;
    end if;
    -- The try before this one never said how it ended: the API was stopped in the middle.
    update private.job_run r set ended_at = pg_catalog.clock_timestamp(), error = 'BrokenOff'
    where r.queue = p_queue and r.msg_id = v_message.msg_id and r.ended_at is null;
    -- Its kind of work was taken away while it waited. It may not hold up what comes after it.
    if not exists (select 1 from private.job j where j.name = v_message.message ->> 'job') then
      perform private.give_up(p_queue, v_message.msg_id, 'NoSuchJob');
      continue;
    end if;
    if v_message.read_ct > 5 then
      perform private.give_up(p_queue, v_message.msg_id, 'BrokenOff');
      continue;
    end if;
    insert into private.job_run (job, queue, msg_id, try)
    values (v_message.message ->> 'job', p_queue, v_message.msg_id, v_message.read_ct)
    returning id into v_run;
    return query select v_run, v_message.message ->> 'job',
      (v_message.message ->> 'company_id')::pg_catalog.uuid, (v_message.message ->> 'actor_id')::pg_catalog.uuid,
      v_message.message -> 'data';
    return;
  end loop;
end;
$$;

-- The last thing in the transaction that did the work: both are saved, or neither. If this try took so long that the
-- piece was given to another, it stops here, and what it did is undone.
create function private.finish_work(p_run_id bigint) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_run private.job_run;
begin
  select * into v_run from private.job_run r where r.id = p_run_id;
  if not found then
    raise exception using errcode = '55000', message = 'NOT_YOUR_WORK';
  end if;
  perform pg_catalog.set_config('search_path', 'pg_catalog, pg_temp', true);
  perform pgmq.delete(v_run.queue, v_run.msg_id); -- first, so that nobody can take it from here on
  update private.job_run r set ended_at = pg_catalog.clock_timestamp() where r.id = p_run_id and r.ended_at is null;
  if not found then
    raise exception using errcode = '55000', message = 'NOT_YOUR_WORK';
  end if;
end;
$$;

-- After an error, in a new transaction. Again after 1, 5 and 30 minutes and 2 hours. After the fifth try it goes to the
-- list of failures. Says whether it did.
create function private.fail_work(p_run_id bigint, p_error text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_run private.job_run;
  v_error pg_catalog.text := case when p_error ~ '^[A-Za-z][A-Za-z0-9_]{0,79}$' then p_error else 'Error' end;
begin
  select * into v_run from private.job_run r where r.id = p_run_id;
  if not found then
    return false;
  end if;
  -- First the piece and then its run, in the same order as take_work, so that the two never wait for each other.
  execute pg_catalog.format('select 1 from pgmq.%I where msg_id = $1 for update', 'q_' || v_run.queue) using v_run.msg_id;
  update private.job_run r set ended_at = pg_catalog.clock_timestamp(), error = v_error
  where r.id = p_run_id and r.ended_at is null returning * into v_run;
  if v_run.id is null then
    return false; -- another try has it now
  end if;
  if v_run.try >= 5 then
    perform private.give_up(v_run.queue, v_run.msg_id, v_error);
    return true;
  end if;
  perform pg_catalog.set_config('search_path', 'pg_catalog, pg_temp', true);
  perform pgmq.set_vt(v_run.queue, v_run.msg_id, (array[60, 300, 1800, 7200])[v_run.try]);
  return false;
end;
$$;

-- A signed call works once: true the first time, false after that.
create function private.use_call(p_id uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  insert into private.job_call (id) values (p_id) on conflict do nothing;
  return found;
end;
$$;

-- The work of the clock that didn't go well for too long (M0.9 sends it to the staff).
create function private.late_jobs() returns table (job text, last_went_well_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select j.name, r.last from private.job j
  left join lateral (
    select max(r.ended_at) as last from private.job_run r where r.job = j.name and r.error is null
  ) r on true
  where j.at_least_every < pg_catalog.now() - coalesce(r.last, j.created_at)
$$;

-- The first real work, every night: takes out what is no longer needed. Not everything at once, so that it stays short:
-- what is left goes in the queue again.
-- An answer to a request (Idempotency-Key) stays 30 days. A phone may send a repayment again after days without
-- internet, and without its key it would count twice (docs/architecture/offline.md).
create function private.clean_up(p_most integer default 5000) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_count pg_catalog.int8;
  v_more pg_catalog.bool := false;
begin
  if coalesce(p_most, 0) < 1 then
    raise exception using errcode = '22023', message = 'NOTHING_TO_CLEAN';
  end if;
  delete from private.idempotency_key where ctid in (
    select k.ctid from private.idempotency_key k
    where k.created_at < pg_catalog.now() - interval '30 days' limit p_most for update skip locked);
  get diagnostics v_count = row_count;
  v_more := v_more or v_count >= p_most;
  delete from private.rate_limit where ctid in (
    select l.ctid from private.rate_limit l
    where l.ends_at < pg_catalog.now() - interval '1 day' limit p_most for update skip locked);
  get diagnostics v_count = row_count;
  v_more := v_more or v_count >= p_most;
  delete from private.job_call where ctid in (
    select c.ctid from private.job_call c
    where c.used_at < pg_catalog.now() - interval '1 day' limit p_most for update skip locked);
  get diagnostics v_count = row_count;
  v_more := v_more or v_count >= p_most;
  delete from private.job_run where ctid in (
    select r.ctid from private.job_run r
    where r.started_at < pg_catalog.now() - interval '90 days' and r.ended_at is not null
    limit p_most for update skip locked);
  get diagnostics v_count = row_count;
  v_more := v_more or v_count >= p_most;
  delete from cron.job_run_details where runid in ( -- the clock writes a line every minute
    select d.runid from cron.job_run_details d
    where d.start_time < pg_catalog.now() - interval '7 days' limit p_most);
  get diagnostics v_count = row_count;
  v_more := v_more or v_count >= p_most;
  if v_more then
    perform private.put_work('clean_up');
  end if;
end;
$$;
create index on private.idempotency_key (created_at);
create index on private.rate_limit (ends_at);

-- Tells the API that work waits, once for each queue. The call says which queue, and carries a signature over the time, a
-- one-time value and the body (docs/contracts/jobs.md). It never carries the key or anything about a person. The address
-- of the API and the key are in Supabase's vault; without them this fails, and the clock's own list says so.
create function private.call_worker() returns integer
language plpgsql set search_path = ''
as $$
declare
  v_queue pg_catalog.text;
  v_waits pg_catalog.bool;
  v_origin pg_catalog.text;
  v_key pg_catalog.text;
  v_what pg_catalog.text;
  v_body pg_catalog.jsonb;
  v_calls pg_catalog.int4 := 0;
begin
  for v_queue in select distinct j.queue from private.job j order by 1 loop
    execute pg_catalog.format('select exists (select 1 from pgmq.%I where vt <= pg_catalog.clock_timestamp())',
      'q_' || v_queue) into v_waits;
    continue when not v_waits;
    select s.decrypted_secret into v_origin from vault.decrypted_secrets s where s.name = 'api_origin';
    select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'job_signing_key';
    if coalesce(v_origin, '') !~ '^https://[a-z0-9.-]+$' or pg_catalog.length(coalesce(v_key, '')) < 32 then
      raise exception using errcode = '55000', message = 'NO_API_TO_CALL',
        detail = 'The vault needs api_origin and job_signing_key: docs/delivery/setup/accounts.md';
    end if;
    v_body := pg_catalog.jsonb_build_object('queue', v_queue);
    v_what := pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()))::pg_catalog.int8
      || ';' || pg_catalog.gen_random_uuid();
    perform net.http_post(
      url := v_origin || '/internal/jobs/' || v_queue,
      body := v_body,
      headers := pg_catalog.jsonb_build_object('Content-Type', 'application/json', 'X-CredTeller-Job',
        v_what || ';' || pg_catalog.encode(extensions.hmac(
          pg_catalog.convert_to('credteller-job;' || v_what || ';' || v_body, 'UTF8'),
          pg_catalog.convert_to(v_key, 'UTF8'), 'sha256'), 'hex')),
      timeout_milliseconds := 60000);
    v_calls := v_calls + 1;
  end loop;
  return v_calls;
end;
$$;

-- Only background work reaches this. Someone's request puts work in only through a later function that knows which.
grant usage on schema private to ct_worker;
grant execute on function private.put_work(text, jsonb), private.take_work(text), private.finish_work(bigint),
  private.fail_work(bigint, text), private.use_call(uuid), private.late_jobs(), private.clean_up(integer) to ct_worker;

insert into private.job (name, queue, at_least_every) values ('clean_up', 'nightly', interval '26 hours');

-- The clock counts in UTC: 21:30 is half past midnight in Kampala.
do $$ begin
  perform cron.schedule('put-clean-up', '30 21 * * *', 'select private.put_work(''clean_up'')');
  perform cron.schedule('call-worker', '* * * * *', 'select private.call_worker()');
end $$;
