-- M1.2b: the authenticator app of a main admin, and asking again before something important.
-- docs/architecture/sign-in.md › The second step. Both count their tries as signing in does (private.count_try).

-- The secret is in the vault, encrypted with a key that isn't in the database. It leaves once, to be scanned, and codes are
-- compared here, so that nothing in the API can give it away.
create table private.authenticator (
  id uuid primary key default gen_random_uuid(),
  staff_user_id uuid not null unique references app.staff_user (id),
  secret_id uuid not null,
  challenge_id uuid not null, -- who is setting it up, so that opening the page again shows the same picture
  proven_at timestamptz, -- null: no right code yet, so it lets nobody in
  last_step bigint not null default 0, -- a code works once
  created_at timestamptz not null default now()
);

-- Codes to write down, for a lost phone. Each works once. 80 random bits, so a fast hash is enough.
create table private.spare_code (
  id uuid primary key default gen_random_uuid(),
  staff_user_id uuid not null references app.staff_user (id),
  code_hash bytea not null unique check (pg_catalog.octet_length(code_hash) = 32),
  created_at timestamptz not null default now()
);
create index on private.spare_code (staff_user_id);

alter table private.authenticator enable row level security, force row level security;
alter table private.spare_code enable row level security, force row level security;

alter table private.login_challenge
  drop constraint login_challenge_step_check, drop constraint login_challenge_purpose_check,
  -- set_up: gets the secret of a new authenticator app, and has to prove it.
  add constraint login_challenge_step_check check (step in ('code', 'app', 'set_up', 'proven')),
  -- confirm: someone who is signed in and is asked again.
  add constraint login_challenge_purpose_check check (purpose in ('sign_in', 'new_password', 'confirm'));

-- When this person last proved who they are. Signing in does.
alter table private.session add column confirmed_at timestamptz not null default now();

create function private.has_app(p_staff uuid) returns boolean
language sql stable set search_path = ''
as $$ select exists (select 1 from private.authenticator a where a.staff_user_id = p_staff and a.proven_at is not null) $$;

-- The number of the lock on setting up one person's app. Not their row: a new password holds that, and waits for the browser
-- that is setting it up.
create function private.app_lock(p_staff uuid) returns bigint
language sql immutable set search_path = ''
as $$ select pg_catalog.hashtextextended('app ' || p_staff::pg_catalog.text, 0) $$;

-- RFC 6238, as every authenticator app does it: HMAC-SHA-1, steps of 30 seconds, 6 digits.
create function private.app_code(p_secret bytea, p_step bigint) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_mac pg_catalog.bytea := extensions.hmac(pg_catalog.int8send(p_step), p_secret, 'sha1');
  v_at pg_catalog.int4 := pg_catalog.get_byte(v_mac, 19) & 15;
  v_number pg_catalog.int8 := 0;
begin
  for i in 0..3 loop
    v_number := v_number * 256 + pg_catalog.get_byte(v_mac, v_at + i);
  end loop;
  return pg_catalog.lpad(((v_number & 2147483647) % 1000000)::pg_catalog.text, 6, '0');
end;
$$;

-- Is this the code of their app, or one that they wrote down? Then it is used. p_new: of an app that is being set up. Whoever
-- calls this has counted the try, and holds a row that lets only one through at a time.
create function private.use_app_code(p_staff uuid, p_typed text, p_new boolean) returns boolean
language plpgsql set search_path = ''
as $$
declare
  v_app private.authenticator;
  v_secret pg_catalog.bytea;
  v_now pg_catalog.int8 := pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) / 30)::pg_catalog.int8;
  v_step pg_catalog.int8;
  v_typed pg_catalog.text := pg_catalog.lower(pg_catalog.regexp_replace(p_typed, '[ -]', '', 'g')); -- as people write them
