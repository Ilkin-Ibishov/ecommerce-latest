-- S16 launch gate (#230 grants review; isolation review findings D7, D8): the browser roles lose what they never use.
--
-- 1. TRUNCATE, TRIGGER, REFERENCES and MAINTAIN on every table and view in public and private. TRUNCATE skips row
--    level security, so on the 46 tables from the pulled baseline an anon or signed-in caller with a way to run it
--    could empty a table of every store. No code path uses any of the four.
-- 2. UPDATE on sequences (setval). nextval needs USAGE only, which stays.
-- 3. Default privileges of the role that runs migrations: a new table, view, sequence or function in public or
--    private no longer grants anything to anon or authenticated by name. Each migration grants what the browser
--    roles need, as the migrations since 2026-12-08 already do (supabase/AGENTS.md). Objects that exist keep their
--    grants apart from 1 and 2. EXECUTE for PUBLIC on new functions is left as Postgres sets it: revoking it is
--    global (every schema, pg_temp too) and would also take EXECUTE from service_role and store_api on new
--    private functions. Exposed SECURITY DEFINER functions are caught by the allow-list test and the preflight.
-- The supabase_admin defaults cannot be changed from a migration; migrations run as postgres, so they do not apply.
-- No rows change, so this applies to an empty database and to one with rows.

REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON ALL TABLES IN SCHEMA private FROM anon, authenticated;

REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA private FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
