-- M1.4: invitations, for lenders' users (M1.5a) and for staff. docs/architecture/sign-in.md › Invitations.

-- One that waits. The API works the link out from the id, with a key that isn't here, so what is in this table lets nobody
-- in. A used one is gone, and a new one takes the place of the old one: a person never has two.
create table private.user_invitation (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references app.user (id),
  staff_user_id uuid unique references app.staff_user (id),
  message_id uuid not null, -- private.message says what became of the email
  created_at timestamptz not null default now(),
  good_until timestamptz not null default now() + interval '3 days',
  check (pg_catalog.num_nonnulls(user_id, staff_user_id) = 1)
);
alter table private.user_invitation enable row level security, force row level security;

-- It is for this address, and for who hasn't joined yet. When either changes it is gone, and doesn't come back when that is
-- changed back.
create function private.stop_invitation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.user_invitation i where coalesce(i.user_id, i.staff_user_id) = new.id;
  return null;
end;
$$;
create trigger invitation_stops after update of status, email on app.user for each row
  when (new.status is distinct from old.status or new.email is distinct from old.email) execute function private.stop_invitation();
create trigger invitation_stops after update of status, email on app.staff_user for each row
  when (new.status is distinct from old.status or new.email is distinct from old.email) execute function private.stop_invitation();

-- Sends one to someone who hasn't joined yet, and stops the one before. For a function that knows who asks and why: none of
-- the API's roles may run it. p_names: what the email says (credteller/messages/words.py).
create function private.send_invitation(p_kind text, p_person uuid, p_names jsonb) returns void
language plpgsql set search_path = ''
as $$
declare
  v_id pg_catalog.uuid := pg_catalog.gen_random_uuid();
  v_email pg_catalog.text;
begin
  -- The person is held, so that of two at the same moment the last one counts, and joining waits for this.
  if p_kind = 'lender' then
    select u.email into v_email from app.user u where u.id = p_person and u.status = 'invited' for update;
  elsif p_kind = 'staff' then
    select u.email into v_email from app.staff_user u where u.id = p_person and u.status = 'invited' for update;
  end if;
  if v_email is null then
    raise exception using errcode = '22023', message = 'NOT_INVITED';
  end if;
  delete from private.user_invitation i where coalesce(i.user_id, i.staff_user_id) = p_person;
  insert into private.user_invitation (id, user_id, staff_user_id, message_id)
  values (v_id, case when p_kind = 'lender' then p_person end, case when p_kind = 'staff' then p_person end,
    private.put_message('send_notice', case p_kind when 'staff' then 'staff_invitation' else 'invitation' end, v_email,
      p_names, interval '3 days', v_id));
end;
$$;

-- Whom this invitation is for. No row: it was used or stopped, a newer one was sent, or it is too old.
create function private.staff_invitation(p_id uuid) returns table (name text, role text)
language sql stable security definer set search_path = ''
as $$
  select u.name, r.name
  from private.user_invitation i join app.staff_user u on u.id = i.staff_user_id join app.staff_role r on r.id = u.role_id
  where i.id = p_id and i.good_until > pg_catalog.now() and u.status = 'invited'
$$;

-- They chose a password, and from now on they sign in with it and the second step. This by itself lets nobody in: who has a
-- link that was passed on doesn't get the code. False: as no row above.
create function private.join_staff(p_id uuid, p_hash text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_staff pg_catalog.uuid;
begin
  select i.staff_user_id into v_staff from private.user_invitation i where i.id = p_id;
  perform from app.staff_user u where u.id = v_staff for update;
  -- Only now that the person is held: of two at the same moment one joins, and a new invitation stops this one.
  if not exists (select 1 from private.staff_invitation(p_id)) then
    return false;
  end if;
  delete from private.password p where p.staff_user_id = v_staff;
  insert into private.password (staff_user_id, hash) values (v_staff, p_hash);
  update app.staff_user u set status = 'active' where u.id = v_staff; -- and the invitation is gone (stop_invitation)
  return true;
end;
$$;
grant execute on function private.staff_invitation(uuid), private.join_staff(uuid, text) to ct_public;

-- The first main admin of an environment: nobody is there yet who could invite them. Whoever keeps the database runs it, once.
-- Again only as long as they haven't joined, for an address that was wrong or an invitation that is too old.
create function private.invite_first_main_admin(p_name text, p_email text) returns void
language plpgsql set search_path = ''
as $$
declare
  v_staff pg_catalog.uuid;
  v_email pg_catalog.text := pg_catalog.lower(pg_catalog.btrim(p_email));
begin
  -- One of these after another, and after whoever is joining at this moment.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('first main admin', 0));
  perform from app.staff_user u join app.staff_role r on r.id = u.role_id where r.is_main_admin for update of u;
  if exists (select 1 from app.staff_user u join app.staff_role r on r.id = u.role_id
      where r.is_main_admin and u.status <> 'invited') then
    raise exception using errcode = '55000', message = 'THERE_IS_A_MAIN_ADMIN', detail = 'They add the others, in the console.';
  end if;
  update app.staff_user u set name = p_name, email = v_email
  from app.staff_role r where r.id = u.role_id and r.is_main_admin
  returning u.id into v_staff;
  if not found then
    insert into app.staff_user (role_id, name, email)
    select r.id, p_name, v_email from app.staff_role r where r.is_main_admin
    returning id into v_staff;
  end if;
  perform private.send_invitation('staff', v_staff, (
    select pg_catalog.jsonb_build_object('person', u.name, 'role', r.name)
    from app.staff_user u join app.staff_role r on r.id = u.role_id where u.id = v_staff));
end;
$$;