begin
  select * into v_app from private.authenticator a
  where a.staff_user_id = p_staff and (a.proven_at is null) = p_new for update;
  if not found then
    return false;
  end if;
  if v_typed ~ '^[0-9]{6}$' then
    select pg_catalog.decode(s.decrypted_secret, 'hex') into v_secret
    from vault.decrypted_secrets s where s.id = v_app.secret_id;
    -- Also the step before and after this one, for a phone whose clock is a little off.
    select pg_catalog.max(n) into v_step from pg_catalog.generate_series(v_now - 1, v_now + 1) n
    where n > v_app.last_step and private.app_code(v_secret, n) = v_typed;
    update private.authenticator a set last_step = v_step where a.id = v_app.id and v_step is not null;
    return found;
  end if;
  delete from private.spare_code c where not p_new and c.staff_user_id = p_staff
    and c.code_hash = pg_catalog.sha256(pg_catalog.convert_to(v_typed, 'UTF8'));
  return found;
end;
$$;

-- Eight new ones, and the old ones stop. Shown once: only their hashes stay.
create function private.new_spare_codes(p_staff uuid) returns text[]
language plpgsql set search_path = ''
as $$
declare
  v_code pg_catalog.text;
  v_codes pg_catalog.text[] := '{}'::pg_catalog.text[];
begin
  delete from private.spare_code c where c.staff_user_id = p_staff;
  for i in 1..8 loop
    v_code := pg_catalog.encode(extensions.gen_random_bytes(10), 'hex');
    insert into private.spare_code (staff_user_id, code_hash)
    values (p_staff, pg_catalog.sha256(pg_catalog.convert_to(v_code, 'UTF8')));
    v_codes := v_codes || pg_catalog.regexp_replace(v_code, '(....)(?=.)', '\1-', 'g');
  end loop;
  return v_codes;
end;
$$;

-- Which main admin is at the step of the app in this browser. The caller holds the challenge.
create function private.main_admin_of(p_challenge private.login_challenge) returns uuid
language sql stable set search_path = ''
as $$
  select w.id from private.who_signs_in(p_challenge.kind, p_challenge.email) w
  where w.by_app and w.password_id = any (p_challenge.passed)
$$;

