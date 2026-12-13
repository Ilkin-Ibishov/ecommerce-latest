-- S4 WP1 (docs/design-notes/s4-stock-flows.md §1): an online order now reserves its stock when it is placed and the
-- stock leaves on hand at courier assignment. Orders placed before S4 already took their stock out at placement
-- (decrement_order_stock) and keep the old cancel and refusal restock, so each order says which kind it is.
-- Existing rows get true (legacy); the default then becomes false, so every order placed from now on reserves.
-- Applies to an empty database (no rows) and to one with rows (all marked legacy).
ALTER TABLE public.orders ADD COLUMN stock_taken_at_placement boolean NOT NULL DEFAULT true;
ALTER TABLE public.orders ALTER COLUMN stock_taken_at_placement SET DEFAULT false;

COMMENT ON COLUMN public.orders.stock_taken_at_placement IS
  'True for orders placed before S4: their stock left on hand at placement and a cancel or refusal restocks it. '
  'False: the order reserves at placement and its stock leaves on hand at courier assignment.';
