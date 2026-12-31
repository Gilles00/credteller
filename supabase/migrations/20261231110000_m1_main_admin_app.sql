-- M1.6: a main admin whose phone is lost, another phone, and new codes to write down. docs/architecture/sign-in.md › Staff.

insert into audit.kind (action, about) values
  ('staff_app_taken_away', 'staff_user'), ('staff_other_phone', 'staff_user'), ('staff_new_codes', 'staff_user'),
  ('staff_may_choose_password', 'staff_user');

-- Whose app ended. Until they have another one, a forgotten password can't be changed with a code by email, except in the hour
-- that private.may_choose_password gives.
create table private.app_gone (
  staff_user_id uuid primary key references app.staff_user (id) on delete cascade,
  gone_at timestamptz not null default now(),
  may_choose_until timestamptz
);
alter table private.app_gone enable row level security, force row level security;

-- When they said that they have the written-down codes. Null: the answer with the codes may have got lost.
alter table private.authenticator add column codes_seen_at timestamptz;

-- Their app and their written-down codes end, and they are signed out everywhere. From then on they get in as a main admin does
-- who has none yet: with the password and a code by email, and they set one up before anything else. False: they have no app.
-- The order is that of private.set_new_password: what is half done, the lock on the sessions, the row. Whoever is trying a
-- code at this moment (private.try_app) holds the first and the last, and is waited for. What is half done goes at the
-- beginning, and only the rows that are held: one that is made meanwhile is not waited for with the person's row in hand. It
-- gets nobody in, because its app is gone.
create function private.drop_app(p_staff uuid) returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_secret pg_catalog.uuid;
begin
  if not private.has_app(p_staff) then
    return false;
  end if;
  with held as materialized (
    select c.id from private.login_challenge c
    where c.kind = 'staff' and c.email = (select u.email from app.staff_user u where u.id = p_staff) order by c.id for update
  )
  delete from private.login_challenge c using held where c.id = held.id;
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(p_staff));
  perform from app.staff_user u where u.id = p_staff for update;
  -- For oneself no session is held: it may have ended while this waited, such as by a new password.
  if not private.has_app(p_staff) or (p_staff = private.actor_id() and not private.is_confirmed()) then
    return false;
  end if;
  -- Before the app: asking again holds the session first (private.try_again). And the app before its codes, as
  -- private.use_app_code.
  delete from private.session s where s.staff_user_id = p_staff;
  delete from private.authenticator a where a.staff_user_id = p_staff returning a.secret_id into v_secret;
  delete from private.spare_code c where c.staff_user_id = p_staff;
  delete from vault.secrets s where s.id = v_secret;
  -- A password that was never used together with the app may be of someone who only reads their email.
  delete from private.password p where p.staff_user_id = p_staff and p.set_at > coalesce(
    (select l.at from private.last_staff_sign_in l where l.staff_user_id = p_staff), '-infinity');
  insert into private.app_gone (staff_user_id) values (p_staff)
  on conflict (staff_user_id) do update set gone_at = pg_catalog.now(), may_choose_until = null;
  return true;
end;
$$;

-- Another main admin does it for them. `gone`, or why not: busy, not_there (nobody has this id, they have no app, or it is who
-- asks: for oneself there is other_phone). Who is off gets no email.
create function private.take_app_away(p_staff uuid, p_reason text) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.hold_staff() then
    return 'busy';
  end if;
  perform private.check_reason(p_reason);
  if p_staff is null or p_staff = private.actor_id() or not private.drop_app(p_staff) then
    return 'not_there';
  end if;
  perform private.write_down('staff_app_taken_away', p_staff, null, null, p_reason);
  if exists (select 1 from app.staff_user u where u.id = p_staff and u.status = 'active') then
    perform private.tell_staff(p_staff, 'staff_app_taken_away');
  end if;
  return 'gone';
end;
$$;

-- For oneself. The endpoint has asked for the second step again, and doesn't hold their session (ends_session): a new password
-- waits for that with what is half done in hand. `gone` or busy, or not_there without an app.
create function private.other_phone() returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.hold_staff() then
    return 'busy';
  end if;
  if not private.drop_app(private.actor_id()) then
    return 'not_there';
  end if;
  perform private.write_down('staff_other_phone', private.actor_id());
  perform private.tell_staff(private.actor_id(), 'staff_other_phone');
  return 'gone';
