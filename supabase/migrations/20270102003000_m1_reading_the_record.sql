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

-- So a command can't give them a branch by mistake.
create function private.check_branch_of_line() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (select k.about in ('user', 'role') from audit.kind k where k.action = new.action) then
    raise exception using errcode = '22023', message = 'NOT_ABOUT_A_BRANCH';
  end if;
  return new;
end;
$$;
create trigger branch_of_line before insert on audit.entry
  for each row when (new.branch_id is not null) execute function private.check_branch_of_line();

-- Everything but the internet address: no page shows it, so nobody can ask for it.
revoke select on audit.entry from ct_lender, ct_staff;
grant select (id, at, company_id, branch_id, user_id, staff_user_id, action, about_id, old, new, reason) on audit.entry to ct_lender, ct_staff;

-- The names of the users and roles in these lines, and whether this person can open their page. Only from lines that they can
-- read, as the two rules above say. Who is gone has no name.
create function private.names_in_record(p_lines uuid[]) returns table (id uuid, name text, can_open boolean)
language sql stable security definer set search_path = ''
as $$
  with reader as (select private.company_id() as company, private.is_owner() as owner, private.sees_branch_record() as manager),
  named as (
    select distinct w.id from reader r join audit.entry e on e.company_id = r.company
      cross join lateral (values (e.user_id), (e.about_id)) w (id)
    where e.id = any (p_lines) and (r.owner or (r.manager and e.branch_id in (select private.my_branches()))))
  select u.id, u.name, r.owner and not u.is_owner and u.status <> 'invited'
  from reader r join app.user u on u.company_id = r.company join named n on n.id = u.id
  union all
  select o.id, o.name, r.owner from reader r join app.role o on o.company_id = r.company join named n on n.id = o.id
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
