-- CAT-008: Remove direct PostgREST staff write policies on public.product_variants.
-- All staff variant operations must go through the Express API (service_role),
-- which enforces admin-only variant creation and blocks staff price/is_default edits
-- with audit logging. Existing rows, triggers, and admin/public policies are untouched.

DROP POLICY "Variants: staff insert" ON public.product_variants;
DROP POLICY "Variants: staff update" ON public.product_variants;
