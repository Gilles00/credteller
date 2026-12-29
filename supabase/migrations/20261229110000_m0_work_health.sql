-- M0.9: the outside check asks whether background work goes well. docs/architecture/jobs-and-services.md › Watching over it.

-- A person has looked at it. The row stays, and no longer holds up the alarm for what fails after it.
alter table private.failed_work add column seen_at timestamptz;
create index on private.failed_work (id) where seen_at is null; -- so that everyone's question stays cheap

-- Everyone may know the answer, so it is two times yes or no: never which work, whose, how much or what went wrong.
-- Late: the clock's work didn't go well for too long, or a piece could be taken for an hour and nobody did. A piece that
-- is tried again later can't be taken until then, so it doesn't count.
create function private.work_health(out late boolean, out failed boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_queue pg_catalog.text;
begin
  failed := exists (select 1 from private.failed_work f where f.seen_at is null);
  late := exists (select 1 from private.late_jobs());
  for v_queue in select distinct j.queue from private.job j loop
    exit when late;
    execute pg_catalog.format('select exists (select 1 from pgmq.%I where vt < pg_catalog.now() - interval ''1 hour'')',
      'q_' || v_queue) into late;
  end loop;
end;
$$;
grant execute on function private.work_health() to ct_public;
