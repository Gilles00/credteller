-- Who the browser tests sign in as (scripts/e2e-api.sh). Made up, as in Figma. M1.10 makes one list for all of them.
-- Does nothing the second time: in CI one database serves every app.
select not exists (select 1 from app.company) as is_new \gset
\if :is_new
begin;
insert into app.company (id, legal_name) values
  ('6f1e1c1e-0000-4000-8000-000000000001', 'Kato Quick Loans'),
  ('6f1e1c1e-0000-4000-8000-000000000002', 'Ntinda Small Loans');
insert into app.branch (company_id, name) values
  ('6f1e1c1e-0000-4000-8000-000000000001', 'Mbarara'), ('6f1e1c1e-0000-4000-8000-000000000001', 'Ishaka'),
  ('6f1e1c1e-0000-4000-8000-000000000002', 'Kampala');
insert into app.user (company_id, is_owner, all_branches, status, name, email) values
  ('6f1e1c1e-0000-4000-8000-000000000001', true, true, 'active', 'Brian Kato', 'brian@example.com'),
  ('6f1e1c1e-0000-4000-8000-000000000002', true, true, 'active', 'Ritah Nankya', 'ritah@example.com');
insert into private.password (user_id, hash) select id, :'hash' from app.user where is_owner;
-- Joan works for both.
insert into app.user (company_id, role_id, all_branches, status, name, email)
select p.company::uuid, r.id, true, 'active', p.name, p.email
from (values
  ('6f1e1c1e-0000-4000-8000-000000000001', 'Cashier', 'Patience Atuhaire', 'patience@example.com'),
  ('6f1e1c1e-0000-4000-8000-000000000001', 'Accountant', 'Joan Atim', 'joan@example.com'),
  ('6f1e1c1e-0000-4000-8000-000000000002', 'Loan officer', 'Joan Atim', 'joan@example.com')
) p (company, role, name, email) join app.role r on r.name = p.role and r.company_id is null;
-- CredTeller's staff. Moses and Isaac are invited: one for the phone, one for the desktop.
insert into app.staff_user (role_id, status, name, email)
select r.id, p.status, p.name, p.email
from (values
  ('Main admin', 'active', 'Sarah Nambi', 'sarah@example.com'),
  ('Finance officer', 'active', 'Peace Akello', 'peace@example.com'),
  ('Sales rep', 'invited', 'Moses Okello', 'moses@example.com'),
  ('Support', 'invited', 'Isaac Mugisha', 'isaac@example.com')
) p (role, status, name, email) join app.staff_role r on r.name = p.role;
insert into private.password (staff_user_id, hash) select id, :'hash' from app.staff_user where status = 'active';
commit;
\endif
-- Each time, to who hasn't joined yet: the emails are gone with the API that made them, and the links with its key.
select private.send_invitation('staff', u.id, jsonb_build_object('person', u.name, 'role', r.name))
from app.staff_user u join app.staff_role r on r.id = u.role_id where u.status = 'invited';
