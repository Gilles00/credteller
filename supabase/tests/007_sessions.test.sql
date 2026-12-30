-- Sessions: who is signed in, what they may do, and everything that ends it.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(63);

grant ct_public, ct_lender, ct_borrower, ct_staff, ct_worker, credteller_api to postgres with set true;

-- A lender with an owner who has two phones, and a cashier. An admin, someone of finance and a sales rep.
insert into app.company (id, legal_name) values ('6f1e1c1e-0000-4000-8000-000000000001', 'Kato Quick Loans');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  ('6f1e1c1e-0000-4000-8000-00000000000a', '6f1e1c1e-0000-4000-8000-000000000001', true, true, 'active', 'Brian Kato', 'brian@example.com');
insert into app.user (id, company_id, role_id, status, name, email)
select '6f1e1c1e-0000-4000-8000-00000000000b', '6f1e1c1e-0000-4000-8000-000000000001', id, 'active', 'Patience Atuhaire', 'patience@example.com'
from app.role where name = 'Cashier';
insert into app.staff_user (id, role_id, status, name, email)
select ('6f1e1c1e-0000-4000-8000-0000000000' || p.id)::uuid, r.id, 'active', p.name, p.email
from (values ('e1', 'Main admin', 'Sarah Nambi', 'sarah@example.com'), ('e2', 'Finance officer', 'Peace Akello', 'peace@example.com'),
  ('e3', 'Sales rep', 'Esther Nakimuli', 'esther@example.com')) p (id, role, name, email)
join app.staff_role r on r.name = p.role;
create function pg_temp.hash(p_token text) returns bytea language sql as $$ select sha256(convert_to(p_token, 'UTF8')) $$;
insert into private.session (id, token_hash, user_id, staff_user_id) values
  ('6f1e1c1e-0000-4000-8000-0000000000f1', pg_temp.hash('brian'), '6f1e1c1e-0000-4000-8000-00000000000a', null),
  ('6f1e1c1e-0000-4000-8000-0000000000f2', pg_temp.hash('brian''s laptop'), '6f1e1c1e-0000-4000-8000-00000000000a', null),
  ('6f1e1c1e-0000-4000-8000-0000000000f3', pg_temp.hash('patience'), '6f1e1c1e-0000-4000-8000-00000000000b', null),
  ('6f1e1c1e-0000-4000-8000-0000000000f4', pg_temp.hash('sarah'), null, '6f1e1c1e-0000-4000-8000-0000000000e1'),
  ('6f1e1c1e-0000-4000-8000-0000000000f5', pg_temp.hash('peace'), null, '6f1e1c1e-0000-4000-8000-0000000000e2'),
  ('6f1e1c1e-0000-4000-8000-0000000000f6', pg_temp.hash('esther'), null, '6f1e1c1e-0000-4000-8000-0000000000e3');

-- What the API asks, as a visitor, because nobody is known yet.
create function pg_temp.who(p_kind text, p_token text) returns text
language plpgsql as $$
declare
  v_hash bytea := pg_temp.hash(p_token);
  v_answer text;
begin
  set local role ct_public;
  select concat_ws(' ', right(w.session_id::text, 2), right(w.actor_id::text, 2), right(w.company_id::text, 2),
    case when w.in_charge then 'in charge' end, w.levels, w.rights) into v_answer from private.who_is_it(p_kind, v_hash) w;
  reset role;
  return v_answer;
end;
$$;

select is(pg_temp.who('lender', 'brian'), 'f1 0a 01 in charge {} {}', 'an owner is in charge of their lender');
select is(pg_temp.who('lender', 'brian''s laptop'), 'f2 0a 01 in charge {} {}', 'on each phone');
select is(pg_temp.who('lender', 'patience'), 'f3 0b 01 {"loans": "see", "borrowers": "see", "collections": "change"} {}',
  'a cashier has the levels of the role');
