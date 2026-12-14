-- S4 audit fix, finding 1 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md; rules §2 "cost 0 only with
-- an explicit 'pulsuz' tick"; #321): an opening count's opening cost had no free tick, so 0 typed there was taken as
-- the item's cost. The row now carries the owner's tick, as set_opening_cost's p_is_free does; post_stocktake
-- (20261214150300) refuses an opening cost of 0 without it (ST061) and writes the tick to variant_costs.cost_is_free.
-- Applies to an empty database and to one with rows: existing rows take false, so an old draft's 0 is refused at
-- posting until the owner ticks it or enters a cost. RLS, policies and triggers of the table are unchanged.

ALTER TABLE public.stocktake_opening_costs
  ADD COLUMN cost_is_free boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.stocktake_opening_costs.cost_is_free IS
  'The owner''s "pulsuz" (free) tick for an opening cost of 0 (rules §2). Ignored when the cost is above 0.';
