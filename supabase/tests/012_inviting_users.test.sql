-- Inviting a lender's users and their joining: the places of the plan, who may, and what must not work.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(119);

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
create function pg_temp.kato(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0a'), p_sql) $$;
create function pg_temp.ntinda(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_lender', pg_temp.id('02'), pg_temp.id('0d'), p_sql) $$;
create function pg_temp.cashier(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_lender', pg_temp.id('01'), pg_temp.id('0b'), p_sql) $$;
create function pg_temp.visitor(p_sql text) returns text language sql as $$ select pg_temp.as_person('ct_public', null, null, p_sql) $$;

insert into app.company (id, legal_name) values (pg_temp.id('01'), 'Kato Quick Loans'), (pg_temp.id('02'), 'Ntinda Small Loans');
insert into app.branch (id, company_id, name) values (pg_temp.id('b1'), pg_temp.id('01'), 'Mbarara'),
  (pg_temp.id('b2'), pg_temp.id('01'), 'Ishaka'), (pg_temp.id('b3'), pg_temp.id('02'), 'Kampala');
insert into app.user (id, company_id, is_owner, all_branches, status, name, email) values
  (pg_temp.id('0a'), pg_temp.id('01'), true, true, 'active', 'Brian Kato', 'brian@example.com'),
  (pg_temp.id('0d'), pg_temp.id('02'), true, true, 'active', 'Ritah Nankya', 'ritah@example.com');
insert into app.user (id, company_id, role_id, status, name, email)
select pg_temp.id('0b'), pg_temp.id('01'), id, 'active', 'Norah Atwine', 'norah@example.com' from app.role where name = 'Cashier';
insert into app.user_branch (company_id, user_id, branch_id) values (pg_temp.id('01'), pg_temp.id('0b'), pg_temp.id('b2'));
insert into app.role (id, company_id, kind, name) values (pg_temp.id('c1'), pg_temp.id('01'), 'loans_and_network', 'Night cashier'),
  (pg_temp.id('c2'), pg_temp.id('02'), 'loans_and_network', 'Theirs');

create function pg_temp.role(p text) returns uuid language sql as $$ select id from app.role where name = p $$;
create function pg_temp.user(p text) returns uuid language sql as $$ select id from app.user where email = p || '@example.com' $$;
create function pg_temp.link(p text) returns uuid language sql as $$ select id from private.user_invitation where user_id = pg_temp.user(p) $$;
create function pg_temp.inviting(p_who text, p_role text default 'Cashier', p_branches text default '{b1}') returns text language sql as $$
  select format('select state from private.invite_user(%L, %L, null, %L, %L)', initcap(p_who), p_who || '@example.com', pg_temp.role(p_role),
    (select array_agg(pg_temp.id(b)) from unnest(p_branches::text[]) b)) $$;
create function pg_temp.again(p_who text, p_email text) returns text language sql as $$
  select format('select private.invite_again(%L, %L)', pg_temp.user(p_who), p_email) $$;
create function pg_temp.cancelling(p_who text) returns text language sql as $$
  select format('select private.cancel_invitation(%L)', pg_temp.user(p_who)) $$;
create function pg_temp.places() returns text language sql as $$ select pg_temp.kato('select concat_ws('' '', used, most, each_branch, branches) from private.my_places()') $$;
create function pg_temp.lines(p text) returns bigint language sql as $$ select count(*) from audit.entry where action = p $$;
create function pg_temp.opens(p uuid) returns text language sql as $$
  select coalesce(pg_temp.visitor(format('select concat_ws('', '', name, email, business, role, array_to_string(branches, ''+''), added_by) from private.invitation(%L)', p)), 'nothing') $$;
create function pg_temp.starts(p_link uuid, p_browser text, p_old text default null) returns text language sql as $$
  select pg_temp.visitor(format('select concat_ws('' '', state, wait) from private.start_join(%L, %L, sha256(%L), sha256(%L))', p_link, repeat('a', 64), p_browser, p_old)) $$;
create function pg_temp.goes_out() returns void language sql as $$ update private.message set tried_at = now(), state = 'sent', sent_at = now(), carrier = 'brevo', carrier_ref = id::text where state = 'waiting' $$;
create function pg_temp.types(p_browser text) returns text language sql as $$
  select pg_temp.visitor(format('select next_step from private.code_was_right(''lender'', sha256(%L), %L, true, sha256(%L))', p_browser,
    (select id from private.login_challenge where browser_hash = sha256(p_browser::bytea)), p_browser || ' session')) $$;

-- Who may.
select is(pg_temp.cashier(pg_temp.inviting('mallory')), 'ONLY_THE_OWNER', 'a cashier invites nobody');
select is(pg_temp.cashier(format('select private.invite_again(%L, ''x@example.com'')', pg_temp.id('0a'))), 'ONLY_THE_OWNER', 'nor again');
select is(pg_temp.cashier(format('select private.cancel_invitation(%L)', pg_temp.id('0a'))), 'ONLY_THE_OWNER', 'nor cancels');
select is(pg_temp.cashier('select count(*) from private.my_users()'), '0', 'and doesn''t see who the users are');
select is(pg_temp.cashier('select count(*) from private.my_roles()'), '0', 'nor the roles');
select is(pg_temp.cashier('select count(*) from private.my_places()'), '0', 'nor the places');
select is(pg_temp.as_person(r, null, null, pg_temp.inviting('mallory')), 'permission denied for function invite_user', r || ' can''t ask at all')
from unnest(array['ct_public', 'ct_borrower', 'ct_staff', 'ct_worker']) r;
select is(pg_temp.as_person(r, null, null, 'select count(*) from private.my_users()'), 'permission denied for function my_users', r || ' has no list')
from unnest(array['ct_public', 'ct_borrower', 'ct_staff', 'ct_worker']) r;
select is(pg_temp.kato('select count(*) from private.last_sign_in'), 'permission denied for table last_sign_in', 'nobody reads who got in when');

-- Inviting.
select is(pg_temp.places(), '2 6 3 2', 'two of six places: three for each of two branches');
select is(pg_temp.kato(pg_temp.inviting('patience')), 'invited', 'the owner invites someone');
select is(pg_temp.places(), '3 6 3 2', 'who takes a place at once');
select results_eq($$select u.company_id, u.status, u.is_owner, u.all_branches, private.branches_of(u.id) from app.user u where u.id = pg_temp.user('patience')$$,
  $$values (pg_temp.id('01'), 'invited', false, false, array['Mbarara'])$$, 'in this business, and only at that branch');
select is((select names from private.message where kind = 'invitation'),
  '{"person": "Patience", "business": "Kato Quick Loans", "owner": "Brian Kato", "role": "Cashier", "branch": "Mbarara"}'::jsonb, 'the email has the names');
select is((select sent_to from private.message where kind = 'invitation'), 'patience@example.com', 'and goes to their address');
select results_eq($$select user_id, about_id, new from audit.entry where action = 'user_invited'$$,
  $$values (pg_temp.id('0a'), pg_temp.user('patience'), '{"name": "Patience", "email": "patience@example.com", "role": "Cashier", "branches": ["Mbarara"]}'::jsonb)$$,
  'it is written down');
select is(pg_temp.kato(pg_temp.inviting('patience')), 'email_taken', 'one address is one user');
select is(pg_temp.kato(pg_temp.inviting('norah')), 'email_taken', 'also of someone who is there');
select is(pg_temp.kato(pg_temp.inviting('ritah')), 'invited', 'and at another lender it says nothing');
select is(pg_temp.kato(pg_temp.inviting('mallory', 'Theirs')), 'no_such_role', 'not with a role of another lender');
select is(pg_temp.kato(pg_temp.inviting('mallory', 'Checker')), 'no_such_role', 'nor one of the other kind of plan');
select is(pg_temp.kato(pg_temp.inviting('mallory', 'Nothing')), 'no_such_role', 'nor without one');
select is(pg_temp.kato(pg_temp.inviting('mallory', 'Cashier', '{b3}')), 'no_such_branch', 'not at a branch of another lender');
select is(pg_temp.kato(pg_temp.inviting('mallory', 'Cashier', '{b1,b3}')), 'no_such_branch', 'nor together with an own one');
select is(pg_temp.kato(pg_temp.inviting('mallory', 'Cashier', '{}')), 'no_such_branch', 'nor at none');
select is(pg_temp.user('mallory'), null, 'and then there is nobody');
select is(pg_temp.lines('user_invited'), 2::bigint, 'and no line');
select is(pg_temp.kato(pg_temp.inviting('allan', 'Night cashier', '{b1,b2,b1}')), 'invited', 'with an own role, at two branches');
select is(private.branches_of(pg_temp.user('allan')), array['Ishaka', 'Mbarara'], 'each once');
select is((select names ->> 'branch' from private.message where sent_to = 'allan@example.com'), '', 'which are too many for the email');
select is(pg_temp.kato(pg_temp.inviting('moses')), 'invited', 'the last place');
select is(pg_temp.places(), '6 6 3 2', 'is taken');
select is(pg_temp.kato(pg_temp.inviting('grace')), 'full', 'and then there is no other');
update app.user set status = 'off' where id = pg_temp.id('0b');
select is(pg_temp.places(), '5 6 3 2', 'someone who is turned off has none');
update app.user set status = 'active' where id = pg_temp.id('0b');

-- The list.
select is(pg_temp.kato($$select string_agg(name || ' ' || status || ' ' || role, ', ') from private.my_users()$$),
  'Allan invited Night cashier, Moses invited Cashier, Patience invited Cashier, Ritah invited Cashier, Brian Kato active Owner, Norah Atwine active Cashier', 'who is invited comes first, and then the owner');
select is(pg_temp.ntinda('select string_agg(name, '', '') from private.my_users()'), 'Ritah Nankya', 'another lender sees their own');
select is(pg_temp.kato('select bool_or(name = ''Theirs'') from private.my_roles()'), 'false', 'a role of another lender isn''t in the list');
select is(pg_temp.kato('select count(*) from private.my_roles()'), '5', 'the four ready-made ones and their own are');
select is(pg_temp.kato('select levels ->> ''collections'' from private.my_roles() where name = ''Cashier'''), 'change', 'with what they can do');
select is(pg_temp.kato('select string_agg(coalesce(email, ''-''), '' '') from private.my_users() where status = ''active'''), '- -', 'the address is only there for who is invited');
create function pg_temp.delivery(p text) returns text language sql as $$
  select pg_temp.kato(format('select concat_ws('' '', delivery, reason) from private.my_users() where id = %L', pg_temp.user(p))) $$;
select is(pg_temp.delivery('patience'), 'waiting', 'the email waits');
select pg_temp.goes_out();
select is(pg_temp.delivery('patience'), 'sent', 'went out');
create function pg_temp.news(p_who text, p_news text) returns void language plpgsql as $$
begin
  perform pg_temp.as_person('ct_worker', null, null, format('select private.message_news(''brevo'', %L)',
    (select jsonb_build_object(i.message_id::text, p_news) from private.user_invitation i where i.user_id = pg_temp.user(p_who))));
end $$;
select pg_temp.news('patience', 'arrived');
select is(pg_temp.delivery('patience'), 'arrived', 'arrived');
select is((select count(*) from private.message where kind = 'invitation_came_back'), 0::bigint, 'which the owner needn''t hear');
select pg_temp.news('moses', 'no_such_address');
select is(pg_temp.delivery('moses'), 'did_not_arrive no_such_address', 'or did not, and why');
select results_eq($$select sent_to, names from private.message where kind = 'invitation_came_back'$$,
  $$values ('brian@example.com', '{"person": "Brian Kato", "invited": "Moses"}'::jsonb)$$, 'and the owner hears that');
select pg_temp.news('moses', 'no_such_address');
select is((select count(*) from private.message where kind = 'invitation_came_back'), 1::bigint, 'once');

-- Sending again.
create temp table old as select pg_temp.link('moses') as link, pg_temp.user('moses') as id;
select is(pg_temp.ntinda(pg_temp.again('moses', 'mallory@example.com')), 'not_invited', 'another lender sends nothing to them');
select is(pg_temp.kato(pg_temp.again('moses', 'norah@example.com')), 'email_taken', 'not to the address of someone else here');
select is(pg_temp.kato(pg_temp.again('norah', 'norah@example.com')), 'not_invited', 'nor to who joined');
select is(pg_temp.kato(pg_temp.again('brian', 'mallory@example.com')), 'not_invited', 'nor to the owner');
select is(pg_temp.opens((select link from old)), 'Moses, moses@example.com, Kato Quick Loans, Cashier, Mbarara, Brian Kato', 'until then the link is good');
select is(pg_temp.kato(pg_temp.again('moses', 'moses.t@example.com')), 'sent', 'the owner corrects the address');
select is(pg_temp.opens((select link from old)), 'nothing', 'the old link stops');
select is(pg_temp.user('moses.t'), (select id from old), 'it is the same person');
select is(pg_temp.delivery('moses.t'), 'waiting', 'whose new email is on its way');
select is(pg_temp.places(), '6 6 3 2', 'and who has the same place');
select results_eq($$select old, new from audit.entry where action = 'user_invited_again'$$,
  $$values ('{"email": "moses@example.com"}'::jsonb, jsonb_build_object('name', (select name from app.user where email = 'moses.t@example.com'), 'email', 'moses.t@example.com'))$$, 'with the name and both addresses in the record');
create temp table second as select pg_temp.link('moses.t') as link;
select is(pg_temp.kato(pg_temp.again('moses.t', 'moses.t@example.com')), 'sent', 'or sends it to the same one');
select is(pg_temp.opens((select link from second)), 'nothing', 'which stops the link before too');

-- Cancelling.
select is(pg_temp.ntinda(pg_temp.cancelling('allan')), 'false', 'another lender cancels nothing');
select is(pg_temp.kato(pg_temp.cancelling('norah')), 'false', 'nor is someone who joined cancelled');
select is(pg_temp.kato(pg_temp.cancelling('brian')), 'false', 'nor the owner');
create temp table gone as select pg_temp.link('allan') as link;
select is(pg_temp.kato(pg_temp.cancelling('allan')), 'true', 'the owner cancels one');
select is(pg_temp.opens((select link from gone)), 'nothing', 'whose link stops');
select is(pg_temp.places(), '5 6 3 2', 'the place is free');
select is((select old from audit.entry where action = 'user_invitation_cancelled'), '{"name": "Allan", "email": "allan@example.com"}'::jsonb, 'and the record keeps who it was');
select is(pg_temp.kato(pg_temp.inviting('allan')), 'invited', 'they can be invited again');

-- Joining.
select is(pg_temp.starts(gen_random_uuid(), 'x'), 'ended 0', 'another link sends no code');
select is(pg_temp.starts(pg_temp.link('patience'), 'phone'), 'code 0', 'the link sends a code');
select results_eq($$select sent_to, names from private.message where kind = 'join_code'$$,
  $$values ('patience@example.com', '{"person": "Patience", "business": "Kato Quick Loans"}'::jsonb)$$, 'to the address that was invited');
select is(pg_temp.starts(pg_temp.link('patience'), 'phone 2', 'phone'), 'too_soon 45', 'and another one after 45 seconds');
select is(pg_temp.types('phone'), 'ended', 'a code that didn''t go out is guessed');
select pg_temp.goes_out();
select is(pg_temp.types('phone'), 'signed_in', 'with the code they are in');
select results_eq($$select u.status, (select count(*) from private.session s where s.user_id = u.id), (select count(*) from private.last_sign_in l where l.user_id = u.id)
  from app.user u where u.id = pg_temp.user('patience')$$, $$values ('active', 1::bigint, 1::bigint)$$, 'a user from now on, signed in');
select is((select user_id from audit.entry where action = 'user_joined'), pg_temp.user('patience'), 'which has their name on it');
select is(pg_temp.link('patience'), null, 'the link is used');
select is((select count(*) from private.login_challenge), 0::bigint, 'and nothing waits any more');
select is(pg_temp.kato(pg_temp.cancelling('patience')), 'false', 'now there is nothing to cancel');

-- What ends it between the code and typing it.
create temp table allans as select pg_temp.link('allan') as link;
select is(pg_temp.starts((select link from allans), 'one'), 'code 0', 'a code for the link of before');
select pg_temp.goes_out();
select is(pg_temp.kato(pg_temp.again('allan', 'allan@example.com')), 'sent', 'and then it is sent again');
select is(pg_temp.types('one'), 'ended', 'that code joins nobody');
select is(pg_temp.starts(pg_temp.link('allan'), 'two'), 'code 0', 'one for the new link');
select pg_temp.goes_out();
update private.user_invitation set good_until = now() where id = pg_temp.link('allan');
select is(pg_temp.types('two'), 'ended', 'joins nobody after the 3 days');
select is(pg_temp.delivery('allan'), 'ended', 'as the owner sees');
select is((select status from app.user where id = pg_temp.user('allan')), 'invited', 'they still wait');

select is(pg_temp.starts((select link from allans), 'three'), 'ended 0', 'nor does the link of before send another code');

-- Someone who works at one lender joins another with the same address.
update app.user set status = 'off' where email = 'ritah@example.com' and company_id = pg_temp.id('01');
insert into app.user (id, company_id, role_id, status, name, email) select pg_temp.id('0e'), pg_temp.id('02'), pg_temp.role('Cashier'), 'active', 'Joan', 'joan@example.com';
select is(pg_temp.kato(pg_temp.inviting('joan')), 'invited', 'who works elsewhere is invited');
create temp table joan as select u.id, i.id as link from private.user_invitation i join app.user u on u.id = i.user_id where u.email = 'joan@example.com';
select is(pg_temp.starts((select link from joan), 'joan'), 'code 0', 'gets a code');
select pg_temp.goes_out();
insert into private.rate_limit (name, counted_by, subject, ends_at, hits) values ('sign_in_for_one', 'address', repeat('a', 64), now() + interval '1 hour', 3);
select is(pg_temp.types('joan'), 'signed_in', 'and joins');
select is((select hits from private.rate_limit where name = 'sign_in_for_one' and subject = repeat('a', 64)), 3, 'which takes back no request to sign in, as it wasn''t one');
select results_eq($$select user_id = (select id from joan) from private.session where token_hash = sha256('joan session')$$, array[true], 'here, and not there');
select is((select count(*) from private.session where user_id = pg_temp.id('0e')), 0::bigint, 'where nothing changed');

-- The emails that one can cause.
create function pg_temp.puts(p_kind text, p_company text default '') returns uuid language plpgsql as $$
begin
  perform set_config('ct.company_id', p_company, true);
  return private.put_message(case when p_kind like '%invitation' then 'send_notice' else 'send_code' end, p_kind, 'victim@example.com', '{}', '15 minutes');
end $$;
-- In two statements: one alone doesn't see what the function in it wrote.
create function pg_temp.sends(p_id uuid) returns text language plpgsql as $$
begin
  if exists (select 1 from private.message_to_send(p_id, 2, 1000)) then return 'sent'; end if;
  return (select reason from private.message where id = p_id);
end $$;
select pg_temp.sends(pg_temp.puts('invitation', pg_temp.id('01')::text)) from generate_series(1, 2);
select is(pg_temp.sends(pg_temp.puts('invitation', pg_temp.id('01')::text)), 'too_many', 'one lender sends only so many to one address');
select is(pg_temp.sends(pg_temp.puts('invitation', pg_temp.id('02')::text)), 'sent', 'which another lender doesn''t notice');
select is(pg_temp.sends(pg_temp.puts('join_code')), 'sent', 'nor does a code for joining');
select pg_temp.sends(pg_temp.puts('join_code'));
select is(pg_temp.sends(pg_temp.puts('join_code')), 'too_many', 'which has a count of its own');
select is(pg_temp.sends(pg_temp.puts('sign_in_code')), 'sent', 'and signing in still works');
select is(pg_temp.sends(pg_temp.puts('confirm_code')), 'sent', 'as does being asked again');
select pg_temp.sends(pg_temp.puts('invitation_came_back')) from generate_series(1, 2);
select is(pg_temp.sends(pg_temp.puts('invitation_came_back')), 'too_many', 'notices have a count too');
select is(pg_temp.sends(pg_temp.puts('sign_in_code')), 'sent', 'and use up no codes');
update private.message set state = 'not_sent', reason = 'too_many', sent_at = null, carrier = null where id = (select message_id from private.user_invitation where user_id = pg_temp.user('allan'));
select is(pg_temp.delivery('allan'), 'not_sent', 'the owner sees that we sent nothing, and not why');
select pg_temp.kato(pg_temp.again('allan', 'allan@example.com'));
create temp table waits as select message_id as id from private.user_invitation where user_id = pg_temp.user('allan');
select is(pg_temp.kato(pg_temp.again('allan', 'allan.b@example.com')), 'sent', 'a wrong address is corrected in time');
select results_eq('select state, reason from private.message m join waits using (id)', $$values ('not_sent', 'replaced')$$, 'and then the first one isn''t sent');
update waits set id = (select message_id from private.user_invitation where user_id = pg_temp.user('allan.b'));
select is(pg_temp.kato(pg_temp.cancelling('allan.b')), 'true', 'nor');
select results_eq('select state, reason from private.message m join waits using (id)', $$values ('not_sent', 'replaced')$$, 'one that is cancelled');
select pg_temp.kato(pg_temp.inviting('grace.n'));
update waits set id = (select message_id from private.user_invitation where user_id = pg_temp.user('grace.n'));
update private.message m set tried_at = now() from waits where m.id = waits.id;
select pg_temp.kato(pg_temp.cancelling('grace.n'));
select results_eq('select state, reason from private.message m join waits using (id)', $$values ('waiting', null::text)$$, 'one that is leaving at this moment still counts');
select is(pg_temp.sends((select id from waits)), 'replaced', 'and isn''t tried again');

-- What an endpoint should have refused.
select is(pg_temp.kato(format('select private.invite_again(%L, %L)', pg_temp.user('moses.t'), e)), 'NOT_A_USER', 'no line in the log has the row: ' || coalesce(e, 'null'))
from unnest(array['Moses@example.com', 'moses', null]) e;

-- Many branches.
insert into app.branch (company_id, name) select pg_temp.id('01'), 'A branch with a long name, number ' || n from generate_series(1, 90) n;
select is(pg_temp.kato(format('select state from private.invite_user(''Many'', ''many@example.com'', null, %L, array(select id from app.branch where company_id = %L))',
  pg_temp.role('Cashier'), pg_temp.id('01'))), 'invited', 'someone can work in many branches');
select is((select new ->> 'branch_count' from audit.entry where new ->> 'name' = 'Many'), '92', 'and then the record says how many');

select * from finish();
rollback;
