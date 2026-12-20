-- #536 (docs/design-notes/rbac-v1.md §6.5, S37): the team list shows each member's last sign-in, the newest
-- auth_events row of that member (otp_login, password_login_ok, password_set). This index makes that a short
-- index scan per member instead of a scan of the store's whole sign-in history.
-- Applies to an empty database and to one with data (a plain index build; auth_events is small per store).
-- Rollback: supabase/rollbacks/20261221090100_auth_events_user_recent_idx.down.sql
CREATE INDEX auth_events_user_recent_idx ON public.auth_events (store_id, user_id, created_at DESC);
