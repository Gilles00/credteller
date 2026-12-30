-- M1.1, step 6: what became of a message, and another company first when emails stop arriving (R28).
-- docs/architecture/jobs-and-services.md › SMS and email.

create index on private.message (sent_at) where state = 'sent';
create index on private.message (carrier, carrier_ref) where carrier_ref is not null;

-- A company that comes last for a while. No row, or a time that has passed: it keeps its own place.
create table private.carrier (
  name text primary key check (name ~ '^[a-z]{1,20}$'),
  last_until timestamptz not null
);
alter table private.carrier enable row level security, force row level security;

insert into private.job (name, queue) values ('ask_news', 'notices');

-- The clock asks every minute, as long as there is something to ask about: about the last 15 minutes each time, and about
-- the last day every quarter of an hour. One question at a time.
create function private.put_ask_news() returns void
language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from private.message m
    where m.state = 'sent' and m.carrier_ref is not null and m.sent_at > pg_catalog.now()
      - case when extract(minute from pg_catalog.now())::pg_catalog.int4 % 15 = 0 then interval '1 day' else interval '15 minutes' end)
    and not exists (select 1 from pgmq.q_notices q where q.message ->> 'job' = 'ask_news') then
    perform private.put_work('ask_news');
  end if;
end;
$$;

-- Which companies have to say something, and since when.
create function private.carriers_to_ask() returns table (carrier text, since timestamptz)
language sql stable security definer set search_path = ''
as $$
  select m.carrier, pg_catalog.min(m.sent_at) from private.message m
  where m.state = 'sent' and m.carrier_ref is not null and m.sent_at > pg_catalog.now() - interval '1 day'
  group by m.carrier
$$;

-- What a company says about its own messages: {"<its number>": "arrived", "<another>": "bounced"}. An email can arrive
-- after a first try that failed, and never the other way round. Who opened an email that arrived, or complained about
-- it, is nobody's business here.
create function private.message_news(p_carrier text, p_news jsonb) returns void
language sql security definer set search_path = ''
as $$
  update private.message m set
    state = case n.value when 'arrived' then 'arrived' else 'did_not_arrive' end,
    reason = nullif(n.value, 'arrived')
  from pg_catalog.jsonb_each_text(p_news) n
  where m.carrier = p_carrier and m.carrier_ref = n.key
    and (m.state = 'sent' or (m.state = 'did_not_arrive' and n.value = 'arrived'))
$$;

create function private.carrier_last(p_name text, p_for interval) returns void
language sql security definer set search_path = ''
as $$
  insert into private.carrier as c (name, last_until) values (p_name, pg_catalog.now() + p_for)
  on conflict (name) do update set last_until = greatest(c.last_until, excluded.last_until)
$$;

create function private.carriers_last() returns table (carrier text, until timestamptz)
language sql stable security definer set search_path = ''
as $$ select c.name, c.last_until from private.carrier c where c.last_until > pg_catalog.now() $$;

-- Last because its emails don't arrive, and not only for the 5 minutes after a message that it didn't take.
create function private.is_long_last(p_name text) returns boolean
language sql stable set search_path = ''
as $$
  select exists (select 1 from private.carrier c
    where c.name = p_name and c.last_until > pg_catalog.now() + interval '5 minutes')
$$;

-- When most of the people to whom a company sent something in the last 10 minutes got nothing, and at least 3, it comes last
-- for an hour. Only who got an email from us before can count against a company: anyone can type an address that doesn't
-- work. A request for somebody we don't know (not_sent, nobody) counts like an email that arrived.
-- p_names has all companies. The only one that is left never comes last. Answers with the companies that fail.
create function private.weigh_carriers(p_names text[]) returns setof text
language plpgsql security definer set search_path = ''
as $$
declare
  v_name pg_catalog.text;
begin
  for v_name in
    with person as (
      select m.carrier, pg_catalog.lower(m.sent_to) as address, pg_catalog.bool_and(m.state = 'did_not_arrive') as got_nothing
      from private.message m
      where m.created_at > pg_catalog.now() - interval '1 day' and (m.sent_at > pg_catalog.now() - interval '10 minutes'
        or m.reason = 'nobody' and m.created_at > pg_catalog.now() - interval '10 minutes')
      group by 1, 2
    ), failure as (
      select p.carrier, pg_catalog.count(*) as many from person p
      where p.got_nothing and exists (select 1 from private.message e
        where pg_catalog.lower(e.sent_to) = p.address and e.state = 'arrived')
      group by p.carrier
    )
    select f.carrier from failure f
    where f.many >= 3
      and f.many > (select pg_catalog.count(*) from person p
        where not p.got_nothing and (p.carrier = f.carrier or p.carrier is null))
      and not private.is_long_last(f.carrier)
    order by 1
  loop
    if exists (select 1 from pg_catalog.unnest(p_names) n where n <> v_name and not private.is_long_last(n)) then
      perform private.carrier_last(v_name, interval '1 hour');
    end if;
    return next v_name;
  end loop;
end;
$$;

grant execute on function private.carriers_to_ask(), private.message_news(text, jsonb), private.carrier_last(text, interval),
  private.carriers_last(), private.weigh_carriers(text[]) to ct_worker;

do $$ begin
  perform cron.schedule('put-ask-news', '* * * * *', 'select private.put_ask_news()');
end $$;
