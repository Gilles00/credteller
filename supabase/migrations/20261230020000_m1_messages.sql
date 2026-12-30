-- M1.1: one way to send a message. docs/architecture/jobs-and-services.md › SMS and email.
-- A message is put in here, in the transaction of what caused it, and a piece of work with only its number goes in the
-- queue. The API writes the words, hands it to an email company, and writes down what became of it.

-- Codes never wait behind notices.
do $$ begin
  perform pgmq.create('codes');
  perform pgmq.create('notices');
end $$;
alter table pgmq.q_codes enable row level security, force row level security;
alter table pgmq.a_codes enable row level security, force row level security;
alter table pgmq.q_notices enable row level security, force row level security;
alter table pgmq.a_notices enable row level security, force row level security;
insert into private.job (name, queue) values ('send_code', 'codes'), ('send_notice', 'notices');

create table private.message (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind ~ '^[a-z][a-z_]{0,39}$'), -- which fixed words (credteller/messages/words.py)
  sent_to text not null check (sent_to ~ '^[^@[:space:]]+@[^@[:space:]]+$' and pg_catalog.length(sent_to) <= 254),
  names jsonb not null default '{}' check (pg_catalog.jsonb_typeof(names) = 'object'), -- a person, a business, a role
  -- The API works the code and the link out from this, with a key that isn't in the database. They are never in here.
  secret_id uuid,
  company_id uuid, -- the lender and the person of the session that caused it; null for a visitor
  actor_id uuid,
  good_until timestamptz not null, -- after this nobody needs it any more
  -- sent: a company took it. arrived and did_not_arrive: the company says so. not_sent: we didn't, and reason says why.
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'arrived', 'did_not_arrive', 'not_sent')),
  reason text check (reason ~ '^[a-z][a-z_]{0,39}$'),
  carrier text check (carrier ~ '^[a-z]{1,20}$'), -- the email company, and its own number for the message
  carrier_ref text check (pg_catalog.length(carrier_ref) <= 200),
  created_at timestamptz not null default now(),
  tried_at timestamptz, -- when a worker last got it. The limits count this, because a company can take seconds to answer
  sent_at timestamptz,
  check ((sent_at is null) = (state in ('waiting', 'not_sent'))),
  check ((carrier is null) = (sent_at is null)),
  check (reason is not null or state <> 'not_sent')
);
create index on private.message (pg_catalog.lower(sent_to), tried_at);
create index on private.message (tried_at);
create index on private.message (created_at);
alter table private.message enable row level security, force row level security;

-- Who may have the API called. pg_net lets everyone put a call in its list, so a trigger refuses all but the clock
-- (M0.8). A code can't wait for the clock's next minute. So private.call_queue leaves a note here for as long as its one
-- call takes. Nobody else can write one.
create table private.call_permit (tx xid8 primary key);
alter table private.call_permit enable row level security, force row level security;

create or replace function private.only_the_clock_calls() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (session_user <> 'postgres' or pg_catalog.current_setting('role') not in ('none', 'postgres'))
     and not (tg_op = 'INSERT'
       and exists (select 1 from private.call_permit p where p.tx = pg_catalog.pg_current_xact_id_if_assigned())) then
    raise exception using errcode = '42501', message = 'ONLY_THE_CLOCK_CALLS';
  end if;
  return null;
end;
$$;

-- One signed call for one queue (docs/contracts/jobs.md). It leaves when the transaction is saved, and not before. False:
-- the vault doesn't say where the API is, or with which key to sign.
create function private.call_queue(p_queue text) returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_origin pg_catalog.text;
  v_key pg_catalog.text;
  v_what pg_catalog.text;
  v_body pg_catalog.jsonb := pg_catalog.jsonb_build_object('queue', p_queue);
