-- M1.2b: what the endpoints of signing in need besides the codes themselves. docs/architecture/sign-in.md.

-- From where a code was asked: the keyed code of an internet address, as in private.rate_limit. Null for who is signed in.
alter table private.message add column visitor text check (visitor ~ '^[0-9a-f]{64}$');
create index on private.message (visitor, tried_at) where visitor is not null;

-- A password was right, so that try is taken back. In a transaction of its own, straight after the password was looked at:
-- when what comes next fails, the try of someone who knew it doesn't stay.
create function private.password_was_right(p_kind text, p_subject text) returns void
language sql security definer set search_path = ''
as $$ select private.take_back_try(p_kind, p_subject) $$;

-- And the request for this email address (FOR_ONE in credteller/accounts/sign_in.py), once someone got in with it.
create function private.take_back_request(p_subject text) returns void
language plpgsql set search_path = ''
as $$
begin
  delete from private.rate_limit r
  where r.name = 'sign_in_for_one' and r.counted_by = 'address' and r.subject = p_subject and r.hits = 1;
  update private.rate_limit r set hits = r.hits - 1
  where r.name = 'sign_in_for_one' and r.counted_by = 'address' and r.subject = p_subject and r.hits > 1;
end;
$$;

-- Whether this browser is at the step of a new password. Asked before the API does the slow work for one.
create function private.may_set_password(p_kind text, p_browser_hash bytea) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.login_challenge c
    where c.browser_hash = p_browser_hash and c.kind = p_kind and c.purpose = 'new_password' and c.step = 'proven'
      and c.good_until > pg_catalog.now())
$$;

-- How many emails the companies took from us in a day, so that the worker can warn before there is no room for more.
create function private.emails_today() returns integer
language sql stable security definer set search_path = ''
as $$
  select pg_catalog.count(*)::pg_catalog.int4 from private.message m
  where m.state <> 'not_sent' and m.tried_at > pg_catalog.now() - interval '1 day'
$$;

-- As before, with where it was asked from. The try of a password is taken back by password_was_right.
drop function private.start_challenge(text, text, text, text, uuid[], bytea, bytea);
create function private.start_challenge(
  p_kind text, p_purpose text, p_email text, p_subject text, p_passed uuid[], p_browser_hash bytea, p_old_browser_hash bytea,
  p_visitor text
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
  state := case when v_known and v_who.by_app and p_purpose = 'sign_in' then 'app' else 'code' end;
  if state = 'code' then
    -- For nobody the same work. Nothing is sent to .invalid (message_to_send), and what was typed isn't kept.
    v_message := private.put_message('send_code', private.words_for_code(p_kind, p_purpose),
      case when v_known then p_email else 'nobody@credteller.invalid' end,
      pg_catalog.jsonb_build_object('person', case when v_known then v_who.name else '' end), interval '15 minutes', v_id);
    update private.message m set visitor = p_visitor where m.id = v_message;
  end if;
  delete from private.login_challenge c where c.browser_hash = p_old_browser_hash;
  insert into private.login_challenge (id, browser_hash, kind, purpose, step, subject, email, passed, message_id)
  values (v_id, p_browser_hash, p_kind, p_purpose, state, p_subject, case when v_known then p_email end, p_passed, v_message);
  wait := 0;
  return next;
end;
$$;

-- As before, and the request is taken back too.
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
  perform private.take_back_request(v_challenge.subject);
  return query select g.next_step, g.businesses from private.go_on(v_challenge, p_token_hash) g;
end;
$$;

-- As before, and one internet address gets a quarter of what a day may have.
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
  elsif (select pg_catalog.count(*) from private.message m
      where pg_catalog.lower(m.sent_to) = pg_catalog.lower(v_message.sent_to) and m.id <> p_id
        and m.state <> 'not_sent' and m.tried_at > pg_catalog.now() - interval '1 hour') >= p_most_to_one then
    v_reason := 'too_many';
  elsif (select pg_catalog.count(*) from private.message m
      where m.id <> p_id and m.state <> 'not_sent' and m.tried_at > pg_catalog.now() - interval '1 day') >= p_most_a_day then
    v_reason := 'too_many_today';
  elsif (select pg_catalog.count(*) from private.message m
      where m.visitor = v_message.visitor and m.id <> p_id and m.state <> 'not_sent'
        and m.tried_at > pg_catalog.now() - interval '1 day') >= p_most_a_day / 4 then
    v_reason := 'too_many_from_there';
  end if;
  if v_reason is not null then
    perform private.message_not_sent(p_id, v_reason);
    return;
  end if;
  update private.message m set tried_at = pg_catalog.now() where m.id = p_id;
  return query select v_message.kind, v_message.sent_to, v_message.names, v_message.secret_id;
end;
$$;

grant execute on function private.password_was_right(text, text), private.may_set_password(text, bytea),
  private.start_challenge(text, text, text, text, uuid[], bytea, bytea, text) to ct_public;
grant execute on function private.emails_today() to ct_worker;

-- As before, and what a visitor's request leaves behind goes after a day when nobody needs it.
create or replace function private.clean_up(p_most integer default 5000) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old record;
  v_count pg_catalog.int8;
  v_more pg_catalog.bool := false;
begin
  if coalesce(p_most, 0) < 1 then
    raise exception using errcode = '22023', message = 'NOTHING_TO_CLEAN';
  end if;
  for v_old in
    select * from (values
      ('private.idempotency_key', 'created_at < now() - interval ''30 days''', 'for update skip locked'),
      ('private.rate_limit', 'ends_at < now() - interval ''1 day''', 'for update skip locked'),
      ('private.job_call', 'used_at < now() - interval ''1 day''', 'for update skip locked'),
      ('private.job_run', 'started_at < now() - interval ''90 days'' and ended_at is not null', 'for update skip locked'),
      ('private.job_run', 'job = ''send_code'' and error is null and ended_at < now() - interval ''1 day''', 'for update skip locked'),
      ('private.message', 'created_at < now() - interval ''30 days''', 'for update skip locked'),
      ('private.message', 'reason = ''nobody'' and created_at < now() - interval ''1 day''', 'for update skip locked'),
      ('private.session', 'not private.is_live(session)', 'for update skip locked'),
      ('private.login_challenge', 'good_until < now()', 'for update skip locked'),
      ('private.sign_in_try', 'last_at < now() - interval ''1 hour''', 'for update skip locked'),
      ('cron.job_run_details', 'start_time < now() - interval ''7 days''', '') -- the clock writes a line every minute
    ) t (name, condition, lock)
  loop
    execute pg_catalog.format('delete from %1$s where ctid in (select ctid from %1$s where %2$s limit $1 %3$s)',
      v_old.name, v_old.condition, v_old.lock) using p_most;
    get diagnostics v_count = row_count;
    v_more := v_more or v_count >= p_most;
  end loop;
  if v_more then
    perform private.put_work('clean_up');
  end if;
end;
$$;
