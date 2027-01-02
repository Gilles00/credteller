-- M1.7b: who reads the record of what was done, and the names in it. docs/architecture/database.md › The record.

-- A branch manager: whose role approves loans, within the plan. It is the one thing that only they and the owner do.
create function private.sees_branch_record() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from app.user u join app.role_permission p on p.role_id = u.role_id
    where u.id = private.actor_id() and u.company_id = private.company_id() and u.status = 'active'
      and p.feature = 'approve' and p.level = 'change' and p.feature = any (private.features_of(u.company_id)))
$$;
grant execute on function private.sees_branch_record() to ct_lender;

-- Next to the rule for the owner (M1.7a). A line without a branch is about the whole business, such as its users and roles:
-- that stays the owner's.
create policy branch_manager on audit.entry for select to ct_lender
  using (company_id = (select private.company_id()) and (select private.sees_branch_record())
    and branch_id in (select private.my_branches()));

-- The names of the users and roles in a lender's lines, and whether this person can open their page. Who is gone has none.
create function private.names_in_record(p_ids uuid[]) returns table (id uuid, name text, can_open boolean)
language sql stable security definer set search_path = ''
as $$
  with reader as (select private.company_id() as company, private.is_owner() as owner
    where private.is_owner() or private.sees_branch_record())
  select u.id, u.name, r.owner and not u.is_owner and u.status <> 'invited'
  from reader r join app.user u on u.company_id = r.company where u.id = any (p_ids)
  union all
  select o.id, o.name, r.owner from reader r join app.role o on o.company_id = r.company where o.id = any (p_ids)
$$;
grant execute on function private.names_in_record(uuid[]) to ct_lender;

-- The same for staff: all of them, because the page can also be searched by a name.
create function private.staff_names_in_record() returns table (id uuid, name text, is_person boolean, can_open boolean)
language sql stable security definer set search_path = ''
as $$
  with reader as (select private.is_main_admin() as main_admin where private.sees_staff_record())
  select u.id, u.name, true, r.main_admin and u.status <> 'invited' from reader r, app.staff_user u
  union all
  select o.id, o.name, false, r.main_admin from reader r, app.staff_role o
  order by 3 desc, 2, 1
$$;
grant execute on function private.staff_names_in_record() to ct_staff;

-- The lines of all staff, newest first. The others have their index from M1.7a.
create index on audit.entry (at desc, id) where staff_user_id is not null;
