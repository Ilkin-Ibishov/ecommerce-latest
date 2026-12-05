# STK-005: Opening count promises opening costs but no screen can enter them, so all opening stock posts with zero cost

Status: fixed
Severity: high
Type: business
Area: Stocktakes (NewStocktakeModal, StocktakeVariancePage)
Files: artifacts/store/src/components/admin/NewStocktakeModal.tsx:99, artifacts/store/src/pages/admin/StocktakeVariancePage.tsx:53, artifacts/api-server/src/routes/admin/stocktakes.ts:203, supabase/migrations/20261130061537_remote_schema.sql:2229, supabase/migrations/20261130070200_restore_variant_cost_basis_guards.sql:117

## Problem
The "Establish Initial Opening Count" option tells the owner it "lets you assign initial wholesale costs", and the API has
`POST /admin/stocktakes/:id/opening-costs`, but no page or component calls it. `post_stocktake` only copies costs from
`stocktake_opening_costs`, so an opening count posted from the UI writes every `opening_balance` movement with no cost.

## Evidence
- Modal copy: "Sets the baseline opening balance ... and lets you assign initial wholesale costs." (NewStocktakeModal.tsx:99-100).
- Endpoint exists: `router.post("/admin/stocktakes/:id/opening-costs", requireAdmin, ...)` (stocktakes.ts:203).
- No caller: searching `artifacts/store/src` for `opening-costs` or `opening_unit_cost` returns nothing; `StocktakeVariancePage` only calls `/variance`, `/resolve`, `/post` (StocktakeVariancePage.tsx:22, 37, 58).
- Posting: `IF v_st.is_opening_count THEN INSERT INTO public.variant_costs (... opening_cost ...) SELECT ... FROM public.stocktake_opening_costs soc WHERE soc.stocktake_id = p_stocktake_id` (remote_schema.sql:2229-2239) — no rows, no cost.
- Cost replay: an `opening_balance` with no `opening_cost` is "Unvalued ... v_unit_cost := 0; v_total_cost := 0; v_has_unknown := true" (20261130070200_restore_variant_cost_basis_guards.sql:133-138); later sales of that stock carry zero COGS.

## Impact
For a shop going live, every unit on the shelf at go-live is valued at 0 ₼. Margin reports show inflated (near 100 %)
margins until that stock sells through, dead-stock capital and shrinkage values are understated.

## Fix
On `StocktakeVariancePage`, when `stocktake.is_opening_count && status === "draft"`, add a unit-cost input per item and
save them with `POST /admin/stocktakes/:id/opening-costs` before enabling "Post Stocktake"; warn (with count) when any
counted item has no opening cost. Validate `opening_unit_cost` is a finite number ≥ 0 in the route.

## Acceptance
- On a draft opening count the owner can enter and save a cost per counted variant; values persist on reload.
- After posting, `variant_costs.opening_cost` equals the entered cost for each variant.
- Posting with missing costs requires an explicit confirmation that names how many items are unvalued.


## Resolution
- **What changed:** Updated `POST /admin/stocktakes/:id/opening-costs` to validate `variant_id` (UUID), finite `opening_unit_cost >= 0`, draft status, and `is_opening_count = true`; updated `computeStocktakeVariance` to load saved `stocktake_opening_costs` rows and expose `opening_unit_cost` on each variance item so values persist across reloads; added per-item opening unit cost inputs, Save action, unvalued-item warning banner, unsaved-edits guard, and explicit unvalued-count confirmation dialog on `StocktakeVariancePage`.
- **Commits:** `e5f2edb`, `09b50d1`, `0d6ae55`
- **Tests:** `artifacts/store/src/__tests__/stk-api-routes-guards.test.ts` (`STK-003/STK-005`, `STK-005 & API-006`), `artifacts/store/src/__tests__/stk-suppliers-stocktakes-ui.contract.test.ts` (`STK-005: StocktakeVariancePage saves opening costs and warns with exact unvalued count on Post`)
