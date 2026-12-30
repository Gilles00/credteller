-- M1.7a: the record of what was done. docs/architecture/database.md › The record.

-- What can be written down, and which values of it. A migration that brings a command adds its line here. A value that isn't
-- named can't get in, and what must stay secret can't be named.
create table audit.kind (
  action text primary key check (action ~ '^[a-z]+(_[a-z]+)*$'),
  about text not null check (about ~ '^[a-z]+(_[a-z]+)*$'), -- the table that entry.about_id is a row of
  fields text[] not null default '{}' check (array_position(fields, null) is null
    and array_to_string(fields, ',') ~ '^([a-z]+(_[a-z]+)*(,[a-z]+(_[a-z]+)*)*)?$'
    and array_to_string(fields, ',') !~ ('(^|[,_])(pass|passwords?|passphrases?|passcodes?|codes?|t?otps?|pins?|tokens?|secrets?|'
      'keys?|cookies?|hash|hashes|hashed|proofs?|nins?|national_ids?|id_numbers?)($|[,_])'))
);
insert into audit.kind (action, about) values
  ('user_new_password', 'user'), ('staff_new_password', 'staff_user'), ('staff_joined', 'staff_user'), ('staff_new_app', 'staff_user');

create table audit.entry (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  company_id uuid references app.company (id),
  branch_id uuid,
  user_id uuid,
  staff_user_id uuid references app.staff_user (id),
  action text not null references audit.kind (action),
  about_id uuid not null,
  old jsonb, -- only the fields that changed
  new jsonb,
  reason text check (pg_catalog.length(reason) between 1 and 500),
  foreign key (company_id, user_id) references app.user (company_id, id),
  foreign key (company_id, branch_id) references app.branch (company_id, id),
  check (pg_catalog.num_nonnulls(user_id, staff_user_id) = 1), -- a line always has a name on it
  check (company_id is not null or (user_id is null and branch_id is null))
);
create index on audit.entry (company_id, at desc, id);
create index on audit.entry (company_id, user_id);
create index on audit.entry (company_id, branch_id);
create index on audit.entry (staff_user_id, at desc, id);
create index on audit.entry (action);

alter table audit.kind enable row level security, force row level security;
alter table audit.entry enable row level security, force row level security;

-- It only grows, whoever asks.
create trigger never_changes before update or delete on audit.entry
  for each row execute function private.forbid_change();
create trigger never_emptied before truncate on audit.entry
  for each statement execute function private.forbid_change();

-- Who reads it: the owner that of their business, and staff with the right to it what the staff did. A branch manager's own
-- branch comes with the page (M1.7b).
create function private.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from app.user u
    where u.id = private.actor_id() and u.company_id = private.company_id() and u.is_owner and u.status = 'active')
$$;
create function private.sees_staff_record() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from app.staff_user u join app.staff_role r on r.id = u.role_id
    where u.id = private.actor_id() and u.status = 'active' and (r.is_main_admin or exists (
      select 1 from app.staff_role_permission p
      where p.role_id = r.id and p.feature = 'audit_log' and p.level in ('see', 'change'))))
$$;
grant execute on function private.is_owner() to ct_lender;
grant execute on function private.sees_staff_record() to ct_staff;
create policy lender on audit.entry for select to ct_lender
  using (company_id = (select private.company_id()) and (select private.is_owner()));
create policy staff on audit.entry for select to ct_staff
  using (staff_user_id is not null and (select private.sees_staff_record()));
grant usage on schema audit to ct_lender, ct_staff;
grant select on audit.entry to ct_lender, ct_staff;

-- Takes out a full NIN that someone typed in a name or a reason: in one piece, or with anything between the characters. It can
-- take an ordinary word with it (the same forms as in credteller/core/logging.py, and more), and it is a net for accidents, not a promise. An id stays what it is.
create function private.without_nin(p_text text) returns text
language sql immutable set search_path = ''
as $$
  select case when p_text ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_text
    else pg_catalog.regexp_replace(p_text,
      '\m[CP][MF][0-9A-Z]{12}\M|[CP][MF][0-9]{2}[0-9A-Z]{10}|[CP][^0-9A-Z]*[MF]([^0-9A-Z]*[0-9]){5}([^0-9A-Z]*[0-9A-Z]){7}', '(NIN)', 'gi') end