select is(pg_temp.who('staff', 'sarah'), 'f4 e1 in charge {} {see_full_nin,suspend_lender,turn_network_off}',
  'a main admin is in charge, and has the rights that were given');
select is(pg_temp.who('staff', 'esther'), 'f6 e3 {} {work_as_sales_rep}', 'a sales rep has one right and no levels');
select ok(pg_temp.who('staff', 'peace') like 'f5 e2 {%"payments": "change"%} {}', 'someone of finance has levels and no rights');

-- Nobody.
select is(pg_temp.who('lender', 'sarah'), null, 'the token of staff opens nothing of a lender');
select is(pg_temp.who('staff', 'brian'), null, 'nor the other way round');
select is(pg_temp.who('borrower', 'brian'), null, 'nor of a kind that has no accounts yet');
select is(pg_temp.who(null, 'brian'), null, 'nor of no kind');
select is(pg_temp.who('lender', 'someone'), null, 'a token that nobody has');
select is(pg_temp.who('lender', null), null, 'or none');

-- A change works at once.
update app.role_permission set level = 'change' where feature = 'loans' and role_id = (select id from app.role where name = 'Cashier');
select ok(pg_temp.who('lender', 'patience') like '%"loans": "change"%', 'another level in the role');
update app.user set role_id = (select id from app.role where name = 'Checker') where name = 'Patience Atuhaire';
select is(pg_temp.who('lender', 'patience'), 'f3 0b 01 {"checks": "change", "borrowers": "see"} {}', 'another role');
update app.staff_role set can_see_full_nin = false where is_main_admin;
select ok(pg_temp.who('staff', 'sarah') like '%{suspend_lender,turn_network_off}', 'a right that is taken away');

-- Unused for too long, or too old.
create function pg_temp.session(p_token text, p_unused interval, p_age interval default '1 day') returns text
language plpgsql as $$
begin
  update private.session set last_used_at = now() - p_unused, created_at = now() - greatest(p_age, p_unused)
  where token_hash = pg_temp.hash(p_token);
  return left(pg_temp.who(case p_token when 'brian' then 'lender' else 'staff' end, p_token), 2);
end;
$$;
create function pg_temp.unused(p_token text) returns interval language sql as
  $$ select now() - last_used_at from private.session where token_hash = pg_temp.hash(p_token) $$;
select is(pg_temp.session('brian', '11 hours 59 minutes'), 'f1', 'a lender''s user is signed in for 12 hours without using it');
select is(pg_temp.unused('brian'), '0 seconds', 'and each use starts them anew');
select is(pg_temp.session('brian', '12 hours'), null, 'after that they are signed out');
select is(pg_temp.unused('brian'), '12 hours', 'and trying doesn''t bring it back');
select is(pg_temp.session('peace', '29 minutes'), 'f5', 'staff for 30 minutes');
select is(pg_temp.session('peace', '30 minutes'), null, 'and no longer');
select is(pg_temp.session('brian', '0 seconds', '29 days 23 hours'), 'f1', 'one that is used every day lasts');
select is(pg_temp.session('brian', '0 seconds', '30 days'), null, 'for 30 days');
select is(pg_temp.session('peace', '0 seconds', '30 days'), null, 'also for staff');
select is(pg_temp.session('brian', '50 seconds'), 'f1', 'using it twice in a minute');
select is(pg_temp.unused('brian'), '50 seconds', 'is written down once');
select is(pg_temp.session('peace', '0 seconds'), 'f5', '(finance is back)');

-- What an app shows of them.
create function pg_temp.me(p_role text, p_actor text, p_company text default '6f1e1c1e-0000-4000-8000-000000000001') returns text
language plpgsql as $$
declare
  v_answer text;
begin
  perform set_config('ct.actor_id', '6f1e1c1e-0000-4000-8000-0000000000' || p_actor, true), set_config('ct.company_id', p_company, true);
  execute format('set local role %I', p_role);
  if p_role = 'ct_lender' then
    select m::text into v_answer from private.lender_me() m;
  else
    select m::text into v_answer from private.staff_me() m;
  end if;
  reset role;
  return v_answer;
