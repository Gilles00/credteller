-- M1.7a: a line of the record also has the internet address that the request came from. Of IPv6 the /64, as for the limits
-- (credteller/core/visitor.py). The API sets it for one transaction. Null: it wasn't known, or the line is older than this.
create function private.visitor_address() returns inet
language sql stable set search_path = ''
as $$ select nullif(pg_catalog.current_setting('ct.visitor', true), '')::pg_catalog.inet $$;

alter table audit.entry add column ip inet;
alter table audit.entry alter column ip set default private.visitor_address();
