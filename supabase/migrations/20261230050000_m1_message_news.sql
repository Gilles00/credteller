-- M1.1, step 6: what became of a message, and another company first when emails stop arriving (R28).
-- docs/architecture/jobs-and-services.md › SMS and email.

create index on private.message (sent_at) where state = 'sent';
create index on private.message (carrier, carrier_ref) where carrier_ref is not null;

-- A company that comes last for a while. No row, or a time that has passed: it keeps its own place.
create table private.carrier (
  name text primary key check (name ~ '^[a-z]{1,20}$'),
  last_until timestamptz not null,
  failed_at timestamptz -- when its emails last stopped arriving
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

-- Another company that can take over: it isn't last itself, and since its own emails stopped arriving one did arrive.
create function private.can_take_over(p_name text) returns boolean
language sql stable set search_path = ''
as $$
  select not private.is_long_last(p_name) and not exists (
    select 1 from private.carrier c where c.name = p_name and c.failed_at is not null and not exists (
      select 1 from private.message m where m.carrier = c.name and m.state = 'arrived' and m.sent_at > c.failed_at))
$$;

-- When 3 people got nothing from a company in the last 10 minutes, it comes last for an hour. Only who got an email from
-- us before counts, because anyone can type an address that doesn't work, and a name+something is the same person. What did
-- arrive, or isn't known yet, changes nothing: somebody could make that up, and in trouble everyone asks again.
-- It stays where it is when no other company can take over. p_names has all of them. Answers with those that fail.
create function private.weigh_carriers(p_names text[]) returns setof text
language plpgsql security definer set search_path = ''
as $$
declare
  v_name pg_catalog.text;
begin
  for v_name in
    select m.carrier from private.message m
    where m.state = 'did_not_arrive' and m.sent_at > pg_catalog.now() - interval '10 minutes'
      and exists (select 1 from private.message e
        where pg_catalog.lower(e.sent_to) = pg_catalog.lower(m.sent_to) and e.state = 'arrived')
    group by m.carrier
    having pg_catalog.count(distinct pg_catalog.regexp_replace(pg_catalog.lower(m.sent_to), '[+].*@', '@')) >= 3
    order by 1
  loop
    continue when private.is_long_last(v_name);
    if exists (select 1 from pg_catalog.unnest(p_names) n where n <> v_name and private.can_take_over(n)) then
      insert into private.carrier (name, last_until, failed_at)
      values (v_name, pg_catalog.now() + interval '1 hour', pg_catalog.now())
      on conflict (name) do update set last_until = excluded.last_until, failed_at = excluded.failed_at;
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
