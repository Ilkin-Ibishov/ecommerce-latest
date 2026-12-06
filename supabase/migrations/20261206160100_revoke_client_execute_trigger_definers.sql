-- Supabase Advisor 0028/0029: SECURITY DEFINER trigger and event-trigger functions must not be
-- callable through /rest/v1/rpc. Triggers fire regardless of EXECUTE, so behaviour is unchanged.
-- public.is_admin() stays executable: RLS policies call it as the signed-in caller.

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.trg_capture_stocktake_line_snapshot() from public, anon, authenticated;
revoke all on function public.rls_auto_enable() from public, anon, authenticated;