begin
  select s.decrypted_secret into v_origin from vault.decrypted_secrets s where s.name = 'api_origin';
  select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'job_signing_key';
  if coalesce(v_origin, '') !~ '^https://[a-z0-9.-]+$' or pg_catalog.length(coalesce(v_key, '')) < 32 then
    return false;
  end if;
  v_what := pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()))::pg_catalog.int8
    || ';' || pg_catalog.gen_random_uuid();
  insert into private.call_permit (tx) values (pg_catalog.pg_current_xact_id());
  perform net.http_post(
    url := v_origin || '/internal/jobs/' || p_queue,
    body := v_body,
    headers := pg_catalog.jsonb_build_object('Content-Type', 'application/json', 'X-CredTeller-Job',
      v_what || ';' || pg_catalog.encode(extensions.hmac(
        pg_catalog.convert_to('credteller-job;' || v_what || ';' || v_body, 'UTF8'),
        pg_catalog.convert_to(v_key, 'UTF8'), 'sha256'), 'hex')),
    timeout_milliseconds := 60000);
  delete from private.call_permit p where p.tx = pg_catalog.pg_current_xact_id();
  return true;
end;
$$;

create or replace function private.call_worker() returns integer
language plpgsql set search_path = ''
as $$
declare
  v_queue pg_catalog.text;
  v_waits pg_catalog.bool;
  v_calls pg_catalog.int4 := 0;
begin
  for v_queue in select distinct j.queue from private.job j order by 1 loop
    execute pg_catalog.format('select exists (select 1 from pgmq.%I where vt <= pg_catalog.clock_timestamp())',
      'q_' || v_queue) into v_waits;
    continue when not v_waits;
    if not private.call_queue(v_queue) then
      raise exception using errcode = '55000', message = 'NO_API_TO_CALL',
        detail = 'The vault needs api_origin and job_signing_key: docs/delivery/setup/accounts.md';
    end if;
    v_calls := v_calls + 1;
  end loop;
  return v_calls;
end;
$$;

