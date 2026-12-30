-- M1.5a: an owner invites the people who work for them. docs/architecture/sign-in.md › Invitations.

-- To be called, never to sign in with (D83).
alter table app.user add column phone text check (phone ~ '^[+][1-9][0-9]{7,14}$');

-- When a user last got in. Sessions end and are cleaned up, and a change of app.user would need a line in the record.
create table private.last_sign_in (
  user_id uuid primary key references app.user (id) on delete cascade,
  at timestamptz not null default now()
);
alter table private.last_sign_in enable row level security, force row level security;
insert into private.last_sign_in (user_id, at)
select s.user_id, max(s.created_at) from private.session s where s.user_id is not null group by s.user_id;

-- As before (M1.2b), and it writes down when.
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
  end if;
  return true;
end;
$$;

insert into audit.kind (action, about, fields) values
  ('user_invited', 'user', '{name,email,role,branches,branch_count}'), ('user_invited_again', 'user', '{email}'),
  ('user_invitation_cancelled', 'user', '{name,email}'), ('user_joined', 'user', '{}');

-- What the plan of a lender gives. The same for everyone, until M7 reads the plan.
create function private.plan_of(p_company uuid) returns table (kind text, users_each_branch integer)
language sql stable set search_path = ''
as $$ select 'loans_and_network'::pg_catalog.text, 3 $$;

-- How many places are taken (R18), and how many there are. Who adds one holds the row of the lender first.
create function private.places_of(p_company uuid) returns table (used integer, most integer, each_branch integer, branches integer)
language sql stable set search_path = ''
as $$
  select (select pg_catalog.count(*) from app.user u where u.company_id = p_company and u.status in ('invited', 'active'))::pg_catalog.int4,
    p.users_each_branch * b.number, p.users_each_branch, b.number
  from private.plan_of(p_company) p,
    (select pg_catalog.count(*)::pg_catalog.int4 as number from app.branch b where b.company_id = p_company) b
$$;

-- The names of the branches that someone works in. Null: all of them, also one that comes later.
create function private.branches_of(p_user uuid) returns text[]
language sql stable set search_path = ''
as $$
  select case when not u.all_branches then coalesce((
    select pg_catalog.array_agg(b.name::pg_catalog.text order by b.name, b.id)
    from app.user_branch w join app.branch b on b.id = w.branch_id where w.user_id = u.id), '{}') end
  from app.user u where u.id = p_user
$$;

-- The page of the users. For the owner, and for everyone else it is empty.
create function private.my_places() returns table (used integer, most integer, each_branch integer, branches integer)
language sql stable security definer set search_path = ''
as $$ select p.* from private.places_of(private.company_id()) p where private.is_owner() $$;

-- `delivery` is for who is invited: waiting, sent, arrived, did_not_arrive (the email company says so, and `reason` why),
-- not_sent (we didn't, and the owner needn't know why), or ended.
create function private.my_users() returns table (id uuid, name text, phone text, is_owner boolean, role text, branches text[],
  status text, last_sign_in_at timestamptz, email text, sent_at timestamptz, delivery text, reason text)
language sql stable security definer set search_path = ''
as $$
  select u.id, u.name, u.phone, u.is_owner, coalesce(r.name, 'Owner'), private.branches_of(u.id), u.status, l.at,
    case when u.status = 'invited' then u.email end, i.created_at,
    case when u.status <> 'invited' then null
      when m.state in ('did_not_arrive', 'not_sent') then m.state
      when i.good_until > pg_catalog.now() then coalesce(m.state, 'sent')
      else 'ended' end,
    case when u.status = 'invited' and m.state = 'did_not_arrive' then m.reason end
  from app.user u
    left join app.role r on r.id = u.role_id
    left join private.last_sign_in l on l.user_id = u.id
    left join private.user_invitation i on i.user_id = u.id
    left join private.message m on m.id = i.message_id
  where u.company_id = private.company_id() and private.is_owner()
  order by u.status <> 'invited', not u.is_owner, u.name, u.id
$$;

