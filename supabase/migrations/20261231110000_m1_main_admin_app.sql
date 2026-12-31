-- M1.6: a main admin whose phone is lost, another phone, and new codes to write down. docs/architecture/sign-in.md › Staff.

insert into audit.kind (action, about) values
  ('staff_app_taken_away', 'staff_user'), ('staff_other_phone', 'staff_user'), ('staff_new_codes', 'staff_user');

-- Their app and their written-down codes end, and they are signed out everywhere. From then on they get in as a main admin does
-- who has none yet: with the password and a code by email, and they set one up before anything else. False: they have no app.
-- The order is that of private.set_new_password: what is half done, the lock on the sessions, the row. Whoever is trying a
-- code at this moment (private.try_app) holds the first and the last, and is waited for.
create function private.drop_app(p_staff uuid) returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_secret pg_catalog.uuid;
begin
  perform from private.login_challenge c
  where c.kind = 'staff' and c.email = (select u.email from app.staff_user u where u.id = p_staff) order by c.id for update;
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(p_staff));
  perform from app.staff_user u where u.id = p_staff for update;
  if not private.has_app(p_staff) then
    return false;
  end if;
  delete from private.login_challenge c
  where c.kind = 'staff' and c.email = (select u.email from app.staff_user u where u.id = p_staff);
  -- Before the app: asking again holds the session first (private.try_again). And the app before its codes, as private.use_app_code.
  delete from private.session s where s.staff_user_id = p_staff;
  delete from private.authenticator a where a.staff_user_id = p_staff returning a.secret_id into v_secret;
  delete from private.spare_code c where c.staff_user_id = p_staff;
  delete from vault.secrets s where s.id = v_secret;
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

-- For oneself. The endpoint has asked for the second step again. `gone` or busy, or not_there without an app.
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
  perform from private.authenticator a where a.staff_user_id = private.actor_id() and a.proven_at is not null for update;
  if not found then
    return null;
  end if;
  perform private.write_down('staff_new_codes', private.actor_id());
  return private.new_spare_codes(private.actor_id());
end;
$$;

-- What the console tells a main admin: how many written-down codes they have left, and how many main admins can sign in.
-- No row for everyone else.
create function private.my_app() returns table (codes_left integer, main_admins integer)
language sql stable security definer set search_path = ''
as $$
  select (select pg_catalog.count(*) from private.spare_code c where c.staff_user_id = private.actor_id())::pg_catalog.int4,
    (select pg_catalog.count(*) from app.staff_user u join app.staff_role r on r.id = u.role_id
      where u.status = 'active' and r.is_main_admin)::pg_catalog.int4
  where private.is_main_admin()
$$;

-- When the only main admin lost the phone and the codes, nobody can do it in the console. Whoever keeps the database can
-- (docs/delivery/runbook.md), and no role of ours. The line in the record has the person's own name on it.
create function private.app_is_lost(p_email text, p_reason text) returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_staff pg_catalog.uuid;
begin
  perform private.check_reason(p_reason);
  select u.id into v_staff from app.staff_user u join app.staff_role r on r.id = u.role_id
  where u.email = p_email and u.status = 'active' and r.is_main_admin;
  if v_staff is null or not private.drop_app(v_staff) then
    return false;
  end if;
  perform private.put_entry(null, null, v_staff, 'staff_app_taken_away', v_staff, null, null, p_reason, null);
  perform private.tell_staff(v_staff, 'staff_app_taken_away');
  return true;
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
  private.my_app() to ct_staff;
