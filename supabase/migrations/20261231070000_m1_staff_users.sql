-- M1.6: a main admin invites staff, gives another role, and turns access off and on. docs/architecture/sign-in.md › Staff.

-- To be called, never to sign in with (D83). invited_by: null for the first main admin.
alter table app.staff_user add column phone text check (phone ~ '^[+][1-9][0-9]{7,14}$'),
  add column invited_by uuid references app.staff_user (id);
create index on app.staff_user (invited_by);

-- Which of the seven ready-made roles it is, whatever its name is by now. Null: made by a main admin.
alter table app.staff_role add column ready_made text unique check (ready_made in ('main_admin', 'verification_officer',
  'disputes_and_consent_officer', 'finance_officer', 'support', 'sales_rep', 'viewer'));
update app.staff_role set ready_made = replace(lower(name), ' ', '_');

-- As private.last_sign_in, which is for lenders' users.
create table private.last_staff_sign_in (
  staff_user_id uuid primary key references app.staff_user (id) on delete cascade,
  at timestamptz not null default now()
);
alter table private.last_staff_sign_in enable row level security, force row level security;
insert into private.last_staff_sign_in (staff_user_id, at)
select s.staff_user_id, max(s.created_at) from private.session s where s.staff_user_id is not null group by s.staff_user_id;

-- As before (M1.5a), and it writes down when for staff too.
create or replace function private.start_session(p_kind text, p_person uuid, p_token_hash bytea) returns boolean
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
  if p_kind = 'lender' then
    insert into private.last_sign_in (user_id) values (p_person) on conflict (user_id) do update set at = excluded.at;
  else
    insert into private.last_staff_sign_in (staff_user_id) values (p_person)
    on conflict (staff_user_id) do update set at = excluded.at;
  end if;
  return true;
end;
$$;

insert into audit.kind (action, about, fields) values
  ('staff_invited', 'staff_user', '{name,email,role}'), ('staff_invited_again', 'staff_user', '{email}'),
  ('staff_invitation_cancelled', 'staff_user', '{name,email}'), ('staff_role_changed', 'staff_user', '{role}'),
  ('staff_turned_off', 'staff_user', '{}'), ('staff_turned_on', 'staff_user', '{}');

create function private.is_main_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.company_id() is null and exists (select 1 from app.staff_user u join app.staff_role r on r.id = u.role_id
    where u.id = private.actor_id() and u.status = 'active' and r.is_main_admin)
$$;

-- What every change of staff begins with. One at a time for all of CredTeller, and the second doesn't wait: it is told that
-- someone else is busy. Two main admins who turn each other off each share the lock on their own sessions, so waiting would
-- be waiting in a circle. Whoever is asked for after this lock is still a main admin, and nobody changes themselves: so one
-- always stays.
create function private.hold_staff() returns boolean
language plpgsql set search_path = ''
as $$
begin
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('staff', 0)) then
    return false;
  end if;
  if not private.is_main_admin() then
    raise exception using errcode = '42501', message = 'ONLY_A_MAIN_ADMIN';
  end if;
  return true;
end;
$$;

-- A reason is always there (R19). Here, because the table's own check would put it in the log.
create function private.check_reason(p_reason text) returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if coalesce(pg_catalog.btrim(p_reason) = '' or pg_catalog.length(p_reason) > 500, true) then
    raise exception using errcode = '22023', message = 'NO_REASON';
  end if;
end;
$$;

-- The page of the staff. For a main admin, and for everyone else it is empty. `delivery` and `reason` as in private.my_users.
create function private.staff_users() returns table (id uuid, name text, email text, phone text, is_me boolean, role_id uuid,
  status text, last_sign_in_at timestamptz, sent_at timestamptz, delivery text, reason text)
