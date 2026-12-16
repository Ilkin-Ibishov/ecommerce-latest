# Design note: guard against 0.00 AZN (free) counter sales

Prevents cashiers and shop owners from ringing up free (`0.00 AZN`) counter sales by mistake or without auditability (owner request, 2026-12-16, Variant 2). Extends [`docs/rules/05-counter.md`](../rules/05-counter.md).

## Problem in current behaviour

1. `CartLines.tsx` (`PriceCell` via `parseUnitPrice`) lets both `staff` and `admin` set any line's `charged_unit_price` to `0.00`.
2. `CounterCheckoutPanel.tsx` lets `owner_discount` equal the subtotal, producing `total_amount = 0`.
3. `post_counter_sale` skips all price/discount checks when `v_role = 'admin'`, and for `staff` only routes excess cuts (`discount_limit` / `below_cost`) to `needs_owner` — meaning a cashier can still submit a `0.00` sale request into the approval queue, and the owner posts `0.00` sales immediately with no warning or reason.

## Proposed rules (Variant 2)

1. **Per-store setting on `public.counter_settings`:**
   - Add column `allow_zero_price_sale boolean NOT NULL DEFAULT false`.
   - Replace `public.counter_settings_effective(p_store_id uuid)` (same signature, grants) so stores without a row return `false`.
   - Applies cleanly to both an empty database and one with existing rows (new column has `NOT NULL DEFAULT false`).
2. **Sellers (`staff`) are always refused `0.00` sales:**
   - Any line with `charged_unit_price <= 0` or a sale with `total_amount <= 0` raises `ST093` (`403`, `zero_sale_not_allowed`) in `post_counter_sale` and is never parked as `needs_owner`.
   - Till UI blocks `0` unit prices and disables completion when `total_amount <= 0` or any line is `0`.
3. **Owners (`admin`) can only sell for `0.00` when enabled AND with a mandatory reason:**
   - If `v_settings.allow_zero_price_sale` is `false`: `post_counter_sale` refuses `charged_unit_price <= 0` or `total_amount <= 0` with `ST094` (`409`, `zero_sale_disabled`).
   - If `v_settings.allow_zero_price_sale` is `true` and any line has `charged_unit_price <= 0` or `total_amount <= 0`: `NULLIF(trim(COALESCE(p_sale->>'note', '')), '') IS NULL` raises `ST095` (`400`, `zero_sale_note_required`). The sale records the owner's `note` on `counter_sales.note`.
4. **Scope boundary (`fulfil_reservation` untouched):**
   - Pre-paid deposit holds agreed at `0.00` pick-up go through `public.fulfil_reservation`, not `post_counter_sale`, and keep working per `docs/rules/05-counter.md`.

## Planned changes

- **Database:** forward-only migration updating `counter_settings`, `counter_settings_effective`, and `post_counter_sale` (keeping signature, `SECURITY DEFINER`, search path, grants, and existing lock order); pgTAP tests in `supabase/tests/`; regenerate `supabase/schema.snapshot.txt` with `pnpm db:rebuild --skip-api`.
- **OpenAPI & API:** add `allow_zero_price_sale` to `CounterSettingsRequest` in `lib/api-spec/openapi.yaml`, run `pnpm --filter @workspace/api-spec run codegen`, add `allow_zero_price_sale` to `FIELDS` in `counter-settings.ts` (so changes are audited), and map `ST093`/`ST094`/`ST095` in `db-error.ts`.
- **UI & i18n:** toggle in `TillSettingsSection.tsx`; role-aware guard in `CartLines.tsx` / `CounterCheckoutPanel.tsx`; mandatory reason note input + warning banner in `PaymentConfirmationModal.tsx` when `allow_zero_price_sale` is on and total or a line is `0.00`; map `ST093`/`ST094`/`ST095` in `counterSaleError.ts`; add keys to `az`, `en`, `ru`.

## Trade-offs & open note

- `allow_zero_price_sale` defaults to `false` so existing shops get immediate protection against accidental `0.00` sales without breaking intentional owner giveaways once toggled on in Settings.
- Local Docker Desktop is currently stopped on this workstation, so `pnpm db:rebuild --skip-api` (`schema.snapshot.txt` regeneration + pgTAP) will need Docker running before the SQL migration commit merges.
