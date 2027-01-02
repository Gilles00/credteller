-- The roles of the staff: who may make, change and take one away, what it does to others, and what must not work.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(97);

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
create function pg_temp.peace(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_staff', null, pg_temp.id('a3'), p_sql) $$;
create function pg_temp.role(p text) returns uuid language sql as $$ select id from app.staff_role where name = p $$;

insert into app.staff_user (id, role_id, status, name, email)
select pg_temp.id(p.id), r.id, p.status, p.name, p.email from (values
  ('a1', 'Main admin', 'active', 'Sarah Nambi', 'sarah@example.com'), ('a3', 'Finance officer', 'active', 'Peace Akello', 'peace@example.com'),
  ('a4', 'Support', 'active', 'Ruth Nabirye', 'ruth@example.com'), ('a5', 'Support', 'off', 'Mark Tumwine', 'mark@example.com'),
  ('a6', 'Support', 'invited', 'Isaac Opio', 'isaac@example.com'), ('a7', 'Main admin', 'off', 'Gloria Atim', 'gloria@example.com')) p (id, role, status, name, email) join app.staff_role r on r.name = p.role;
insert into app.company (id, legal_name) values (pg_temp.id('01'), 'Kato Quick Loans');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  (pg_temp.id('0a'), pg_temp.id('01'), true, true, 'active', 'Brian Kato', 'brian@example.com');
insert into private.session (token_hash, staff_user_id) values (sha256('ruth'), pg_temp.id('a4'));

create function pg_temp.saving(p_role uuid, p_name text, p_levels jsonb default '{}', p_rights text[] default '{}', p_reason text default 'More work.',
  p_version text default 'now')
returns text language sql as $$
  select format('select concat_ws('' '', state, told) from private.save_staff_role(%L, %L, %L, %L, %L, %L)', p_role, p_name, p_levels, p_rights, p_reason,
    case p_version when 'now' then private.staff_role_version(p_role) else p_version end) $$;
create function pg_temp.taking(p_role uuid, p_reason text default 'Nobody needs it.') returns text language sql as $$
  select format('select private.take_staff_role_away(%L, %L)', p_role, p_reason) $$;
create function pg_temp.can(p_token text) returns text language sql as $$
  select pg_temp.as_person('ct_public', null, null, format('select concat_ws('' '', levels ->> ''flags'', rights) from private.who_is_it(''staff'', sha256(%L))', p_token)) $$;
create function pg_temp.lines() returns bigint language sql as $$ select count(*) from audit.entry $$;
create function pg_temp.support() returns jsonb language sql as $$
  select jsonb_object_agg(feature, level) from app.staff_role_permission where role_id = pg_temp.role('Support') $$;

-- Who may.
select is(pg_temp.peace(s), 'ONLY_A_MAIN_ADMIN', 'a finance officer can''t: ' || left(s, 60)) from unnest(array[
  pg_temp.saving(null, 'Mine', '{"payments": "change"}'), pg_temp.saving(pg_temp.role('Finance officer'), 'Finance officer', '{}', '{see_full_nin}'),
  pg_temp.taking(pg_temp.role('Support'))]) s;
select is(pg_temp.as_person(r, null, null, s), 'permission denied for function ' || substring(s from 'private[.]([a-z_]+)'), r || ' can''t even ask')
from unnest(array['ct_public', 'ct_borrower', 'ct_worker']) r, unnest(array[pg_temp.saving(null, 'Mine'), pg_temp.taking(pg_temp.role('Support'))]) s;
select is(pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0a'), s), 'permission denied for function ' || substring(s from 'private[.]([a-z_]+)'), 'nor an owner')
from unnest(array[pg_temp.saving(null, 'Mine'), pg_temp.taking(pg_temp.role('Support'))]) s;
select is(pg_temp.as_person('ct_staff', null, w, s), 'ONLY_A_MAIN_ADMIN', 'nor who is signed out or off') from unnest(array[null, pg_temp.id('a7')]) w,
  unnest(array[pg_temp.saving(null, 'Mine'), pg_temp.taking(pg_temp.role('Support'))]) s;
select ok(not has_function_privilege('ct_staff', f, 'execute'), 'a helper is nobody''s: ' || f)
from unnest(array['private.staff_role_for_record(uuid)', 'private.staff_features()', 'private.staff_role_version(uuid)']) f;

-- What isn't a role.
select is(pg_temp.sarah(pg_temp.saving(null, 'Helper', l::jsonb)), 'NOT_A_ROLE', 'not a level: ' || l) from unnest(array['{"flags": "all"}', '{"flags": true}',
  '{"flags": null}', '{"users": "change"}', '{"is_main_admin": "change"}', '[]', '"change"', '{"network": "change"}', '{"audit_log": "change"}']) l;
select is(pg_temp.sarah(pg_temp.saving(null, 'Helper', '{}', r)), 'NOT_A_ROLE', 'not a right: ' || r::text)
from (values ('{main_admin}'::text[]), ('{see_full_nin,users}'), (array[null]::text[]), (null)) v (r);
select is(pg_temp.sarah(pg_temp.saving(null, n)), 'NOT_A_ROLE', 'not a name: ' || quote_nullable(n)) from unnest(array['', ' Helper', E'Hel\nper', repeat('a', 201), null]) n;
select is(pg_temp.sarah(pg_temp.saving(null, 'Helper', null)), 'NOT_A_ROLE', 'nor without levels');
select is(pg_temp.sarah(pg_temp.saving(null, 'Helper', l::jsonb, '{suspend_lender}')), 'needs_flags 0', 'who suspends a lender has to change flags: ' || l)
from unnest(array['{"flags": "see"}', '{"flags": "no"}', '{}']) l;
select is(pg_temp.sarah(pg_temp.saving(null, n)), 'name_taken 0', 'a name that is there: ' || n) from unnest(array['Support', 'MAIN ADMIN']) n;
select throws_ok(format('insert into app.staff_role_permission (role_id, feature, level) values (%L, %L, ''change'')', pg_temp.role('Sales rep'), f), '23514', null, 'the table refuses it too: ' || f)
from unnest(array['network', 'audit_log']) f;

-- The role of a main admin.
select is(pg_temp.sarah(s), 'not_there 0', 'nobody changes the role of a main admin') from unnest(array[pg_temp.saving(pg_temp.role('Main admin'), 'Main admin'),
  pg_temp.saving(pg_temp.role('Main admin'), 'Boss', '{"flags": "change"}', '{see_full_nin}'), pg_temp.saving(pg_temp.id('99'), 'Boss')]) s;
select is(pg_temp.sarah(pg_temp.taking(pg_temp.role('Main admin'))), 'not_there', 'or takes it away');
select is(pg_temp.lines() || ' ' || (select count(*) from app.staff_role), '0 7', 'none of this did anything');

-- A new one.
select is(pg_temp.sarah(pg_temp.saving(null, 'Regional support', '{"lenders": "change", "flags": "change"}', '{suspend_lender,see_full_nin}', null)), 'saved 0', 'a main admin makes a role, without a reason');
select results_eq($$select is_main_admin, ready_made, can_see_full_nin, can_suspend_lender, can_turn_network_off, can_work_as_sales_rep from app.staff_role where name = 'Regional support'$$,
  $$values (false, null::text, true, true, false, false)$$, 'with only these rights, and never one of a main admin');
select results_eq($$select level, count(*) from app.staff_role_permission where role_id = pg_temp.role('Regional support') group by level order by level$$,
  $$values ('change', 2::bigint), ('no', 12::bigint)$$, 'what wasn''t named is a no');
select results_eq($$select staff_user_id, about_id, action, old, new ->> 'name', new -> 'rights', new ->> 'flags', new ->> 'plans', reason from audit.entry$$,
  $$values (pg_temp.id('a1'), pg_temp.role('Regional support'), 'staff_role_made', null::jsonb, 'Regional support', '["see_full_nin", "suspend_lender"]'::jsonb, 'change', 'no', null::text)$$, 'it is written down');
select is(pg_temp.sarah('select concat_ws('' '', name, ready_made, is_main_admin, users) from private.staff_roles() offset 7'), 'Regional support f 0', 'it is in the list, last');

-- Another one of someone who has it.
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('Support'), 'Support', pg_temp.support(), '{}', r)), 'NO_REASON', 'a change needs a reason') from unnest(array[null, ' ']) r;
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('Support'), 'Support', pg_temp.support())), 'saved 0', 'saving what it was');
select is(pg_temp.lines() || ' ' || (select count(*) from private.message), '1 0', 'does nothing');
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('Support'), 'Support', pg_temp.support() || '{"flags": "change"}', '{suspend_lender}')), 'saved 1', 'more for a ready-made role');
select is(pg_temp.can('ruth'), 'change {suspend_lender}', 'who has it can do more on the next request, with the same session');
select results_eq($$select old, new, reason from audit.entry where action = 'staff_role_edited'$$,
  $$values ('{"flags": "no", "rights": []}'::jsonb, '{"name": "Support", "flags": "change", "rights": ["suspend_lender"]}'::jsonb, 'More work.')$$, 'only what changed is written down, with the name that the role has, and why');
