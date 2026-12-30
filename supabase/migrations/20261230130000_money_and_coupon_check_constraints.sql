-- Issue #248: add CHECK constraints for money and coupon fields.
-- Applies cleanly to an empty database and to one with valid existing rows.
-- Each constraint is added NOT VALID and then validated in the next statement.
-- Note: in a single migration transaction, ADD CONSTRAINT ... NOT VALID still
-- holds ACCESS EXCLUSIVE until commit; these tables are small.
--
-- Deliberate omissions (documented):
-- - product_variants.on_hand has no non-negative CHECK while
--   site_settings.allow_negative_stock exists (movements may intentionally take
--   on_hand below zero when that per-store setting is enabled).
-- - coupons.used_count <= coupons.max_uses is NOT enforced because staff may
--   lower max_uses below used_count via PATCH /admin/coupons/:id to stop further
--   redemptions; place_order and the API compare with >= / <.
-- - Legacy rows check before hosted rollout: place_order historically treated
--   coupons.max_uses = 0 as unlimited (v_coupon.max_uses > 0). Query the test DB
--   for violating rows before validating if this migration ever fails there.

-- public.orders (delivery_fee_azn >= 0 and confirmed_total >= 0 already exist)
ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_subtotal_azn_non_negative
  CHECK (subtotal_azn >= 0) NOT VALID;
ALTER TABLE public.orders
  VALIDATE CONSTRAINT chk_orders_subtotal_azn_non_negative;

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_discount_azn_non_negative
  CHECK (discount_azn >= 0) NOT VALID;
ALTER TABLE public.orders
  VALIDATE CONSTRAINT chk_orders_discount_azn_non_negative;

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_total_azn_non_negative
  CHECK (total_azn >= 0) NOT VALID;
ALTER TABLE public.orders
  VALIDATE CONSTRAINT chk_orders_total_azn_non_negative;

-- public.order_items (quantity > 0 already exists)
ALTER TABLE public.order_items
  ADD CONSTRAINT chk_order_items_price_snapshot_non_negative
  CHECK (product_price_snapshot >= 0) NOT VALID;
ALTER TABLE public.order_items
  VALIDATE CONSTRAINT chk_order_items_price_snapshot_non_negative;

ALTER TABLE public.order_items
  ADD CONSTRAINT chk_order_items_line_total_non_negative
  CHECK (line_total >= 0) NOT VALID;
ALTER TABLE public.order_items
  VALIDATE CONSTRAINT chk_order_items_line_total_non_negative;

-- public.coupons (discount_type enum check and discount_value > 0 already exist)
ALTER TABLE public.coupons
  ADD CONSTRAINT chk_coupons_percentage_max
  CHECK (discount_type <> 'percentage' OR discount_value <= 100) NOT VALID;
ALTER TABLE public.coupons
  VALIDATE CONSTRAINT chk_coupons_percentage_max;

ALTER TABLE public.coupons
  ADD CONSTRAINT chk_coupons_max_uses_positive
  CHECK (max_uses IS NULL OR max_uses > 0) NOT VALID;
ALTER TABLE public.coupons
  VALIDATE CONSTRAINT chk_coupons_max_uses_positive;

ALTER TABLE public.coupons
  ADD CONSTRAINT chk_coupons_max_uses_per_user_positive
  CHECK (max_uses_per_user IS NULL OR max_uses_per_user > 0) NOT VALID;
ALTER TABLE public.coupons
  VALIDATE CONSTRAINT chk_coupons_max_uses_per_user_positive;

ALTER TABLE public.coupons
  ADD CONSTRAINT chk_coupons_used_count_non_negative
  CHECK (used_count >= 0) NOT VALID;
ALTER TABLE public.coupons
  VALIDATE CONSTRAINT chk_coupons_used_count_non_negative;

ALTER TABLE public.coupons
  ADD CONSTRAINT chk_coupons_date_window
  CHECK (starts_at IS NULL OR expires_at IS NULL OR expires_at > starts_at) NOT VALID;
ALTER TABLE public.coupons
  VALIDATE CONSTRAINT chk_coupons_date_window;