language sql stable security definer set search_path = ''
as $$
  select u.id, u.name, u.email, u.phone, u.id = private.actor_id(), u.role_id, u.status, l.at, i.created_at,
    case when u.status <> 'invited' then null
      when m.state in ('did_not_arrive', 'not_sent') then m.state
      when i.good_until > pg_catalog.now() then coalesce(m.state, 'sent')
      else 'ended' end,
    case when u.status = 'invited' and m.state = 'did_not_arrive' then m.reason end
  from app.staff_user u
    join app.staff_role r on r.id = u.role_id
    left join private.last_staff_sign_in l on l.staff_user_id = u.id
    left join private.user_invitation i on i.staff_user_id = u.id
    left join private.message m on m.id = i.message_id
  where private.is_main_admin()
  order by pg_catalog.array_position(array['invited', 'active', 'off'], u.status), u.id <> private.actor_id(),
    not r.is_main_admin, u.name, u.id
$$;

-- `users_off` is apart, as in private.my_roles. As Figma has them, and then the ones that a main admin made.
create function private.staff_roles() returns table (id uuid, name text, ready_made text, is_main_admin boolean, levels jsonb,
  rights text[], users integer, users_off integer)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.name, r.ready_made, r.is_main_admin,
    (select coalesce(pg_catalog.jsonb_object_agg(p.feature, p.level), '{}') from app.staff_role_permission p where p.role_id = r.id),
    pg_catalog.array_remove(array[
      case when r.can_see_full_nin then 'see_full_nin' end,
      case when r.can_suspend_lender then 'suspend_lender' end,
      case when r.can_turn_network_off then 'turn_network_off' end,
      case when r.can_work_as_sales_rep then 'work_as_sales_rep' end], null),
    (select pg_catalog.count(*) from app.staff_user u where u.role_id = r.id and u.status <> 'off')::pg_catalog.int4,
    (select pg_catalog.count(*) from app.staff_user u where u.role_id = r.id and u.status = 'off')::pg_catalog.int4
  from app.staff_role r
  where private.is_main_admin()
  order by pg_catalog.array_position(array['main_admin', 'verification_officer', 'disputes_and_consent_officer', 'finance_officer',
    'support', 'sales_rep', 'viewer'], r.ready_made), r.created_at, r.name, r.id
$$;

