-- Invitations: whom one lets in, once, and everyone and everything that it must not.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(65);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker, credteller_api to postgres with set true;
create function pg_temp.as_role(p_role text, p_sql text) returns text language plpgsql as $$
declare
  v_answer pg_catalog.text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v_answer;
  exception when others then
    v_answer := sqlstate;
  end;
  reset role;
  return v_answer;
end;
$$;

insert into app.company (id, legal_name) values ('6f1e1c1e-0000-4000-8000-000000000001', 'Kato Quick Loans');
insert into app.user (id, company_id, role_id, status, name, email)
select '6f1e1c1e-0000-4000-8000-00000000000b', '6f1e1c1e-0000-4000-8000-000000000001', id, 'invited', 'Patience Atuhaire', 'patience@example.com'
from app.role where name = 'Cashier';
insert into app.user (company_id, role_id, status, name, email)
select '6f1e1c1e-0000-4000-8000-000000000001', r.id, p.status, 'Joan Atim', p.status || '@example.com'
from (values ('active'), ('off'), ('paused')) p (status) join app.role r on r.name = 'Cashier';
insert into app.staff_user (id, role_id, status, name, email)
select ('6f1e1c1e-0000-4000-8000-0000000000' || p.id)::uuid, r.id, p.status, p.name, p.email
from (values ('e2', 'Support', 'invited', 'Isaac Mugisha', 'isaac@example.com'), ('e3', 'Sales rep', 'invited', 'Moses Okello', 'moses@example.com'),
  ('e4', 'Viewer', 'active', 'Peace Akello', 'peace@example.com')) p (id, role, status, name, email) join app.staff_role r on r.name = p.role;

create function pg_temp.person(p_who text) returns uuid language sql as $$
  select id from app.staff_user where email = p_who || '@example.com' union all select id from app.user where email = p_who || '@example.com'
$$;
create function pg_temp.invite(p_who text, p_kind text default 'staff') returns void language sql as $$
  select private.send_invitation(p_kind, pg_temp.person(p_who), jsonb_build_object('person', p_who))
$$;
create function pg_temp.link(p_who text) returns uuid language sql as $$
  select id from private.user_invitation where coalesce(user_id, staff_user_id) = pg_temp.person(p_who)
$$;
create function pg_temp.opens(p_link uuid) returns text language sql as $$
  select coalesce(pg_temp.as_role('ct_public', format('select concat_ws('', '', name, role) from private.staff_invitation(%L)', p_link)), 'nothing')
$$;
create function pg_temp.joins(p_link uuid) returns text language sql as $$
  select pg_temp.as_role('ct_public', format('select private.join_staff(%L, ''argon2$argon2id$new'')', p_link))
$$;
create function pg_temp.has(p_who text) returns text language sql as $$
  select concat_ws(' ', u.status, (select count(*) from private.password p where p.staff_user_id = u.id), (select count(*) from private.session s where s.staff_user_id = u.id),
    (select count(*) from private.user_invitation i where i.staff_user_id = u.id))
  from app.staff_user u where u.id = pg_temp.person(p_who)
$$;
create function pg_temp.later(p_time interval) returns void language sql as $$
  update private.user_invitation set created_at = created_at - p_time, good_until = good_until - p_time
$$;

-- Who may send one: a function that knows who asks, and none of the API's roles by itself.
select is(string_agg(pg_temp.as_role(r, format('select private.send_invitation(''staff'', %L, ''{}'')', pg_temp.person('isaac'))), ' '), '42501 42501 42501 42501 42501 42501', 'no role of the API sends one')
from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r;
select is(string_agg(pg_temp.as_role(r, 'select private.invite_first_main_admin(''Mallory'', ''mallory@example.com'')'), ' '), '42501 42501 42501 42501 42501 42501', 'nor makes itself a main admin')
from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r;
select is(string_agg(pg_temp.as_role(r, 'select count(*) from private.user_invitation'), ' '), '42501 42501 42501 42501 42501 42501', 'nor reads the list')
from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r;
select is(string_agg(pg_temp.as_role(r, format('select private.join_staff(%L, ''argon2$argon2id$new'')', gen_random_uuid())), ' '), '42501 42501 42501 42501', 'joining is for who isn''t signed in')
from unnest(array['ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker']) r;