-- What the new app has to scan. No row: nobody in this browser is setting one up.
create function private.set_up_app(p_browser_hash bytea) returns table (secret bytea, email text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge private.login_challenge;
  v_staff pg_catalog.uuid;
  v_app private.authenticator;
  v_id pg_catalog.uuid := pg_catalog.gen_random_uuid();
begin
  select * into v_challenge from private.login_challenge c
  where c.browser_hash = p_browser_hash and c.kind = 'staff' and c.step = 'set_up' and c.good_until > pg_catalog.now()
  for update;
  v_staff := private.main_admin_of(v_challenge);
  -- One browser after another, and only then: is there an app by now?
  perform pg_catalog.pg_advisory_xact_lock(private.app_lock(v_staff));
  if v_staff is null or private.has_app(v_staff) then
    return;
  end if;
  email := v_challenge.email;
  select * into v_app from private.authenticator a where a.staff_user_id = v_staff for update;
  if v_app.challenge_id = v_challenge.id then
    select pg_catalog.decode(s.decrypted_secret, 'hex') into secret
    from vault.decrypted_secrets s where s.id = v_app.secret_id;
    return next;
    return;
  end if;
  delete from private.authenticator a where a.id = v_app.id;
  delete from vault.secrets s where s.id = v_app.secret_id;
  secret := extensions.gen_random_bytes(20);
  insert into private.authenticator (id, staff_user_id, secret_id, challenge_id)
  values (v_id, v_staff, vault.create_secret(pg_catalog.encode(secret, 'hex'), 'authenticator ' || v_id), v_challenge.id);
  return next;
end;
$$;

-- A code of the app, or one that was written down. `state`: right, wrong, locked or ended. Right: they are signed in. With a
-- new app `spare_codes` has the ones to write down.
create function private.try_app(p_browser_hash bytea, p_typed text, p_token_hash bytea)
returns table (state text, wait integer, spare_codes text[])
language plpgsql security definer set search_path = ''
as $$
declare
  v_challenge private.login_challenge;
  v_staff pg_catalog.uuid;
  v_new pg_catalog.bool;
begin
  select * into v_challenge from private.login_challenge c
  where c.browser_hash = p_browser_hash and c.kind = 'staff' and c.step in ('app', 'set_up')
    and c.good_until > pg_catalog.now() for update;
  v_staff := private.main_admin_of(v_challenge);
  v_new := v_challenge.step = 'set_up';
  -- The person before their count and their app, as turning them off does.
  perform from app.staff_user u where u.id = v_staff for share;
  if v_new then
    perform pg_catalog.pg_advisory_xact_lock(private.app_lock(v_staff));
  end if;
  -- Another browser may be setting one up since: then this one has nothing to prove any more.
  if v_staff is null or v_new and not exists (select 1 from private.authenticator a
      where a.staff_user_id = v_staff and a.challenge_id = v_challenge.id and a.proven_at is null) then
    state := 'ended';
    return next;
    return;
  end if;
  wait := private.count_try('staff', v_challenge.subject);
  if wait > 0 then
    state := 'locked';
  elsif not private.use_app_code(v_staff, p_typed, v_new) then
    state := 'wrong';
  elsif not private.start_session('staff', v_staff, p_token_hash) then
    state := 'ended';
  else
    state := 'right';
    perform private.take_back_try('staff', v_challenge.subject);
    if v_challenge.message_id is null then -- otherwise code_was_right did it
      perform private.take_back_request(v_challenge.subject);
    end if;
    if v_new then
      update private.authenticator a set proven_at = pg_catalog.now() where a.staff_user_id = v_staff;
      spare_codes := private.new_spare_codes(v_staff);
    end if;
    delete from private.login_challenge c where c.id = v_challenge.id;
  end if;
  return next;
end;
$$;

-- Asking again. How the person of this request proves who they are: with the app, a password or a code by email. It has a
-- count of its own, so that a stranger who locks their address doesn't stop them while they are signed in.
create function private.how_to_confirm()
returns table (how text, kind text, subject text, name text, email text, password_id uuid, hash text)
language sql stable set search_path = ''
as $$
  select case when w.by_app then 'app' when p.id is not null then 'password' else 'code' end,
    case when w.is_staff then 'staff' else 'lender' end,
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('again ' || w.id, 'UTF8')), 'hex'), w.name, w.email, p.id, p.hash
  from (
    select u.id, u.name, u.email, false as is_staff, false as by_app from app.user u
    where u.id = private.actor_id() and u.company_id = private.company_id() and u.status = 'active'
    union all
    select u.id, u.name, u.email, true, r.is_main_admin from app.staff_user u join app.staff_role r on r.id = u.role_id
    where u.id = private.actor_id() and private.company_id() is null and u.status = 'active'
  ) w left join private.password p on coalesce(p.user_id, p.staff_user_id) = w.id
$$;

-- What a code for asking again belongs to: this session. Not the hash of its token itself, which is that of a cookie. One
-- request of a session after another: of two taps at the same moment, one sends a code.
create function private.confirming() returns bytea
language sql set search_path = ''
as $$
  select pg_catalog.sha256(s.token_hash) from private.session s where s.id = private.session_id() for no key update
$$;

-- Did this person prove who they are in the last 10 minutes?
create function private.is_confirmed() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select s.confirmed_at > pg_catalog.now() - interval '10 minutes'
    from private.session s where s.id = private.session_id()), false)
$$;

