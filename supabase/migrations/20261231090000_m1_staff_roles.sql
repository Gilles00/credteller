-- M1.6: a main admin makes, changes and takes away the roles of the staff. docs/architecture/sign-in.md › Staff.

-- What went to the network and the audit log are only looked at.
alter table app.staff_role_permission add constraint level_that_there_is
  check (not (feature in ('network', 'audit_log') and level = 'change'));

insert into audit.kind (action, about, fields)
select k.action, 'staff_role', '{name,rights,lenders,verification,network,disputes,consent_audit,flags,payments,plans,free_access,rules,places,sales_reps,lender_feedback,audit_log}'
from unnest(array['staff_role_made', 'staff_role_edited', 'staff_role_taken_away']) k (action);

create function private.staff_features() returns text[]
language sql immutable set search_path = ''
as $$
  select array['lenders', 'verification', 'network', 'disputes', 'consent_audit', 'flags', 'payments', 'plans', 'free_access', 'rules',
    'places', 'sales_reps', 'lender_feedback', 'audit_log']
$$;

-- One role with a level for every feature, as the record has it. None for the role of a main admin: nobody changes that one.
create function private.staff_role_for_record(p_role uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select (select pg_catalog.jsonb_object_agg(f.feature, coalesce(p.level, 'no'))
      from pg_catalog.unnest(private.staff_features()) f (feature)
        left join app.staff_role_permission p on p.role_id = r.id and p.feature = f.feature)
    || pg_catalog.jsonb_build_object('name', r.name, 'rights', pg_catalog.array_remove(array[
      case when r.can_see_full_nin then 'see_full_nin' end,
      case when r.can_suspend_lender then 'suspend_lender' end,
      case when r.can_turn_network_off then 'turn_network_off' end,
      case when r.can_work_as_sales_rep then 'work_as_sales_rep' end], null))
  from app.staff_role r where r.id = p_role and not r.is_main_admin
$$;

-- Another one after every change. A page that was opened before that change has the old one. None for the role of a main admin.
create function private.staff_role_version(p_role uuid) returns text
language sql stable set search_path = ''
as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(private.staff_role_for_record(p_role)::pg_catalog.text, 'UTF8')), 'hex')
$$;

-- As before, with the version.
drop function private.staff_roles();
create function private.staff_roles() returns table (id uuid, name text, ready_made text, is_main_admin boolean, levels jsonb,
  rights text[], users integer, users_off integer, version text)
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
    (select pg_catalog.count(*) from app.staff_user u where u.role_id = r.id and u.status = 'off')::pg_catalog.int4,
    private.staff_role_version(r.id)
  from app.staff_role r
  where private.is_main_admin()
  order by pg_catalog.array_position(array['main_admin', 'verification_officer', 'disputes_and_consent_officer', 'finance_officer',
    'support', 'sales_rep', 'viewer'], r.ready_made), r.created_at, r.name, r.id
$$;