-- What is sent.
select lives_ok($$select pg_temp.invite('isaac')$$, 'someone who hasn''t joined is invited');
select results_eq($$select m.kind, m.sent_to, m.names, m.state, m.secret_id = i.id, m.good_until = i.good_until from private.message m join private.user_invitation i on i.message_id = m.id$$,
  $$values ('staff_invitation', 'isaac@example.com', '{"person": "isaac"}'::jsonb, 'waiting', true, true)$$, 'by one email to their address, as long as the invitation is good');
select is((select count(*) from pgmq.q_notices), 1::bigint, 'which waits with the notices');
select is((select count(*) from pgmq.q_codes), 0::bigint, 'and not before the codes');
select is((select good_until - created_at from private.user_invitation), interval '3 days', 'for 3 days');
select throws_ok($$select pg_temp.invite('peace')$$, '22023', 'NOT_INVITED', 'nobody who is there already');
select throws_ok(format('select pg_temp.invite(%L, ''lender'')', s), '22023', 'NOT_INVITED', 'nor a lender''s user who is ' || s) from unnest(array['active', 'off', 'paused']) s;
select throws_ok($$select private.send_invitation('staff', gen_random_uuid(), '{}')$$, '22023', 'NOT_INVITED', 'nobody who doesn''t exist');
select throws_ok($$select private.send_invitation('lender', pg_temp.person('isaac'), '{}')$$, '22023', 'NOT_INVITED', 'no staff as a lender''s user');
select throws_ok($$select private.send_invitation('staff', pg_temp.person('patience'), '{}')$$, '22023', 'NOT_INVITED', 'and no lender''s user as staff');
select throws_ok($$select private.send_invitation(null, pg_temp.person('isaac'), '{}')$$, '22023', 'NOT_INVITED', 'nor without saying which');
select is((select count(*) from private.message), 1::bigint, 'and then nothing is sent');

-- Opening it.
select is(pg_temp.opens(pg_temp.link('isaac')), 'Isaac Mugisha, Support', 'the link says who it is for');
select is(pg_temp.opens(pg_temp.link('isaac')), 'Isaac Mugisha, Support', 'as often as one looks');
select is(pg_temp.opens(gen_random_uuid()), 'nothing', 'another one says nothing');
select is(pg_temp.opens(null), 'nothing', 'nor does none');
select is(pg_temp.has('isaac'), 'invited 0 0 1', 'and looking changes nothing');
select pg_temp.invite('patience', 'lender');
select is((select kind from private.message where sent_to = 'patience@example.com'), 'invitation', 'a lender''s user gets another email');
select is(pg_temp.opens(pg_temp.link('patience')), 'nothing', 'whose link opens nothing of staff');
select is(pg_temp.joins(pg_temp.link('patience')), 'false', 'and lets them join nothing');
select is((select status from app.user where email = 'patience@example.com'), 'invited', 'they still wait');

-- Joining.
select is(pg_temp.joins(gen_random_uuid()), 'false', 'nobody joins with another link');
select is(pg_temp.joins(null), 'false', 'or with none');
create temp table used as select pg_temp.link('isaac') as link;
select is(pg_temp.joins((select link from used)), 'true', 'they join with theirs');
select is(pg_temp.has('isaac'), 'active 1 0 0', 'have a password, and are not signed in by it');
select is((select hash from private.password), 'argon2$argon2id$new', 'the one that they chose');
select is(pg_temp.opens((select link from used)), 'nothing', 'the link is used');
select is(pg_temp.joins((select link from used)), 'false', 'and works once');
select is((select count(*) from private.password), 1::bigint, 'so it changes no password later');