-- They are asked again. `state`: app, password or code (which is sent now), locked or too_soon.
create function private.ask_again() returns table (state text, wait integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_me record;
  v_id pg_catalog.uuid := pg_catalog.gen_random_uuid();
  v_session pg_catalog.bytea := private.confirming();
begin
  select * into strict v_me from private.how_to_confirm();
  wait := private.locked_for(v_me.kind, v_me.subject);
  state := case when wait > 0 then 'locked' else v_me.how end;
  if state = 'code' then
    delete from private.login_challenge c
    where c.browser_hash = v_session and c.created_at <= pg_catalog.now() - interval '45 seconds';
    select pg_catalog.ceil(extract(epoch from c.created_at + interval '45 seconds' - pg_catalog.now()))::pg_catalog.int4
      into wait from private.login_challenge c where c.browser_hash = v_session;
    if found then
      state := 'too_soon';
    else
      wait := 0;
      -- Without the address: a new password takes everything that waits for it, and must not wait for this one.
      insert into private.login_challenge (id, browser_hash, kind, purpose, step, subject, message_id)
      values (v_id, v_session, v_me.kind, 'confirm', 'code', v_me.subject,
        private.put_message('send_code', private.words_for_code(v_me.kind, 'confirm'), v_me.email,
          pg_catalog.jsonb_build_object('person', v_me.name), interval '15 minutes', v_id));
    end if;
  end if;
  return next;
end;
$$;

-- A try, counted, with what the API has to compare it with: `hash` of the password, or `words` and `id` of the code. The app's
-- code is compared here. `state`: right (the app), wrong (the app), try, locked, or ended when no code waits.
create function private.try_again(p_typed text)
returns table (state text, wait integer, id uuid, hash text, words text, can_be_right boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  v_me record;
  v_session pg_catalog.bytea := private.confirming();
begin
  select * into strict v_me from private.how_to_confirm();
  if v_me.how = 'code' then
    select c.id, private.words_for_code(v_me.kind, 'confirm'), private.went_out(c.message_id) into id, words, can_be_right
    from private.login_challenge c where c.browser_hash = v_session and c.good_until > pg_catalog.now();
    if not found then
      state := 'ended';
      return next;
      return;
    end if;
  end if;
  wait := private.count_try(v_me.kind, v_me.subject);
  if wait > 0 then
    state := 'locked';
  elsif v_me.how = 'app' then
    state := case when private.use_app_code(private.actor_id(), p_typed, false) then 'right' else 'wrong' end;
    if state = 'right' then
      perform private.take_back_try(v_me.kind, v_me.subject);
      update private.session s set confirmed_at = pg_catalog.now() where s.id = private.session_id();
    end if;
  else
    state := 'try';
    if v_me.how = 'password' then
      id := v_me.password_id;
      hash := v_me.hash;
    end if;
  end if;
  return next;
end;
$$;

-- Nobody got to look at the password, so it was no try.
create function private.take_back_again() returns void
language sql security definer set search_path = ''
as $$ select private.take_back_try(m.kind, m.subject) from private.how_to_confirm() m $$;

-- The API found the password or the code right. p_id: the one of try_again. False: that one is no good any more.
create function private.was_right_again(p_id uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_me record;
  v_session pg_catalog.bytea := private.confirming();
begin
  select * into strict v_me from private.how_to_confirm();
  if v_me.how = 'code' then
    delete from private.login_challenge c where c.id = p_id and c.browser_hash = v_session
      and c.good_until > pg_catalog.now() and private.went_out(c.message_id);
    if not found then
      return false;
    end if;
  elsif v_me.how <> 'password' or v_me.password_id is distinct from p_id then
    return false;
  end if;
  perform private.take_back_try(v_me.kind, v_me.subject);
  update private.session s set confirmed_at = pg_catalog.now() where s.id = private.session_id();
  return true;
end;
$$;

-- As before, and a main admin who has no app yet gets a code by email that once, and sets the app up after it.
create or replace function private.start_challenge(
  p_kind text, p_purpose text, p_email text, p_subject text, p_passed uuid[], p_browser_hash bytea, p_old_browser_hash bytea
) returns table (state text, wait integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_id pg_catalog.uuid := pg_catalog.gen_random_uuid();
  v_message pg_catalog.uuid;
  v_who record;
  v_known pg_catalog.bool;
begin
  -- First the challenge and then the count, as code_was_right does.
  perform from private.login_challenge c where c.browser_hash = p_old_browser_hash for update;
  wait := private.locked_for(p_kind, p_subject);
  if wait > 0 then
    return query select 'locked'::pg_catalog.text, wait;
    return;
  end if;
  select pg_catalog.ceil(extract(epoch from c.created_at + interval '45 seconds' - pg_catalog.now()))::pg_catalog.int4
    into wait
  from private.login_challenge c
  where c.browser_hash = p_old_browser_hash and c.kind = p_kind and c.subject = p_subject and c.purpose = p_purpose
    and c.message_id is not null and c.step = 'code';
  if wait > 0 then
    return query select 'too_soon'::pg_catalog.text, wait;
    return;
  end if;
  select w.* into v_who from private.who_signs_in(p_kind, p_email) w
  where case p_purpose when 'sign_in' then not w.by_password or w.password_id = any (p_passed) else w.by_password end
  order by w.name, w.id limit 1;
  v_known := found;
  state := case when v_known and v_who.by_app and p_purpose = 'sign_in' and private.has_app(v_who.id) then 'app' else 'code' end;
  if state = 'code' then
    -- For nobody the same work. Nothing is sent to .invalid (message_to_send), and what was typed isn't kept.
    v_message := private.put_message('send_code', private.words_for_code(p_kind, p_purpose),
      case when v_known then p_email else 'nobody@credteller.invalid' end,
      pg_catalog.jsonb_build_object('person', case when v_known then v_who.name else '' end), interval '15 minutes', v_id);
  end if;
  delete from private.login_challenge c where c.browser_hash = p_old_browser_hash;
  insert into private.login_challenge (id, browser_hash, kind, purpose, step, subject, email, passed, message_id)
  values (v_id, p_browser_hash, p_kind, p_purpose, state, p_subject, case when v_known then p_email end, p_passed, v_message);
  wait := 0;
  return next;
end;
$$;

-- As before, with `set_up_app` for a main admin who has none.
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

-- Staff with another role sign in again. Otherwise who becomes a main admin would go on without an app.
drop trigger signed_out_everywhere on app.staff_user;
create trigger signed_out_everywhere after update of status, role_id on app.staff_user
  for each row when (new.status is distinct from old.status or new.role_id is distinct from old.role_id)
  execute function private.end_sessions_of_person();
-- And whoever is one already.
delete from private.session s using app.staff_user u, app.staff_role r
where u.id = s.staff_user_id and r.id = u.role_id and r.is_main_admin;

-- As before, and codes for asking again have a count of their own for each address. Otherwise a stranger who asks for ten
-- codes to sign in stops someone who is signed in.
create or replace function private.message_to_send(p_id uuid, p_most_to_one integer, p_most_a_day integer)
returns table (kind text, sent_to text, names jsonb, secret_id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_message private.message;
  v_again pg_catalog.text[] := array['confirm_code', 'staff_confirm_code'];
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
  elsif (select pg_catalog.count(*) from private.message m
      where pg_catalog.lower(m.sent_to) = pg_catalog.lower(v_message.sent_to) and m.id <> p_id
        and (m.kind = any (v_again)) = (v_message.kind = any (v_again))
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
  update private.message m set tried_at = pg_catalog.now() where m.id = p_id;
  return query select v_message.kind, v_message.sent_to, v_message.names, v_message.secret_id;
end;
$$;

grant execute on function private.set_up_app(bytea), private.try_app(bytea, text, bytea) to ct_public;
grant execute on function private.is_confirmed(), private.ask_again(), private.try_again(text), private.take_back_again(),
  private.was_right_again(uuid) to ct_lender, ct_staff;