select results_eq('select kind, sent_to, names from private.message',
  $$values ('staff_role_edited', 'ruth@example.com', '{"person": "Ruth Nabirye", "role": "Support"}'::jsonb)$$, 'only who is active gets an email, without the reason');
select is((select ready_made from app.staff_role where name = 'Support'), 'support', 'it is still the ready-made one');
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('Support'), 'Help desk')), 'saved 0', 'a second change in the hour sends none');
select is(pg_temp.can('ruth'), 'no {}', 'but works at once');
select is(pg_temp.lines(), 3::bigint, 'and is written down');
update private.message set state = 'not_sent', reason = 'gave_up';
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('Help desk'), 'The help desk')), 'saved 1', 'unless the first never left');
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('The help desk'), 'Help desk')), 'saved 0', 'then this one counts');
update private.message set created_at = now() - interval '61 minutes';
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('Help desk'), 'help desk')), 'saved 1', 'an hour later there is one again');
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('help desk'), 'regional SUPPORT')), 'name_taken 0', 'two never have the same name');

-- What someone else changed since the page was opened isn't undone.
create temp table opened as select pg_temp.sarah('select version from private.staff_roles() where name = ''help desk''') as version;
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('help desk'), 'help desk', '{"places": "see"}')), 'saved 0', 'someone changes it');
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('help desk'), n, '{}', '{}', 'More work.', v)), 'changed_since 0', 'a page of before saves nothing')
from opened o, unnest(array[o.version, '', null]) v, unnest(array['help desk', 'Desk']) n;
select is((select level from app.staff_role_permission where role_id = pg_temp.role('help desk') and feature = 'places'), 'see', 'and what was changed stays');
select is(pg_temp.sarah('select version from private.staff_roles() where is_main_admin'), null, 'the role of a main admin has no version');

