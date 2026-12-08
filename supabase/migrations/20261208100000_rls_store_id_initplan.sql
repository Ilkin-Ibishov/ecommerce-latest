-- #208: the store isolation policies called current_store_id() once per row, and that function parses the request
-- headers/JWT each time. Wrapping the call in a scalar subquery makes Postgres evaluate it once per statement
-- (an InitPlan). Measured on the test DB (7.5k products, 15k stock movements, rolled-back experiment):
-- get_dead_stock_signals 3.1 s -> 0.07 s, get_reorder_suggestions 1.7 s -> 0.09 s.
-- Same predicate, same roles, same commands: only the evaluation count changes. Every store_isolation and
-- store_api_scope policy has the single shape `store_id = current_store_id()`; any other shape raises, so the
-- migration cannot silently rewrite a policy it does not understand.

DO $$
DECLARE
  pol record;
  v_expected text := '^\(store_id = (public\.)?current_store_id\(\)\)$';
  v_count integer := 0;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public' AND policyname IN ('store_isolation', 'store_api_scope')
    ORDER BY tablename, policyname
  LOOP
    IF pol.qual !~ v_expected OR (pol.with_check IS NOT NULL AND pol.with_check !~ v_expected) THEN
      RAISE EXCEPTION 'unexpected policy shape on %.% (%): % / %', pol.tablename, pol.policyname, pol.schemaname, pol.qual, pol.with_check;
    END IF;
    IF pol.with_check IS NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (store_id = (SELECT public.current_store_id()))',
        pol.policyname, pol.schemaname, pol.tablename);
    ELSE
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (store_id = (SELECT public.current_store_id())) WITH CHECK (store_id = (SELECT public.current_store_id()))',
        pol.policyname, pol.schemaname, pol.tablename);
    END IF;
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'rewrote % store policies', v_count;
END;
$$;

-- New tenant tables get the same shape.
CREATE OR REPLACE FUNCTION public.add_store_isolation(p_table regclass, p_append_only boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $$
begin
  execute format('alter table %s enable row level security', p_table);
  if p_append_only then
    execute format(
      'create policy store_isolation on %s as restrictive for select to anon, authenticated, store_api using (store_id = (select public.current_store_id()))',
      p_table);
    execute format(
      'create policy store_api_scope on %s for select to store_api using (store_id = (select public.current_store_id()))',
      p_table);
    execute format('grant select on %s to store_api', p_table);
  else
    execute format(
      'create policy store_isolation on %s as restrictive for all to anon, authenticated, store_api using (store_id = (select public.current_store_id())) with check (store_id = (select public.current_store_id()))',
      p_table);
    execute format(
      'create policy store_api_scope on %s for all to store_api using (store_id = (select public.current_store_id())) with check (store_id = (select public.current_store_id()))',
      p_table);
    execute format('grant select, insert, update, delete on %s to store_api', p_table);
  end if;
end;
$$;
