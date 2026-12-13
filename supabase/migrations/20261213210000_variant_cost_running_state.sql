-- S3: variant_costs keeps the running cost state, so a movement's cost is computed once when it is posted
-- instead of being rebuilt from history. avg_cost is kept at 4 decimals; cost_price stays the 2-decimal cache.
ALTER TABLE public.variant_costs
  ADD COLUMN avg_cost numeric(12,4),
  ADD COLUMN basis_qty numeric(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN running_qty numeric(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN has_unknown_cost_basis boolean NOT NULL DEFAULT false,
  ADD COLUMN cost_is_free boolean NOT NULL DEFAULT false;

ALTER TABLE public.stock_movement_costs
  ALTER COLUMN unit_cost TYPE numeric(12,4),
  ALTER COLUMN running_avg_cost TYPE numeric(12,4);

-- Every variant gets a cost row, so the running quantity starts from the true on-hand.
INSERT INTO public.variant_costs (variant_id, store_id, cost_price)
SELECT pv.id, pv.store_id, 0
FROM public.product_variants pv
WHERE NOT EXISTS (SELECT 1 FROM public.variant_costs vc WHERE vc.variant_id = pv.id);

-- Start from the latest projection row. Where the owner edited cost_price after it, the edit wins,
-- because that is the cost the owner last saw and set.
WITH latest AS (
  SELECT DISTINCT ON (smc.variant_id)
    smc.variant_id, smc.running_avg_cost, smc.running_cost_basis_qty, smc.has_unknown_cost_basis
  FROM public.stock_movement_costs smc
  ORDER BY smc.variant_id, smc.posting_date DESC, smc.created_at DESC, smc.movement_id DESC
)
UPDATE public.variant_costs vc
SET avg_cost = CASE
      WHEN l.variant_id IS NULL OR round(l.running_avg_cost, 2) <> vc.cost_price THEN vc.cost_price
      ELSE l.running_avg_cost
    END,
    basis_qty = CASE
      WHEN l.variant_id IS NULL THEN GREATEST(pv.on_hand, 0)
      ELSE LEAST(GREATEST(l.running_cost_basis_qty, 0), GREATEST(pv.on_hand, 0))
    END,
    running_qty = pv.on_hand,
    has_unknown_cost_basis = COALESCE(l.has_unknown_cost_basis, false)
FROM public.product_variants pv
LEFT JOIN latest l ON l.variant_id = pv.id
WHERE pv.id = vc.variant_id;

ALTER TABLE public.variant_costs
  ADD CONSTRAINT variant_costs_avg_cost_check CHECK (avg_cost >= 0);

COMMENT ON COLUMN public.variant_costs.avg_cost IS
  'Weighted average unit cost now, 4 decimals (NULL only on a row written with triggers off: read it as cost_price). Changed only by the movement cost trigger, correct_variant_cost and set_opening_cost.';
COMMENT ON COLUMN public.variant_costs.running_qty IS
  'Quantity after the last costed movement; equals product_variants.on_hand.';
COMMENT ON COLUMN public.variant_costs.cost_is_free IS
  'The owner ticked "pulsuz": cost 0 on a stock-tracked variant is intended.';