-- One member of staff, also the main admin who looks. Who is invited has no page yet.
create function private.staff_member(p_staff uuid) returns table (name text, email text, phone text, is_me boolean, role_id uuid,
  status text, added_at timestamptz, added_by text, last_sign_in_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select u.name, u.email, u.phone, u.id = private.actor_id(), u.role_id, u.status, u.created_at, b.name, l.at
  from app.staff_user u left join app.staff_user b on b.id = u.invited_by
    left join private.last_staff_sign_in l on l.staff_user_id = u.id
  where u.id = p_staff and u.status <> 'invited' and private.is_main_admin()
$$;

create function private.send_staff_invitation(p_staff uuid) returns void
language sql set search_path = ''
as $$
  select private.send_invitation('staff', u.id, pg_catalog.jsonb_build_object('person', u.name, 'role', r.name))
  from app.staff_user u join app.staff_role r on r.id = u.role_id where u.id = p_staff
$$;

-- `state`: invited, or why not: busy (private.hold_staff), email_taken, no_such_role.
create function private.invite_staff(p_name text, p_email text, p_phone text, p_role uuid) returns table (state text, id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_role pg_catalog.text;
begin
  if not private.hold_staff() then
    state := 'busy';
    return next;
    return;
  end if;
  perform private.check_new_user(p_name, p_email, p_phone);
  select r.name into v_role from app.staff_role r where r.id = p_role;
  if exists (select 1 from app.staff_user u where u.email = p_email) then
    state := 'email_taken';
  elsif v_role is null then
    state := 'no_such_role';
  else
    insert into app.staff_user as u (role_id, name, email, phone, invited_by)
    values (p_role, p_name, p_email, p_phone, private.actor_id()) returning u.id into id;
    perform private.send_staff_invitation(id);
    perform private.write_down('staff_invited', id, null,
      pg_catalog.jsonb_build_object('name', p_name, 'email', p_email, 'role', v_role));
    state := 'invited';
  end if;
  return next;
end;
$$;

-- Another link, perhaps to another address. The old one stops. `sent`, or why not: busy, email_taken, not_invited.
create function private.invite_staff_again(p_staff uuid, p_email text) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_before pg_catalog.text;
begin
  if not private.hold_staff() then
    return 'busy';
  end if;
  perform private.check_new_user('-', p_email, null);
  select u.email into v_before from app.staff_user u where u.id = p_staff and u.status = 'invited' for update;
  if not found then
    return 'not_invited';
  end if;
  if exists (select 1 from app.staff_user u where u.email = p_email and u.id <> p_staff) then
    return 'email_taken';
  end if;
  update app.staff_user u set email = p_email where u.id = p_staff and u.email <> p_email;
  perform private.send_staff_invitation(p_staff);
  perform private.write_down('staff_invited_again', p_staff,
    case when v_before <> p_email then pg_catalog.jsonb_build_object('email', v_before) end,
    pg_catalog.jsonb_build_object('email', p_email));
  return 'sent';
end;
$$;

-- They never got in, so the row goes, and the address is free again. `cancelled`, or why not: busy, not_invited.
create function private.cancel_staff_invitation(p_staff uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_staff record;
begin
  if not private.hold_staff() then
    return 'busy';
  end if;
  select u.name, u.email into v_staff from app.staff_user u where u.id = p_staff and u.status = 'invited' for update;
  if not found then
    return 'not_invited';
  end if;
  delete from private.user_invitation i where i.staff_user_id = p_staff;
  delete from app.staff_user u where u.id = p_staff;
  perform private.write_down('staff_invitation_cancelled', p_staff,
    pg_catalog.jsonb_build_object('name', v_staff.name, 'email', v_staff.email));
  return 'cancelled';
end;
$$;

-- Another role signs them out everywhere, whoever gives it: who becomes a main admin has to set up the app first.
create trigger signed_out_with_the_role after update of role_id on app.staff_user
  for each row when (new.role_id is distinct from old.role_id) execute function private.end_sessions_of_person();

-- Tells the person. Never why: that is for the record.
create function private.tell_staff(p_staff uuid, p_kind text) returns void
language sql set search_path = ''
as $$
  select private.put_message('send_notice', p_kind, u.email, pg_catalog.jsonb_build_object('person', u.name, 'role', r.name),
    interval '3 days')
  from app.staff_user u join app.staff_role r on r.id = u.role_id where u.id = p_staff
$$;

-- `changed`, or why not: busy, not_there (nobody has this id, they are invited, or it is who asks), no_such_role. Who is off
-- can get another role too, and stays off: then nobody is told.
create function private.change_staff_role(p_staff uuid, p_role uuid, p_reason text) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_before record;
  v_role pg_catalog.text;
begin
  if not private.hold_staff() then
    return 'busy';
  end if;
  perform private.check_reason(p_reason);
  select u.status, u.role_id, r.name as role into v_before from app.staff_user u join app.staff_role r on r.id = u.role_id
  where u.id = p_staff and u.status <> 'invited' and u.id <> private.actor_id();
  if not found then
    return 'not_there';
  end if;
  select r.name into v_role from app.staff_role r where r.id = p_role;
  if not found then
    return 'no_such_role';
  end if;
  if p_role = v_before.role_id then
    return 'changed';
  end if;
  -- The lock on the sessions comes before the row, as in private.turn_off_user.
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(p_staff));
  update app.staff_user u set role_id = p_role where u.id = p_staff;
  perform private.write_down('staff_role_changed', p_staff, pg_catalog.jsonb_build_object('role', v_before.role),
    pg_catalog.jsonb_build_object('role', v_role), p_reason);
  if v_before.status = 'active' then
    perform private.tell_staff(p_staff, 'staff_role_changed');
  end if;
  return 'changed';
end;
$$;

-- `off`, or why not: busy, not_there (as above, or they are off already). signed_out_everywhere ends their sessions.
create function private.turn_off_staff(p_staff uuid, p_reason text) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.hold_staff() then
    return 'busy';
  end if;
  perform private.check_reason(p_reason);
  if p_staff = private.actor_id() or not exists (select 1 from app.staff_user u where u.id = p_staff and u.status = 'active') then
    return 'not_there';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(p_staff));
  update app.staff_user u set status = 'off' where u.id = p_staff;
  perform private.write_down('staff_turned_off', p_staff, null, null, p_reason);
  perform private.tell_staff(p_staff, 'staff_turned_off');
  return 'off';
end;
$$;

-- With the role, the password and the app of before. `on`, or why not: busy, not_there (nobody who is off has this id).
create function private.turn_on_staff(p_staff uuid, p_reason text) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.hold_staff() then
    return 'busy';
  end if;
  perform private.check_reason(p_reason);
  if not exists (select 1 from app.staff_user u where u.id = p_staff and u.status = 'off') then
    return 'not_there';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(p_staff));
  update app.staff_user u set status = 'active' where u.id = p_staff;
  -- Who comes back begins anew, as in private.turn_on_user.
  delete from private.login_challenge d where d.id in (
    select c.id from private.login_challenge c join app.staff_user u on u.email = c.email
    where u.id = p_staff and c.kind = 'staff' and c.purpose in ('sign_in', 'new_password') for update of c skip locked);
  perform private.write_down('staff_turned_on', p_staff, null, null, p_reason);
  perform private.tell_staff(p_staff, 'staff_turned_on');
  return 'on';