end;
$$;
select is(pg_temp.me('ct_lender', '0a'), '("Brian Kato",Owner,"Brian Kato","Kato Quick Loans")', 'an owner');
select is(pg_temp.me('ct_lender', '0b'), '("Patience Atuhaire",Checker,"Brian Kato","Kato Quick Loans")', 'another user learns who the owner is');
select is(pg_temp.me('ct_lender', '0a', '6f1e1c1e-0000-4000-8000-000000000002'), null, 'nobody of another lender');
select is(pg_temp.me('ct_lender', '0a', ''), null, 'or of none');
select is(pg_temp.me('ct_lender', 'e1'), null, 'staff are no lender''s users');
select is(pg_temp.me('ct_staff', 'e2', ''), '("Peace Akello","Finance officer","Sarah Nambi")', 'staff learn who a main admin is');
select is(pg_temp.me('ct_staff', '0a', ''), null, 'a lender''s user is no staff');

-- A request holds on to its session while it works.
create function pg_temp.hold(p_role text, p_actor text, p_session text) returns boolean
language plpgsql as $$
declare
  v_answer boolean;
begin
  perform set_config('ct.actor_id', '6f1e1c1e-0000-4000-8000-0000000000' || p_actor, true),
    set_config('ct.session_id', '6f1e1c1e-0000-4000-8000-0000000000' || p_session, true);
  execute format('set local role %I', p_role);
  v_answer := private.hold_session();
  reset role;
  return v_answer;
end;
$$;
select ok(pg_temp.hold('ct_lender', '0a', 'f1'), 'a request holds on to its own session');
select ok(pg_temp.hold('ct_staff', 'e1', 'f4'), 'also one of staff');
select ok(not pg_temp.hold('ct_lender', '0b', 'f1'), 'and never to someone else''s');

-- Signing out.
create function pg_temp.sign_out(p_role text, p_actor text, p_session text) returns void
language plpgsql as $$
begin
  perform set_config('ct.actor_id', '6f1e1c1e-0000-4000-8000-0000000000' || p_actor, true),
    set_config('ct.session_id', '6f1e1c1e-0000-4000-8000-0000000000' || p_session, true);
  execute format('set local role %I', p_role);
  perform private.end_session();
  reset role;
end;
$$;
select lives_ok($$select pg_temp.sign_out('ct_lender', '0b', 'f1')$$, 'someone else''s session');
select is(left(pg_temp.who('lender', 'brian'), 2), 'f1', 'stays');
select lives_ok($$select pg_temp.sign_out('ct_lender', '0a', 'f1')$$, 'one''s own');
select is(pg_temp.who('lender', 'brian'), null, 'ends at once');
select is(left(pg_temp.who('lender', 'brian''s laptop'), 2), 'f2', 'on this phone only');
select ok(not pg_temp.hold('ct_lender', '0a', 'f1'), 'and a request that was on its way finds it gone');
select lives_ok($$select pg_temp.sign_out('ct_lender', '0a', 'f1')$$, 'twice does no harm');
select lives_ok($$select pg_temp.sign_out('ct_staff', 'e3', 'f6')$$, 'staff too');
select is(pg_temp.who('staff', 'esther'), null, 'are signed out');