-- The roles that the owner can give: made for this kind of plan, and ready-made or their own.
create function private.my_roles() returns table (id uuid, name text, levels jsonb)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.name, (select coalesce(pg_catalog.jsonb_object_agg(p.feature, p.level), '{}') from app.role_permission p where p.role_id = r.id)
  from app.role r join private.plan_of(private.company_id()) l on l.kind = r.kind
  where private.is_owner() and coalesce(r.company_id, private.company_id()) = private.company_id()
  order by r.company_id nulls first, r.created_at, r.name, r.id
$$;

-- Sends the email to someone who is invited.
create function private.send_user_invitation(p_user uuid) returns void
language plpgsql set search_path = ''
as $$
begin
  perform private.send_invitation('lender', p_user, (
    select pg_catalog.jsonb_build_object('person', u.name, 'business', c.legal_name, 'owner', o.name, 'role', r.name,
      -- One branch is in the email. With more, the page of the link shows them.
      'branch', case when pg_catalog.cardinality(private.branches_of(u.id)) = 1 then (private.branches_of(u.id))[1] else '' end)
    from app.user u join app.company c on c.id = u.company_id join app.role r on r.id = u.role_id
      join app.user o on o.company_id = u.company_id and o.is_owner
    where u.id = p_user));
end;
$$;

