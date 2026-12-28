-- M0: the extensions CredTeller uses. The only migration that depends on Supabase; see docs/architecture/database.md
-- (moving to another Postgres host).
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions; -- finding a borrower by part of a name
create extension if not exists pgmq;                            -- the queue for background work
create extension if not exists pg_cron with schema pg_catalog;  -- the clock for background work
