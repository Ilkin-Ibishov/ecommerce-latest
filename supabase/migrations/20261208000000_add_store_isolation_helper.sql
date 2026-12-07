-- D5 (audit epic #145): one helper for the per-table store isolation policy block.
-- A new tenant table calls `SELECT public.add_store_isolation('public.<table>');` after it has a
-- store_id column, instead of hand-copying the 4 statements of 20261207200000_t2_store_isolation_policies.sql.
-- Same output as those statements: a RESTRICTIVE store_isolation policy (anon, authenticated, store_api),
-- a permissive store_api_scope policy, and plain DML grants to store_api.
-- p_append_only = true is the ledger shape: reads only, no DML grant (writes go through definer RPCs).
-- Additive: no existing table or policy is touched. Only the owner (migrations) can run it.

CREATE FUNCTION public.add_store_isolation(p_table regclass, p_append_only boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $$
begin
  execute format('alter table %s enable row level security', p_table);
  if p_append_only then
    execute format(
      'create policy store_isolation on %s as restrictive for select to anon, authenticated, store_api using (store_id = public.current_store_id())',
      p_table);
    execute format(
      'create policy store_api_scope on %s for select to store_api using (store_id = public.current_store_id())',
      p_table);
    execute format('grant select on %s to store_api', p_table);
  else
    execute format(
      'create policy store_isolation on %s as restrictive for all to anon, authenticated, store_api using (store_id = public.current_store_id()) with check (store_id = public.current_store_id())',
      p_table);
    execute format(
      'create policy store_api_scope on %s for all to store_api using (store_id = public.current_store_id()) with check (store_id = public.current_store_id())',
      p_table);
    execute format('grant select, insert, update, delete on %s to store_api', p_table);
  end if;
end;
$$;

REVOKE ALL ON FUNCTION public.add_store_isolation(regclass, boolean) FROM PUBLIC, anon, authenticated, store_api, service_role;