-- Turned off.
insert into private.session (token_hash, user_id) values (pg_temp.hash('patience''s laptop'), '6f1e1c1e-0000-4000-8000-00000000000b');
update app.user set status = 'off' where name = 'Patience Atuhaire';
select is(pg_temp.who('lender', t), null, format('someone who is turned off is out: %s', t)) from unnest(array['patience', 'patience''s laptop']) t;
select is(pg_temp.me('ct_lender', '0b'), null, 'and has no name here');
update app.user set status = 'active' where name = 'Patience Atuhaire';
select is(pg_temp.who('lender', 'patience'), null, 'and still out when they are turned on again');
update app.user set status = 'off' where name = 'Patience Atuhaire';
insert into private.session (token_hash, user_id) values (pg_temp.hash('patience late'), '6f1e1c1e-0000-4000-8000-00000000000b');
update app.user set status = 'active' where name = 'Patience Atuhaire';
select is(pg_temp.who('lender', 'patience late'), null, 'also with a session that was made meanwhile');
update app.user set status = 'active' where name = 'Brian Kato';
select is(left(pg_temp.who('lender', 'brian''s laptop'), 2), 'f2', 'and saving what they were already signs nobody out');
update app.staff_user set status = 'off' where name = 'Peace Akello';
select is((select string_agg(right(id::text, 2), ' ' order by id) from private.session), 'f2 f4', 'the same for staff, and nobody else is signed out');
insert into private.session (token_hash, staff_user_id) select pg_temp.hash('peace late'), id from app.staff_user where name = 'Peace Akello';
update app.staff_user set status = 'active' where name = 'Peace Akello';
select is(pg_temp.who('staff', 'peace late'), null, 'nor comes back with a session that was made meanwhile');
-- Also when the rows were still there.
alter table app.staff_user disable trigger signed_out_everywhere;
update app.staff_user set status = 'off' where name = 'Sarah Nambi';
select is(pg_temp.who('staff', 'sarah'), null, 'the person is looked at too, and not only the session');
alter table app.user disable trigger signed_out_everywhere;
update app.user set status = 'off' where name = 'Patience Atuhaire';
insert into private.session (id, token_hash, user_id) values
  ('6f1e1c1e-0000-4000-8000-0000000000f7', pg_temp.hash('patience again'), '6f1e1c1e-0000-4000-8000-00000000000b');
select is(pg_temp.who('lender', 'patience again'), null, 'the same for a lender''s user');
update app.user set status = 'invited' where name = 'Patience Atuhaire';
select is(pg_temp.who('lender', 'patience again'), null, 'also for one who hasn''t joined yet');
update app.user set status = 'active' where name = 'Patience Atuhaire';
select is(left(pg_temp.who('lender', 'patience again'), 2), 'f7', '(and it was a good session)');
delete from private.session where token_hash = pg_temp.hash('patience again');

-- The nightly work.
update private.session set last_used_at = now() - interval '31 minutes';
select private.clean_up();
select is((select string_agg(right(id::text, 2), ' ') from private.session), 'f2', 'takes out what ended by itself, and no more');

-- Who may do what.
select throws_ok($$insert into private.session (token_hash) values (pg_temp.hash('x'))$$, '23514', null, 'a session of nobody');
select throws_ok(
  $$insert into private.session (token_hash, user_id) values ('brian', '6f1e1c1e-0000-4000-8000-00000000000a')$$, '23514', null, 'or with a token that isn''t hashed');
select is_empty(
  $$select r from unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r
    where has_any_column_privilege(r, 'private.session', 'select, insert, update, references') or has_table_privilege(r, 'private.session', 'delete')$$,
  'nobody opens the sessions');
select results_eq(
  $$select (p.proname || ' ' || r) collate "default" from pg_proc p, unnest(array['ct_public', 'ct_lender', 'ct_borrower', 'ct_staff', 'ct_worker', 'credteller_api']) r
    where p.pronamespace = 'private'::regnamespace
      and p.proname in ('is_live', 'sessions_lock', 'who_is_it', 'hold_session', 'lender_me', 'staff_me', 'end_session', 'end_sessions_of_person') and has_function_privilege(r, p.oid, 'execute') order by 1$$,
  array['end_session ct_lender', 'end_session ct_staff', 'hold_session ct_lender', 'hold_session ct_staff', 'lender_me ct_lender', 'staff_me ct_staff', 'who_is_it ct_public'], 'and each function is for who needs it');

select * from finish();
rollback;
