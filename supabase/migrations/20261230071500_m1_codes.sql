-- M1.2b: codes, tries, passwords, and the start of a session. docs/architecture/sign-in.md › Codes and links.
-- Everything here goes the same way for an address that nobody has, so that neither the answer nor its time tells.

-- The password of an owner or of staff, as Argon2id leaves it. Not in app.user: nobody may ever get a right to read it there.
create table private.password (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references app.user (id),
  staff_user_id uuid unique references app.staff_user (id),
  hash text not null check (hash ~ '^argon2[$]argon2id[$]' and pg_catalog.length(hash) <= 200),
  set_at timestamptz not null default now(),
  check (pg_catalog.num_nonnulls(user_id, staff_user_id) = 1)
);

-- How often something was tried for one email address since someone last got in with it. Also for an address that nobody
-- has, and anyone can type one, so the API makes a keyed code of it: `subject`.
create table private.sign_in_try (
  kind text not null check (kind in ('lender', 'staff')),
  subject text not null check (subject ~ '^[0-9a-f]{64}$'),
  wrong integer not null check (wrong >= 0),
  last_at timestamptz not null,
  locked_until timestamptz,
  primary key (kind, subject)
);

-- Someone who is getting in, in one browser. The code and the link are worked out from the id, with a key that isn't here.
create table private.login_challenge (
  id uuid primary key default gen_random_uuid(),
  browser_hash bytea not null unique check (pg_catalog.octet_length(browser_hash) = 32), -- SHA-256 of what its cookie holds
  kind text not null check (kind in ('lender', 'staff')),
  purpose text not null check (purpose in ('sign_in', 'new_password')),
  -- code: waits for the one in the email. app: for the one of the authenticator app. proven: it was right, and something is
  -- still to be chosen.
  step text not null check (step in ('code', 'app', 'proven')),
  subject text not null,
  email text, -- null: nobody gets in with what was typed
  passed uuid[] not null default '{}', -- the people of whom the password was right
  message_id uuid,
  created_at timestamptz not null default now(),
  good_until timestamptz not null default now() + interval '15 minutes'
);
create index on private.login_challenge (email);
create index on private.login_challenge (good_until);

alter table private.password enable row level security, force row level security;
alter table private.sign_in_try enable row level security, force row level security;
alter table private.login_challenge enable row level security, force row level security;

-- Counts a try before anyone looks whether it is right, and says how many seconds to wait: 0 when it may be looked at. The
-- fifth may, and locks for 15 minutes unless it was right. One statement, so that of many at the same moment only 5 may.
create function private.count_try(p_kind text, p_subject text) returns integer
language plpgsql set search_path = ''
as $$
declare
  v_now pg_catalog.timestamptz := pg_catalog.clock_timestamp();
  v_try private.sign_in_try;
begin
  insert into private.sign_in_try as t (kind, subject, wrong, last_at) values (p_kind, p_subject, 1, v_now)
  on conflict (kind, subject) do update set
    wrong = case when t.locked_until <= v_now or t.last_at < v_now - interval '15 minutes' then 1 else t.wrong + 1 end,
    locked_until = case
      when t.locked_until > v_now then t.locked_until -- a try during the lock counts, and doesn't make it longer
      when t.locked_until is null and t.last_at >= v_now - interval '15 minutes' and t.wrong + 1 >= 5
        then v_now + interval '15 minutes'
    end,
    last_at = v_now
  returning * into v_try;
  return case when v_try.wrong <= 5 then 0
    else greatest(1, pg_catalog.ceil(extract(epoch from v_try.locked_until - v_now))::pg_catalog.int4) end;
end;
$$;

-- It was right, so it doesn't count. The others stay until someone gets in: who knows the password may not try codes for ever.
create function private.take_back_try(p_kind text, p_subject text) returns void
language sql set search_path = ''
as $$
  update private.sign_in_try t set wrong = greatest(t.wrong - 1, 0),
    locked_until = case when t.wrong > 5 then t.locked_until end
  where t.kind = p_kind and t.subject = p_subject
$$;

