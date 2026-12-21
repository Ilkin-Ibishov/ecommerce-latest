-- #539 F3 (docs/design-notes/rbac-v1.md §9.3, Appendix B rows 11 and 32; S43): money_role and cash_box_role are dropped.
-- Migrations 20261221110000-20261221110900 moved every caller to require_permission/has_permission, so no function body
-- calls them (pgTAP rbac_rpc_comments.test.sql checks pg_proc.prosrc). ST170 and ST120 stay in the API error map for
-- the outcome rules that still raise them (record_expense's seller rule) and for old rows in logs.
-- Drops two helper functions and no rows, so this applies to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221111000_drop_money_cash_box_role.down.sql
DROP FUNCTION public.money_role(uuid, text[]);
DROP FUNCTION public.cash_box_role(uuid, text[]);
