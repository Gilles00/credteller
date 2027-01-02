-- M1.7b: a line about a changed role, or about an invitation that was sent again, says which role or whom it was about. Only what
-- changed was in it, so once the role was taken away or the invitation cancelled, nobody could tell.

-- An invitation that is sent again can have a name in its line now. The two kinds of a changed role could already.
update audit.kind set fields = fields || '{name}' where action in ('user_invited_again', 'staff_invited_again');

create function private.name_in_line() returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_name pg_catalog.text;
begin
  case new.action
    when 'role_changed' then select r.name into v_name from app.role r where r.id = new.about_id;
    when 'staff_role_edited' then select r.name into v_name from app.staff_role r where r.id = new.about_id;
    when 'user_invited_again' then select u.name into v_name from app.user u where u.id = new.about_id;
    when 'staff_invited_again' then select u.name into v_name from app.staff_user u where u.id = new.about_id;
  end case;
  if v_name is not null then
    -- The line was cleaned before it came here, and this name wasn't. A new name is in the line already, and stays.
    new.new := pg_catalog.jsonb_build_object('name', private.without_nin(v_name)) || coalesce(new.new, '{}');
  end if;
  return new;
end;
$$;
create trigger name_in_line before insert on audit.entry
  for each row when (new.action in ('role_changed', 'staff_role_edited', 'user_invited_again', 'staff_invited_again'))
  execute function private.name_in_line();
