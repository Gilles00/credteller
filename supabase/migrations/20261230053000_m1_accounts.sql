-- M1.2a: who has an account. docs/architecture/sign-in.md and database.md.
-- A lender's users and CredTeller's staff are in tables of their own, so no row, role or right of one can ever be the
-- other's. Nobody writes in them yet: signing up, inviting and changing bring the rights that they need (M1.5, M1.6, M2.3).

-- What someone or something is called: one line, with nothing around it. It ends up in emails and on receipts.
create domain app.name as text check (
  value = pg_catalog.btrim(value) and pg_catalog.length(value) between 1 and 200 and value !~ '[[:cntrl:]]');

-- A lender. M2 adds the rest.
create table app.company (
  id uuid primary key default gen_random_uuid(),
  legal_name app.name not null,
  created_at timestamptz not null default now()
);

create table app.branch (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references app.company (id),
  name app.name not null,
  created_at timestamptz not null default now(),
  unique (company_id, id)
);

-- What a user may do. The owner has no role: they can use everything in the plan, now and when a feature is added.
create table app.role (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references app.company (id), -- null: ready-made, the same for every lender
  kind text not null check (kind in ('loans_and_network', 'network_only')), -- the kind of plan that it is made for
  name app.name not null,
  created_at timestamptz not null default now(),
  unique nulls not distinct (company_id, kind, name)
);

create table app.role_permission (
  role_id uuid not null references app.role (id) on delete cascade,
  feature text not null check (feature in ('collections', 'borrowers', 'applications', 'approve', 'loans', 'late_loans',
    'checks', 'network', 'reports', 'loan_settings', 'billing')),
  level text not null check (level in ('no', 'see', 'change')), -- a feature without a line is a no
  primary key (role_id, feature)
);

create table app.user (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references app.company (id),
  is_owner boolean not null default false,
  role_id uuid references app.role (id),
  all_branches boolean not null default false, -- otherwise only those in app.user_branch
  status text not null default 'invited' check (status in ('invited', 'active', 'off', 'paused')), -- paused: over the plan
  name app.name not null,
  -- One person can work for two lenders with one address, and has a row at each.
  email text not null check (email = pg_catalog.lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
    and pg_catalog.length(email) <= 254),
  created_at timestamptz not null default now(),
  unique (company_id, id),
  unique (company_id, email),
  check (is_owner = (role_id is null)),
  check (not is_owner or (all_branches and status in ('invited', 'active')))
);
create unique index one_owner on app.user (company_id) where is_owner;
create index on app.user (email);
create index on app.user (role_id);

create table app.user_branch (
  company_id uuid not null,
  user_id uuid not null,
  branch_id uuid not null,
  primary key (company_id, user_id, branch_id),
  foreign key (company_id, user_id) references app.user (company_id, id),
  foreign key (company_id, branch_id) references app.branch (company_id, id)
);
create index on app.user_branch (company_id, branch_id);

-- A reference can't say "ready-made, or of the same lender".
create function private.check_users_role() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.role_id is not null and not exists (
    select 1 from app.role r where r.id = new.role_id and coalesce(r.company_id, new.company_id) = new.company_id
  ) then
    raise exception using errcode = '23503', message = 'NO_SUCH_ROLE';
  end if;
  return new;
end;
$$;
create trigger role_of_the_same_lender before insert or update of role_id, company_id on app.user
  for each row execute function private.check_users_role();
-- And a role stays with its lender, or its users would have another lender's.
create trigger stays_with_its_lender before update of company_id on app.role
  for each row when (old.company_id is distinct from new.company_id) execute function private.forbid_change();

-- CredTeller's own people. A main admin has everything without a line for it. The four rights are given one by one.
create table app.staff_role (
  id uuid primary key default gen_random_uuid(),
  name app.name not null unique,
  is_main_admin boolean not null default false,
  can_see_full_nin boolean not null default false,
  can_suspend_lender boolean not null default false,
  can_turn_network_off boolean not null default false,
  can_work_as_sales_rep boolean not null default false,
  created_at timestamptz not null default now()
);

create table app.staff_role_permission (
  role_id uuid not null references app.staff_role (id) on delete cascade,
  feature text not null check (feature in ('lenders', 'verification', 'network', 'disputes', 'consent_audit', 'flags',
    'payments', 'plans', 'free_access', 'rules', 'places', 'sales_reps', 'lender_feedback', 'audit_log')),
  level text not null check (level in ('no', 'see', 'change')),
  primary key (role_id, feature)
);