$$;
-- The same for the values of a line, each by itself.
create function private.without_nin(p_values jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select case pg_catalog.jsonb_typeof(p_values)
    when 'string' then pg_catalog.to_jsonb(private.without_nin(p_values #>> '{}'))
    when 'array' then coalesce((select pg_catalog.jsonb_agg(
        case when pg_catalog.jsonb_typeof(i.value) = 'string' then pg_catalog.to_jsonb(private.without_nin(i.value #>> '{}')) else i.value end
        order by i.place)
      from pg_catalog.jsonb_array_elements(p_values) with ordinality i (value, place)), '[]')
    else p_values end
$$;

-- Writes one line, for functions that know who it was: none of the API's roles may run it.
create function private.put_entry(
  p_company uuid, p_user uuid, p_staff uuid, p_action text, p_about uuid, p_old jsonb, p_new jsonb, p_reason text, p_branch uuid
) returns void
language plpgsql set search_path = ''
as $$
declare
  v_fields pg_catalog.text[];
  v_values pg_catalog.jsonb;
begin
  select k.fields into v_fields from audit.kind k where k.action = p_action;
  if not found then
    raise exception using errcode = '22023', message = 'NO_SUCH_KIND';
  end if;
  -- Here, because the table's own check would put the whole line in the database's log.
  if p_about is null or pg_catalog.btrim(p_reason) = '' or pg_catalog.length(p_reason) > 500 then
    raise exception using errcode = '22023', message = 'NOT_A_LINE';
  end if;
  foreach v_values in array array[p_old, p_new] loop
    continue when v_values is null;
    if pg_catalog.jsonb_typeof(v_values) <> 'object' then
      raise exception using errcode = '22023', message = 'NOT_FIELDS';
    end if;
    -- Only plain values and lists of them: in an object there could be a field that nobody named.
    if exists (
      select 1 from pg_catalog.jsonb_each(v_values) f
      where f.key <> all (v_fields) or pg_catalog.jsonb_typeof(f.value) = 'object' or pg_catalog.length(f.value::pg_catalog.text) > 2000
        or (pg_catalog.jsonb_typeof(f.value) = 'array' and pg_catalog.jsonb_path_exists(f.value, 'strict $[*] ? (@.type() == "object" || @.type() == "array")'))
    ) then
      raise exception using errcode = '22023', message = 'NOT_A_NAMED_FIELD';
    end if;
  end loop;
  insert into audit.entry (company_id, branch_id, user_id, staff_user_id, action, about_id, old, new, reason)
  values (p_company, p_branch, p_user, p_staff, p_action, p_about,
    (select coalesce(pg_catalog.jsonb_object_agg(f.key, private.without_nin(f.value)), '{}')
      from pg_catalog.jsonb_each(p_old) f having p_old is not null),
    (select coalesce(pg_catalog.jsonb_object_agg(f.key, private.without_nin(f.value)), '{}')
      from pg_catalog.jsonb_each(p_new) f having p_new is not null),
    private.without_nin(p_reason));
  -- For must_be_written_down. Undone with the line, when only a part of the transaction is.
  perform pg_catalog.set_config('ct.written_down', pg_catalog.pg_current_xact_id()::pg_catalog.text, true);
end;
$$;

-- The one for commands (credteller/core/record.py). Who it was isn't asked: it is whoever is signed in.
create function private.write_down(
  p_action text, p_about uuid, p_old jsonb default null, p_new jsonb default null, p_reason text default null, p_branch uuid default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_company pg_catalog.uuid := private.company_id();
  v_actor pg_catalog.uuid := private.actor_id();
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'NOBODY_IS_SIGNED_IN';
  end if;
  perform private.put_entry(v_company, case when v_company is not null then v_actor end, case when v_company is null then v_actor end,
    p_action, p_about, p_old, p_new, p_reason, p_branch);
end;
$$;
grant execute on function private.write_down(text, uuid, jsonb, jsonb, text, uuid) to ct_lender, ct_staff;

-- What people do to their own account before they are signed in.
create function private.write_down_own() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_company pg_catalog.uuid;
begin
  if tg_table_name = 'staff_user' then
    perform private.put_entry(null, null, new.id, 'staff_joined', new.id, null, null, null, null);
  elsif tg_table_name = 'authenticator' then
    perform private.put_entry(null, null, new.staff_user_id, 'staff_new_app', new.staff_user_id, null, null, null, null);
  elsif new.user_id is not null then
    -- The first password of someone who is joining is a part of that. Who is turned off at this moment gets a line too.
    select u.company_id into v_company from app.user u where u.id = new.user_id and u.status <> 'invited';
    if found then
      perform private.put_entry(v_company, new.user_id, null, 'user_new_password', new.user_id, null, null, null, null);
    end if;
  elsif exists (select 1 from app.staff_user u where u.id = new.staff_user_id and u.status <> 'invited') then
    perform private.put_entry(null, null, new.staff_user_id, 'staff_new_password', new.staff_user_id, null, null, null, null);
  end if;
  return null;
end;
$$;
create trigger written_down after insert or update of hash on private.password
  for each row execute function private.write_down_own();
create trigger written_down after update of status on app.staff_user
  for each row when (old.status = 'invited' and new.status = 'active') execute function private.write_down_own();
create trigger written_down after update of proven_at on private.authenticator
  for each row when (old.proven_at is null and new.proven_at is not null) execute function private.write_down_own();

-- The rule: when a request or background work changed something and wrote nothing down, all of it is undone at the end.
-- Every table in app has this trigger (supabase/tests/001_every_table.test.sql). Its `when` leaves out migrations and whoever
-- keeps the database, so that nothing of theirs waits for the end.
create function private.must_be_written_down() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if pg_catalog.current_setting('ct.written_down', true) is distinct from pg_catalog.pg_current_xact_id()::pg_catalog.text then
    raise exception using errcode = 'P0001', message = 'NOT_WRITTEN_DOWN',
      detail = pg_catalog.format('%s on %I.%I', tg_op, tg_table_schema, tg_table_name);
  end if;
  return null;
end;
$$;
do $$
declare
  v_table regclass;
begin
  for v_table in
    select c.oid from pg_catalog.pg_class c where c.relnamespace = 'app'::regnamespace and c.relkind in ('r', 'p')
    union all select 'private.password'::regclass
  loop
    execute pg_catalog.format('create constraint trigger must_be_written_down after insert or update or delete on %s
      deferrable initially deferred for each row when (pg_catalog.current_setting(''role'') like ''ct\_%%'')
      execute function private.must_be_written_down()', v_table);
  end loop;
end;
$$;
-- An app that nobody proved yet is no change.
create constraint trigger must_be_written_down after update of proven_at on private.authenticator
  deferrable initially deferred for each row when (pg_catalog.current_setting('role') like 'ct\_%')
  execute function private.must_be_written_down();
create constraint trigger must_be_written_down_too after delete on private.authenticator
  deferrable initially deferred for each row when (old.proven_at is not null and pg_catalog.current_setting('role') like 'ct\_%')
  execute function private.must_be_written_down();