end;
$$;
grant execute on function private.staff_users(), private.staff_roles(), private.staff_member(uuid),
  private.invite_staff(text, text, text, uuid), private.invite_staff_again(uuid, text), private.cancel_staff_invitation(uuid),
  private.change_staff_role(uuid, uuid, text), private.turn_off_staff(uuid, text), private.turn_on_staff(uuid, text) to ct_staff;

-- Who invited them hears it when the invitation came back (R28), if it is still the one that counts.
create function private.tell_main_admin_it_came_back() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.put_message('send_notice', 'staff_invitation_came_back', a.email,
    pg_catalog.jsonb_build_object('person', a.name, 'invited', u.name), interval '3 days')
  from private.user_invitation i join app.staff_user u on u.id = i.staff_user_id join app.staff_user a on a.id = u.invited_by
    join app.staff_role r on r.id = a.role_id
  where i.message_id = new.id and a.status = 'active' and r.is_main_admin;
  return null;
end;
$$;
create trigger staff_invitation_came_back after update of state on private.message for each row
  when (new.kind = 'staff_invitation' and new.state = 'did_not_arrive' and old.state <> 'did_not_arrive')
  execute function private.tell_main_admin_it_came_back();

-- As before (M1.5a), and the next try of an invitation that is gone stops for staff too: it may be on its way to a wrong address.
create or replace function private.message_to_send(p_id uuid, p_most_to_one integer, p_most_a_day integer)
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
  if pg_catalog.lower(v_message.sent_to) like '%.invalid' then
    v_reason := 'nobody';
  elsif v_message.good_until <= pg_catalog.now() then
    v_reason := 'too_late';
  elsif v_message.kind in ('invitation', 'staff_invitation') and v_message.tried_at is not null
      and not exists (select 1 from private.user_invitation i where i.message_id = p_id) then
    v_reason := 'replaced';
  elsif (select pg_catalog.count(*) from private.message m
      where pg_catalog.lower(m.sent_to) = pg_catalog.lower(v_message.sent_to) and m.id <> p_id
        and private.counted_as(m.kind) = private.counted_as(v_message.kind)
        and (private.counted_as(m.kind) <> 'invitation' or m.company_id is not distinct from v_message.company_id)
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
  -- Someone may have cancelled it at this moment. This waits for them, and looks again.
  update private.message m set tried_at = pg_catalog.now() where m.id = p_id and m.state = 'waiting';
  if not found then
    return;
  end if;
  return query select v_message.kind, v_message.sent_to, v_message.names, v_message.secret_id;
end;
$$;
