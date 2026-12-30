-- M1.5b: an owner changes a user, turns access off, and signs out one phone. docs/architecture/sign-in.md › Changing a user.

-- What someone signed in with, like "Chrome on Android": the API makes it, from a short list of its own, and sets it for one
-- transaction. Null: it wasn't known, or the session is older than this.
create function private.visitor_device() returns text
language sql stable set search_path = ''
as $$ select nullif(pg_catalog.current_setting('ct.device', true), '') $$;
alter table private.session add column device text check (device ~ '^[A-Za-z0-9 ]{1,60}$');
alter table private.session alter column device set default private.visitor_device();

insert into audit.kind (action, about, fields) values
  ('user_changed', 'user', '{role,branches,branch_count}'), ('user_turned_off', 'user', '{}'), ('user_phone_signed_out', 'user', '{device}');

-- One user, for the owner. Not for the owner's own row, which nobody changes here, and not for who is invited: they have no
-- page yet. For everyone else it is empty.
create function private.my_user(p_user uuid) returns table (name text, email text, phone text, role_id uuid, role text, levels jsonb,
  branch_ids uuid[], branches text[], status text, added_at timestamptz, last_sign_in_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select u.name, u.email, u.phone, r.id, r.name,
    (select coalesce(pg_catalog.jsonb_object_agg(p.feature, p.level), '{}') from app.role_permission p where p.role_id = r.id),
    array(select b.id from app.branch b where b.company_id = u.company_id and (u.all_branches or exists (
      select 1 from app.user_branch w where w.user_id = u.id and w.branch_id = b.id)) order by b.name, b.id),
    private.branches_of(u.id), u.status, u.created_at, l.at
  from app.user u join app.role r on r.id = u.role_id left join private.last_sign_in l on l.user_id = u.id
  where u.id = p_user and u.company_id = private.company_id() and not u.is_owner and u.status <> 'invited' and private.is_owner()
$$;

-- Where that user is signed in now.
create function private.phones_of(p_user uuid) returns table (id uuid, device text, signed_in_at timestamptz, last_used_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.device, s.created_at, s.last_used_at
  from private.my_user(p_user) m, private.session s
  where s.user_id = p_user and private.is_live(s)
  order by s.last_used_at desc, s.id
$$;

-- As before (M1.5a), and for who works at all of them it says so. They have no list of names.
create or replace function private.branches_for_record(p_user uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select case when b.names is null then pg_catalog.jsonb_build_object('branches', 'all')
    when pg_catalog.length(pg_catalog.to_jsonb(b.names)::pg_catalog.text) <= 1500
    then pg_catalog.jsonb_build_object('branches', b.names)
    else pg_catalog.jsonb_build_object('branch_count', pg_catalog.cardinality(b.names)) end
  from (select private.branches_of(p_user) as names) b
$$;

-- Another role, or other branches. It works on their next request, which reads both anew. `changed`, or why not: not_there
-- (nobody here has this id, they were turned off, or it is the owner), no_such_role, no_such_branch.
create function private.change_user(p_user uuid, p_role uuid, p_branches uuid[]) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_company pg_catalog.uuid := private.company_id();
  v_before record;
  v_role pg_catalog.text;
  v_old pg_catalog.jsonb := '{}'::pg_catalog.jsonb;
  v_new pg_catalog.jsonb := '{}'::pg_catalog.jsonb;
begin
  if not private.is_owner() then
    raise exception using errcode = '42501', message = 'ONLY_THE_OWNER';
  end if;
  -- Held, so that of two changes at the same moment each has the right old value in its line.
  perform from app.user u where u.id = p_user and u.company_id = v_company for no key update;
  select m.* into v_before from private.my_user(p_user) m where m.status in ('active', 'paused');
  if not found then
    return 'not_there';
  end if;
  -- The role they have is always good, also when the plan has none of its kind any more.
  select r.name into v_role from private.my_roles() r where r.id = p_role;
  v_role := case when p_role = v_before.role_id then v_before.role else v_role end;
  if v_role is null then
    return 'no_such_role';
  end if;
  if coalesce(pg_catalog.cardinality(p_branches), 0) = 0 or exists (
      select 1 from pg_catalog.unnest(p_branches) g (branch)
      where not exists (select 1 from app.branch b where b.id = g.branch and b.company_id = v_company)) then
    return 'no_such_branch';
  end if;
  if p_role <> v_before.role_id then
    update app.user u set role_id = p_role where u.id = p_user;
    v_old := pg_catalog.jsonb_build_object('role', v_before.role);
    v_new := pg_catalog.jsonb_build_object('role', v_role);
  end if;
  -- Who has all branches and gets the same ones keeps all, also later ones: otherwise a new role alone would take that away.
  if not (p_branches @> v_before.branch_ids and p_branches <@ v_before.branch_ids) then
    v_old := v_old || private.branches_for_record(p_user);
    update app.user u set all_branches = false where u.id = p_user and u.all_branches;
    delete from app.user_branch w where w.company_id = v_company and w.user_id = p_user and w.branch_id <> all (p_branches);
    insert into app.user_branch (company_id, user_id, branch_id)
    select distinct v_company, p_user, g.branch from pg_catalog.unnest(p_branches) g (branch) on conflict do nothing;
    v_new := v_new || private.branches_for_record(p_user);
  end if;
  if v_new <> '{}' then
    perform private.write_down('user_changed', p_user, v_old, v_new);
  end if;
  return 'changed';
end;
$$;

-- Access off: signed out everywhere in the same transaction (signed_out_everywhere), and the place is free. Their row stays,
-- and so does their name on what they did. False: as not_there above.
create function private.turn_off_user(p_user uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_owner() then
    raise exception using errcode = '42501', message = 'ONLY_THE_OWNER';
  end if;
  -- Looked at first, because who is joining at this moment holds their row and then wants the lock.
  if not exists (select 1 from private.my_user(p_user) m where m.status in ('active', 'paused')) then
    return false;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(p_user));
  update app.user u set status = 'off' where u.id = p_user and u.company_id = private.company_id() and u.status in ('active', 'paused');
  if not found then
    return false;
  end if;
  perform private.write_down('user_turned_off', p_user);
  return true;
end;
$$;

-- One phone of a user. False: it isn't signed in any more, or isn't theirs. The owner's own are in My account (M1.8): this
-- request shares the lock on those, and can't want it alone.
create function private.sign_out_phone(p_user uuid, p_session uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_device pg_catalog.text;
begin
  if not private.is_owner() then
    raise exception using errcode = '42501', message = 'ONLY_THE_OWNER';
  end if;
  if not exists (select 1 from private.my_user(p_user)) then
    return false;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(p_user));
  delete from private.session s where s.id = p_session and s.user_id = p_user returning s.device into v_device;
  if not found then
    return false;
  end if;
  perform private.write_down('user_phone_signed_out', p_user, pg_catalog.jsonb_build_object('device', v_device));
  return true;
end;
$$;
grant execute on function private.my_user(uuid), private.phones_of(uuid), private.change_user(uuid, uuid, uuid[]),
  private.turn_off_user(uuid), private.sign_out_phone(uuid, uuid) to ct_lender;

-- As before (M1.2b), but the lock on the sessions comes before the row of the person, as in turning them off. The other way
-- round, the two could wait for each other.
create or replace function private.set_new_password(p_kind text, p_browser_hash bytea, p_hash text, p_token_hash bytea)
returns table (next_step text, businesses jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge private.login_challenge;
  v_who record;
  v_password pg_catalog.uuid;
  v_passed pg_catalog.uuid[] := '{}'::pg_catalog.uuid[];
begin
  -- Everyone who is half way in with this address, in one order. Who is getting in at this moment has a session once we are
  -- past this, and it ends below with the others. Only after the code: before it, the time of waiting would tell who is known.
  perform from private.login_challenge c
  where c.kind = p_kind and c.email = (select o.email from private.login_challenge o
    where o.browser_hash = p_browser_hash and o.kind = p_kind and o.purpose = 'new_password' and o.step = 'proven'
      and o.good_until > pg_catalog.now())
  order by c.id for update;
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
    delete from private.password p where coalesce(p.user_id, p.staff_user_id) = v_who.id;
    insert into private.password (user_id, staff_user_id, hash)
    values (case when p_kind = 'lender' then v_who.id end, case when p_kind = 'staff' then v_who.id end, p_hash)
    returning id into v_password;
    v_passed := v_passed || v_password;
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