-- A new role (p_role is null), or another name, other levels or other rights for one. A feature that isn't named is a no. It
-- works on the next request of everyone who has the role. A change needs a reason (R19), and a new role has none.
-- `state`: saved, or why not: busy, not_there (also the role of a main admin), name_taken, needs_flags (who suspends a lender
-- has to change flags), too_many (50 that a main admin made), changed_since (p_version isn't that of the role any more: saving
-- would undo what someone else changed, and nobody would see it). `told` is how many got an email: who has the role and is active,
-- and got none for this in the last hour, so that trying things out doesn't fill anyone's inbox. The record has every change.
create function private.save_staff_role(p_role uuid, p_name text, p_levels jsonb, p_rights text[], p_reason text, p_version text)
returns table (state text, id uuid, told integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_old pg_catalog.jsonb;
  v_new pg_catalog.jsonb;
begin
  told := 0;
  if not private.hold_staff() then
    state := 'busy';
    return next;
    return;
  end if;
  -- An endpoint has looked at these before. Here once more, because the tables' own checks would put the row in the log.
  if coalesce(p_name <> pg_catalog.btrim(p_name) or pg_catalog.length(p_name) not between 1 and 200 or p_name ~ '[[:cntrl:]]', true)
    or coalesce(pg_catalog.jsonb_typeof(p_levels) <> 'object', true)
    or p_rights is null or pg_catalog.array_position(p_rights, null) is not null
    or not p_rights <@ array['see_full_nin', 'suspend_lender', 'turn_network_off', 'work_as_sales_rep'] then
    raise exception using errcode = '22023', message = 'NOT_A_ROLE';
  end if;
  if exists (select 1 from pg_catalog.jsonb_each(p_levels) l where l.key <> all (private.staff_features())
      or l.value not in ('"no"', '"see"', '"change"') or (l.key in ('network', 'audit_log') and l.value = '"change"')) then
    raise exception using errcode = '22023', message = 'NOT_A_ROLE';
  end if;
  if p_role is not null then
    perform private.check_reason(p_reason);
    v_old := private.staff_role_for_record(p_role);
    if v_old is null then
      state := 'not_there';
      return next;
      return;
    end if;
    if p_version is distinct from private.staff_role_version(p_role) then
      state := 'changed_since';
      return next;
      return;
    end if;
  elsif (select pg_catalog.count(*) >= 50 from app.staff_role r where r.ready_made is null) then
    state := 'too_many';
    return next;
    return;
  end if;
  if exists (select 1 from app.staff_role r where pg_catalog.lower(r.name) = pg_catalog.lower(p_name) and r.id is distinct from p_role) then
    state := 'name_taken';
    return next;
    return;
  end if;
  if 'suspend_lender' = any (p_rights) and p_levels ->> 'flags' is distinct from 'change' then
    state := 'needs_flags';
    return next;
    return;
  end if;

  -- Every feature has a level in both, so that only what differs is left.
  select pg_catalog.jsonb_object_agg(f.feature, coalesce(p_levels ->> f.feature, 'no'))
    || pg_catalog.jsonb_build_object('name', p_name, 'rights', array(
      select g.one from pg_catalog.unnest(array['see_full_nin', 'suspend_lender', 'turn_network_off', 'work_as_sales_rep']) g (one)
      where g.one = any (p_rights)))
  into v_new from pg_catalog.unnest(private.staff_features()) f (feature);
  state := 'saved';
  id := coalesce(p_role, pg_catalog.gen_random_uuid());
  if v_new = v_old then
    return next;
    return;
  end if;

  insert into app.staff_role as r (id, name, can_see_full_nin, can_suspend_lender, can_turn_network_off, can_work_as_sales_rep)
  values (save_staff_role.id, p_name, 'see_full_nin' = any (p_rights), 'suspend_lender' = any (p_rights),
    'turn_network_off' = any (p_rights), 'work_as_sales_rep' = any (p_rights))
  on conflict on constraint staff_role_pkey do update set name = excluded.name, can_see_full_nin = excluded.can_see_full_nin,
    can_suspend_lender = excluded.can_suspend_lender, can_turn_network_off = excluded.can_turn_network_off,
    can_work_as_sales_rep = excluded.can_work_as_sales_rep;
  insert into app.staff_role_permission as p (role_id, feature, level)
  select save_staff_role.id, f.feature, v_new ->> f.feature from pg_catalog.unnest(private.staff_features()) f (feature)
  on conflict on constraint staff_role_permission_pkey do update set level = excluded.level where p.level <> excluded.level;

  if p_role is null then
    perform private.write_down('staff_role_made', id, null, v_new);
  else
    perform private.write_down('staff_role_edited', id,
      (select pg_catalog.jsonb_object_agg(o.key, o.value) from pg_catalog.jsonb_each(v_old) o where o.value <> v_new -> o.key),
      (select pg_catalog.jsonb_object_agg(n.key, n.value) from pg_catalog.jsonb_each(v_new) n where n.value <> v_old -> n.key), p_reason);
    perform private.tell_staff(u.id, 'staff_role_edited') from app.staff_user u
    where u.role_id = p_role and u.status = 'active' and not exists (
      select 1 from private.message m where m.kind = 'staff_role_edited' and pg_catalog.lower(m.sent_to) = u.email
        and m.state <> 'not_sent' and m.created_at > pg_catalog.now() - interval '1 hour');
    get diagnostics told = row_count;
  end if;
  return next;
end;
$$;

-- `gone`, or why not: busy, not_there (nobody made this one, or it is ready-made), in_use (someone has it, also who is off
-- or invited). Nobody has it, so nobody is told.
create function private.take_staff_role_away(p_role uuid, p_reason text) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.hold_staff() then
    return 'busy';
  end if;
  perform private.check_reason(p_reason);
  if not exists (select 1 from app.staff_role r where r.id = p_role and r.ready_made is null and not r.is_main_admin) then
    return 'not_there';
  end if;
  if exists (select 1 from app.staff_user u where u.role_id = p_role) then
    return 'in_use';
  end if;
  perform private.write_down('staff_role_taken_away', p_role, private.staff_role_for_record(p_role), null, p_reason);
  delete from app.staff_role r where r.id = p_role;
  return 'gone';
end;
$$;
grant execute on function private.staff_roles(), private.save_staff_role(uuid, text, jsonb, text[], text, text), private.take_staff_role_away(uuid, text) to ct_staff;
