-- M1.5d: an owner turns the access of a user on again. docs/architecture/sign-in.md › Changing a user.

insert into audit.kind (action, about, fields) values ('user_turned_on', 'user', '{}');

-- With the role and the branches of before. `on`, or why not: not_there (nobody here has this id, or they aren't off), full.
-- No session of before is left: turning them off ended them all.
create function private.turn_on_user(p_user uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_company pg_catalog.uuid := private.company_id();
begin
  if not private.is_owner() then
    raise exception using errcode = '42501', message = 'ONLY_THE_OWNER';
  end if;
  -- As in private.invite_user: one after another for each lender, so that two never both see the last place.
  perform from app.company c where c.id = v_company for no key update;
  if not exists (select 1 from private.my_user(p_user) m where m.status = 'off') then
    return 'not_there';
  end if;
  if (select p.used >= p.most from private.places_of(v_company) p) then
    return 'full';
  end if;
  -- The lock on the sessions comes before the row, as in private.turn_off_user.
  perform pg_catalog.pg_advisory_xact_lock(private.sessions_lock(p_user));
  update app.user u set status = 'active' where u.id = p_user and u.company_id = v_company and u.status = 'off';
  if not found then
    return 'not_there';
  end if;
  -- Who comes back begins anew. A row that someone works with at this moment is left: they still see this person as off, and
  -- waiting for it could be waiting in a circle.
  delete from private.login_challenge d where d.id in (
    select c.id from private.login_challenge c join app.user u on u.email = c.email
    where u.id = p_user and c.kind = 'lender' and c.purpose in ('sign_in', 'new_password') for update of c skip locked);
  perform private.write_down('user_turned_on', p_user);
  return 'on';
end;
$$;
grant execute on function private.turn_on_user(uuid) to ct_lender;