-- Puts a message in, for a function that knows why. None of the API's roles may run it: whoever could would send what they
-- like, to whom they like, in our name. p_job is send_code or send_notice.
create function private.put_message(
  p_job text, p_kind text, p_sent_to text, p_names jsonb, p_lasts interval, p_secret_id uuid default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id pg_catalog.uuid;
begin
  if p_job is null or p_job not in ('send_code', 'send_notice') then
    raise exception using errcode = '22023', message = 'NO_SUCH_JOB';
  end if;
  -- Someone who isn't signed in can ask for a code. A thousand such requests may not hold up the next person for an hour.
  if p_job = 'send_code' and (select pg_catalog.count(*) from (select 1 from pgmq.q_codes limit 500) q) >= 500 then
    raise exception using errcode = '53400', message = 'TOO_MANY_WAIT';
  end if;
  insert into private.message (kind, sent_to, names, secret_id, company_id, actor_id, good_until)
  values (p_kind, p_sent_to, p_names, p_secret_id, private.company_id(), private.actor_id(), pg_catalog.now() + p_lasts)
  returning id into v_id;
  perform private.put_work(p_job, pg_catalog.jsonb_build_object('message', v_id));
  if p_job = 'send_code' then
    perform private.call_queue('codes'); -- when it can't, the clock comes by within a minute
  end if;
  return v_id;
end;
$$;

-- What the worker has to send. No row: there is nothing to do any more, and the message says why. The limits stop someone
-- from filling a person's inbox, and from using up what the email companies take in a day.
create function private.message_to_send(p_id uuid, p_most_to_one integer, p_most_a_day integer)
returns table (kind text, sent_to text, names jsonb, secret_id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_message private.message;
  v_reason pg_catalog.text;
begin
  -- One worker after another, so that two never both see room for one more. Only this function waits for this row.
  perform 1 from private.job j where j.name = 'send_code' for no key update;
  select * into v_message from private.message m where m.id = p_id and m.state = 'waiting';
  if not found then
    return;
  end if;
  if v_message.good_until <= pg_catalog.now() then
    v_reason := 'too_late';
  elsif (select pg_catalog.count(*) from private.message m
      where pg_catalog.lower(m.sent_to) = pg_catalog.lower(v_message.sent_to) and m.id <> p_id
        and m.state <> 'not_sent' and m.tried_at > pg_catalog.now() - interval '1 hour') >= p_most_to_one then
    v_reason := 'too_many';
  elsif (select pg_catalog.count(*) from private.message m
      where m.id <> p_id and m.state <> 'not_sent' and m.tried_at > pg_catalog.now() - interval '1 day') >= p_most_a_day then
    v_reason := 'too_many_today';
  end if;
  if v_reason is not null then
    perform private.message_not_sent(p_id, v_reason);
    return;
  end if;
  update private.message m set tried_at = pg_catalog.now() where m.id = p_id;
  return query select v_message.kind, v_message.sent_to, v_message.names, v_message.secret_id;
end;
$$;

create function private.message_not_sent(p_id uuid, p_reason text) returns void
language sql security definer set search_path = ''
as $$ update private.message set state = 'not_sent', reason = p_reason where id = p_id and state = 'waiting' $$;

create function private.message_sent(p_id uuid, p_carrier text, p_carrier_ref text) returns void
language sql security definer set search_path = ''
as $$
  update private.message set state = 'sent', carrier = p_carrier, carrier_ref = p_carrier_ref, sent_at = pg_catalog.now()
  where id = p_id and state = 'waiting'
$$;

grant execute on function private.message_to_send(uuid, integer, integer), private.message_not_sent(uuid, text),
  private.message_sent(uuid, text, text) to ct_worker;

-- As before (M0.8), and a message whose work is given up says so. Nobody tries it again.
create or replace function private.give_up(p_queue text, p_msg_id bigint, p_error text) returns void
language plpgsql set search_path = ''
as $$
declare
  v_message pg_catalog.text;
begin
  execute pg_catalog.format(
    'insert into private.failed_work (job, company_id, actor_id, data, error, put_at)
     select message ->> ''job'', (message ->> ''company_id'')::pg_catalog.uuid, (message ->> ''actor_id'')::pg_catalog.uuid,
       message -> ''data'', $2, enqueued_at
     from pgmq.%I where msg_id = $1 returning data ->> ''message''', 'q_' || p_queue)
    into v_message using p_msg_id, p_error;
  update private.message m set state = 'not_sent', reason = 'gave_up'
  where m.id::pg_catalog.text = v_message and m.state = 'waiting';
  perform pg_catalog.set_config('search_path', 'pg_catalog, pg_temp', true);
  perform pgmq.delete(p_queue, p_msg_id);
end;
$$;

-- The same nightly work as before, as a list: messages go after 30 days. An answer to a request (Idempotency-Key) stays
-- 30 days too: a phone may send a repayment again after days without internet, and without its key it would count twice
-- (docs/architecture/offline.md).
create or replace function private.clean_up(p_most integer default 5000) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old record;
  v_count pg_catalog.int8;
  v_more pg_catalog.bool := false;
begin
  if coalesce(p_most, 0) < 1 then
    raise exception using errcode = '22023', message = 'NOTHING_TO_CLEAN';
  end if;
  for v_old in
    select * from (values
      ('private.idempotency_key', 'created_at < now() - interval ''30 days''', 'for update skip locked'),
      ('private.rate_limit', 'ends_at < now() - interval ''1 day''', 'for update skip locked'),
      ('private.job_call', 'used_at < now() - interval ''1 day''', 'for update skip locked'),
      ('private.job_run', 'started_at < now() - interval ''90 days'' and ended_at is not null', 'for update skip locked'),
      ('private.message', 'created_at < now() - interval ''30 days''', 'for update skip locked'),
      ('cron.job_run_details', 'start_time < now() - interval ''7 days''', '') -- the clock writes a line every minute
    ) t (name, condition, lock)
  loop
    execute pg_catalog.format('delete from %1$s where ctid in (select ctid from %1$s where %2$s limit $1 %3$s)',
      v_old.name, v_old.condition, v_old.lock) using p_most;
    get diagnostics v_count = row_count;
    v_more := v_more or v_count >= p_most;
  end loop;
  if v_more then
    perform private.put_work('clean_up');
  end if;
end;
$$;
