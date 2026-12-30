-- M1.5c: an owner makes, changes and takes away roles. docs/architecture/sign-in.md › Roles of a lender.

-- A ready-made role that a lender changes becomes one of their own, and takes the place of the ready-made one for them only.
alter table app.role add column made_from uuid references app.role (id);
alter table app.role add constraint only_a_lenders_own_is_made_from check (made_from is null or company_id is not null);
create unique index one_copy on app.role (company_id, made_from) where made_from is not null;
create index on app.role (made_from);
-- Reports are only looked at, and approving or checking is done or not.
alter table app.role_permission add constraint level_that_there_is check (
  not (feature = 'reports' and level = 'change') and not (feature in ('approve', 'checks') and level = 'see'));

insert into audit.kind (action, about, fields)
select k.action, 'role', '{name,collections,borrowers,applications,approve,loans,late_loans,checks,network,reports,loan_settings,billing}'
from unnest(array['role_made', 'role_changed', 'role_taken_away']) k (action);

-- What the plan of a lender lets a role do. By its kind, until M7 reads the plan.
create function private.features_of(p_company uuid) returns text[]
language sql stable set search_path = ''
as $$
  select case p.kind when 'network_only' then array['borrowers', 'checks', 'network', 'billing']
    else array['collections', 'borrowers', 'applications', 'approve', 'loans', 'late_loans', 'checks', 'network', 'reports',
      'loan_settings', 'billing'] end
  from private.plan_of(p_company) p
$$;

-- The same for the page of the roles. For the owner, and for everyone else it is empty.
create function private.my_features() returns text[]
language sql stable security definer set search_path = ''
as $$ select case when private.is_owner() then private.features_of(private.company_id()) else '{}' end $$;

create function private.levels_of(p_role uuid) returns jsonb
language sql stable set search_path = ''
as $$ select coalesce(pg_catalog.jsonb_object_agg(p.feature, p.level), '{}') from app.role_permission p where p.role_id = p_role $$;

-- As before (M1.5a), without the ready-made ones that this lender has a copy of, and with who has each. `users_off` is apart:
-- they take no place, but have the role again when they are turned on.
drop function private.my_roles();
create function private.my_roles() returns table (id uuid, name text, levels jsonb, ready_made boolean, made_from text,
  users integer, users_off integer)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.name, private.levels_of(r.id), r.company_id is null, o.name, n.users, n.users_off
  from app.role r join private.plan_of(private.company_id()) l on l.kind = r.kind
    left join app.role o on o.id = r.made_from
    cross join lateral (
      select (pg_catalog.count(*) filter (where u.status <> 'off'))::pg_catalog.int4 as users,
        (pg_catalog.count(*) filter (where u.status = 'off'))::pg_catalog.int4 as users_off
      from app.user u where u.role_id = r.id and u.company_id = private.company_id()) n
  where private.is_owner() and coalesce(r.company_id, private.company_id()) = private.company_id()
    and not exists (select 1 from app.role c where c.made_from = r.id and c.company_id = private.company_id())
  -- As Figma has them, a copy in the place of its ready-made one, and then the lender's own.
  order by pg_catalog.array_position(array['Branch manager', 'Loan officer', 'Cashier', 'Accountant', 'Records officer', 'Checker'],
    coalesce(o.name, case when r.company_id is null then r.name end)::pg_catalog.text), r.created_at, r.name, r.id
$$;