end;
$$;

-- Eight new codes to write down, for oneself, and the old ones stop. None without an app. The endpoint has asked again.
create function private.my_new_codes() returns text[]
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_main_admin() then
    raise exception using errcode = '42501', message = 'ONLY_A_MAIN_ADMIN';
  end if;
  -- One after another, and neither while the app goes.
  update private.authenticator a set codes_seen_at = null
  where a.staff_user_id = private.actor_id() and a.proven_at is not null;
  if not found then
    return null;
  end if;
  perform private.write_down('staff_new_codes', private.actor_id());
  -- At most one an hour, so that these never take the place of an email that says more.
  if not exists (select 1 from private.message m join app.staff_user u on u.id = private.actor_id()
      where m.kind = 'staff_new_codes' and pg_catalog.lower(m.sent_to) = u.email
        and m.state <> 'not_sent' and m.created_at > pg_catalog.now() - interval '1 hour') then
    perform private.tell_staff(private.actor_id(), 'staff_new_codes');
  end if;
  return private.new_spare_codes(private.actor_id());
end;
$$;

-- They have the codes on paper, and show one of them. False: it isn't one of those that work, such as when other codes were made
-- since. It isn't used up.
create function private.saw_my_codes(p_code text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_main_admin() then
    raise exception using errcode = '42501', message = 'ONLY_A_MAIN_ADMIN';
  end if;
  perform from private.authenticator a where a.staff_user_id = private.actor_id() and a.proven_at is not null for update;
  if not exists (select 1 from private.spare_code c where c.staff_user_id = private.actor_id()
      and c.code_hash = pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(p_code, '-', ''), 'UTF8'))) then
    return false;
  end if;
  update private.authenticator a set codes_seen_at = pg_catalog.now()
  where a.staff_user_id = private.actor_id() and a.proven_at is not null;
  return found;
end;
$$;

-- What the console tells a main admin: how many written-down codes they have left, whether they said that they have them, and
-- how many main admins can sign in. No row for everyone else.
create function private.my_app() returns table (codes_left integer, codes_seen boolean, main_admins integer)
language sql stable security definer set search_path = ''
as $$
  select (select pg_catalog.count(*) from private.spare_code c where c.staff_user_id = private.actor_id())::pg_catalog.int4,
    exists (select 1 from private.authenticator a where a.staff_user_id = private.actor_id() and a.codes_seen_at is not null),
    (select pg_catalog.count(*) from app.staff_user u join app.staff_role r on r.id = u.role_id
      where u.status = 'active' and r.is_main_admin)::pg_catalog.int4
  where private.is_main_admin()
$$;

-- When the only main admin lost the phone and the codes, nobody can do it in the console. Whoever keeps the database can
-- (docs/delivery/runbook.md), and no role of ours. The line in the record has the person's own name on it. It waits for
-- whoever is changing staff.
create function private.app_is_lost(p_email text, p_reason text) returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_staff pg_catalog.uuid;
begin
  perform private.check_reason(p_reason);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('staff', 0));
  select u.id into v_staff from app.staff_user u join app.staff_role r on r.id = u.role_id
  where u.email = pg_catalog.lower(pg_catalog.btrim(p_email)) and u.status = 'active' and r.is_main_admin;
  if v_staff is null or not private.drop_app(v_staff) then
    return false;
  end if;
  perform private.put_entry(null, null, v_staff, 'staff_app_taken_away', v_staff, null, null, p_reason, null);
  perform private.tell_staff(v_staff, 'staff_app_taken_away');
  return true;
end;
$$;

-- And when they have no password either: for an hour they can choose one with a code by email. False: nothing is in their way,
-- or nobody active has this address.
create function private.may_choose_password(p_email text, p_reason text) returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_staff pg_catalog.uuid;
begin
  perform private.check_reason(p_reason);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('staff', 0));
  update private.app_gone g set may_choose_until = pg_catalog.now() + interval '1 hour' from app.staff_user u
  where u.id = g.staff_user_id and u.email = pg_catalog.lower(pg_catalog.btrim(p_email)) and u.status = 'active'
    and not private.has_app(u.id)
  returning u.id into v_staff;
  if v_staff is null then
    return false;
  end if;
  perform private.put_entry(null, null, v_staff, 'staff_may_choose_password', v_staff, null, null, p_reason, null);
  return true;
