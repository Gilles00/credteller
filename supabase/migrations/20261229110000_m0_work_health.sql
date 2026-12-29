-- M0.9: the outside check asks whether background work goes well. docs/architecture/jobs-and-services.md › Watching over it.
-- Everyone may know the answer, so it is two times yes or no: never which work, whose, how much or what went wrong.
create function private.work_health(out late boolean, out failed boolean)
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.late_jobs()), exists (select 1 from private.failed_work)
$$;
grant execute on function private.work_health() to ct_public;
