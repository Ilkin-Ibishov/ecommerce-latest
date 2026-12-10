-- #208: Margin report took 9 s in the app and over 60 s in a direct call on the test DB (7.5k products, 1.1k orders,
-- 15k stock movements). It joins order_items by order_id and checks stock_movements by (reference_type, reference_id,
-- variant_id) for every order line, and neither had an index (order_items had only its primary key).
-- Measured in a rolled-back experiment with these three indexes: get_margin_report over 90 days 1.2 s.
-- Additive only. Builds on an empty database and on one with rows.

CREATE INDEX idx_order_items_order_id ON public.order_items (order_id);
CREATE INDEX idx_order_items_variant_id ON public.order_items (variant_id);
CREATE INDEX idx_stock_movements_reference ON public.stock_movements (reference_type, reference_id, variant_id);