-- An endpoint has looked at these before. Here once more, because the table's own check would put the whole row in the
-- database's log.
create function private.check_new_user(p_name text, p_email text, p_phone text) returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if coalesce(p_name <> pg_catalog.btrim(p_name) or pg_catalog.length(p_name) not between 1 and 200 or p_name ~ '[[:cntrl:]]', true)
    or coalesce(p_email <> pg_catalog.lower(p_email) or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' or pg_catalog.length(p_email) > 254, true)
    or p_phone !~ '^[+][1-9][0-9]{7,14}$' then
    raise exception using errcode = '22023', message = 'NOT_A_USER';
  end if;
end;
$$;

-- What the record says of the branches: their names, or how many there are when that is too much for one line.
create function private.branches_for_record(p_user uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select case when pg_catalog.length(pg_catalog.to_jsonb(b.names)::pg_catalog.text) <= 1500
    then pg_catalog.jsonb_build_object('branches', b.names)
    else pg_catalog.jsonb_build_object('branch_count', pg_catalog.cardinality(b.names)) end
  from (select private.branches_of(p_user) as names) b
$$;

-- A new user, who takes a place at once. `state`: invited, or why not: email_taken, full, no_such_role, no_such_branch.
create function private.invite_user(p_name text, p_email text, p_phone text, p_role uuid, p_branches uuid[])
returns table (state text, id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_company pg_catalog.uuid := private.company_id();
  v_role pg_catalog.text;
begin
  if not private.is_owner() then
    raise exception using errcode = '42501', message = 'ONLY_THE_OWNER';
  end if;
  perform private.check_new_user(p_name, p_email, p_phone);
  -- One after another for each lender, so that two never both see the last place, or one address.
  perform from app.company c where c.id = v_company for no key update;
  select r.name into v_role from private.my_roles() r where r.id = p_role;
  if exists (select 1 from app.user u where u.company_id = v_company and u.email = p_email) then
    state := 'email_taken';
  elsif (select p.used >= p.most from private.places_of(v_company) p) then
    state := 'full';
  elsif v_role is null then
    state := 'no_such_role';
  elsif coalesce(pg_catalog.cardinality(p_branches), 0) = 0 or exists (
      select 1 from pg_catalog.unnest(p_branches) g (branch)
      where not exists (select 1 from app.branch b where b.id = g.branch and b.company_id = v_company)) then
    state := 'no_such_branch';
  else
    insert into app.user as u (company_id, role_id, name, email, phone) values (v_company, p_role, p_name, p_email, p_phone)
    returning u.id into id;
    insert into app.user_branch (company_id, user_id, branch_id) select distinct v_company, id, g.branch from pg_catalog.unnest(p_branches) g (branch);
    perform private.send_user_invitation(id);
    perform private.write_down('user_invited', id, null, pg_catalog.jsonb_build_object('name', p_name, 'email', p_email,
      'role', v_role) || private.branches_for_record(id));
    state := 'invited';
  end if;
  return next;
end;
$$;

-- Another link, perhaps to another address. The old one stops. `sent`, `email_taken`, or `not_invited`: they joined
-- meanwhile, or nobody here has this id.
create function private.invite_again(p_user uuid, p_email text) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_company pg_catalog.uuid := private.company_id();
  v_before pg_catalog.text;
begin
  if not private.is_owner() then
    raise exception using errcode = '42501', message = 'ONLY_THE_OWNER';
  end if;
  perform private.check_new_user('-', p_email, null);
  perform from app.company c where c.id = v_company for no key update;
  select u.email into v_before from app.user u
  where u.id = p_user and u.company_id = v_company and u.status = 'invited' and not u.is_owner for update;
  if not found then
    return 'not_invited';
  end if;
  if exists (select 1 from app.user u where u.company_id = v_company and u.email = p_email and u.id <> p_user) then
    return 'email_taken';
  end if;
  update app.user u set email = p_email where u.id = p_user and u.email <> p_email;
  perform private.send_user_invitation(p_user);
  perform private.write_down('user_invited_again', p_user,
    case when v_before <> p_email then pg_catalog.jsonb_build_object('email', v_before) end, pg_catalog.jsonb_build_object('email', p_email));
  return 'sent';
end;
$$;

-- They never got in, so nothing here has their name on it, and the row goes. The record keeps who it was. The place and the
-- address are free again. False: as not_invited above.
create function private.cancel_invitation(p_user uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_user record;
begin
  if not private.is_owner() then
    raise exception using errcode = '42501', message = 'ONLY_THE_OWNER';
  end if;
  select u.name, u.email into v_user from app.user u
  where u.id = p_user and u.company_id = private.company_id() and u.status = 'invited' and not u.is_owner for update;
  if not found then
    return false;
  end if;
  delete from private.user_invitation i where i.user_id = p_user;
  delete from app.user_branch w where w.user_id = p_user;
  delete from app.user u where u.id = p_user;
  perform private.write_down('user_invitation_cancelled', p_user, pg_catalog.jsonb_build_object('name', v_user.name, 'email', v_user.email));
  return true;
end;
$$;
grant execute on function private.my_places(), private.my_users(), private.my_roles(), private.invite_user(text, text, text, uuid, uuid[]),
  private.invite_again(uuid, text), private.cancel_invitation(uuid) to ct_lender;

-- An invitation that is gone, because it was sent again, cancelled or corrected, isn't sent any more if it still waits. One
-- that a worker has in hand may leave all the same, so it stays and counts. message_to_send stops its next try.
create function private.stop_its_message() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update private.message m set state = 'not_sent', reason = 'replaced'
  where m.id = old.message_id and m.state = 'waiting' and m.tried_at is null;
  return null;
end;
$$;
create trigger message_stops after delete on private.user_invitation for each row execute function private.stop_its_message();

-- What counts together for one address in an hour. Otherwise someone could use up the codes with which somebody signs in. A
-- new kind is a notice until it is named here.
create function private.counted_as(p_kind text) returns text
language sql immutable set search_path = ''
as $$
  select case when p_kind in ('confirm_code', 'staff_confirm_code') then 'confirm'
    when p_kind in ('invitation', 'staff_invitation') then 'invitation'
    when p_kind = 'join_code' then 'join'
    when p_kind in ('sign_in_code', 'staff_sign_in_code', 'new_password_code', 'staff_new_password_code') then 'sign_in'
    else 'notice' end
$$;

-- As before (M1.2b), with these counts. Invitations count for each lender apart, so that none sees what another one sent.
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
  elsif v_message.kind = 'invitation' and v_message.tried_at is not null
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

-- The owner hears it when an invitation came back (R28), if it is still the one that counts.
create function private.tell_owner_it_came_back() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner record;
begin
  select o.email, o.name, u.name as invited into v_owner
  from private.user_invitation i join app.user u on u.id = i.user_id join app.user o on o.company_id = u.company_id and o.is_owner
  where i.message_id = new.id and o.status = 'active';
  if found then
    perform private.put_message('send_notice', 'invitation_came_back', v_owner.email,
      pg_catalog.jsonb_build_object('person', v_owner.name, 'invited', v_owner.invited), interval '3 days');
  end if;
  return null;
end;
$$;
create trigger invitation_came_back after update of state on private.message for each row
  when (new.kind = 'invitation' and new.state = 'did_not_arrive' and old.state <> 'did_not_arrive')
  execute function private.tell_owner_it_came_back();

-- Joining: the link, and then a code to the same address, so that a link that was passed on lets nobody in. The code goes the
-- way of signing in, with its tries, its lock and its browser.
alter table private.login_challenge drop constraint login_challenge_purpose_check;
alter table private.login_challenge add constraint login_challenge_purpose_check check (purpose in ('sign_in', 'new_password', 'confirm', 'join'));
alter table private.login_challenge add column invitation_id uuid;
alter table private.login_challenge add constraint login_challenge_invitation_check check ((purpose = 'join') = (invitation_id is not null));

-- Whom this link is for. No row: it was used or stopped, a newer one was sent, or it is too old.
create function private.invitation(p_id uuid)
returns table (name text, email text, business text, role text, branches text[], added_by text)
language sql stable security definer set search_path = ''
as $$
  select u.name, u.email, c.legal_name, r.name, private.branches_of(u.id), o.name
  from private.user_invitation i join app.user u on u.id = i.user_id join app.company c on c.id = u.company_id
    join app.role r on r.id = u.role_id join app.user o on o.company_id = u.company_id and o.is_owner
  where i.id = p_id and i.good_until > pg_catalog.now() and u.status = 'invited'
$$;

-- Sends the code. `state`: code, too_soon (the one of a moment ago is still good), locked or ended.
create function private.start_join(p_invitation uuid, p_subject text, p_browser_hash bytea, p_old_browser_hash bytea)
returns table (state text, wait integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_id pg_catalog.uuid := pg_catalog.gen_random_uuid();
  v_who record;
begin
  -- First the challenge and then the count, as code_was_right does.
  perform from private.login_challenge c where c.browser_hash = p_old_browser_hash for update;
  wait := 0;
  select i.* into v_who from private.invitation(p_invitation) i;
  if not found then
    return query select 'ended'::pg_catalog.text, 0;
    return;
  end if;
  wait := private.locked_for('lender', p_subject);
  if wait > 0 then
    return query select 'locked'::pg_catalog.text, wait;
    return;
  end if;
  select pg_catalog.ceil(extract(epoch from c.created_at + interval '45 seconds' - pg_catalog.now()))::pg_catalog.int4 into wait
  from private.login_challenge c
  where c.browser_hash = p_old_browser_hash and c.invitation_id = p_invitation and c.step = 'code';
  if wait > 0 then
    return query select 'too_soon'::pg_catalog.text, wait;
    return;
  end if;
  delete from private.login_challenge c where c.browser_hash = p_old_browser_hash;
  insert into private.login_challenge (id, browser_hash, kind, purpose, step, subject, email, invitation_id, message_id)
  values (v_id, p_browser_hash, 'lender', 'join', 'code', p_subject, v_who.email, p_invitation,
    private.put_message('send_code', private.words_for_code('lender', 'join'), v_who.email,
      pg_catalog.jsonb_build_object('person', v_who.name, 'business', v_who.business), interval '15 minutes', v_id));
  return query select 'code'::pg_catalog.text, 0;
end;
$$;
grant execute on function private.invitation(uuid), private.start_join(uuid, text, bytea, bytea) to ct_public;

-- The code was right: they are a user from now on, and signed in. False: the invitation ended meanwhile.
create function private.join_lender(p_invitation uuid, p_token_hash bytea) returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_user pg_catalog.uuid;
  v_company pg_catalog.uuid;
begin
  select i.user_id into v_user from private.user_invitation i where i.id = p_invitation;
  select u.company_id into v_company from app.user u where u.id = v_user for update;
  -- Only now that the person is held: of two at the same moment one joins, and a new invitation or a cancelled one stops this.
  if not exists (select 1 from private.invitation(p_invitation)) then
    return false;
  end if;
  update app.user u set status = 'active' where u.id = v_user; -- and the invitation is gone (stop_invitation)
  perform private.put_entry(v_company, v_user, null, 'user_joined', v_user, null, null, null, null);
  return private.start_session('lender', v_user, p_token_hash);
end;
$$;

-- As before (M1.2b), and with joining.
create or replace function private.go_on(p_challenge private.login_challenge, p_token_hash bytea, p_person uuid default null)
returns table (next_step text, businesses jsonb)
language plpgsql set search_path = ''
as $$
declare
  v_one record;
  v_count pg_catalog.int4;
begin
  if p_challenge.purpose = 'new_password' then
    return query select 'new_password'::pg_catalog.text, null::pg_catalog.jsonb;
    return;
  end if;
  if p_challenge.purpose = 'join' then
    next_step := case when private.join_lender(p_challenge.invitation_id, p_token_hash) then 'signed_in' else 'ended' end;
    delete from private.login_challenge c where c.id = p_challenge.id;
    return next;
    return;
  end if;
  -- A role that is changing at this moment is waited for. Otherwise who becomes a main admin gets in without an app.
  perform from app.staff_user u where p_challenge.kind = 'staff' and u.email = p_challenge.email for share;
  -- Read again: they can be turned off since the code was sent.
  select pg_catalog.count(*), pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', w.id, 'name', w.business)
    order by w.business, w.id) into v_count, businesses
  from private.who_signs_in(p_challenge.kind, p_challenge.email) w
  where (not w.by_password or w.password_id = any (p_challenge.passed)) and w.id = coalesce(p_person, w.id);
  if v_count > 1 then
    next_step := 'choose';
    return next;
    return;
  end if;
  select w.* into v_one from private.who_signs_in(p_challenge.kind, p_challenge.email) w
  where v_count = 1 and w.id = (businesses -> 0 ->> 'id')::pg_catalog.uuid;
  businesses := null;
  if v_one.by_app then
    next_step := case when private.has_app(v_one.id) then 'app' else 'set_up_app' end;
    update private.login_challenge c set step = case next_step when 'app' then 'app' else 'set_up' end
    where c.id = p_challenge.id;
  elsif v_count = 1 and private.start_session(p_challenge.kind, v_one.id, p_token_hash) then
    delete from private.login_challenge c where c.id = p_challenge.id;
    next_step := 'signed_in';
  else
    next_step := 'ended';
  end if;
  return next;
end;
$$;

-- As before (M1.2b). A code for joining was never counted as a request to sign in, so there is none to take back.
create or replace function private.code_was_right(p_kind text, p_browser_hash bytea, p_id uuid, p_typed boolean, p_token_hash bytea)
returns table (next_step text, businesses jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge private.login_challenge;
begin
  update private.login_challenge c set step = 'proven', good_until = pg_catalog.now() + interval '15 minutes'
  where c.browser_hash = p_browser_hash and c.kind = p_kind and c.id = p_id and c.step = 'code'
    and c.email is not null and private.went_out(c.message_id) and c.good_until > pg_catalog.now()
  returning * into v_challenge;
  if not found then
    return query select 'ended'::pg_catalog.text, null::pg_catalog.jsonb;
    return;
  end if;
  if p_typed then
    perform private.take_back_try(p_kind, v_challenge.subject);
  end if;
  if v_challenge.purpose <> 'join' then
    perform private.take_back_request(v_challenge.subject);
  end if;
  return query select g.next_step, g.businesses from private.go_on(v_challenge, p_token_hash) g;
end;
$$;