-- What stops one.
select pg_temp.invite('moses');
create temp table old as select pg_temp.link('moses') as link;
select pg_temp.invite('moses');
select is(pg_temp.opens((select link from old)), 'nothing', 'a new one stops the old one');
select is(pg_temp.joins((select link from old)), 'false', 'also for joining');
select is(pg_temp.opens(pg_temp.link('moses')), 'Moses Okello, Sales rep', 'and works itself');
select pg_temp.later('2 days 23:59:59');
select is(pg_temp.opens(pg_temp.link('moses')), 'Moses Okello, Sales rep', 'until the end of the third day');
select pg_temp.later('1 second');
select is(pg_temp.opens(pg_temp.link('moses')), 'nothing', 'and no longer');
select is(pg_temp.joins(pg_temp.link('moses')), 'false', 'also for joining');
select pg_temp.invite('moses');
create temp table before as select pg_temp.link('moses') as link;
update app.staff_user set status = 'off' where email = 'moses@example.com';
select is(pg_temp.joins((select link from before)), 'false', 'nobody joins who was turned off meanwhile');
select is(pg_temp.has('moses'), 'off 0 0 0', 'and they stay off');
select throws_ok($$select pg_temp.invite('moses')$$, '22023', 'NOT_INVITED', 'nor are they invited');
update app.staff_user set status = 'invited' where email = 'moses@example.com';
select is(pg_temp.opens((select link from before)), 'nothing', 'the old one doesn''t come back');
select is(pg_temp.joins((select link from before)), 'false', 'with them');
select pg_temp.invite('moses');
update before set link = pg_temp.link('moses');
update app.staff_user set name = 'Moses K. Okello' where email = 'moses@example.com';
select is(pg_temp.opens((select link from before)), 'Moses K. Okello, Sales rep', 'another name changes nothing');
update app.staff_user set email = 'moses.new@example.com' where email = 'moses@example.com';
update app.staff_user set email = 'moses@example.com' where email = 'moses.new@example.com';
select is(pg_temp.joins((select link from before)), 'false', 'another address does, for good');
update app.user set status = 'off' where email = 'patience@example.com';
select is(pg_temp.link('patience'), null, 'and so it is for a lender''s user');

-- The first main admin.
select lives_ok($$select private.invite_first_main_admin('Sarah Nambi', ' Sarah@Example.com ')$$, 'the first main admin is invited');
select is(pg_temp.opens(pg_temp.link('sarah')), 'Sarah Nambi, Main admin', 'as a main admin');
select is((select names from private.message where sent_to = 'sarah@example.com'), '{"person": "Sarah Nambi", "role": "Main admin"}'::jsonb, 'and hears so');
create temp table first as select pg_temp.link('sarah') as link, pg_temp.person('sarah') as id;
select lives_ok($$select private.invite_first_main_admin('Sarah Nambi', 'sarah.nambi@example.com')$$, 'again, with another address, while they haven''t joined');
select is(pg_temp.person('sarah.nambi'), (select id from first), 'it is the same person');
select is(pg_temp.opens((select link from first)), 'nothing', 'and the first link stops');
select throws_ok($$select private.invite_first_main_admin('Peace Akello', 'peace@example.com')$$, '23505', null, 'nobody who is there with another role');
select throws_ok($$select private.invite_first_main_admin('Sarah Nambi', 'no address')$$, '23514', null, 'nothing that isn''t an address');
select throws_ok($$select private.invite_first_main_admin(null, 'sarah@example.com')$$, '23502', null, 'nobody without a name');
select is(pg_temp.opens(pg_temp.link('sarah.nambi')), 'Sarah Nambi, Main admin', 'and what went wrong changed nothing');
select is(pg_temp.joins(pg_temp.link('sarah.nambi')), 'true', 'they join');
select is(pg_temp.has('sarah.nambi'), 'active 1 0 0', 'and are there');
select throws_ok($$select private.invite_first_main_admin('Mallory', 'mallory@example.com')$$, '55000', 'THERE_IS_A_MAIN_ADMIN', 'then there is no other first one');
select throws_ok($$select private.invite_first_main_admin('Sarah Nambi', 'mallory@example.com')$$, '55000', 'THERE_IS_A_MAIN_ADMIN', 'nor another address for this one');
update app.staff_user set status = 'off' where email = 'sarah.nambi@example.com';
select throws_ok($$select private.invite_first_main_admin('Mallory', 'mallory@example.com')$$, '55000', 'THERE_IS_A_MAIN_ADMIN', 'also when that one is turned off');
select is((select count(*) from app.staff_user u join app.staff_role r on r.id = u.role_id where r.is_main_admin), 1::bigint, 'so there is one');

select * from finish();
rollback;
