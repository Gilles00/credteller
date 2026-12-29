-- M0.8: the extension with which the clock calls the API. Like the first file with extensions, it depends on Supabase; see
-- docs/architecture/overview.md (leaving Supabase).
create extension if not exists pg_net with schema extensions;
