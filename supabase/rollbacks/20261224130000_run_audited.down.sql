-- Rollback of 20261224130000_run_audited.sql. Deploy the API version before #656 part 2 first: the newer API calls
-- run_audited for money and stock actions. Lines written meanwhile stay in audit_log.
DROP FUNCTION public.run_audited(text, jsonb, jsonb);