create function private.locked_for(p_kind text, p_subject text) returns integer
language sql stable set search_path = ''
as $$
  select coalesce(max(greatest(1, pg_catalog.ceil(extract(epoch from t.locked_until - pg_catalog.clock_timestamp())))), 0)
    ::pg_catalog.int4
  from private.sign_in_try t
  where t.kind = p_kind and t.subject = p_subject and t.locked_until > pg_catalog.clock_timestamp()
$$;

-- Everyone who gets in with this address: with Q31 one person can work for two lenders.
create function private.who_signs_in(p_kind text, p_email text)
returns table (id uuid, name text, business text, by_password boolean, by_app boolean)
language sql stable set search_path = ''
as $$
  select u.id, u.name, c.legal_name, u.is_owner, false
  from app.user u join app.company c on c.id = u.company_id
  where p_kind = 'lender' and u.email = p_email and u.status = 'active'
  union all
  select u.id, u.name, null, true, r.is_main_admin
  from app.staff_user u join app.staff_role r on r.id = u.role_id
  where p_kind = 'staff' and u.email = p_email and u.status = 'active'
$$;

-- Which fixed words the email has (credteller/messages/words.py). The code is made for these words, and good for no others.
create function private.words_for_code(p_kind text, p_purpose text) returns text
language sql immutable set search_path = ''
as $$ select case p_kind when 'staff' then 'staff_' else '' end || p_purpose || '_code' $$;

-- A password is tried: counts it, and gives the API what it has to compare with. Nothing: it compares with one of nobody.
create function private.try_password(p_kind text, p_email text, p_subject text)
returns table (wait integer, people uuid[], hashes text[])
language plpgsql security definer set search_path = ''
as $$
begin
  wait := private.count_try(p_kind, p_subject);
  if wait = 0 then
    select pg_catalog.array_agg(w.id order by w.id), pg_catalog.array_agg(p.hash order by w.id) into people, hashes
    from private.who_signs_in(p_kind, p_email) w
    join private.password p on w.id = coalesce(p.user_id, p.staff_user_id)
    where w.by_password;
  end if;
  return next;
end;
$$;

