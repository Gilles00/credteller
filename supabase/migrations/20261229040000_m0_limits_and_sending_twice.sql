-- M0.7: counting requests, and remembering the answer to a request that is sent twice. docs/architecture/database.md.
-- Nobody reads these two tables. The API reaches them only through the three functions below. A nightly job (M0.8)
-- takes old rows out.

-- How often something was asked in the period that is running now. One row for each limit and each address, user or
-- lender. An address is stored only as a keyed code that the API makes.
create table private.rate_limit (
  name text not null,
  counted_by text not null check (counted_by in ('address', 'user', 'lender')),
  subject text not null,
  ends_at timestamptz not null,
  hits integer not null check (hits > 0),
  primary key (name, counted_by, subject)
);
alter table private.rate_limit enable row level security, force row level security;

-- Counts one request and says how many seconds to wait: 0 when it may go on. Counting and deciding are one statement,
-- so many requests at the same moment can't all be the last one that is allowed. User and lender come from the
-- session that the API checked, never from the call. Call it in a short transaction of its own, before the work: an
-- error in the same transaction would undo the count.
create function private.count_request(
  p_name text, p_counted_by text, p_most integer, p_seconds integer, p_address text default null
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_now pg_catalog.timestamptz := pg_catalog.clock_timestamp();
  v_subject pg_catalog.text := case p_counted_by
    when 'address' then nullif(p_address, '')
    when 'user' then private.actor_id()::pg_catalog.text
    when 'lender' then private.company_id()::pg_catalog.text
  end;
  v_hits pg_catalog.int4;
  v_ends_at pg_catalog.timestamptz;
begin
  if v_subject is null or p_name is null or coalesce(p_most, 0) < 1 or coalesce(p_seconds, 0) < 1 then
    raise exception using errcode = '22023', message = 'NOTHING_TO_COUNT';
  end if;
  insert into private.rate_limit as r (name, counted_by, subject, ends_at, hits)
  values (p_name, p_counted_by, v_subject, v_now + pg_catalog.make_interval(secs => p_seconds), 1)
  on conflict (name, counted_by, subject) do update set
    -- The count stops one above the most, so that it can't grow without end.
    hits = case when r.ends_at <= v_now then 1 else least(r.hits, p_most) + 1 end,
    ends_at = case when r.ends_at <= v_now then excluded.ends_at else r.ends_at end
  returning r.hits, r.ends_at into v_hits, v_ends_at;
  if v_hits <= p_most then
    return 0;
  end if;
  return greatest(1, pg_catalog.ceil(extract(epoch from v_ends_at - v_now))::pg_catalog.int4);
end;
$$;

-- What a person's request was answered with, by the id that their phone or browser gave it (Idempotency-Key).
create table private.idempotency_key (
  actor_id uuid not null,
  key uuid not null,
  company_id uuid,               -- null for staff and borrowers
  request bytea not null check (pg_catalog.octet_length(request) = 32), -- SHA-256 of the method, address and body
  status smallint check (status between 200 and 599), -- null only inside the transaction that does the work
  answer text,
  created_at timestamptz not null default now(),
  primary key (actor_id, key)
);
alter table private.idempotency_key enable row level security, force row level security;

-- Called first in the request's transaction. `new`: do the work, then call remember_answer. `same`: it was done
-- before, and this was the answer. `other`: the key was used for another request.
-- A second request with the same key waits here until the first one's transaction ends. If that one failed, its row is
-- gone with everything else it did, and the second one is `new`.
create function private.remember_request(p_key uuid, p_request bytea)
returns table (state text, status smallint, answer text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor pg_catalog.uuid := private.actor_id();
  v_company pg_catalog.uuid := private.company_id();
  v_row private.idempotency_key;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'NOT_SIGNED_IN';
  end if;
  insert into private.idempotency_key (actor_id, key, company_id, request)
  values (v_actor, p_key, v_company, p_request)
  on conflict do nothing;
  if found then
    return query select 'new'::pg_catalog.text, null::pg_catalog.int2, null::pg_catalog.text;
    return;
  end if;
  select * into v_row from private.idempotency_key k where k.actor_id = v_actor and k.key = p_key;
  if v_row.request = p_request and v_row.company_id is not distinct from v_company then
    if v_row.status is null then
      raise exception using errcode = '55000', message = 'NO_ANSWER_WAS_KEPT';
    end if;
    return query select 'same'::pg_catalog.text, v_row.status, v_row.answer;
  else
    return query select 'other'::pg_catalog.text, null::pg_catalog.int2, null::pg_catalog.text;
  end if;
end;
$$;

-- Called last in the same transaction. An answer is written once and never changed.
create function private.remember_answer(p_key uuid, p_status smallint, p_answer text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_status is null then
    raise exception using errcode = '22023', message = 'NO_STATUS';
  end if;
  update private.idempotency_key k set status = p_status, answer = p_answer
  where k.actor_id = private.actor_id() and k.key = p_key and k.status is null;
  if not found then
    raise exception using errcode = '55000', message = 'NO_REQUEST_TO_ANSWER';
  end if;
end;
$$;

-- A visitor is counted by address, and has no answers to come back to: anyone could ask for them.
grant usage on schema private to ct_public;
grant execute on function private.count_request(text, text, integer, integer, text)
  to ct_public, ct_lender, ct_borrower, ct_staff;
grant execute on function private.remember_request(uuid, bytea), private.remember_answer(uuid, smallint, text)
  to ct_lender, ct_borrower, ct_staff;
