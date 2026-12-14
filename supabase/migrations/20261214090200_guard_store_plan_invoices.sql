-- S15: store_plan_invoices is service-only (no client policies), but it holds one row set per store,
-- so it gets the store write guard like every other store table (same as messaging_credentials).
CREATE TRIGGER trg_store_plan_invoices_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.store_plan_invoices
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