-- Someone wants to get in, or a new password. p_passed: the people of whom the password was right. The answer is the same
-- whether anybody has the address or not. `state`: code, app (only for who knew the password), locked or too_soon.
create function private.start_challenge(
  p_kind text, p_purpose text, p_email text, p_subject text, p_passed uuid[], p_browser_hash bytea, p_old_browser_hash bytea
) returns table (state text, wait integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_id pg_catalog.uuid := pg_catalog.gen_random_uuid();
  v_message pg_catalog.uuid;
  v_who record;
  v_known pg_catalog.bool;
begin
  if p_passed <> '{}' then
    perform private.take_back_try(p_kind, p_subject);
  end if;
  wait := private.locked_for(p_kind, p_subject);
  if wait > 0 then
    return query select 'locked'::pg_catalog.text, wait;
    return;
  end if;
  select pg_catalog.ceil(extract(epoch from c.created_at + interval '45 seconds' - pg_catalog.now()))::pg_catalog.int4
    into wait
  from private.login_challenge c
  where c.browser_hash = p_old_browser_hash and c.kind = p_kind and c.subject = p_subject and c.purpose = p_purpose
    and c.message_id is not null and c.step = 'code';
  if wait > 0 then
    return query select 'too_soon'::pg_catalog.text, wait;
    return;
  end if;
  select w.* into v_who from private.who_signs_in(p_kind, p_email) w
  where case p_purpose when 'sign_in' then not w.by_password or w.id = any (p_passed) else w.by_password end
  order by w.name, w.id limit 1;
  v_known := found;
  state := case when v_known and v_who.by_app and p_purpose = 'sign_in' then 'app' else 'code' end;
  if state = 'code' then
    -- For nobody the same work. The API sends nothing to .invalid, and what was typed isn't kept.
    v_message := private.put_message('send_code', private.words_for_code(p_kind, p_purpose),
      case when v_known then p_email else 'nobody@credteller.invalid' end,
      pg_catalog.jsonb_build_object('person', case when v_known then v_who.name else '' end), interval '15 minutes', v_id);
  end if;
  delete from private.login_challenge c where c.browser_hash = p_old_browser_hash;
  insert into private.login_challenge (id, browser_hash, kind, purpose, step, subject, email, passed, message_id)
  values (v_id, p_browser_hash, p_kind, p_purpose, state, p_subject, case when v_known then p_email end, p_passed, v_message);
  wait := 0;
  return next;
end;
$$;

-- What waits for a code in this browser. p_typed: a code that someone typed counts as a try, and a link doesn't, because
-- nobody can guess one. `can_be_right`: a code that never went out in an email is guessed. `state`: try, locked or ended.
create function private.try_code(p_kind text, p_browser_hash bytea, p_typed boolean)
returns table (state text, wait integer, id uuid, words text, can_be_right boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge private.login_challenge;
begin
  select * into v_challenge from private.login_challenge c
  where c.browser_hash = p_browser_hash and c.kind = p_kind and c.step = 'code' and c.good_until > pg_catalog.now();
  if not found then
    state := 'ended';
    return next;
    return;
  end if;
  wait := case when p_typed then private.count_try(p_kind, v_challenge.subject)
    else private.locked_for(p_kind, v_challenge.subject) end;
  state := case when wait > 0 then 'locked' else 'try' end;
  id := v_challenge.id;
  words := private.words_for_code(p_kind, v_challenge.purpose);
  can_be_right := v_challenge.email is not null and exists (select 1 from private.message m
    where m.id = v_challenge.message_id and m.tried_at is not null and m.state <> 'not_sent');
  return next;
end;
$$;

-- The start of every session. The row of the person is held, so that turning them off waits for this, and then ends it too.
-- Someone who was invited is made active before, because each change of status ends all sessions.
create function private.start_session(p_kind text, p_person uuid, p_token_hash bytea) returns boolean
language plpgsql set search_path = ''
as $$
begin
  if p_kind = 'lender' then
    perform from app.user u where u.id = p_person and u.status = 'active' for share;
  else
    perform from app.staff_user u where u.id = p_person and u.status = 'active' for share;
  end if;
  if not found then
    return false;
  end if;
  insert into private.session (token_hash, user_id, staff_user_id) values (p_token_hash,
    case when p_kind = 'lender' then p_person end, case when p_kind = 'staff' then p_person end);
  return true;
end;
$$;

-- What comes after the code: signed_in, new_password, app, choose (with the businesses) or ended. The caller holds the row.
create function private.go_on(p_challenge private.login_challenge, p_token_hash bytea, p_person uuid default null)
returns table (next_step text, businesses jsonb)
language plpgsql set search_path = ''
as $$
declare
  v_one record;
  v_count pg_catalog.int4;
begin
  if p_challenge.purpose = 'new_password' then
    return query select 'new_password'::pg_catalog.text, null::pg_catalog.jsonb;
    return;
  end if;
  -- Read again: they can be turned off since the code was sent.
  select pg_catalog.count(*), pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', w.id, 'name', w.business)
    order by w.business, w.id) into v_count, businesses
  from private.who_signs_in(p_challenge.kind, p_challenge.email) w
  where (not w.by_password or w.id = any (p_challenge.passed)) and w.id = coalesce(p_person, w.id);
  if v_count > 1 then
    next_step := 'choose';
    return next;
    return;
  end if;
  select w.* into v_one from private.who_signs_in(p_challenge.kind, p_challenge.email) w
  where v_count = 1 and w.id = (businesses -> 0 ->> 'id')::pg_catalog.uuid;
  businesses := null;
  if v_one.by_app then
    update private.login_challenge c set step = 'app' where c.id = p_challenge.id;
    next_step := 'app';
  elsif v_count = 1 and private.start_session(p_challenge.kind, v_one.id, p_token_hash) then
    delete from private.login_challenge c where c.id = p_challenge.id;
    delete from private.sign_in_try t where t.kind = p_challenge.kind and t.subject = p_challenge.subject;
    next_step := 'signed_in';
  else
    next_step := 'ended';
  end if;
  return next;
end;
$$;

-- The API found the code or the link right. Of two at the same moment, one gets on.
create function private.code_was_right(p_kind text, p_browser_hash bytea, p_id uuid, p_typed boolean, p_token_hash bytea)
returns table (next_step text, businesses jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge private.login_challenge;
begin
  update private.login_challenge c set step = 'proven', good_until = pg_catalog.now() + interval '15 minutes'
  where c.browser_hash = p_browser_hash and c.kind = p_kind and c.id = p_id and c.step = 'code'
    and c.email is not null and c.good_until > pg_catalog.now()
  returning * into v_challenge;
  if not found then
    return query select 'ended'::pg_catalog.text, null::pg_catalog.jsonb;
    return;
  end if;
  if p_typed then
    perform private.take_back_try(p_kind, v_challenge.subject);
  end if;
  return query select g.next_step, g.businesses from private.go_on(v_challenge, p_token_hash) g;
end;
$$;

-- One email, more than one lender: which one now (Q31).
create function private.choose_business(p_browser_hash bytea, p_person uuid, p_token_hash bytea) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge private.login_challenge;
begin
  select * into v_challenge from private.login_challenge c
  where c.browser_hash = p_browser_hash and c.kind = 'lender' and c.purpose = 'sign_in' and c.step = 'proven'
    and c.good_until > pg_catalog.now() for update;
  if not found or p_person is null then
    return 'ended';
  end if;
  return (select g.next_step from private.go_on(v_challenge, p_token_hash, p_person) g);
end;
$$;

-- After the code for it. One password for everyone who has this address, and all of them are signed out everywhere.
create function private.set_new_password(p_kind text, p_browser_hash bytea, p_hash text, p_token_hash bytea)
returns table (next_step text, businesses jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge private.login_challenge;
  v_who record;
  v_passed pg_catalog.uuid[] := '{}';
begin
  select * into v_challenge from private.login_challenge c
  where c.browser_hash = p_browser_hash and c.kind = p_kind and c.purpose = 'new_password' and c.step = 'proven'
    and c.good_until > pg_catalog.now() for update;
  for v_who in select w.* from private.who_signs_in(p_kind, v_challenge.email) w order by w.id loop
    -- The person first and then their sessions, as turning them off does.
    if p_kind = 'lender' then
      perform from app.user u where u.id = v_who.id for share;
    else
      perform from app.staff_user u where u.id = v_who.id for share;
    end if;
    perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(v_who.id));
    delete from private.session s where coalesce(s.user_id, s.staff_user_id) = v_who.id;
    continue when not v_who.by_password;
    v_passed := v_passed || v_who.id;
    delete from private.password p where coalesce(p.user_id, p.staff_user_id) = v_who.id;
    insert into private.password (user_id, staff_user_id, hash)
    values (case when p_kind = 'lender' then v_who.id end, case when p_kind = 'staff' then v_who.id end, p_hash);
  end loop;
  if v_passed = '{}' then
    return query select 'ended'::pg_catalog.text, null::pg_catalog.jsonb;
    return;
  end if;
  -- Whoever is half way in with the old one starts again.
  delete from private.login_challenge c where c.kind = p_kind and c.email = v_challenge.email and c.id <> v_challenge.id;
  update private.login_challenge c set purpose = 'sign_in', passed = v_passed where c.id = v_challenge.id
  returning * into v_challenge;
  return query select g.next_step, g.businesses from private.go_on(v_challenge, p_token_hash) g;
end;
$$;

-- The session that this browser had before it got a new one. Whoever has a token may end it.
create function private.end_old_session(p_token_hash bytea) returns void
language sql security definer set search_path = ''
as $$ delete from private.session s where s.token_hash = p_token_hash $$;

grant execute on function private.try_password(text, text, text), private.try_code(text, bytea, boolean),
  private.start_challenge(text, text, text, text, uuid[], bytea, bytea), private.choose_business(bytea, uuid, bytea),
  private.code_was_right(text, bytea, uuid, boolean, bytea), private.set_new_password(text, bytea, text, bytea),
  private.end_old_session(bytea) to ct_public;

-- As before (M1.2a), with the two lists of this file that end by themselves.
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
      ('private.login_challenge', 'good_until < now()', 'for update skip locked'),
      ('private.sign_in_try', 'last_at < now() - interval ''1 hour''', 'for update skip locked'),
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
