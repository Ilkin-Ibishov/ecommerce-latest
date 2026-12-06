-- T2 PR 6c: messaging_credentials is service-only (no client policies), but it holds one row set per store,
-- so it gets the store write guard like every other store table.
CREATE TRIGGER trg_messaging_credentials_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.messaging_credentials
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