-- Taking one away.
select is(pg_temp.sarah(pg_temp.taking(pg_temp.role('Viewer'))), 'not_there', 'a ready-made role stays');
select is(pg_temp.sarah(pg_temp.taking(pg_temp.role('Regional support'), r)), 'NO_REASON', 'it needs a reason') from unnest(array[null, ' ']) r;
update app.staff_user set role_id = pg_temp.role('Regional support') where id = pg_temp.id('a5');
select is(pg_temp.sarah(pg_temp.taking(pg_temp.role('Regional support'))), 'in_use', 'one that someone has stays, also who is off');
update app.staff_user set role_id = pg_temp.role('Viewer') where id = pg_temp.id('a5');
select is(pg_temp.sarah(pg_temp.taking(pg_temp.role('Regional support'))), 'gone', 'then it can go');
select is((select count(*) from app.staff_role_permission p left join app.staff_role r on r.id = p.role_id where r.id is null), 0::bigint, 'with its levels');
select results_eq($$select old ->> 'name', old -> 'rights', new, reason from audit.entry where action = 'staff_role_taken_away'$$,
  $$values ('Regional support', '["see_full_nin", "suspend_lender"]'::jsonb, null::jsonb, 'Nobody needs it.')$$, 'the record keeps what it was');

-- Every right goes on and off by itself.
create function pg_temp.has(p text) returns text language sql as $$ select concat_ws(' ', can_see_full_nin, can_suspend_lender, can_turn_network_off, can_work_as_sales_rep)
  from app.staff_role where name = p $$;
create function pg_temp.rights(p text[]) returns text language sql as $$ select pg_temp.sarah(pg_temp.saving(pg_temp.role('Viewer'), 'Viewer', '{"flags": "change"}', p)) $$;
create function pg_temp.written(p text) returns bigint language sql as $$
  select count(*) from audit.entry where about_id = pg_temp.role('Viewer') and new -> 'rights' = jsonb_build_array(p) $$;
select is(pg_temp.rights(array[r]) || ': ' || pg_temp.has('Viewer') || ' ' || pg_temp.written(r),
  'saved 0: ' || h || ' 1', 'only ' || r)
from (values ('see_full_nin', 't f f f'), ('suspend_lender', 'f t f f'), ('turn_network_off', 'f f t f'), ('work_as_sales_rep', 'f f f t')) v (r, h);
select is(pg_temp.rights('{see_full_nin,suspend_lender,turn_network_off,work_as_sales_rep}') || ': ' || pg_temp.has('Viewer'), 'saved 0: t t t t', 'all four');
select is(pg_temp.rights('{}') || ': ' || pg_temp.has('Viewer'), 'saved 0: f f f f', 'and none any more');

-- Not without end.
insert into app.staff_role (name) select 'Role ' || n from generate_series(1, 49) n;
select is(pg_temp.sarah(pg_temp.saving(null, 'The fiftieth')), 'saved 0', 'fifty of their own, next to the ready-made ones');
select is(pg_temp.sarah(pg_temp.saving(null, 'One more')), 'too_many 0', 'fifty is enough');
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('Role 1'), 'Role one')), 'saved 0', 'the ones that are there can change');

-- A NIN in the name of a role, by accident.
select is(pg_temp.sarah(pg_temp.saving(pg_temp.role('Role one'), 'Help CF12345678ABCD')) || ' '
  || pg_temp.sarah(pg_temp.saving(pg_temp.role('Help CF12345678ABCD'), 'Help CF12345678ABCD', '{"flags": "see"}')), 'saved 0 saved 0', 'a role has any name');
select is((select string_agg(new ->> 'name', ', ') from audit.entry where about_id = pg_temp.role('Help CF12345678ABCD') and action = 'staff_role_edited' and new ? 'flags'),
  'Help (NIN)', 'but its lines never keep a NIN');

select * from finish();
rollback;
