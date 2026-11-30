-- Restore default rows lost when the baseline migration squashed schema without data.
-- Rows copied from archived migrations in supabase/archive/pre-baseline/migrations/:
-- 20260611163907 (site_settings), 20261113230100 (payment_methods),
-- 20260608211548 (pages), and 20260606110418 + 20261113231300 (store_settings).
-- Existing rows are never changed (ON CONFLICT DO NOTHING preserves customized data).
-- The first shop's contact values and free_delivery_threshold are left out on purpose.

INSERT INTO public.site_settings (id)
VALUES ('00000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.payment_methods (code, label, active) VALUES
  ('cash', 'Cash', true),
  ('card', 'Card', true),
  ('bank_transfer', 'Bank Transfer', true),
  ('other', 'Other', true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.pages (slug, is_system, published, show_in_footer, sort_order) VALUES
  ('delivery', true, true, true, 0),
  ('returns', true, true, true, 1),
  ('terms', true, true, true, 2)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.store_settings (key, value, description) VALUES
  ('low_stock_threshold', '10', 'Products with stock below this appear in the low stock alert'),
  ('dead_stock_days', '90', 'Trailing days with zero sales before stock is flagged as not selling'),
  ('reorder_target_days', '60', 'Target days of stock cover for reorder suggestions'),
  ('reorder_velocity_window_days', '28', 'Trailing window in days for calculating sales velocity'),
  ('reorder_min_sales', '3', 'Minimum distinct sales count in velocity window required for suggestion')
ON CONFLICT (key) DO NOTHING;
