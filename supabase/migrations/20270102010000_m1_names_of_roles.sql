-- M1.7b: a line about a changed role says which role it was, also when its name stayed the same. Only what changed was in it, so
-- once the role was taken away nobody could tell whose levels the line is about.

create function private.name_role_in_line() returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_name pg_catalog.text;
begin
  select r.name into v_name from (
    select o.id, o.name from app.role o where new.action = 'role_changed'
    union all
    select s.id, s.name from app.staff_role s where new.action = 'staff_role_edited') r
  where r.id = new.about_id;
  if v_name is not null then
    -- The line was cleaned before it came here, and this name wasn't.
    new.new := pg_catalog.jsonb_build_object('name', private.without_nin(v_name)) || coalesce(new.new, '{}');
  end if;
  return new;
end;
$$;
create trigger name_of_role before insert on audit.entry
  for each row when (new.action in ('role_changed', 'staff_role_edited')) execute function private.name_role_in_line();
