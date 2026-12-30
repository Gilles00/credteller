-- M1.2a: who is signed in. docs/architecture/sign-in.md › Sessions.
-- The browser holds a random token, and the database only its hash, so what is in this table lets nobody in. M1.2b puts the
-- rows in, once a code was right.
create table private.session (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique check (pg_catalog.octet_length(token_hash) = 32), -- SHA-256
  user_id uuid references app.user (id),
  staff_user_id uuid references app.staff_user (id),
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  check (pg_catalog.num_nonnulls(user_id, staff_user_id) = 1)
);
create index on private.session (user_id);
create index on private.session (staff_user_id);
alter table private.session enable row level security, force row level security;

-- Used in the last 12 hours, or 30 minutes for staff, and never older than 30 days.
create function private.is_live(p_session private.session) returns boolean
language sql stable set search_path = ''
as $$
  select p_session.created_at > pg_catalog.now() - interval '30 days'
    and p_session.last_used_at > pg_catalog.now()
      - case when p_session.staff_user_id is null then interval '12 hours' else interval '30 minutes' end
$$;

-- Who has this token, for which lender, and what they may do: read anew for each request, so that a change works on the next
-- tap. No row: nobody who is signed in. p_kind is what the endpoint is for, `lender` or `staff`: the token of one opens
-- nothing of the other. Who is in charge, an owner or a main admin, has everything, and no levels.
create function private.who_is_it(p_kind text, p_token_hash bytea)
returns table (session_id uuid, actor_id uuid, company_id uuid, in_charge boolean, levels jsonb, rights text[])
language plpgsql security definer set search_path = ''
as $$
declare
  v_session private.session;
begin
  select s.* into v_session from private.session s
  where s.token_hash = p_token_hash and private.is_live(s)
    and p_kind = case when s.staff_user_id is null then 'lender' else 'staff' end;
  if not found then
    return;
  end if;
  if p_kind = 'lender' then
    return query
      select v_session.id, u.id, u.company_id, u.is_owner,
        (select coalesce(pg_catalog.jsonb_object_agg(p.feature, p.level), '{}')
         from app.role_permission p where p.role_id = u.role_id),
        '{}'::pg_catalog.text[]
      from app.user u where u.id = v_session.user_id and u.status = 'active';
  else
    return query
      select v_session.id, u.id, null::pg_catalog.uuid, r.is_main_admin,
        (select coalesce(pg_catalog.jsonb_object_agg(p.feature, p.level), '{}')
         from app.staff_role_permission p where p.role_id = r.id),
        pg_catalog.array_remove(array[
          case when r.can_see_full_nin then 'see_full_nin' end,
          case when r.can_suspend_lender then 'suspend_lender' end,
          case when r.can_turn_network_off then 'turn_network_off' end,
          case when r.can_work_as_sales_rep then 'work_as_sales_rep' end], null)
      from app.staff_user u join app.staff_role r on r.id = u.role_id
      where u.id = v_session.staff_user_id and u.status = 'active';
  end if;
  if found then
    -- Once a minute is enough to know when it was last used, and spares a write for each request.
    update private.session s set last_used_at = pg_catalog.now()
    where s.id = v_session.id and s.last_used_at < pg_catalog.now() - interval '1 minute';
  end if;
end;
$$;
grant execute on function private.who_is_it(text, bytea) to ct_public;

-- The number of the lock on one person's sessions. Their requests share it, and what ends a session takes it alone. Unlike a
-- lock on a row it has a queue: a request that comes later doesn't pass a sign-out or a turning off that is waiting.
create function private.sessions_lock(p_person uuid) returns bigint
language sql immutable set search_path = ''
as $$
  select pg_catalog.hashtextextended('session ' || p_person::pg_catalog.text, 0)
$$;

-- The first thing that a request does in the transaction of its work, because the session can end after who_is_it answered.
-- Signing out and turning off then wait until the work is done. No session any more: no work. What ends sessions itself
-- doesn't call this, but takes the lock alone: two that share it and both want it alone would wait for each other.
-- The row is held too, for whatever deletes it without the lock.
create function private.hold_session() returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock_shared(private.sessions_lock(private.actor_id()));
  perform from private.session s
  where s.id = private.session_id() and coalesce(s.user_id, s.staff_user_id) = private.actor_id()
  for key share;
  return found;
end;
$$;
grant execute on function private.hold_session() to ct_lender, ct_staff;

-- What an app shows of the person of this request: their name, their role, who can change it, and their business. Someone
-- who is in charge has the role of that name.
create function private.lender_me() returns table (name text, role text, owner text, business text)
language sql stable security definer set search_path = ''
as $$
  select u.name, coalesce(r.name, 'Owner'), o.name, c.legal_name
  from app.user u
    join app.company c on c.id = u.company_id
    join app.user o on o.company_id = u.company_id and o.is_owner
    left join app.role r on r.id = u.role_id
  where u.id = private.actor_id() and u.company_id = private.company_id() and u.status = 'active'
$$;
grant execute on function private.lender_me() to ct_lender;

create function private.staff_me() returns table (name text, role text, main_admin text)
language sql stable security definer set search_path = ''
as $$
  select u.name, r.name,
    (select a.name from app.staff_user a join app.staff_role m on m.id = a.role_id
     where m.is_main_admin order by a.status <> 'active', a.name limit 1)
  from app.staff_user u join app.staff_role r on r.id = u.role_id
  where u.id = private.actor_id() and u.status = 'active'
$$;
grant execute on function private.staff_me() to ct_staff;

-- Signing out: the session of this request.
create function private.end_session() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(private.actor_id()));
  delete from private.session s
  where s.id = private.session_id() and coalesce(s.user_id, s.staff_user_id) = private.actor_id();
end;
$$;
grant execute on function private.end_session() to ct_lender, ct_staff;

-- Turned off or paused: signed out everywhere, whoever does it. Turned on again too, so that a session that was being made
-- while they were turned off doesn't come back with them.
create function private.end_sessions_of_person() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(new.id));
  if tg_table_name = 'user' then
    delete from private.session s where s.user_id = new.id;
  else
    delete from private.session s where s.staff_user_id = new.id;
  end if;
  return null;
end;
$$;
create trigger signed_out_everywhere after update of status on app.user
  for each row when (new.status is distinct from old.status) execute function private.end_sessions_of_person();
create trigger signed_out_everywhere after update of status on app.staff_user
  for each row when (new.status is distinct from old.status) execute function private.end_sessions_of_person();

-- The nightly work takes out the ones that ended by themselves. The rest is as it was.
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
      ('private.session', 'not private.is_live(session)', 'for update skip locked'),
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