create table app.staff_user (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references app.staff_role (id),
  status text not null default 'invited' check (status in ('invited', 'active', 'off')),
  name app.name not null,
  email text not null unique check (email = pg_catalog.lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
    and pg_catalog.length(email) <= 254),
  created_at timestamptz not null default now()
);
create index on app.staff_user (role_id);

alter table app.company enable row level security, force row level security;
alter table app.branch enable row level security, force row level security;
alter table app.role enable row level security, force row level security;
alter table app.role_permission enable row level security, force row level security;
alter table app.user enable row level security, force row level security;
alter table app.user_branch enable row level security, force row level security;
alter table app.staff_role enable row level security, force row level security;
alter table app.staff_role_permission enable row level security, force row level security;
alter table app.staff_user enable row level security, force row level security;

-- The branches that the person of this request works in. Every rule for a table with a branch asks this.
create function private.my_branches() returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select b.id from app.user u join app.branch b on b.company_id = u.company_id
  where u.id = private.actor_id() and u.company_id = private.company_id() and u.status = 'active'
    and (u.all_branches or exists (
      select 1 from app.user_branch w where w.company_id = u.company_id and w.user_id = u.id and w.branch_id = b.id))
$$;
grant execute on function private.my_branches() to ct_lender;

-- A user sees the branches they work in. The rest is for functions only, until an item needs more: who has which role, or is
-- turned off, is the owner's to know, and an address to sign in with is nobody's.
grant usage on schema app to ct_lender;
create policy lender on app.branch for select to ct_lender
  using (company_id = (select private.company_id()) and id in (select private.my_branches()));
grant select (id, company_id, name) on app.branch to ct_lender;

-- The ready-made roles.
with ready (kind, name, levels) as (values
  ('loans_and_network', 'Branch manager', '{"collections": "change", "borrowers": "change", "applications": "change",
    "approve": "change", "loans": "change", "late_loans": "change", "checks": "change", "network": "change",
    "reports": "see"}'::jsonb),
  ('loans_and_network', 'Loan officer', '{"collections": "change", "borrowers": "change", "applications": "change",
    "loans": "see", "late_loans": "change", "checks": "change", "network": "see"}'),
  ('loans_and_network', 'Cashier', '{"collections": "change", "borrowers": "see", "loans": "see"}'),
  ('loans_and_network', 'Accountant', '{"collections": "see", "loans": "see", "reports": "see", "billing": "change"}'),
  ('network_only', 'Records officer', '{"borrowers": "change", "checks": "change", "network": "change"}'),
  ('network_only', 'Checker', '{"borrowers": "see", "checks": "change"}')
), made as (
  insert into app.role (kind, name) select r.kind, r.name from ready r returning id, name
)
insert into app.role_permission (role_id, feature, level)
select m.id, l.key, l.value from made m join ready r using (name) cross join lateral jsonb_each_text(r.levels) l;

insert into app.staff_role (name, is_main_admin, can_see_full_nin, can_suspend_lender, can_turn_network_off)
values ('Main admin', true, true, true, true);
with ready (name, full_nin, sales_rep, levels) as (values
  ('Verification officer', false, false, '{"lenders": "see", "verification": "change", "places": "see"}'::jsonb),
  ('Disputes and consent officer', true, false, '{"lenders": "see", "network": "see", "disputes": "change",
    "consent_audit": "change", "flags": "change"}'),
  ('Finance officer', false, false, '{"lenders": "see", "payments": "change", "plans": "change",
    "free_access": "change", "places": "see", "sales_reps": "change"}'),
  ('Support', false, false, '{"lenders": "change", "verification": "see", "network": "see", "disputes": "see",
    "payments": "see", "places": "see", "lender_feedback": "change"}'),
  ('Viewer', false, false, '{"lenders": "see", "verification": "see", "network": "see", "disputes": "see",
    "consent_audit": "see", "flags": "see", "payments": "see", "plans": "see", "free_access": "see", "rules": "see",
    "places": "see", "sales_reps": "see", "lender_feedback": "see", "audit_log": "see"}'),
  ('Sales rep', false, true, '{}')
), made as (
  insert into app.staff_role (name, can_see_full_nin, can_work_as_sales_rep)
  select r.name, r.full_nin, r.sales_rep from ready r returning id, name
)
insert into app.staff_role_permission (role_id, feature, level)
select m.id, l.key, l.value from made m join ready r using (name) cross join lateral jsonb_each_text(r.levels) l;
