-- S12: a review comes only from a signed-in customer with a delivered order for that product
-- (docs/rules/10-customers-and-their-data.md). The API checks that with customer_can_review before it inserts, so the
-- direct client insert path (any signed-in user, any product) is closed.
DROP POLICY "Comments: own insert" ON public.comments;

-- Without the table grant a client insert fails with 42501 before any trigger runs, so a self-approved insert gets
-- the same refusal as any other (sec002-004 tests), not the never-edited trigger's ST205.
REVOKE INSERT ON public.comments FROM anon, authenticated;
