-- Indexes for the admin's reads, which all filter by store first: the stock signals (stock_movements,
-- reservations), the money and inbox reads (counter_sales) and the status counts (orders). Indexes only; applies to
-- an empty database and to one with rows.
CREATE INDEX idx_stock_movements_store_posting ON public.stock_movements USING btree (store_id, posting_date);
CREATE INDEX idx_counter_sales_store_posting ON public.counter_sales USING btree (store_id, posting_date DESC);
CREATE INDEX idx_orders_store_status ON public.orders USING btree (store_id, status);
CREATE INDEX idx_reservations_store_active_variant ON public.reservations USING btree (store_id, variant_id)
  WHERE (status = 'active'::text);
