-- Rollback of 20270102130600_sale_attribution_changes.sql. Not applied by any tool.
DROP TABLE public.sale_attribution_changes;
DROP FUNCTION public.trg_sale_attribution_changes_append_only();
