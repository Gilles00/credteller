-- Staff: inviting, another role, access off and on. Who may, on whom, and that one main admin always stays.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(125);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker, credteller_api to postgres with set true;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('6f1e1c1e-0000-4000-8000-0000000000' || p)::uuid $$;
-- Runs something as one person, up to and with what is checked at the end of a transaction. An error undoes it.
create function pg_temp.as_person(p_role text, p_company uuid, p_actor uuid, p_sql text) returns text
language plpgsql as $$
declare
  v_answer pg_catalog.text;
begin
  perform pg_catalog.set_config('ct.company_id', coalesce(p_company::text, ''), true);
  perform pg_catalog.set_config('ct.actor_id', coalesce(p_actor::text, ''), true);
  perform pg_catalog.set_config('ct.written_down', '', true); -- each is a transaction of its own
  begin
    execute pg_catalog.format('set local role %I', p_role);
    execute p_sql into v_answer;
    set constraints all immediate;
    set constraints all deferred;
  exception when others then
    v_answer := sqlerrm;
  end;
  reset role;
  return v_answer;
end;
$$;
create function pg_temp.sarah(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_staff', null, pg_temp.id('a1'), p_sql) $$;
create function pg_temp.gloria(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_staff', null, pg_temp.id('a2'), p_sql) $$;
create function pg_temp.peace(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_staff', null, pg_temp.id('a3'), p_sql) $$;
create function pg_temp.role(p text) returns uuid language sql as $$ select id from app.staff_role where name = p $$;

insert into app.staff_user (id, role_id, status, name, email)
select pg_temp.id(p.id), r.id, p.status, p.name, p.email from (values
  ('a1', 'Main admin', 'active', 'Sarah Nambi', 'sarah@example.com'), ('a2', 'Main admin', 'active', 'Gloria Atim', 'gloria@example.com'),
  ('a3', 'Finance officer', 'active', 'Peace Akello', 'peace@example.com'), ('a4', 'Verification officer', 'active', 'James Okot', 'james@example.com'),
  ('a5', 'Viewer', 'off', 'Mark Tumwine', 'mark@example.com')) p (id, role, status, name, email) join app.staff_role r on r.name = p.role;
insert into app.company (id, legal_name) values (pg_temp.id('01'), 'Kato Quick Loans');
insert into app.branch (id, company_id, name) values (pg_temp.id('b1'), pg_temp.id('01'), 'Mbarara');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  (pg_temp.id('0a'), pg_temp.id('01'), true, true, 'active', 'Brian Kato', 'brian@example.com');
insert into private.session (token_hash, staff_user_id) values (sha256('james 1'), pg_temp.id('a4')), (sha256('james 2'), pg_temp.id('a4')),
  (sha256('sarah'), pg_temp.id('a1')), (sha256('gloria'), pg_temp.id('a2')), (sha256('peace'), pg_temp.id('a3'));

create function pg_temp.inviting(p_email text, p_role text default 'Support') returns text language sql as $$
  select format('select state from private.invite_staff(''Isaac Opio'', %L, ''+256772555209'', %L)', p_email, pg_temp.role(p_role)) $$;
create function pg_temp.again(p_staff uuid, p_email text) returns text language sql as $$ select format('select private.invite_staff_again(%L, %L)', p_staff, p_email) $$;
create function pg_temp.cancelling(p_staff uuid) returns text language sql as $$ select format('select private.cancel_staff_invitation(%L)', p_staff) $$;
create function pg_temp.changing(p_staff text, p_role text, p_reason text default 'Daniel is on leave.') returns text language sql as $$
  select format('select private.change_staff_role(%L, %L, %L)', pg_temp.id(p_staff), pg_temp.role(p_role), p_reason) $$;
create function pg_temp.turning_off(p_staff text, p_reason text default 'Left CredTeller.') returns text language sql as $$
  select format('select private.turn_off_staff(%L, %L)', pg_temp.id(p_staff), p_reason) $$;
create function pg_temp.turning_on(p_staff text, p_reason text default 'Came back.') returns text language sql as $$
  select format('select private.turn_on_staff(%L, %L)', pg_temp.id(p_staff), p_reason) $$;
create function pg_temp.sees(p_staff text) returns text language sql as $$
  select format('select concat_ws('', '', name, email, is_me, status, added_by) from private.staff_member(%L)', pg_temp.id(p_staff)) $$;
create function pg_temp.list() returns text language sql as $$
  select 'select string_agg(concat_ws('' '', split_part(name, '' '', 1), status, delivery), '', '') from private.staff_users()' $$;
create function pg_temp.is_in(p_token text) returns text language sql as $$
  select pg_temp.as_person('ct_public', null, null, format('select coalesce(levels ->> ''disputes'', ''-'') from private.who_is_it(''staff'', sha256(%L))', p_token)) $$;
create function pg_temp.isaac() returns uuid language sql as $$ select id from app.staff_user where name = 'Isaac Opio' $$;
create function pg_temp.told() returns text language sql as $$
  select string_agg(kind || ' ' || sent_to, ', ' order by kind, sent_to) from private.message $$;
create function pg_temp.lines() returns bigint language sql as $$ select count(*) from audit.entry $$;

-- Who may.
select is(pg_temp.peace(s), 'ONLY_A_MAIN_ADMIN', 'a finance officer can''t: ' || substring(s from 'private[.]([a-z_]+)'))
from unnest(array[pg_temp.inviting('isaac@example.com'), pg_temp.again(pg_temp.id('a4'), 'x@example.com'), pg_temp.cancelling(pg_temp.id('a4')),
  pg_temp.changing('a4', 'Viewer'), pg_temp.changing('a3', 'Main admin'), pg_temp.turning_off('a4'), pg_temp.turning_on('a5')]) s;
select is(pg_temp.as_person('ct_staff', null, pg_temp.id('a5'), pg_temp.turning_on('a5')), 'ONLY_A_MAIN_ADMIN', 'nor who is off');
select is(pg_temp.peace(s), null, 'nor sees anyone: ' || s) from unnest(array[pg_temp.list(), pg_temp.sees('a4'), pg_temp.sees('a3'),
  'select string_agg(name, '' '') from private.staff_roles()']) s;
select is(pg_temp.as_person(r, null, null, s), 'permission denied for function ' || substring(s from 'private[.]([a-z_]+)'), r || ' can''t even ask')
from unnest(array['ct_public', 'ct_borrower', 'ct_worker']) r, unnest(array[pg_temp.inviting('isaac@example.com'), pg_temp.again(pg_temp.id('a4'), 'x@example.com'),
  pg_temp.cancelling(pg_temp.id('a4')), pg_temp.changing('a4', 'Viewer'), pg_temp.turning_off('a4'), pg_temp.turning_on('a5'), pg_temp.list(), pg_temp.sees('a4'),
  'select name from private.staff_roles()']) s;
select is(pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0a'), s), 'permission denied for function ' || substring(s from 'private[.]([a-z_]+)'), 'nor an owner')
from unnest(array[pg_temp.inviting('isaac@example.com'), pg_temp.changing('a4', 'Viewer'), pg_temp.turning_off('a4'), pg_temp.turning_on('a5'), pg_temp.list(),
  pg_temp.sees('a4'), 'select name from private.staff_roles()']) s;
select is(pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0a'), 'select string_agg(name, '' '') from private.my_users()'), 'Brian Kato', 'who sees no staff');
select is(pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0a'), 'select used from private.my_places()'), '1', 'and they take no place in a plan');
select is(pg_temp.as_person('ct_staff', pg_temp.id('01'), pg_temp.id('a1'), pg_temp.list()), null, 'a main admin is one only as staff');
select is(pg_temp.lines(), 0::bigint, 'none of this did anything');

-- The list, one member, and the roles.
select is(pg_temp.sarah(pg_temp.list()), 'Sarah active, Gloria active, James active, Peace active, Mark off', 'a main admin sees everyone, themselves first');
select is(pg_temp.gloria(pg_temp.list()), 'Gloria active, Sarah active, James active, Peace active, Mark off', 'and so does the other one');
select is(pg_temp.sarah(pg_temp.sees('a4')), 'James Okot, james@example.com, f, active', 'and each by themselves');
select is(pg_temp.sarah(pg_temp.sees('a1')), 'Sarah Nambi, sarah@example.com, t, active', 'also who looks');
select is(pg_temp.sarah('select string_agg(concat_ws('' '', ready_made, users, users_off), '', '') from private.staff_roles()'),
  'main_admin 2 0, verification_officer 1 0, disputes_and_consent_officer 0 0, finance_officer 1 0, support 0 0, sales_rep 0 0, viewer 0 1', 'the roles, with who has them');
select is(pg_temp.sarah('select concat_ws('' '', levels ->> ''disputes'', rights::text) from private.staff_roles() where name = ''Disputes and consent officer'''),
  'change {see_full_nin}', 'and what each may do');

-- Inviting.
select is(pg_temp.sarah(pg_temp.inviting('isaac@example.com')), 'invited', 'a main admin invites someone');
select is(pg_temp.sarah(pg_temp.list()), 'Isaac invited waiting, Sarah active, Gloria active, James active, Peace active, Mark off', 'who is at the top');
select is(pg_temp.told(), 'staff_invitation isaac@example.com', 'and gets an email');
select results_eq('select staff_user_id, about_id, action, new from audit.entry',
  $$values (pg_temp.id('a1'), pg_temp.isaac(), 'staff_invited', '{"name": "Isaac Opio", "email": "isaac@example.com", "role": "Support"}'::jsonb)$$, 'it is written down, without the phone number');
select is(pg_temp.gloria(pg_temp.inviting(e)), 'email_taken', 'one address is one person: ' || e) from unnest(array['isaac@example.com', 'mark@example.com']) e;
select is(pg_temp.sarah(pg_temp.inviting('x@example.com', 'Nothing')), 'no_such_role', 'not without a role');
select is(pg_temp.sarah(pg_temp.inviting(e)), 'NOT_A_USER', 'nor with an address that is none: ' || e) from unnest(array['Isaac@example.com', 'isaac']) e;
select is(pg_temp.sarah(replace(pg_temp.sees('a4'), pg_temp.id('a4')::text, pg_temp.isaac()::text)), null, 'who is invited has no page');
select is(pg_temp.sarah(format('select private.change_staff_role(%L, %L, ''-'')', pg_temp.isaac(), pg_temp.role('Main admin'))), 'not_there', 'gets no other role');
select is(pg_temp.sarah(format('select private.turn_off_staff(%L, ''-'')', pg_temp.isaac())), 'not_there', 'and isn''t turned off');

create temp table link as select id from private.user_invitation;
grant select on link to ct_public;
select is(pg_temp.gloria(pg_temp.again(pg_temp.isaac(), 'peace@example.com')), 'email_taken', 'not to the address of someone else');
select is(pg_temp.gloria(pg_temp.again(pg_temp.isaac(), 'isaac.opio@example.com')), 'sent', 'sent again, to a better address');
select is(pg_temp.as_person('ct_public', null, null, 'select private.join_staff(id, ''argon2$argon2id$new'') from link'), 'false', 'the old link stops');
select is((select state || ' ' || reason from private.message where sent_to = 'isaac@example.com'), 'not_sent replaced', 'and so does its email');
select results_eq($$select staff_user_id, old, new from audit.entry where action = 'staff_invited_again'$$,
  $$values (pg_temp.id('a2'), '{"email": "isaac@example.com"}'::jsonb, jsonb_build_object('name', 'Isaac Opio', 'email', 'isaac.opio@example.com'))$$, 'with the name and both addresses in the record');
select is(pg_temp.gloria(pg_temp.again(pg_temp.id('a4'), 'james@example.com')), 'not_invited', 'who joined gets none');

-- One that is on its way for a second time, and then cancelled.
update private.message set tried_at = now() where sent_to = 'isaac.opio@example.com';
select is(pg_temp.sarah(pg_temp.cancelling(pg_temp.id('a4'))), 'not_invited', 'who joined isn''t cancelled');
select is(pg_temp.sarah(pg_temp.cancelling(pg_temp.isaac())), 'cancelled', 'who is invited is');
select is(pg_temp.isaac(), null, 'and is gone');
select is((select old from audit.entry where action = 'staff_invitation_cancelled'), '{"name": "Isaac Opio", "email": "isaac.opio@example.com"}'::jsonb, 'but not from the record');
select is((select count(*) from private.message m, private.message_to_send(m.id, 10, 100) where m.sent_to = 'isaac.opio@example.com'), 0::bigint, 'its next try sends nothing');

-- It came back.
select is(pg_temp.sarah(pg_temp.inviting('isaac@example.com')), 'invited', 'the address is free again');
delete from private.message where kind = 'staff_invitation_came_back';
update private.message m set state = 'did_not_arrive', reason = 'no_such_address', sent_at = now(), carrier = 'brevo' from private.user_invitation i where i.message_id = m.id;
select is((select sent_to || ' ' || (names ->> 'invited') from private.message where kind = 'staff_invitation_came_back'), 'sarah@example.com Isaac Opio', 'who invited them hears that it came back');
delete from private.message where kind = 'staff_invitation_came_back';
select is(pg_temp.gloria(pg_temp.again(pg_temp.isaac(), 'isaac@example.com')), 'sent', 'another main admin sends it again');
update private.message m set state = 'did_not_arrive', reason = 'no_such_address', sent_at = now(), carrier = 'brevo' from private.user_invitation i where i.message_id = m.id;
select is((select sent_to from private.message where kind = 'staff_invitation_came_back'), 'gloria@example.com', 'and then hears it');
select is(pg_temp.sarah('select delivery || '' '' || reason from private.staff_users() where status = ''invited'''), 'did_not_arrive no_such_address', 'and the list says why');

-- Joining, and when they last signed in.
select is(pg_temp.as_person('ct_public', null, null, format('select private.join_staff(%L, ''argon2$argon2id$new'')', (select id from private.user_invitation))), 'true', 'they join');
select is(pg_temp.sarah(replace(pg_temp.sees('a4'), pg_temp.id('a4')::text, pg_temp.isaac()::text)), 'Isaac Opio, isaac@example.com, f, active, Sarah Nambi', 'and have a page, with who added them');
select is(private.start_session('staff', pg_temp.isaac(), sha256('isaac')), true, 'they sign in');
select is(pg_temp.sarah('select string_agg(name, '' '') from private.staff_users() where last_sign_in_at is not null'), 'Isaac Opio', 'and the list says when');

-- Another role.
delete from private.message;
select is(pg_temp.sarah(pg_temp.changing('a1', r)), 'not_there', 'nobody gives themselves a role: ' || r) from unnest(array['Viewer', 'Main admin']) r;
select is(pg_temp.sarah(pg_temp.changing('a4', 'Nothing')), 'no_such_role', 'not one that isn''t there');
select is(pg_temp.sarah(pg_temp.changing('a4', 'Viewer', r)), 'NO_REASON', 'not without a reason') from unnest(array[null, '', '  ', repeat('x', 501)]) r;
select is(pg_temp.sarah(pg_temp.changing('a4', 'Verification officer')), 'changed', 'the one they have');
select is(pg_temp.is_in('james 1'), '-', 'changes nothing');
select is(pg_temp.sarah(pg_temp.changing('a4', 'Disputes and consent officer')), 'changed', 'another one');
select is(pg_temp.is_in(t), null, 'signs them out: ' || t) from unnest(array['james 1', 'james 2']) t;
select isnt(pg_temp.is_in('peace'), null, 'and nobody else');
select results_eq($$select staff_user_id, about_id, old, new, reason from audit.entry where action = 'staff_role_changed'$$,
  $$values (pg_temp.id('a1'), pg_temp.id('a4'), '{"role": "Verification officer"}'::jsonb, '{"role": "Disputes and consent officer"}'::jsonb, 'Daniel is on leave.')$$, 'it is written down once, with the reason');
select is(pg_temp.told(), 'staff_role_changed james@example.com', 'and they get an email');
select is((select names from private.message), '{"person": "James Okot", "role": "Disputes and consent officer"}'::jsonb, 'that doesn''t say why');

-- Access off and on.
delete from private.message;
select is(private.start_session('staff', pg_temp.id('a4'), sha256('james 3')), true, 'they sign in again');
select is(pg_temp.is_in('james 3'), 'change', 'with the new role');
select is(pg_temp.sarah(pg_temp.turning_off('a1')), 'not_there', 'nobody turns themselves off');
select is(pg_temp.sarah(pg_temp.turning_off('a4', ' ')), 'NO_REASON', 'nor someone without a reason');
select is(pg_temp.sarah(pg_temp.turning_off('a4')), 'off', 'a main admin turns someone off');
select is(pg_temp.is_in('james 3'), null, 'who is out at once');
select is(private.start_session('staff', pg_temp.id('a4'), sha256('james 4')), false, 'and stays out');
select is(pg_temp.sarah(pg_temp.turning_off('a4')), 'not_there', 'a second time there is nothing to do');
select is(pg_temp.sarah(pg_temp.changing('a4', 'Viewer')), 'changed', 'they can get another role');
select is(pg_temp.told(), 'staff_turned_off james@example.com', 'and hear only that they are off');
select is(pg_temp.sarah(pg_temp.turning_on('a3')), 'not_there', 'who isn''t off isn''t turned on');
select is(pg_temp.sarah(pg_temp.turning_on('a4', ' ')), 'NO_REASON', 'nor without a reason');
insert into private.login_challenge (browser_hash, kind, purpose, step, subject, email) values (sha256('half way'), 'staff', 'sign_in', 'proven', 'x', 'james@example.com');
select is(pg_temp.sarah(pg_temp.turning_on('a4')), 'on', 'who is off is');
select is((select count(*) from private.login_challenge), 0::bigint, 'and begins anew');
select is(pg_temp.told(), 'staff_turned_off james@example.com, staff_turned_on james@example.com', 'and hears it');
select results_eq($$select action, reason from audit.entry where action like 'staff_turned_%' order by action$$,
  $$values ('staff_turned_off', 'Left CredTeller.'), ('staff_turned_on', 'Came back.')$$, 'both are written down with the reason');

-- One main admin always stays.
select is(pg_temp.sarah(pg_temp.turning_off('a2')), 'off', 'a main admin turns another one off');
select is(pg_temp.gloria(pg_temp.turning_off('a1')), 'ONLY_A_MAIN_ADMIN', 'who then turns nobody off');
select is(pg_temp.sarah(s), 'not_there', 'and the last one stays') from unnest(array[pg_temp.turning_off('a1'), pg_temp.changing('a1', 'Viewer')]) s;
select is(pg_temp.is_in('sarah'), '-', 'signed in too');

select * from finish();
rollback;