-- A new role (p_role is null), or another name or other levels for one. A feature that isn't named is a no, and one that the
-- plan lost keeps what it had. It works on the next request of everyone who has the role. `state`: saved, or why not:
-- not_there, name_taken, not_in_plan, too_many (50 of their own, so that a script can't fill the lists). `id` is another one when a ready-made role became the lender's own.
create function private.save_role(p_role uuid, p_name text, p_levels jsonb) returns table (state text, id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_company pg_catalog.uuid := private.company_id();
  v_features pg_catalog.text[] := private.features_of(private.company_id());
  v_before record;
  v_old pg_catalog.jsonb := '{}'::pg_catalog.jsonb;
  v_new pg_catalog.jsonb;
  v_origin pg_catalog.uuid;
  v_makes pg_catalog.bool := p_role is null; -- a row of its own: a new role, or the copy of a ready-made one
begin
  if not private.is_owner() then
    raise exception using errcode = '42501', message = 'ONLY_THE_OWNER';
  end if;
  -- An endpoint has looked at these before. Here once more, because the tables' own checks would put the row in the log.
  if coalesce(p_name <> pg_catalog.btrim(p_name) or pg_catalog.length(p_name) not between 1 and 200 or p_name ~ '[[:cntrl:]]', true)
    or coalesce(pg_catalog.jsonb_typeof(p_levels) <> 'object', true) then
    raise exception using errcode = '22023', message = 'NOT_A_ROLE';
  end if;
  if exists (select 1 from pg_catalog.jsonb_object_keys(p_levels) k (feature) where k.feature <> all (v_features)) then
    state := 'not_in_plan';
    return next;
    return;
  end if;
  if exists (select 1 from pg_catalog.jsonb_each(p_levels) l where l.value not in ('"no"', '"see"', '"change"')
      or (l.key = 'reports' and l.value = '"change"') or (l.key in ('approve', 'checks') and l.value = '"see"')) then
    raise exception using errcode = '22023', message = 'NOT_A_ROLE';
  end if;
  -- One after another for each lender, with everyone who gives a role: nobody gets the ready-made one while it is copied.
  perform from app.company c where c.id = v_company for no key update;
  if p_role is not null then
    select r.* into v_before from private.my_roles() r where r.id = p_role;
    if not found then
      state := 'not_there';
      return next;
      return;
    end if;
    v_makes := v_before.ready_made;
    select case when v_before.ready_made then r.id else r.made_from end into v_origin from app.role r where r.id = p_role;
  end if;
  if p_role is null and (select pg_catalog.count(*) >= 50 from app.role r where r.company_id = v_company) then
    state := 'too_many';
    return next;
    return;
  end if;
  -- The name of a ready-made role stays taken, also when the copy has another one: it comes back when the copy goes.
  if pg_catalog.lower(p_name) = 'owner' or exists (
      select 1 from app.role r join private.plan_of(v_company) l on l.kind = r.kind
      where pg_catalog.lower(r.name) = pg_catalog.lower(p_name) and coalesce(r.company_id, v_company) = v_company
        and r.id is distinct from p_role and r.id is distinct from v_origin) then
    state := 'name_taken';
    return next;
    return;
  end if;

  -- Every feature of the plan has a level in both, so that only what differs is left.
  select pg_catalog.jsonb_object_agg(f.feature, coalesce(p_levels ->> f.feature, 'no')) || pg_catalog.jsonb_build_object('name', p_name)
  into v_new from pg_catalog.unnest(v_features) f (feature);
  if p_role is not null then
    select pg_catalog.jsonb_object_agg(f.feature, coalesce(v_before.levels ->> f.feature, 'no'))
      || pg_catalog.jsonb_build_object('name', v_before.name)
    into v_old from pg_catalog.unnest(v_features) f (feature);
    select coalesce(pg_catalog.jsonb_object_agg(n.key, v_old -> n.key), '{}'), coalesce(pg_catalog.jsonb_object_agg(n.key, n.value), '{}')
    into v_old, v_new from pg_catalog.jsonb_each(v_new) n where n.value <> v_old -> n.key;
  end if;
  state := 'saved';
  id := p_role;
  if v_new = '{}' then
    return next;
    return;
  end if;

  if v_makes then
    insert into app.role as r (company_id, kind, name, made_from)
    select v_company, l.kind, p_name, p_role from private.plan_of(v_company) l returning r.id into id;
    insert into app.role_permission (role_id, feature, level)
    select save_role.id, p.feature, p.level from app.role_permission p where p.role_id = p_role;
    update app.user u set role_id = save_role.id where u.company_id = v_company and u.role_id = p_role;
  else
    update app.role r set name = p_name where r.id = p_role and r.name <> p_name;
  end if;
  insert into app.role_permission as p (role_id, feature, level)
  select save_role.id, f.feature, coalesce(p_levels ->> f.feature, 'no') from pg_catalog.unnest(v_features) f (feature)
  on conflict (role_id, feature) do update set level = excluded.level where p.level <> excluded.level;
  perform private.write_down(case when p_role is null then 'role_made' else 'role_changed' end, id,
    case when p_role is not null then v_old end, v_new);
  return next;
end;
$$;

-- `gone`, or why not: in_use (someone has it, also who is off), not_there (nobody here has this id, or it is ready-made).
-- After the copy of a ready-made role, that one is there again.
create function private.take_role_away(p_role uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_company pg_catalog.uuid := private.company_id();
  v_name pg_catalog.text;
begin
  if not private.is_owner() then
    raise exception using errcode = '42501', message = 'ONLY_THE_OWNER';
  end if;
  perform from app.company c where c.id = v_company for no key update;
  select r.name into v_name from app.role r where r.id = p_role and r.company_id = v_company;
  if not found then
    return 'not_there';
  end if;
  if exists (select 1 from app.user u where u.role_id = p_role) then
    return 'in_use';
  end if;
  perform private.write_down('role_taken_away', p_role, private.levels_of(p_role) || pg_catalog.jsonb_build_object('name', v_name));
  delete from app.role r where r.id = p_role;
  return 'gone';
end;
$$;
grant execute on function private.my_features(), private.my_roles(), private.save_role(uuid, text, jsonb), private.take_role_away(uuid) to ct_lender;

-- As before (M1.5b), but it holds the row of the lender first, and who is off can be changed too: otherwise they would have to
-- get in again before their role can be taken away. They stay off. `not_there` is for who is invited, the owner, and nobody.
create or replace function private.change_user(p_user uuid, p_role uuid, p_branches uuid[]) returns text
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
  -- One after another with private.save_role, or they could get a ready-made role that was just copied.
  perform from app.company c where c.id = v_company for no key update;
  -- Held, so that of two changes at the same moment each has the right old value in its line.
  perform from app.user u where u.id = p_user and u.company_id = v_company for no key update;
  select m.* into v_before from private.my_user(p_user) m where m.status in ('active', 'paused', 'off');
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
