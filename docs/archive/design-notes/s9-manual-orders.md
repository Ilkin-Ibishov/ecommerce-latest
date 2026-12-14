# Design note S9: manual orders

Spec: `docs/archive/tasks/s9-manual-orders.md`. G1 passed under the owner's delegation (2026-12-13 20:55). Updated to what
was built after the G4 audit (`docs/archive/audits/claude-s9-manual-orders-audit.md`).

## 1. Data
`orders` gets four columns (migration applies to an empty database and to one with rows: existing rows become
`source = 'online'`, `entered_by` and `confirmed_total` null):
- `source text not null default 'online'` check in (`online`, `phone`, `whatsapp`).
- `entered_by uuid` (staff who typed a manual order), FK to `users(store_id, id)`.
- `confirmed_total numeric(10,2)`: the total the customer last agreed to, kept while an edit has the order's total
  above it ("confirm again"). Set when an edit raises a `phone_verified` order's total above the agreed total;
  cleared by an answered call or by an edit back to that total or below (audit finding 5).
- `user_id` becomes nullable, with `chk_orders_user_or_manual`: `user_id` may be null only when `source <> 'online'`.
  A manual order links the store's one customer account with that phone, or none (no fake account, no staff id, so
  the staff member's own order list stays clean).

New tables, both append-only in the database, tenant-scoped like `order_courier_events`, read by owner and seller
(`is_admin()` or role `staff`), written only by the S9 functions:
- `order_calls(order_id, outcome answered|no_answer, note ≤ 500, called_by, created_at)`.
- `order_transfers(order_id, amount > 0, note, recorded_by, created_at, voided_at, voided_by, void_reason)`. The only
  change allowed is one void (owner, reason required); every other update or delete raises.

Seller read access (roles table): new SELECT policies for role `staff` on `orders`, `order_items` and
`order_status_history`. `order_item_costs` and `order_admin_notes` stay owner only.

A view `order_marks` (security invoker) gives per order: calls without an answer since the last answered call,
"no answer" (≥ 3 and `pending`), paid sum, courier collects (`greatest(total − paid, 0)`), overpaid (paid above
the total), and `reconfirm` with `reconfirm_total` (the total to confirm), so the list and detail read one derivation.

## 2. Functions (SECURITY DEFINER, `service_role` and `store_api` only, store assert first)
Lock order everywhere: the order row first (`FOR UPDATE`), then its variants by id, as `set_order_status` and
`assign_order_stock` do. `place_order` takes the variants before inserting a new order, which no one else can lock.
- `place_manual_order(...)`: as `place_order` without coupons, status `phone_verified`, `source`, `entered_by`;
  reserves through `reserve_order_stock`; one history row `null → phone_verified`.
- `edit_order(p_order, p_actor, p_contact jsonb, p_items jsonb, p_subtotal, p_discount, p_fee)`: refuses unless
  `pending`/`phone_verified` (OR001); items on a pre-S4 order refused (OR002). With items: releases the order's
  active holds, keeps lines by id (quantity updated, price kept), deletes dropped lines (their released holds lose the
  line link but stay as history), inserts new lines, then `reserve_order_stock` (ST014 rolls everything back). Writes
  subtotal, discount and fee; the total trigger recomputes the total. Sets `confirmed_total` when status is
  `phone_verified` and the total rose above the agreed total, clears it when the edit brings it back. A stale
  subtotal is refused (OR013), a kept line of another order too (OR012). The API writes one `audit_log` row with the before and after, as other admin
  writes do.
- `log_order_call(p_order, p_actor, p_outcome, p_note, p_confirm)`: refused on a finished order (OR003); answered
  clears `confirmed_total`; `p_confirm` needs answered and `pending` (OR004) and calls `set_order_status`.
- `record_order_transfer` (refused unless `pending`…`shipped`, OR005; sum above total OR006) and
  `void_order_transfer` (owner; already void OR007).
- Trigger on `orders` before update of `status`: to `courier_assigned` with `confirmed_total` set raises OR008.
  (Only a `phone_verified` order gets `confirmed_total`, so no clear on the move to `phone_verified` is needed.)

Error codes `OR001`–`OR009`, `OR012` and `OR013` are new (a class of their own so they cannot clash with the stock
`ST` codes S6 adds); OR009 is the append-only refusal of `order_calls` and `order_transfers`.

## 3. API (contract in `lib/api-spec/openapi.yaml`, guard `requireStaffOrAdmin` unless noted)
- `POST /admin/orders/manual` (Idempotency-Key honoured): prices with the server's current list prices and the store
  fee rule (`@workspace/order-pricing`), as `quoteOrder` does, minus the coupon. Lines and subtotal are rounded to
  the qəpik before the database checks them. A retry with the same key answers the first order before pricing
  again. Short stock answers 409 with every short line (`OrderDeskConflict.items`); the order edit does the same,
  counting the order's own holds as free. A paused store takes no phone orders (`PAUSED_ADMIN_WRITES`).
- `PATCH /admin/orders/:id`: contact fields and/or the full new item list (`item_id` keeps a line and its price).
  Coupon discount is recomputed from the order's coupon on the new subtotal (0 under its minimum); the fee from the
  store fee rule, kept as it is when the rule gives none.
- `POST /admin/orders/:id/calls`, `POST /admin/orders/:id/transfers`, `POST /admin/orders/:id/transfers/:transferId/void`
  (owner).
- A manual order queues the same `order_confirmed` WhatsApp message as the online checkout; a confirm by call queues
  `status_changed` like the status route.

## 4. Screens
`/admin/orders/new` (form: name, phone, address, source, notes, item search through the counter lookup, quantities,
computed totals from the answer). Detail page: calls panel, transfers panel, edit panel (only `pending` and
`phone_verified`), marks. List: source, "no answer", "confirm again", "paid" badges. Base parts from slice P.

## 5. Tests
pgTAP `supabase/tests/s9_manual_orders.test.sql` (functions, append-only, RLS, races of edit vs. assignment), API
router tests `artifacts/api-server/tests/s9-manual-orders-handler.test.ts` and `s9-short-lines.test.ts`, the route
guard table, store unit tests `s9-order-desk-ui.test.ts` and `s9-desk-error-text.test.ts`. The full API integration
suite runs in `pnpm db:rebuild` (the router itself is covered by the handler tests).