end;
$$;

-- As before, but not for a main admin whose app is gone. And only what was held at the beginning is deleted at the end: whoever
-- starts meanwhile isn't waited for with the person in hand. It is worth nothing after this: signing in needs the new password,
-- and a new password can only be chosen by who asked for it after the last one was.
create or replace function private.set_new_password(p_kind text, p_browser_hash bytea, p_hash text, p_token_hash bytea)
returns table (next_step text, businesses jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge private.login_challenge;
  v_who record;
  v_password pg_catalog.uuid;
  v_passed pg_catalog.uuid[] := '{}'::pg_catalog.uuid[];
  v_held pg_catalog.uuid[];
begin
  -- Everyone who is half way in with this address, in one order. Who is getting in at this moment has a session once we are
  -- past this, and it ends below with the others. Only after the code: before it, the time of waiting would tell who is known.
  v_held := array(
    select c.id from private.login_challenge c
    where c.kind = p_kind and c.email = (select o.email from private.login_challenge o
      where o.browser_hash = p_browser_hash and o.kind = p_kind and o.purpose = 'new_password' and o.step = 'proven'
        and o.good_until > pg_catalog.now())
    order by c.id for update
  );
  select * into v_challenge from private.login_challenge c
  where c.browser_hash = p_browser_hash and c.kind = p_kind and c.purpose = 'new_password' and c.step = 'proven'
    and c.good_until > pg_catalog.now() for update;
  for v_who in select w.* from private.who_signs_in(p_kind, v_challenge.email) w order by w.id loop
    perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(v_who.id));
    if p_kind = 'lender' then
      perform from app.user u where u.id = v_who.id for share;
    else
      perform from app.staff_user u where u.id = v_who.id for share;
    end if;
    delete from private.session s where coalesce(s.user_id, s.staff_user_id) = v_who.id;
    continue when not v_who.by_password;
    -- Asked for before the password that they have now, such as by someone else at the same moment.
    continue when exists (select 1 from private.password p
      where coalesce(p.user_id, p.staff_user_id) = v_who.id and p.set_at > v_challenge.created_at);
    -- Their app was taken away. Whoever reads their email would get in with that alone.
    continue when v_who.by_app and not private.has_app(v_who.id)
      and exists (select 1 from private.app_gone g where g.staff_user_id = v_who.id
        and coalesce(g.may_choose_until <= pg_catalog.now(), true));
    delete from private.password p where coalesce(p.user_id, p.staff_user_id) = v_who.id;
    insert into private.password (user_id, staff_user_id, hash, set_at) -- not when this began: a sign-in may have come between
    values (case when p_kind = 'lender' then v_who.id end, case when p_kind = 'staff' then v_who.id end, p_hash,
      pg_catalog.clock_timestamp())
    returning id into v_password;
    v_passed := v_passed || v_password;
  end loop;
  if v_passed = '{}' then
    return query select 'ended'::pg_catalog.text, null::pg_catalog.jsonb;
    return;
  end if;
  -- Whoever is half way in with the old one starts again.
  delete from private.login_challenge c where c.id = any (v_held) and c.id <> v_challenge.id;
  update private.login_challenge c set purpose = 'sign_in', passed = v_passed where c.id = v_challenge.id
  returning * into v_challenge;
  return query select g.next_step, g.businesses from private.go_on(v_challenge, p_token_hash) g;
end;
$$;

-- As before, with has_app for the button on their page.
drop function private.staff_member(uuid);
create function private.staff_member(p_staff uuid) returns table (name text, email text, phone text, is_me boolean, role_id uuid,
  status text, added_at timestamptz, added_by text, last_sign_in_at timestamptz, has_app boolean)
language sql stable security definer set search_path = ''
as $$
  select u.name, u.email, u.phone, u.id = private.actor_id(), u.role_id, u.status, u.created_at, b.name, l.at, private.has_app(u.id)
  from app.staff_user u left join app.staff_user b on b.id = u.invited_by
    left join private.last_staff_sign_in l on l.staff_user_id = u.id
  where u.id = p_staff and u.status <> 'invited' and private.is_main_admin()
$$;

grant execute on function private.staff_member(uuid), private.take_app_away(uuid, text), private.other_phone(), private.my_new_codes(),
  private.saw_my_codes(text), private.my_app() to ct_staff;
